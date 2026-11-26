# Generated remote install scripts

Redacted placeholders only.

## buildBackendInstallScript — installDeps auto (deps changed)

```bash
set -e
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
trap '' PIPE
B='/var/www/app/api'
S='src'
TMP='/tmp/deployhub_REDACTED.tgz'
if [ -z "$B" ] || [ "$B" = "/" ]; then
  echo "refusing unsafe target path" >&2 || true
  exit 1
fi
ROOT_FILES=('package.json' 'package-lock.json' 'server.js')
N=""
PREV_OLD_BK=""
MARKER_LINES=()
ROLLBACK_FAILED=0
DEPS_STAGING="$B/.deployhub-deps-staging"

SWAP_NM=0
PLAN_STARTED=0
MARKER_TMP=""
HAD_SRC=0
HAD_NM=0
HAD_ROOT=()
CREATED_SRC_OLD=0
CREATED_NM_OLD=0
CREATED_ROOT_OLD=()

rollback_dir_item() {
  local item="$1"
  local had="$2"
  local created="$3"
  if [ "$created" -eq 1 ] && [ -e "$B/$item.old" ]; then
    if [ -e "$B/$item" ]; then
      rm -rf "$B/$item" 2>/dev/null || true
    fi
    if ! mv "$B/$item.old" "$B/$item" 2>/dev/null; then
      ROLLBACK_FAILED=1
    fi
  elif [ "$had" -eq 0 ]; then
    if [ -e "$B/$item" ]; then
      rm -rf "$B/$item" 2>/dev/null || true
    fi
  fi
  return 0
}

rollback_file_item() {
  local item="$1"
  local had="$2"
  local created="$3"
  if [ "$created" -eq 1 ] && [ -f "$B/$item.old" ]; then
    if [ -f "$B/$item" ]; then
      rm -f "$B/$item" 2>/dev/null || true
    fi
    if ! mv "$B/$item.old" "$B/$item" 2>/dev/null; then
      ROLLBACK_FAILED=1
    fi
  elif [ "$had" -eq 0 ]; then
    if [ -f "$B/$item" ]; then
      rm -f "$B/$item" 2>/dev/null || true
    fi
  fi
  return 0
}

rollback_state() {
  local i f had restored_all=1
  if [ "$PLAN_STARTED" -eq 0 ]; then
    return 0
  fi
  if [ "$SWAP_NM" -eq 1 ]; then
    rollback_dir_item "node_modules" "$HAD_NM" "$CREATED_NM_OLD"
  fi
  i=$((${#ROOT_FILES[@]} - 1))
  while [ "$i" -ge 0 ]; do
    f="${ROOT_FILES[$i]}"
    had="${HAD_ROOT[$i]}"
    created="${CREATED_ROOT_OLD[$i]:-0}"
    rollback_file_item "$f" "$had" "$created"
    i=$((i - 1))
  done
  rollback_dir_item "$S" "$HAD_SRC" "$CREATED_SRC_OLD"
  if [ -n "$PREV_OLD_BK" ]; then
    if [ -e "$PREV_OLD_BK/$S.old" ]; then
      if ! mv "$PREV_OLD_BK/$S.old" "$B/$S.old" 2>/dev/null; then
        restored_all=0
        ROLLBACK_FAILED=1
      fi
    fi
    for f in "${ROOT_FILES[@]}"; do
      if [ -f "$PREV_OLD_BK/$f.old" ]; then
        if ! mv "$PREV_OLD_BK/$f.old" "$B/$f.old" 2>/dev/null; then
          restored_all=0
          ROLLBACK_FAILED=1
        fi
      fi
    done
    if [ -d "$PREV_OLD_BK/node_modules.old" ]; then
      if ! mv "$PREV_OLD_BK/node_modules.old" "$B/node_modules.old" 2>/dev/null; then
        restored_all=0
        ROLLBACK_FAILED=1
      fi
    fi
    if [ -f "$PREV_OLD_BK/.deployhub-last-swap" ]; then
      if ! mv "$PREV_OLD_BK/.deployhub-last-swap" "$B/.deployhub-last-swap" 2>/dev/null; then
        restored_all=0
        ROLLBACK_FAILED=1
      fi
    fi
    if [ "$restored_all" -eq 1 ]; then
      rm -rf "$PREV_OLD_BK" 2>/dev/null || true
      PREV_OLD_BK=""
    else
      echo "ROLLBACK INCOMPLETE: backups preserved at $PREV_OLD_BK" >&2 || true
    fi
  fi
  return 0
}

cleanup_backend_workdirs() {
  local d
  if [ -n "$N" ]; then
    rm -rf "$N" 2>/dev/null || true
    N=""
  fi
  if [ -n "$MARKER_TMP" ]; then
    rm -f "$MARKER_TMP" 2>/dev/null || true
    MARKER_TMP=""
  fi
  rm -rf "$DEPS_STAGING" 2>/dev/null || true
  for d in "$B"/.deployhub-*; do
    if [ ! -e "$d" ]; then
      continue
    fi
    bn="${d##*/}"
    if [ "$bn" = ".deployhub-last-swap" ] || [ "$bn" = ".deployhub-deps-staging" ]; then
      continue
    fi
    case "$d" in
      *".deployhub-prev-"*)
        if [ "$ROLLBACK_FAILED" -eq 0 ]; then
          rm -rf "$d" 2>/dev/null || true
        fi
        ;;
      *)
        rm -rf "$d" 2>/dev/null || true
        ;;
    esac
  done
  for d in "$B"/.deployhub-marker.*; do
    if [ -e "$d" ]; then
      rm -f "$d" 2>/dev/null || true
    fi
  done
  if [ -n "$TMP" ]; then
    rm -f "$TMP" 2>/dev/null || true
    TMP=""
  fi
  if [ "$ROLLBACK_FAILED" -eq 0 ]; then
    if [ -n "$PREV_OLD_BK" ]; then
      rm -rf "$PREV_OLD_BK" 2>/dev/null || true
      PREV_OLD_BK=""
    fi
  elif [ -n "$PREV_OLD_BK" ]; then
    echo "ROLLBACK INCOMPLETE: backups preserved at $PREV_OLD_BK" >&2 || true
  fi
  return 0
}

on_exit() {
  local ec=$?
  if [ "$ec" -ne 0 ]; then
    if [ "$PLAN_STARTED" -eq 1 ]; then
      echo "backend install failed; rolling back partial swap" >&2 || true
      rollback_state
    fi
  fi
  cleanup_backend_workdirs
  exit "$ec"
}
trap on_exit EXIT

mkdir -p "$B"
N=$(mktemp -d "$B/.deployhub-XXXXXX")
( umask 022; tar -xzpf "$TMP" -C "$N" )
[ -d "$N/$S" ] || { echo "archive is missing $S" >&2 || true; exit 1; }
for f in "${ROOT_FILES[@]}"; do
  [ -f "$N/$f" ] || { echo "archive is missing $f" >&2 || true; exit 1; }
done
rm -rf "$DEPS_STAGING"
( umask 077; mkdir -p "$DEPS_STAGING" )
cp "$N/package.json" "$DEPS_STAGING/"
if [ -f "$N/package-lock.json" ]; then cp "$N/package-lock.json" "$DEPS_STAGING/"; fi
if [ -f "$B/.npmrc" ]; then cp "$B/.npmrc" "$DEPS_STAGING/"; chmod 600 "$DEPS_STAGING/.npmrc"; fi
if [ -d "$B/node_modules" ]; then
  NM_KB=$(du -sk "$B/node_modules" | cut -f1)
  NEED_MB=$((NM_KB / 1024 + 200))
  AVAIL_KB=$(df -Pk "$B" | awk 'NR==2 {print $4}')
  if [ -n "$AVAIL_KB" ] && [ "$AVAIL_KB" -lt $((NEED_MB * 1024)) ]; then
    echo "insufficient disk space for dependency install (need ~${NEED_MB}MB free); live version untouched" >&2 || true
    rm -rf "$DEPS_STAGING"
    exit 1
  fi
fi
echo "Installing backend dependencies (this can take a few minutes)..." >&2 || true
(
  cd "$DEPS_STAGING"
  if command -v timeout >/dev/null 2>&1; then
    timeout 900 bash -lc "npm ci --omit=dev --no-audit --no-fund"
  else
    bash -lc "npm ci --omit=dev --no-audit --no-fund"
  fi
) || {
  echo "dependency install failed; live version untouched" >&2 || true
  rm -rf "$DEPS_STAGING"
  exit 1
}
if [ ! -d "$DEPS_STAGING/node_modules" ]; then
  echo "dependency install failed; live version untouched" >&2 || true
  rm -rf "$DEPS_STAGING"
  exit 1
fi
HAD_SRC=0
if [ -d "$B/$S" ]; then
  HAD_SRC=1
fi
HAD_NM=0
if [ -d "$B/node_modules" ]; then
  HAD_NM=1
fi
HAD_ROOT=()
for f in "${ROOT_FILES[@]}"; do
  had=0
  if [ -f "$B/$f" ]; then
    had=1
  fi
  HAD_ROOT+=($had)
done
PREV_OLD_BK=$(mktemp -d "$B/.deployhub-prev-XXXXXX")
PLAN_STARTED=1
if [ -e "$B/$S.old" ]; then mv "$B/$S.old" "$PREV_OLD_BK/$S.old" || exit 1; fi
for f in "${ROOT_FILES[@]}"; do
  if [ -f "$B/$f.old" ]; then mv "$B/$f.old" "$PREV_OLD_BK/$f.old" || exit 1; fi
done
if [ -d "$B/node_modules.old" ]; then mv "$B/node_modules.old" "$PREV_OLD_BK/node_modules.old" || exit 1; fi
if [ -f "$B/.deployhub-last-swap" ]; then mv "$B/.deployhub-last-swap" "$PREV_OLD_BK/.deployhub-last-swap" || exit 1; fi

CREATED_SRC_OLD=0
if [ -d "$B/$S" ]; then
  mv "$B/$S" "$B/$S.old" || exit 1
  CREATED_SRC_OLD=1
fi
mv "$N/$S" "$B/$S" || exit 1
MARKER_LINES+=("$S")

for f in "${ROOT_FILES[@]}"; do
  created=0
  if [ -f "$B/$f" ]; then
    mv "$B/$f" "$B/$f.old" || exit 1
    created=1
  fi
  CREATED_ROOT_OLD+=($created)
  mv "$N/$f" "$B/$f" || exit 1
  MARKER_LINES+=("$f")
done

SWAP_NM=1
CREATED_NM_OLD=0
if [ -d "$B/node_modules" ]; then
  mv "$B/node_modules" "$B/node_modules.old" || exit 1
  CREATED_NM_OLD=1
fi
mv "$DEPS_STAGING/node_modules" "$B/node_modules" || exit 1
MARKER_LINES+=("node_modules")
rm -rf "$DEPS_STAGING"

MARKER_TMP=$(mktemp "$B/.deployhub-marker.XXXXXX")
printf '%s\n' "${MARKER_LINES[@]}" > "$MARKER_TMP"
mv -f "$MARKER_TMP" "$B/.deployhub-last-swap" || exit 1
MARKER_TMP=""
cleanup_backend_workdirs
trap - EXIT
exit 0
```

