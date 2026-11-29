function quoteShellSingle(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'"
}

export const DEPLOYHUB_PREV_ASIDE = '.deployhub-prev'
export const DEPLOYHUB_DEPS_STAGING_DIR = '.deployhub-deps-staging'
export const ROLLBACK_EXIT_NO_ASIDE = 3

const SIGNAL_TRAPS = [
  "trap 'exit 129' HUP",
  "trap 'exit 130' INT",
  "trap 'exit 143' TERM",
  "trap '' PIPE"
].join('\n')

const ITEM_NAME_RE = /^[a-zA-Z0-9._-]+$/

export type SwapItemKind = 'dir' | 'file'

export type InstallSwapItem = { name: string; kind: SwapItemKind }

export type RollbackPlanItem = { item: string; had: 0 | 1; kind: SwapItemKind }

export type InstallScriptOpts = {
  target: string
  tmpArchive: string
  items: readonly InstallSwapItem[]
  archiveDirs: readonly string[]
  archiveFiles: readonly string[]
  installDepsAuto?: boolean
  hasLockFile?: boolean
  npmShellInit?: string
}

function assertItemName(name: string): void {
  if (!ITEM_NAME_RE.test(name)) {
    throw new Error(`Unsafe swap item name: ${name}`)
  }
}

function quoteBashLc(command: string, shellInit?: string): string {
  const body = shellInit?.trim() ? `${shellInit.trim()}; ${command}` : command
  return '"' + body.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
}

function rollbackCoreLines(): string[] {
  return [
    'rollback_one() {',
    '  local item="$1" had="$2" kind="$3"',
    '  local failed=""',
    '  if [ -e "$ASIDE/$item" ] || [ -d "$ASIDE/$item" ]; then',
    '    failed="live.failed.$$"',
    '    if [ "$kind" = "d" ]; then',
    '      if [ -e "$B/$item" ]; then',
    '        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1',
    '      fi',
    '      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then',
    '        RESTORE_FAILED=1',
    '      fi',
    '      if [ -e "$B/$failed" ]; then',
    '        rm -rf "$B/$failed" 2>/dev/null || true',
    '      fi',
    '    else',
    '      if [ -f "$B/$item" ]; then',
    '        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1',
    '      fi',
    '      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then',
    '        RESTORE_FAILED=1',
    '      fi',
    '      if [ -f "$B/$failed" ]; then',
    '        rm -f "$B/$failed" 2>/dev/null || true',
    '      fi',
    '    fi',
    '    echo "RESTORED:$item" >&2 || true',
    '  elif [ "$had" -eq 0 ]; then',
    '    if [ "$kind" = "d" ]; then',
    '      rm -rf "$B/$item" 2>/dev/null || RESTORE_FAILED=1',
    '    else',
    '      rm -f "$B/$item" 2>/dev/null || RESTORE_FAILED=1',
    '    fi',
    '    echo "REMOVED_NEW:$item" >&2 || true',
    '  else',
    '    echo "SKIPPED:$item" >&2 || true',
    '  fi',
    '  return 0',
    '}',
    '',
    'run_rollback_plan() {',
    '  local i item had kind',
    '  i=$((${#PLAN_ITEMS[@]} - 1))',
    '  while [ "$i" -ge 0 ]; do',
    '    item="${PLAN_ITEMS[$i]}"',
    '    had="${PLAN_HAD[$i]}"',
    '    kind="${PLAN_KIND[$i]}"',
    '    rollback_one "$item" "$had" "$kind"',
    '    i=$((i - 1))',
    '  done',
    '  if [ "$RESTORE_FAILED" -ne 0 ]; then',
    '    echo "ROLLBACK INCOMPLETE: aside preserved at $ASIDE" >&2 || true',
    '  fi',
    '  return 0',
    '}'
  ]
}

