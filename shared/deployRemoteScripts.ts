export function quoteShellSingle(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'"
}

const UNSAFE_TARGET_GUARD = [
  'if [ -z "$T" ] || [ "$T" = "/" ]; then',
  '  echo "refusing unsafe target path" >&2',
  '  exit 1',
  'fi'
].join('\n')

const UNSAFE_BACKEND_GUARD = [
  'if [ -z "$B" ] || [ "$B" = "/" ]; then',
  '  echo "refusing unsafe target path" >&2',
  '  exit 1',
  'fi'
].join('\n')

export type FrontendInstallScriptOpts = {
  target: string
  folderName: string
  tmpArchive: string
}

export function buildFrontendInstallScript(opts: FrontendInstallScriptOpts): string {
  const T = quoteShellSingle(opts.target.replace(/\/+$/, ''))
  const F = quoteShellSingle(opts.folderName)
  return [
    'set -e',
    'umask 077',
    'T=' + T,
    'F=' + F,
    'TMP=' + quoteShellSingle(opts.tmpArchive),
    UNSAFE_TARGET_GUARD,
    'N=""',
    'PREV_BK=""',
    'finish() {',
    '  ec=$?',
    '  if [ "$ec" -ne 0 ] && [ -n "$PREV_BK" ] && [ -d "$PREV_BK/$F" ]; then',
    '    rm -rf "$T/$F"',
    '    mv "$PREV_BK/$F" "$T/$F" 2>/dev/null || true',
    '  fi',
    '  [ -n "$N" ] && rm -rf "$N"',
    '  [ -n "$PREV_BK" ] && rm -rf "$PREV_BK"',
    '  [ -n "$TMP" ] && rm -f "$TMP"',
    '  exit "$ec"',
    '}',
    'trap finish EXIT',
    'N=$(mktemp -d)',
    'tar -xzf "$TMP" -C "$N"',
    `[ -d "$N/$F" ] || { echo "archive is missing $F"; exit 1; }`,
    'mkdir -p "$T"',
    'if [ -d "$T/$F" ]; then',
    '  PREV_BK=$(mktemp -d)',
    '  mv "$T/$F" "$PREV_BK/$F"',
    'fi',
    'mv "$N/$F" "$T/$F"',
    'rm -rf "$T/$F.old"',
    'if [ -n "$PREV_BK" ] && [ -d "$PREV_BK/$F" ]; then',
    '  mv "$PREV_BK/$F" "$T/$F.old"',
    '  rm -rf "$PREV_BK"',
    '  PREV_BK=""',
    'fi',
    'rm -rf "$N"',
    'N=""',
    'rm -f "$TMP"',
    'TMP=""',
    'trap - EXIT',
    'exit 0'
  ].join('\n')
}

export const DEPLOYHUB_SWAP_MARKER = '.deployhub-last-swap'
export const DEPLOYHUB_DEPS_STAGING_DIR = '.deployhub-deps-staging'

export type BackendInstallScriptOpts = {
  target: string
  sourceFolder: string
  rootFiles: readonly string[]
  tmpArchive: string
  /** installDeps auto + deps changed: stage npm before swap, include node_modules in transaction */
  installDepsAuto?: boolean
  hasLockFile?: boolean
  /** when deps unchanged: delete stale node_modules.old after swap */
  depsUnchanged?: boolean
}

function npmInstallLinesForCd(cdTarget: string, hasLockFile: boolean): string[] {
  const npmInner = hasLockFile
    ? 'npm ci --omit=dev --no-audit --no-fund'
    : 'npm install --omit=dev --no-audit --no-fund'
  const npmQuoted = quoteShellSingle(npmInner)
  return [
    'cd ' + cdTarget,
    'if command -v timeout >/dev/null 2>&1; then',
    '  timeout 900 bash -lc ' + npmQuoted,
    'else',
    '  bash -lc ' + npmQuoted,
    'fi'
  ]
}

/** Exit code when health rollback runs but no `.old` backups exist (first deploy). */
export const BACKEND_RESTORE_EXIT_NO_PREVIOUS = 3