## buildBackendInstallScript — code-only (deps unchanged)

```bash
set -e
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
trap '' PIPE
B='/var/www/app/api'
S='src'
TMP='/tmp/deployhub_REDACTED.tgz'
if [ -z "$B" ] || [ "$B" = "/" ]; then
  echo "refusing unsafe target path" >&2 || true
  exit 1
fi
ROOT_FILES=('package.json' 'package-lock.json' 'server.js')
N=""
PREV_OLD_BK=""
MARKER_LINES=()
ROLLBACK_FAILED=0
DEPS_STAGING="$B/.deployhub-deps-staging"

SWAP_NM=0
PLAN_STARTED=0
MARKER_TMP=""
HAD_SRC=0
HAD_NM=0
HAD_ROOT=()
CREATED_SRC_OLD=0
CREATED_NM_OLD=0
CREATED_ROOT_OLD=()

rollback_dir_item() {
  local item="$1"
  local had="$2"
  local created="$3"
  if [ "$created" -eq 1 ] && [ -e "$B/$item.old" ]; then
    if [ -e "$B/$item" ]; then
      rm -rf "$B/$item" 2>/dev/null || true
    fi
    if ! mv "$B/$item.old" "$B/$item" 2>/dev/null; then
      ROLLBACK_FAILED=1
    fi
  elif [ "$had" -eq 0 ]; then
    if [ -e "$B/$item" ]; then
      rm -rf "$B/$item" 2>/dev/null || true
    fi
  fi
  return 0
}

rollback_file_item() {
  local item="$1"
  local had="$2"
  local created="$3"
  if [ "$created" -eq 1 ] && [ -f "$B/$item.old" ]; then
    if [ -f "$B/$item" ]; then
      rm -f "$B/$item" 2>/dev/null || true
    fi
    if ! mv "$B/$item.old" "$B/$item" 2>/dev/null; then
      ROLLBACK_FAILED=1
    fi
  elif [ "$had" -eq 0 ]; then
    if [ -f "$B/$item" ]; then
      rm -f "$B/$item" 2>/dev/null || true
    fi
  fi
  return 0
}

rollback_state() {
  local i f had restored_all=1
  if [ "$PLAN_STARTED" -eq 0 ]; then
    return 0
  fi
  if [ "$SWAP_NM" -eq 1 ]; then
    rollback_dir_item "node_modules" "$HAD_NM" "$CREATED_NM_OLD"
  fi
  i=$((${#ROOT_FILES[@]} - 1))
  while [ "$i" -ge 0 ]; do
    f="${ROOT_FILES[$i]}"
    had="${HAD_ROOT[$i]}"
    created="${CREATED_ROOT_OLD[$i]:-0}"
    rollback_file_item "$f" "$had" "$created"
    i=$((i - 1))
  done
  rollback_dir_item "$S" "$HAD_SRC" "$CREATED_SRC_OLD"
  if [ -n "$PREV_OLD_BK" ]; then
    if [ -e "$PREV_OLD_BK/$S.old" ]; then
      if ! mv "$PREV_OLD_BK/$S.old" "$B/$S.old" 2>/dev/null; then
        restored_all=0
        ROLLBACK_FAILED=1
      fi
    fi
    for f in "${ROOT_FILES[@]}"; do
      if [ -f "$PREV_OLD_BK/$f.old" ]; then
        if ! mv "$PREV_OLD_BK/$f.old" "$B/$f.old" 2>/dev/null; then
          restored_all=0
          ROLLBACK_FAILED=1
        fi
      fi
    done
    if [ -d "$PREV_OLD_BK/node_modules.old" ]; then
      if ! mv "$PREV_OLD_BK/node_modules.old" "$B/node_modules.old" 2>/dev/null; then
        restored_all=0
        ROLLBACK_FAILED=1
      fi
    fi
    if [ -f "$PREV_OLD_BK/.deployhub-last-swap" ]; then
      if ! mv "$PREV_OLD_BK/.deployhub-last-swap" "$B/.deployhub-last-swap" 2>/dev/null; then
        restored_all=0
        ROLLBACK_FAILED=1
      fi
    fi
    if [ "$restored_all" -eq 1 ]; then
      rm -rf "$PREV_OLD_BK" 2>/dev/null || true
      PREV_OLD_BK=""
    else
      echo "ROLLBACK INCOMPLETE: backups preserved at $PREV_OLD_BK" >&2 || true
    fi
  fi
  return 0
}

cleanup_backend_workdirs() {
  local d
  if [ -n "$N" ]; then
    rm -rf "$N" 2>/dev/null || true
    N=""
  fi
  if [ -n "$MARKER_TMP" ]; then
    rm -f "$MARKER_TMP" 2>/dev/null || true
    MARKER_TMP=""
  fi
  rm -rf "$DEPS_STAGING" 2>/dev/null || true
  for d in "$B"/.deployhub-*; do
    if [ ! -e "$d" ]; then
      continue
    fi
    bn="${d##*/}"
    if [ "$bn" = ".deployhub-last-swap" ] || [ "$bn" = ".deployhub-deps-staging" ]; then
      continue
    fi
    case "$d" in
      *".deployhub-prev-"*)
        if [ "$ROLLBACK_FAILED" -eq 0 ]; then
          rm -rf "$d" 2>/dev/null || true
        fi
        ;;
      *)
        rm -rf "$d" 2>/dev/null || true
        ;;
    esac
  done
  for d in "$B"/.deployhub-marker.*; do
    if [ -e "$d" ]; then
      rm -f "$d" 2>/dev/null || true
    fi
  done
  if [ -n "$TMP" ]; then
    rm -f "$TMP" 2>/dev/null || true
    TMP=""
  fi
  if [ "$ROLLBACK_FAILED" -eq 0 ]; then
    if [ -n "$PREV_OLD_BK" ]; then
      rm -rf "$PREV_OLD_BK" 2>/dev/null || true
      PREV_OLD_BK=""
    fi
  elif [ -n "$PREV_OLD_BK" ]; then
    echo "ROLLBACK INCOMPLETE: backups preserved at $PREV_OLD_BK" >&2 || true
  fi
  return 0
}

on_exit() {
  local ec=$?
  if [ "$ec" -ne 0 ]; then
    if [ "$PLAN_STARTED" -eq 1 ]; then
      echo "backend install failed; rolling back partial swap" >&2 || true
      rollback_state
    fi
  fi
  cleanup_backend_workdirs
  exit "$ec"
}
trap on_exit EXIT

mkdir -p "$B"
N=$(mktemp -d "$B/.deployhub-XXXXXX")
( umask 022; tar -xzpf "$TMP" -C "$N" )
[ -d "$N/$S" ] || { echo "archive is missing $S" >&2 || true; exit 1; }
for f in "${ROOT_FILES[@]}"; do
  [ -f "$N/$f" ] || { echo "archive is missing $f" >&2 || true; exit 1; }
done
HAD_SRC=0
if [ -d "$B/$S" ]; then
  HAD_SRC=1
fi
HAD_NM=0
if [ -d "$B/node_modules" ]; then
  HAD_NM=1
fi
HAD_ROOT=()
for f in "${ROOT_FILES[@]}"; do
  had=0
  if [ -f "$B/$f" ]; then
    had=1
  fi
  HAD_ROOT+=($had)
done
PREV_OLD_BK=$(mktemp -d "$B/.deployhub-prev-XXXXXX")
PLAN_STARTED=1
if [ -e "$B/$S.old" ]; then mv "$B/$S.old" "$PREV_OLD_BK/$S.old" || exit 1; fi
for f in "${ROOT_FILES[@]}"; do
  if [ -f "$B/$f.old" ]; then mv "$B/$f.old" "$PREV_OLD_BK/$f.old" || exit 1; fi
done
if [ -d "$B/node_modules.old" ]; then mv "$B/node_modules.old" "$PREV_OLD_BK/node_modules.old" || exit 1; fi
if [ -f "$B/.deployhub-last-swap" ]; then mv "$B/.deployhub-last-swap" "$PREV_OLD_BK/.deployhub-last-swap" || exit 1; fi

CREATED_SRC_OLD=0
if [ -d "$B/$S" ]; then
  mv "$B/$S" "$B/$S.old" || exit 1
  CREATED_SRC_OLD=1
fi
mv "$N/$S" "$B/$S" || exit 1
MARKER_LINES+=("$S")

for f in "${ROOT_FILES[@]}"; do
  created=0
  if [ -f "$B/$f" ]; then
    mv "$B/$f" "$B/$f.old" || exit 1
    created=1
  fi
  CREATED_ROOT_OLD+=($created)
  mv "$N/$f" "$B/$f" || exit 1
  MARKER_LINES+=("$f")
done

MARKER_TMP=$(mktemp "$B/.deployhub-marker.XXXXXX")
printf '%s\n' "${MARKER_LINES[@]}" > "$MARKER_TMP"
mv -f "$MARKER_TMP" "$B/.deployhub-last-swap" || exit 1
MARKER_TMP=""
cleanup_backend_workdirs
trap - EXIT
exit 0
```