export function buildInstallScript(opts: InstallScriptOpts): string {
  for (const it of opts.items) assertItemName(it.name)

  const B = quoteShellSingle(opts.target.replace(/\/+$/, ''))
  const itemsArr = 'ITEMS=(' + opts.items.map((i) => quoteShellSingle(i.name)).join(' ') + ')'
  const kindArr =
    'ITEM_KIND=(' + opts.items.map((i) => quoteShellSingle(i.kind === 'dir' ? 'd' : 'f')).join(' ') + ')'

  const lines: string[] = [
    'set -e',
    SIGNAL_TRAPS,
    'B=' + B,
    'TMP=' + quoteShellSingle(opts.tmpArchive),
    'if [ -z "$B" ] || [ "$B" = "/" ]; then',
    '  echo "refusing unsafe target path" >&2 || true',
    '  exit 1',
    'fi',
    itemsArr,
    kindArr,
    'N=""',
    'ASIDE="$B/' + DEPLOYHUB_PREV_ASIDE + '"',
    'DEPS_STAGING="$B/' + DEPLOYHUB_DEPS_STAGING_DIR + '"',
    'PLAN_ITEMS=()',
    'PLAN_HAD=()',
    'PLAN_KIND=()',
    'SWAP_STARTED=0',
    'RESTORE_FAILED=0',
    '',
    'cleanup_run_temps() {',
    '  if [ -n "$N" ]; then',
    '    rm -rf "$N" 2>/dev/null || true',
    '    N=""',
    '  fi',
    '  if [ -n "$TMP" ]; then',
    '    rm -f "$TMP" 2>/dev/null || true',
    '    TMP=""',
    '  fi',
    '  if [ -d "$DEPS_STAGING" ]; then',
    '    rm -rf "$DEPS_STAGING" 2>/dev/null || true',
    '  fi',
    '  return 0',
    '}',
    '',
    ...rollbackCoreLines(),
    '',
    'on_exit() {',
    '  local ec=$?',
    '  if [ "$ec" -ne 0 ]; then',
    '    if [ "$SWAP_STARTED" -eq 1 ]; then',
    '      echo "install failed; rolling back from aside" >&2 || true',
    '      run_rollback_plan',
    '    fi',
    '  fi',
    '  cleanup_run_temps',
    '  exit "$ec"',
    '}',
    'trap on_exit EXIT',
    '',
    'if [ -e "$ASIDE" ]; then',
    '  echo "A previous deploy did not finish. The previous version may be in $ASIDE. Check it, then delete it and retry." >&2 || true',
    '  exit 1',
    'fi',
    '',
    'mkdir -p "$B"',
    'N=$(mktemp -d "$B/.deployhub-stage.XXXXXX")',
    '( umask 022; tar -xzpf "$TMP" -C "$N" )'
  ]

  for (const d of opts.archiveDirs) {
    lines.push(`[ -d "$N/${d}" ] || { echo "archive is missing ${d}" >&2 || true; exit 1; }`)
  }
  for (const f of opts.archiveFiles) {
    lines.push(`[ -f "$N/${f}" ] || { echo "archive is missing ${f}" >&2 || true; exit 1; }`)
  }

  if (opts.installDepsAuto) {
    const npmInner = opts.hasLockFile
      ? 'npm ci --omit=dev --no-audit --no-fund'
      : 'npm install --omit=dev --no-audit --no-fund'
    const npmQuoted = quoteBashLc(npmInner, opts.npmShellInit)
    lines.push(
      'rm -rf "$DEPS_STAGING"',
      '( umask 077; mkdir -p "$DEPS_STAGING" )',
      'cp "$N/package.json" "$DEPS_STAGING/"',
      'if [ -f "$N/package-lock.json" ]; then cp "$N/package-lock.json" "$DEPS_STAGING/"; fi',
      'if [ -f "$B/.npmrc" ]; then cp "$B/.npmrc" "$DEPS_STAGING/"; chmod 600 "$DEPS_STAGING/.npmrc"; fi',
      'if [ -d "$B/node_modules" ]; then',
      '  NM_KB=$(du -sk "$B/node_modules" | cut -f1)',
      '  NEED_MB=$((NM_KB / 1024 + 200))',
      '  AVAIL_KB=$(df -Pk "$B" | awk \'NR==2 {print $4}\')',
      '  if [ -n "$AVAIL_KB" ] && [ "$AVAIL_KB" -lt $((NEED_MB * 1024)) ]; then',
      '    echo "insufficient disk space for dependency install (need ~${NEED_MB}MB free); live version untouched" >&2 || true',
      '    rm -rf "$DEPS_STAGING"',
      '    exit 1',
      '  fi',
      'fi',
      'echo "Installing backend dependencies (this can take a few minutes)..." >&2 || true',
      '(',
      '  cd "$DEPS_STAGING"',
      '  if command -v timeout >/dev/null 2>&1; then',
      '    timeout 900 bash -lc ' + npmQuoted,
      '  else',
      '    bash -lc ' + npmQuoted,
      '  fi',
      ') || {',
      '  echo "dependency install failed; live version untouched" >&2 || true',
      '  rm -rf "$DEPS_STAGING"',
      '  exit 1',
      '}',
      'if [ ! -d "$DEPS_STAGING/node_modules" ]; then',
      '  echo "dependency install failed; live version untouched" >&2 || true',
      '  rm -rf "$DEPS_STAGING"',
      '  exit 1',
      'fi',
      'if [ ! -d "$N/node_modules" ]; then',
      '  mv "$DEPS_STAGING/node_modules" "$N/node_modules" || exit 1',
      'fi',
      'rm -rf "$DEPS_STAGING"'
    )
  }

  lines.push(
    'mkdir -p "$ASIDE"',
    'SWAP_STARTED=1',
    'si=0',
    'while [ "$si" -lt "${#ITEMS[@]}" ]; do',
    '  item="${ITEMS[$si]}"',
    '  kind="${ITEM_KIND[$si]}"',
    '  had=0',
    '  if [ "$kind" = "d" ]; then',
    '    if [ -d "$B/$item" ]; then',
    '      had=1',
    '    fi',
    '  else',
    '    if [ -f "$B/$item" ]; then',
    '      had=1',
    '    fi',
    '  fi',
    '  PLAN_ITEMS+=("$item")',
    '  PLAN_HAD+=($had)',
    '  PLAN_KIND+=("$kind")',
    '  echo "PLAN:$item:$had:$kind"',
    '  si=$((si + 1))',
    'done',
    '',
    'si=0',
    'while [ "$si" -lt "${#ITEMS[@]}" ]; do',
    '  item="${ITEMS[$si]}"',
    '  kind="${ITEM_KIND[$si]}"',
    '  if [ "$kind" = "d" ]; then',
    '    if [ -d "$B/$item" ]; then',
    '      if [ -e "$ASIDE/$item" ]; then',
    '        echo "refusing aside mv: destination exists for $item" >&2 || true',
    '        exit 1',
    '      fi',
    '      mv "$B/$item" "$ASIDE/$item" || exit 1',
    '    fi',
    '    if [ -e "$B/$item" ]; then',
    '      echo "refusing promote: live path still exists for $item" >&2 || true',
    '      exit 1',
    '    fi',
    '    mv "$N/$item" "$B/$item" || exit 1',
    '  else',
    '    if [ -f "$B/$item" ]; then',
    '      if [ -e "$ASIDE/$item" ]; then',
    '        echo "refusing aside mv: destination exists for $item" >&2 || true',
    '        exit 1',
    '      fi',
    '      mv "$B/$item" "$ASIDE/$item" || exit 1',
    '    fi',
    '    if [ -e "$B/$item" ]; then',
    '      echo "refusing promote: live path still exists for $item" >&2 || true',
    '      exit 1',
    '    fi',
    '    mv "$N/$item" "$B/$item" || exit 1',
    '  fi',
    '  si=$((si + 1))',
    'done',
    '',
    'cleanup_run_temps',
    'echo "ASIDE_READY:$ASIDE" >&2 || true',
    'trap - EXIT',
    'exit 0'
  )

  return lines.join('\n')
}