export function buildBackendInstallScript(opts: BackendInstallScriptOpts): string {
  const B = quoteShellSingle(opts.target.replace(/\/+$/, ''))
  const S = quoteShellSingle(opts.sourceFolder)
  const marker = DEPLOYHUB_SWAP_MARKER
  const stagingDir = DEPLOYHUB_DEPS_STAGING_DIR
  const rootArray =
    opts.rootFiles.length > 0
      ? 'ROOT_FILES=(' + opts.rootFiles.map((f) => quoteShellSingle(f)).join(' ') + ')'
      : 'ROOT_FILES=()'
  const auto = !!opts.installDepsAuto
  const hasLock = !!opts.hasLockFile

  // Every root file in ROOT_FILES is required in the archive (deployEngine only packs present files).
  const lines = [
    'set -e',
    'umask 077',
    'B=' + B,
    'S=' + S,
    'TMP=' + quoteShellSingle(opts.tmpArchive),
    UNSAFE_BACKEND_GUARD,
    rootArray,
    'N=""',
    'PREV_OLD_BK=""',
    'SWAPPED=()',
    'MARKER_LINES=()',
    `DEPS_STAGING="$B/${stagingDir}"`,
    '',
    'rollback_partial() {',
    '  local i item',
    '  i=$((${#SWAPPED[@]} - 1))',
    '  while [ "$i" -ge 0 ]; do',
    '    item="${SWAPPED[$i]}"',
    '    if [ "$item" = "$S" ] || [ "$item" = "node_modules" ]; then',
    '      rm -rf "$B/$item"',
    '      [ -e "$B/$item.old" ] && mv "$B/$item.old" "$B/$item"',
    '    else',
    '      rm -f "$B/$item"',
    '      [ -f "$B/$item.old" ] && mv "$B/$item.old" "$B/$item"',
    '    fi',
    '    i=$((i - 1))',
    '  done',
    '  if [ -n "$PREV_OLD_BK" ]; then',
    `    [ -e "$PREV_OLD_BK/$S.old" ] && mv "$PREV_OLD_BK/$S.old" "$B/$S.old"`,
    '    for f in "${ROOT_FILES[@]}"; do',
    '      [ -f "$PREV_OLD_BK/$f.old" ] && mv "$PREV_OLD_BK/$f.old" "$B/$f.old"',
    '    done',
    '    [ -d "$PREV_OLD_BK/node_modules.old" ] && mv "$PREV_OLD_BK/node_modules.old" "$B/node_modules.old"',
    `    [ -f "$PREV_OLD_BK/${marker}" ] && mv "$PREV_OLD_BK/${marker}" "$B/${marker}"`,
    '  fi',
    '}',
    '',
    'on_exit() {',
    '  local ec=$?',
    '  if [ "$ec" -eq 0 ]; then',
    '    return 0',
    '  fi',
    '  if [ "${#SWAPPED[@]}" -gt 0 ]; then',
    '    echo "backend install failed; rolling back partial swap" >&2',
    '    rollback_partial',
    '  fi',
    '  [ -n "$N" ] && rm -rf "$N"',
    '  [ -n "$PREV_OLD_BK" ] && rm -rf "$PREV_OLD_BK"',
    '  rm -rf "$DEPS_STAGING"',
    '  [ -n "$TMP" ] && rm -f "$TMP"',
    '  exit "$ec"',
    '}',
    'trap on_exit EXIT',
    '',
    'N=$(mktemp -d)',
    'tar -xzf "$TMP" -C "$N"',
    `[ -d "$N/$S" ] || { echo "archive is missing $S" >&2; exit 1; }`,
    'for f in "${ROOT_FILES[@]}"; do',
    '  [ -f "$N/$f" ] || { echo "archive is missing $f" >&2; exit 1; }',
    'done',
    '',
    'mkdir -p "$B"'
  ]

  if (auto) {
    const npmInner = hasLock
      ? 'npm ci --omit=dev --no-audit --no-fund'
      : 'npm install --omit=dev --no-audit --no-fund'
    const npmQuoted = quoteShellSingle(npmInner)
    lines.push(
      'rm -rf "$DEPS_STAGING"',
      'mkdir -p "$DEPS_STAGING"',
      'cp "$N/package.json" "$DEPS_STAGING/"',
      'if [ -f "$N/package-lock.json" ]; then cp "$N/package-lock.json" "$DEPS_STAGING/"; fi',
      'if [ -f "$B/.npmrc" ]; then cp "$B/.npmrc" "$DEPS_STAGING/"; fi',
      'if [ -d "$B/node_modules" ]; then',
      '  NM_KB=$(du -sk "$B/node_modules" | cut -f1)',
      '  NEED_MB=$((NM_KB / 1024 + 200))',
      '  AVAIL_KB=$(df -Pk "$B" | awk \'NR==2 {print $4}\')',
      '  if [ -n "$AVAIL_KB" ] && [ "$AVAIL_KB" -lt $((NEED_MB * 1024)) ]; then',
      '    echo "insufficient disk space for dependency install (need ~${NEED_MB}MB free); live version untouched" >&2',
      '    rm -rf "$DEPS_STAGING"',
      '    exit 1',
      '  fi',
      'fi',
      'echo "Installing backend dependencies (this can take a few minutes)..." >&2',
      '(',
      '  cd "$DEPS_STAGING"',
      '  if command -v timeout >/dev/null 2>&1; then',
      '    timeout 900 bash -lc ' + npmQuoted,
      '  else',
      '    bash -lc ' + npmQuoted,
      '  fi',
      ') || {',
      '  echo "dependency install failed; live version untouched" >&2',
      '  rm -rf "$DEPS_STAGING"',
      '  exit 1',
      '}',
      'if [ ! -d "$DEPS_STAGING/node_modules" ]; then',
      '  echo "dependency install failed; live version untouched" >&2',
      '  rm -rf "$DEPS_STAGING"',
      '  exit 1',
      'fi'
    )
  }

  lines.push(
    'PREV_OLD_BK=$(mktemp -d)',
    `[ -e "$B/$S.old" ] && mv "$B/$S.old" "$PREV_OLD_BK/$S.old"`,
    'for f in "${ROOT_FILES[@]}"; do',
    '  [ -f "$B/$f.old" ] && mv "$B/$f.old" "$PREV_OLD_BK/$f.old"',
    'done',
    '[ -d "$B/node_modules.old" ] && mv "$B/node_modules.old" "$PREV_OLD_BK/node_modules.old"',
    `[ -f "$B/${marker}" ] && mv "$B/${marker}" "$PREV_OLD_BK/${marker}"`,
    '',
    'if [ -d "$B/$S" ]; then mv "$B/$S" "$B/$S.old"; fi',
    'mv "$N/$S" "$B/$S"',
    'SWAPPED+=("$S")',
    'MARKER_LINES+=("$S")',
    '',
    'for f in "${ROOT_FILES[@]}"; do',
    '  if [ -f "$B/$f" ]; then mv "$B/$f" "$B/$f.old"; fi',
    '  mv "$N/$f" "$B/$f"',
    '  SWAPPED+=("$f")',
    '  MARKER_LINES+=("$f")',
    'done'
  )

  if (auto) {
    lines.push(
      '',
      'if [ -d "$B/node_modules" ]; then mv "$B/node_modules" "$B/node_modules.old"; fi',
      'mv "$DEPS_STAGING/node_modules" "$B/node_modules"',
      'SWAPPED+=("node_modules")',
      'MARKER_LINES+=("node_modules")',
      'rm -rf "$DEPS_STAGING"'
    )
  } else if (opts.depsUnchanged) {
    lines.push('', 'rm -rf "$B/node_modules.old"')
  }

  lines.push(
    '',
    'MARKER_TMP=$(mktemp)',
    'printf \'%s\\n\' "${MARKER_LINES[@]}" > "$MARKER_TMP"',
    `mv -f "$MARKER_TMP" "$B/${marker}"`,
    '',
    'rm -rf "$N"',
    'N=""',
    'rm -rf "$PREV_OLD_BK"',
    'PREV_OLD_BK=""',
    'rm -f "$TMP"',
    'TMP=""',
    'trap - EXIT',
    'exit 0'
  )
  return lines.join('\n')
}

