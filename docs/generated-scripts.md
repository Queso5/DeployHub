# Generated remote install scripts

Redacted placeholders only. Produced from `build*Script` in `shared/deployRemoteScripts.ts`.

## buildBackendInstallScript — installDeps auto (deps changed)

```bash
set -e
umask 077
B='/var/www/app/api'
S='src'
TMP='/tmp/deployhub_REDACTED.tgz'
if [ -z "$B" ] || [ "$B" = "/" ]; then
  echo "refusing unsafe target path" >&2
  exit 1
fi
ROOT_FILES=('package.json' 'package-lock.json' 'server.js')
N=""
PREV_OLD_BK=""
SWAPPED=()
MARKER_LINES=()
DEPS_STAGING="$B/.deployhub-deps-staging"

rollback_partial() {
  local i item
  i=$((${#SWAPPED[@]} - 1))
  while [ "$i" -ge 0 ]; do
    item="${SWAPPED[$i]}"
    if [ "$item" = "$S" ] || [ "$item" = "node_modules" ]; then
      rm -rf "$B/$item"
      [ -e "$B/$item.old" ] && mv "$B/$item.old" "$B/$item"
    else
      rm -f "$B/$item"
      [ -f "$B/$item.old" ] && mv "$B/$item.old" "$B/$item"
    fi
    i=$((i - 1))
  done
  if [ -n "$PREV_OLD_BK" ]; then
    [ -e "$PREV_OLD_BK/$S.old" ] && mv "$PREV_OLD_BK/$S.old" "$B/$S.old"
    for f in "${ROOT_FILES[@]}"; do
      [ -f "$PREV_OLD_BK/$f.old" ] && mv "$PREV_OLD_BK/$f.old" "$B/$f.old"
    done
    [ -d "$PREV_OLD_BK/node_modules.old" ] && mv "$PREV_OLD_BK/node_modules.old" "$B/node_modules.old"
    [ -f "$PREV_OLD_BK/.deployhub-last-swap" ] && mv "$PREV_OLD_BK/.deployhub-last-swap" "$B/.deployhub-last-swap"
  fi
}

on_exit() {
  local ec=$?
  if [ "$ec" -eq 0 ]; then
    return 0
  fi
  if [ "${#SWAPPED[@]}" -gt 0 ]; then
    echo "backend install failed; rolling back partial swap" >&2
    rollback_partial
  fi
  [ -n "$N" ] && rm -rf "$N"
  [ -n "$PREV_OLD_BK" ] && rm -rf "$PREV_OLD_BK"
  rm -rf "$DEPS_STAGING"
  [ -n "$TMP" ] && rm -f "$TMP"
  exit "$ec"
}
trap on_exit EXIT

N=$(mktemp -d)
tar -xzf "$TMP" -C "$N"
[ -d "$N/$S" ] || { echo "archive is missing $S" >&2; exit 1; }
for f in "${ROOT_FILES[@]}"; do
  [ -f "$N/$f" ] || { echo "archive is missing $f" >&2; exit 1; }
done

mkdir -p "$B"
rm -rf "$DEPS_STAGING"
mkdir -p "$DEPS_STAGING"
cp "$N/package.json" "$DEPS_STAGING/"
if [ -f "$N/package-lock.json" ]; then cp "$N/package-lock.json" "$DEPS_STAGING/"; fi
if [ -f "$B/.npmrc" ]; then cp "$B/.npmrc" "$DEPS_STAGING/"; fi
if [ -d "$B/node_modules" ]; then
  NM_KB=$(du -sk "$B/node_modules" | cut -f1)
  NEED_MB=$((NM_KB / 1024 + 200))
  AVAIL_KB=$(df -Pk "$B" | awk 'NR==2 {print $4}')
  if [ -n "$AVAIL_KB" ] && [ "$AVAIL_KB" -lt $((NEED_MB * 1024)) ]; then
    echo "insufficient disk space for dependency install (need ~${NEED_MB}MB free); live version untouched" >&2
    rm -rf "$DEPS_STAGING"
    exit 1
  fi
fi
echo "Installing backend dependencies (this can take a few minutes)..." >&2
(
  cd "$DEPS_STAGING"
  if command -v timeout >/dev/null 2>&1; then
    timeout 900 bash -lc 'npm ci --omit=dev --no-audit --no-fund'
  else
    bash -lc 'npm ci --omit=dev --no-audit --no-fund'
  fi
) || {
  echo "dependency install failed; live version untouched" >&2
  rm -rf "$DEPS_STAGING"
  exit 1
}
if [ ! -d "$DEPS_STAGING/node_modules" ]; then
  echo "dependency install failed; live version untouched" >&2
  rm -rf "$DEPS_STAGING"
  exit 1
fi
PREV_OLD_BK=$(mktemp -d)
[ -e "$B/$S.old" ] && mv "$B/$S.old" "$PREV_OLD_BK/$S.old"
for f in "${ROOT_FILES[@]}"; do
  [ -f "$B/$f.old" ] && mv "$B/$f.old" "$PREV_OLD_BK/$f.old"
done
[ -d "$B/node_modules.old" ] && mv "$B/node_modules.old" "$PREV_OLD_BK/node_modules.old"
[ -f "$B/.deployhub-last-swap" ] && mv "$B/.deployhub-last-swap" "$PREV_OLD_BK/.deployhub-last-swap"

if [ -d "$B/$S" ]; then mv "$B/$S" "$B/$S.old"; fi
mv "$N/$S" "$B/$S"
SWAPPED+=("$S")
MARKER_LINES+=("$S")

for f in "${ROOT_FILES[@]}"; do
  if [ -f "$B/$f" ]; then mv "$B/$f" "$B/$f.old"; fi
  mv "$N/$f" "$B/$f"
  SWAPPED+=("$f")
  MARKER_LINES+=("$f")
done

if [ -d "$B/node_modules" ]; then mv "$B/node_modules" "$B/node_modules.old"; fi
mv "$DEPS_STAGING/node_modules" "$B/node_modules"
SWAPPED+=("node_modules")
MARKER_LINES+=("node_modules")
rm -rf "$DEPS_STAGING"

MARKER_TMP=$(mktemp)
printf '%s\n' "${MARKER_LINES[@]}" > "$MARKER_TMP"
mv -f "$MARKER_TMP" "$B/.deployhub-last-swap"

rm -rf "$N"
N=""
rm -rf "$PREV_OLD_BK"
PREV_OLD_BK=""
rm -f "$TMP"
TMP=""
trap - EXIT
exit 0
```