## buildFrontendInstallScript

```bash
set -e
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
trap '' PIPE
T='/var/www/app/frontend'
F='dist'
TMP='/tmp/deployhub_REDACTED.tgz'
if [ -z "$T" ] || [ "$T" = "/" ]; then
  echo "refusing unsafe target path" >&2 || true
  exit 1
fi
N=""
PREV_BK=""
ROLLBACK_FAILED=0
COMMITTED=0

fe_cleanup_temps() {
  if [ -n "$N" ]; then
    rm -rf "$N" 2>/dev/null || true
    N=""
  fi
  if [ -n "$PREV_BK" ] && [ "$ROLLBACK_FAILED" -eq 0 ]; then
    rm -rf "$PREV_BK" 2>/dev/null || true
    PREV_BK=""
  fi
  if [ -n "$TMP" ]; then
    rm -f "$TMP" 2>/dev/null || true
    TMP=""
  fi
  return 0
}

fe_rollback() {
  local failed=0
  if [ -e "$T/$F.new" ]; then
    rm -rf "$T/$F.new" 2>/dev/null || failed=1
  fi
  if [ -n "$PREV_BK" ] && [ -e "$PREV_BK/$F" ]; then
    if [ -e "$T/$F" ]; then
      rm -rf "$T/$F" 2>/dev/null || true
    fi
    if ! mv "$PREV_BK/$F" "$T/$F" 2>/dev/null; then
      failed=1
    fi
  fi
  if [ -n "$PREV_BK" ] && [ -e "$PREV_BK/$F.old" ]; then
    if [ -e "$T/$F.old" ]; then
      rm -rf "$T/$F.old" 2>/dev/null || true
    fi
    if ! mv "$PREV_BK/$F.old" "$T/$F.old" 2>/dev/null; then
      failed=1
    fi
  fi
  if [ "$failed" -ne 0 ]; then
    ROLLBACK_FAILED=1
    echo "CRITICAL: could not restore previous version; backup at $PREV_BK" >&2 || true
    return 1
  fi
  return 0
}

finish() {
  local ec=$?
  if [ "$ec" -ne 0 ]; then
    if [ "$COMMITTED" -eq 0 ]; then
      if fe_rollback; then
        :
      else
        ec=4
      fi
    fi
  fi
  fe_cleanup_temps
  exit "$ec"
}
trap finish EXIT

# Two renames ($F -> backup, $F.new -> $F) are brief; live $F may be absent for a moment.
mkdir -p "$T"
N=$(mktemp -d "$T/.deployhub-XXXXXX")
PREV_BK=$(mktemp -d "$T/.deployhub-prev-XXXXXX")
if [ -e "$T/$F.old" ]; then
  mv "$T/$F.old" "$PREV_BK/$F.old" || exit 1
fi
( umask 022; tar -xzpf "$TMP" -C "$N" )
[ -d "$N/$F" ] || { echo "archive is missing $F" >&2 || true; exit 1; }
mv "$N/$F" "$T/$F.new" || exit 1
if [ -d "$T/$F" ]; then
  mv "$T/$F" "$PREV_BK/$F" || exit 1
fi
mv "$T/$F.new" "$T/$F" || exit 1
COMMITTED=1
if [ -d "$PREV_BK/$F" ]; then
  if [ -e "$T/$F.old" ]; then
    rm -rf "$T/$F.old" 2>/dev/null || echo "warning: could not remove stale $F.old" >&2 || true
  fi
  if ! mv "$PREV_BK/$F" "$T/$F.old" 2>/dev/null; then
    echo "warning: could not save previous $F as $F.old" >&2 || true
  fi
fi
if [ -e "$PREV_BK/$F.old" ]; then
  rm -rf "$PREV_BK/$F.old" 2>/dev/null || true
fi
fe_cleanup_temps
trap - EXIT
exit 0
```