export type RestartScriptOpts = {
  backendRoot: string
  pm2Name: string
}

export function buildRestartScript(opts: RestartScriptOpts): string {
  return ['set -e', 'cd ' + quoteShellSingle(opts.backendRoot), 'pm2 restart ' + quoteShellSingle(opts.pm2Name)].join(
    '\n'
  )
}

export type BackendRestoreScriptOpts = {
  target: string
  sourceFolder: string
  rootFiles: readonly string[]
}

/** Restores sourceFolder + root files from `.old` backups created by buildBackendInstallScript. */
export function buildBackendRestoreScript(opts: BackendRestoreScriptOpts): string {
  const B = quoteShellSingle(opts.target.replace(/\/+$/, ''))
  const S = quoteShellSingle(opts.sourceFolder)
  const rootArray =
    opts.rootFiles.length > 0
      ? 'ROOT_FILES=(' + opts.rootFiles.map((f) => quoteShellSingle(f)).join(' ') + ')'
      : 'ROOT_FILES=()'

  const marker = DEPLOYHUB_SWAP_MARKER
  const lines = [
    'set -e',
    'umask 077',
    'B=' + B,
    'S=' + S,
    rootArray,
    'restore_item() {',
    '  local item="$1"',
    '  if [ "$item" = "$S" ] || [ "$item" = "node_modules" ]; then',
    '    if [ -e "$B/$item.old" ]; then',
    '      rm -rf "$B/$item"',
    '      mv "$B/$item.old" "$B/$item"',
    '      echo "RESTORED:$item" >&2',
    '    else',
    '      echo "SKIPPED:$item (no .old)" >&2',
    '    fi',
    '  else',
    '    if [ -f "$B/$item.old" ]; then',
    '      rm -f "$B/$item"',
    '      mv "$B/$item.old" "$B/$item"',
    '      echo "RESTORED:$item" >&2',
    '    else',
    '      echo "SKIPPED:$item (no .old)" >&2',
    '    fi',
    '  fi',
    '}',
    'ANY=0',
    `if [ -f "$B/${marker}" ]; then`,
    '  while IFS= read -r line || [ -n "$line" ]; do',
    '    [ -z "$line" ] && continue',
    '    restore_item "$line"',
    '  done < "$B/' + marker + '"',
    '  exit 0',
    'fi',
    'echo "NOTE: no ' + marker + '; restoring code items only (node_modules not restored)" >&2',
    '[ -e "$B/$S.old" ] && ANY=1',
    'for f in "${ROOT_FILES[@]}"; do',
    '  [ -f "$B/$f.old" ] && ANY=1',
    'done',
    `if [ "$ANY" -eq 0 ]; then`,
    '  echo "no previous version to restore" >&2',
    `  exit ${BACKEND_RESTORE_EXIT_NO_PREVIOUS}`,
    'fi',
    'restore_item "$S"',
    'for f in "${ROOT_FILES[@]}"; do',
    '  restore_item "$f"',
    'done',
    'exit 0'
  ]
  return lines.join('\n')
}