## buildBackendInstallScript — deps unchanged

```bash
set -e
umask 077
B='/var/www/app/api'
S='src'
TMP='/tmp/deployhub_REDACTED.tgz'
if [ -z "$B" ] || [ "$B" = "/" ]; then
  echo "refusing unsafe target path" >&2
  exit 1
fi
ROOT_FILES=('package.json' 'package-lock.json' 'server.js')
N=""
PREV_OLD_BK=""
SWAPPED=()
MARKER_LINES=()
DEPS_STAGING="$B/.deployhub-deps-staging"

rollback_partial() {
  local i item
  i=$((${#SWAPPED[@]} - 1))
  while [ "$i" -ge 0 ]; do
    item="${SWAPPED[$i]}"
    if [ "$item" = "$S" ] || [ "$item" = "node_modules" ]; then
      rm -rf "$B/$item"
      [ -e "$B/$item.old" ] && mv "$B/$item.old" "$B/$item"
    else
      rm -f "$B/$item"
      [ -f "$B/$item.old" ] && mv "$B/$item.old" "$B/$item"
    fi
    i=$((i - 1))
  done
  if [ -n "$PREV_OLD_BK" ]; then
    [ -e "$PREV_OLD_BK/$S.old" ] && mv "$PREV_OLD_BK/$S.old" "$B/$S.old"
    for f in "${ROOT_FILES[@]}"; do
      [ -f "$PREV_OLD_BK/$f.old" ] && mv "$PREV_OLD_BK/$f.old" "$B/$f.old"
    done
    [ -d "$PREV_OLD_BK/node_modules.old" ] && mv "$PREV_OLD_BK/node_modules.old" "$B/node_modules.old"
    [ -f "$PREV_OLD_BK/.deployhub-last-swap" ] && mv "$PREV_OLD_BK/.deployhub-last-swap" "$B/.deployhub-last-swap"
  fi
}

on_exit() {
  local ec=$?
  if [ "$ec" -eq 0 ]; then
    return 0
  fi
  if [ "${#SWAPPED[@]}" -gt 0 ]; then
    echo "backend install failed; rolling back partial swap" >&2
    rollback_partial
  fi
  [ -n "$N" ] && rm -rf "$N"
  [ -n "$PREV_OLD_BK" ] && rm -rf "$PREV_OLD_BK"
  rm -rf "$DEPS_STAGING"
  [ -n "$TMP" ] && rm -f "$TMP"
  exit "$ec"
}
trap on_exit EXIT

N=$(mktemp -d)
tar -xzf "$TMP" -C "$N"
[ -d "$N/$S" ] || { echo "archive is missing $S" >&2; exit 1; }
for f in "${ROOT_FILES[@]}"; do
  [ -f "$N/$f" ] || { echo "archive is missing $f" >&2; exit 1; }
done

mkdir -p "$B"
PREV_OLD_BK=$(mktemp -d)
[ -e "$B/$S.old" ] && mv "$B/$S.old" "$PREV_OLD_BK/$S.old"
for f in "${ROOT_FILES[@]}"; do
  [ -f "$B/$f.old" ] && mv "$B/$f.old" "$PREV_OLD_BK/$f.old"
done
[ -d "$B/node_modules.old" ] && mv "$B/node_modules.old" "$PREV_OLD_BK/node_modules.old"
[ -f "$B/.deployhub-last-swap" ] && mv "$B/.deployhub-last-swap" "$PREV_OLD_BK/.deployhub-last-swap"

if [ -d "$B/$S" ]; then mv "$B/$S" "$B/$S.old"; fi
mv "$N/$S" "$B/$S"
SWAPPED+=("$S")
MARKER_LINES+=("$S")

for f in "${ROOT_FILES[@]}"; do
  if [ -f "$B/$f" ]; then mv "$B/$f" "$B/$f.old"; fi
  mv "$N/$f" "$B/$f"
  SWAPPED+=("$f")
  MARKER_LINES+=("$f")
done

rm -rf "$B/node_modules.old"

MARKER_TMP=$(mktemp)
printf '%s\n' "${MARKER_LINES[@]}" > "$MARKER_TMP"
mv -f "$MARKER_TMP" "$B/.deployhub-last-swap"

rm -rf "$N"
N=""
rm -rf "$PREV_OLD_BK"
PREV_OLD_BK=""
rm -f "$TMP"
TMP=""
trap - EXIT
exit 0
```