## buildBackendRestoreScript

```bash
set -e
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
trap '' PIPE
B='/var/www/app/api'
S='src'
ROOT_FILES=('package.json' 'package-lock.json' 'server.js')
RESTORED_COUNT=0

marker_line_allowed() {
  local line="$1"
  if [ "$line" = "$S" ] || [ "$line" = "node_modules" ]; then
    return 0
  fi
  local f
  for f in "${ROOT_FILES[@]}"; do
    if [ "$line" = "$f" ]; then
      return 0
    fi
  done
  return 1
}

restore_item() {
  local item="$1"
  local failed=""
  if [ "$item" = "$S" ] || [ "$item" = "node_modules" ]; then
    if [ -e "$B/$item.old" ]; then
      failed="live.failed.$$"
      if [ -e "$B/$item" ]; then
        if ! mv "$B/$item" "$B/$failed" 2>/dev/null; then
          echo "CRITICAL: could not stage live $item for restore" >&2 || true
          return 1
        fi
      fi
      if ! mv "$B/$item.old" "$B/$item" 2>/dev/null; then
        if [ -n "$failed" ] && [ -e "$B/$failed" ]; then
          mv "$B/$failed" "$B/$item" 2>/dev/null || true
        fi
        echo "CRITICAL: could not restore $item from .old" >&2 || true
        return 1
      fi
      if [ -n "$failed" ] && [ -e "$B/$failed" ]; then
        rm -rf "$B/$failed" 2>/dev/null || true
      fi
      RESTORED_COUNT=$((RESTORED_COUNT + 1))
      echo "RESTORED:$item" >&2 || true
    else
      echo "SKIPPED:$item (no .old)" >&2 || true
    fi
  else
    if [ -f "$B/$item.old" ]; then
      failed="live.failed.$$"
      if [ -f "$B/$item" ]; then
        if ! mv "$B/$item" "$B/$failed" 2>/dev/null; then
          echo "CRITICAL: could not stage live $item for restore" >&2 || true
          return 1
        fi
      fi
      if ! mv "$B/$item.old" "$B/$item" 2>/dev/null; then
        if [ -n "$failed" ] && [ -f "$B/$failed" ]; then
          mv "$B/$failed" "$B/$item" 2>/dev/null || true
        fi
        echo "CRITICAL: could not restore $item from .old" >&2 || true
        return 1
      fi
      if [ -n "$failed" ] && [ -f "$B/$failed" ]; then
        rm -f "$B/$failed" 2>/dev/null || true
      fi
      RESTORED_COUNT=$((RESTORED_COUNT + 1))
      echo "RESTORED:$item" >&2 || true
    else
      echo "SKIPPED:$item (no .old)" >&2 || true
    fi
  fi
  return 0
}

if [ -f "$B/.deployhub-last-swap" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    [ -z "$line" ] && continue
    if marker_line_allowed "$line"; then
      restore_item "$line"
    else
      echo "SKIPPED:unsafe marker line: $line" >&2 || true
    fi
  done < "$B/.deployhub-last-swap"
  if [ "$RESTORED_COUNT" -eq 0 ]; then
    echo "no previous version to restore" >&2 || true
    exit 3
  fi
  exit 0
fi
echo "NOTE: no .deployhub-last-swap; restoring code items only (node_modules not restored)" >&2 || true
restore_item "$S"
for f in "${ROOT_FILES[@]}"; do
  restore_item "$f"
done
if [ "$RESTORED_COUNT" -eq 0 ]; then
  echo "no previous version to restore" >&2 || true
  exit 3
fi
exit 0
```

## buildInstallDepsScript

```bash
set -e
cd '/var/www/app/api'
if command -v timeout >/dev/null 2>&1; then
  timeout 900 bash -lc "npm ci --omit=dev --no-audit --no-fund"
else
  bash -lc "npm ci --omit=dev --no-audit --no-fund"
fi
```

## buildRestartScript

```bash
set -e
cd '/var/www/app/api'
pm2 restart 'app-api'
```