/** @deprecated Use buildBackendRestoreScript */
export const buildBackendRestoreFromOldScript = buildBackendRestoreScript

export function buildCurlHttpStatusScript(url: string): string {
  return `curl -fsS -o /dev/null -w '%{http_code}' --max-time 5 ${quoteShellSingle(url)}`
}

export type InstallDepsScriptOpts = {
  backendRoot: string
  hasLockFile: boolean
}

/** Runs npm ci/install with optional timeout 900s. shellInit is applied by DeployEngine.execRemote. */
/** Legacy standalone npm install (staging installs use buildBackendInstallScript). */
export function buildInstallDepsScript(opts: InstallDepsScriptOpts): string {
  const root = quoteShellSingle(opts.backendRoot.replace(/\/+$/, ''))
  return ['set -e', ...npmInstallLinesForCd(root, opts.hasLockFile)].join('\n')
}

const POSIX_ABS = /^\/([^/\0]+(\/[^/\0]+)*)?\/?$/

export function assertValidRemotePath(path: string, label: string): void {
  const t = path.trim()
  if (!t.startsWith('/') || t === '/') {
    throw new Error(`"remotePath" for '${label}' must be an absolute POSIX path and cannot be "/".`)
  }
  if (!POSIX_ABS.test(t)) {
    throw new Error(`"remotePath" for '${label}' must be an absolute POSIX path.`)
  }
  if (t.includes('..')) {
    throw new Error(`"remotePath" for '${label}' must not contain "..".`)
  }
  const slashCount = (t.replace(/\/+$/, '').match(/\//g) || []).length
  if (slashCount < 2) {
    throw new Error(
      `"remotePath" for '${label}' must be at least two levels deep, e.g. /var/www/myapp/backend-main.`
    )
  }
}

export function assertSafeFolderName(name: string, field: string, label: string): void {
  const t = name.trim()
  if (!t || t.includes('/') || t.includes('..')) {
    throw new Error(`'${label}' ${field} must be a single folder/file name without "/" or "..".`)
  }
}