export function buildFinalizeScript(target: string): string {
  const B = quoteShellSingle(target.replace(/\/+$/, ''))
  return [
    'set -e',
    'B=' + B,
    'if [ -z "$B" ] || [ "$B" = "/" ]; then',
    '  echo "refusing unsafe target path" >&2 || true',
    '  exit 1',
    'fi',
    'ASIDE="$B/' + DEPLOYHUB_PREV_ASIDE + '"',
    'if [ ! -d "$ASIDE" ]; then',
    '  exit 0',
    'fi',
    'br=$(cd "$B" && pwd -P)',
    'ar=$(cd "$ASIDE" && pwd -P)',
    'expected="$br/' + DEPLOYHUB_PREV_ASIDE + '"',
    'if [ "$ar" != "$expected" ]; then',
    '  echo "refusing finalize: aside path escapes base" >&2 || true',
    '  exit 1',
    'fi',
    'rm -rf "$ASIDE"'
  ].join('\n')
}

export function buildRollbackScript(target: string, plan: readonly RollbackPlanItem[]): string {
  const B = quoteShellSingle(target.replace(/\/+$/, ''))
  for (const p of plan) assertItemName(p.item)

  const planItems = 'PLAN_ITEMS=(' + plan.map((p) => quoteShellSingle(p.item)).join(' ') + ')'
  const planHad = 'PLAN_HAD=(' + plan.map((p) => String(p.had)).join(' ') + ')'
  const planKind =
    'PLAN_KIND=(' + plan.map((p) => quoteShellSingle(p.kind === 'dir' ? 'd' : 'f')).join(' ') + ')'

  return [
    'set -e',
    SIGNAL_TRAPS,
    'B=' + B,
  planItems,
    planHad,
    planKind,
    'ASIDE="$B/' + DEPLOYHUB_PREV_ASIDE + '"',
    'RESTORE_FAILED=0',
    'if [ ! -d "$ASIDE" ]; then',
    '  echo "no aside to restore from" >&2 || true',
    `  exit ${ROLLBACK_EXIT_NO_ASIDE}`,
    'fi',
    '',
    ...rollbackCoreLines(),
    'run_rollback_plan',
    'exit 0'
  ].join('\n')
}

/** True when remote install script finished the swap (emitted on stderr before exit 0). */
export function installSwapAsideReady(combinedOutput: string): boolean {
  return combinedOutput.includes('ASIDE_READY:')
}

export function parseInstallPlan(stdout: string): RollbackPlanItem[] {
  const out: RollbackPlanItem[] = []
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^PLAN:([^:]+):([01]):([df])$/.exec(line.trim())
    if (!m) continue
    const item = m[1]
    const had = Number(m[2]) as 0 | 1
    const kind: SwapItemKind = m[3] === 'd' ? 'dir' : 'file'
    out.push({ item, had, kind })
  }
  return out
}