## buildBackendRestoreScript

```bash
set -e
umask 077
B='/var/www/app/api'
S='src'
ROOT_FILES=('package.json' 'package-lock.json' 'server.js')
restore_item() {
  local item="$1"
  if [ "$item" = "$S" ] || [ "$item" = "node_modules" ]; then
    if [ -e "$B/$item.old" ]; then
      rm -rf "$B/$item"
      mv "$B/$item.old" "$B/$item"
      echo "RESTORED:$item" >&2
    else
      echo "SKIPPED:$item (no .old)" >&2
    fi
  else
    if [ -f "$B/$item.old" ]; then
      rm -f "$B/$item"
      mv "$B/$item.old" "$B/$item"
      echo "RESTORED:$item" >&2
    else
      echo "SKIPPED:$item (no .old)" >&2
    fi
  fi
}
ANY=0
if [ -f "$B/.deployhub-last-swap" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    [ -z "$line" ] && continue
    restore_item "$line"
  done < "$B/.deployhub-last-swap"
  exit 0
fi
echo "NOTE: no .deployhub-last-swap; restoring code items only (node_modules not restored)" >&2
[ -e "$B/$S.old" ] && ANY=1
for f in "${ROOT_FILES[@]}"; do
  [ -f "$B/$f.old" ] && ANY=1
done
if [ "$ANY" -eq 0 ]; then
  echo "no previous version to restore" >&2
  exit 3
fi
restore_item "$S"
for f in "${ROOT_FILES[@]}"; do
  restore_item "$f"
done
exit 0
```

## buildFrontendInstallScript

```bash
set -e
umask 077
T='/var/www/app/frontend'
F='dist'
TMP='/tmp/deployhub_REDACTED.tgz'
if [ -z "$T" ] || [ "$T" = "/" ]; then
  echo "refusing unsafe target path" >&2
  exit 1
fi
N=""
PREV_BK=""
finish() {
  ec=$?
  if [ "$ec" -ne 0 ] && [ -n "$PREV_BK" ] && [ -d "$PREV_BK/$F" ]; then
    rm -rf "$T/$F"
    mv "$PREV_BK/$F" "$T/$F" 2>/dev/null || true
  fi
  [ -n "$N" ] && rm -rf "$N"
  [ -n "$PREV_BK" ] && rm -rf "$PREV_BK"
  [ -n "$TMP" ] && rm -f "$TMP"
  exit "$ec"
}
trap finish EXIT
N=$(mktemp -d)
tar -xzf "$TMP" -C "$N"
[ -d "$N/$F" ] || { echo "archive is missing $F"; exit 1; }
mkdir -p "$T"
if [ -d "$T/$F" ]; then
  PREV_BK=$(mktemp -d)
  mv "$T/$F" "$PREV_BK/$F"
fi
mv "$N/$F" "$T/$F"
rm -rf "$T/$F.old"
if [ -n "$PREV_BK" ] && [ -d "$PREV_BK/$F" ]; then
  mv "$PREV_BK/$F" "$T/$F.old"
  rm -rf "$PREV_BK"
  PREV_BK=""
fi
rm -rf "$N"
N=""
rm -f "$TMP"
TMP=""
trap - EXIT
exit 0
```
