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

export type BackendInstallScriptOpts = {
  target: string
  sourceFolder: string
  rootFiles: readonly string[]
  tmpArchive: string
}

export function buildBackendInstallScript(opts: BackendInstallScriptOpts): string {
  const B = quoteShellSingle(opts.target.replace(/\/+$/, ''))
  const S = quoteShellSingle(opts.sourceFolder)
  const lines = [
    'set -e',
    'umask 077',
    'B=' + B,
    'S=' + S,
    'TMP=' + quoteShellSingle(opts.tmpArchive),
    UNSAFE_BACKEND_GUARD,
    'N=""',
    'PREV_SRC_BK=""',
    'finish() {',
    '  ec=$?',
    '  if [ "$ec" -ne 0 ] && [ -n "$PREV_SRC_BK" ] && [ -d "$PREV_SRC_BK/$S" ]; then',
    '    rm -rf "$B/$S"',
    '    mv "$PREV_SRC_BK/$S" "$B/$S" 2>/dev/null || true',
    '  fi',
    '  [ -n "$N" ] && rm -rf "$N"',
    '  [ -n "$PREV_SRC_BK" ] && rm -rf "$PREV_SRC_BK"',
    '  [ -n "$TMP" ] && rm -f "$TMP"',
    '  exit "$ec"',
    '}',
    'trap finish EXIT',
    'N=$(mktemp -d)',
    'tar -xzf "$TMP" -C "$N"',
    `[ -d "$N/$S" ] || { echo "archive is missing $S"; exit 1; }`,
    'if [ -d "$B/$S" ]; then',
    '  PREV_SRC_BK=$(mktemp -d)',
    '  mv "$B/$S" "$PREV_SRC_BK/$S"',
    'fi',
    'mv "$N/$S" "$B/$S"',
    'rm -rf "$B/$S.old"',
    'if [ -n "$PREV_SRC_BK" ] && [ -d "$PREV_SRC_BK/$S" ]; then',
    '  mv "$PREV_SRC_BK/$S" "$B/$S.old"',
    '  rm -rf "$PREV_SRC_BK"',
    '  PREV_SRC_BK=""',
    'fi'
  ]

  for (const file of opts.rootFiles) {
    const qFile = quoteShellSingle(file)
    lines.push(`[ -f "$N/${file}" ] || { echo "archive is missing ${file}"; exit 1; }`)
    lines.push(`if [ -f "$B/${file}" ]; then mv "$B/${file}" "$B/${file}.old"; fi`)
    lines.push(`mv "$N/${file}" "$B/${file}"`)
  }

  lines.push(
    'rm -rf "$N"',
    'N=""',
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

/** Restores backend tree from `*.old` backups created by buildBackendInstallScript. */
export function buildBackendRestoreFromOldScript(opts: BackendRestoreScriptOpts): string {
  const B = quoteShellSingle(opts.target.replace(/\/+$/, ''))
  const S = quoteShellSingle(opts.sourceFolder)
  const lines = [
    'set -e',
    'umask 077',
    'B=' + B,
    'S=' + S,
    'if [ -d "$B/$S.old" ]; then',
    '  rm -rf "$B/$S"',
    '  mv "$B/$S.old" "$B/$S"',
    'fi'
  ]
  for (const file of opts.rootFiles) {
    lines.push(`if [ -f "$B/${file}.old" ]; then`)
    lines.push(`  mv "$B/${file}.old" "$B/${file}"`)
    lines.push('fi')
  }
  return lines.join('\n')
}

export function buildCurlHttpStatusScript(url: string): string {
  return `curl -fsS -o /dev/null -w '%{http_code}' --max-time 5 ${quoteShellSingle(url)}`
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