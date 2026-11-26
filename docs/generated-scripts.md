# Generated remote install scripts

Redacted placeholders only.

## buildInstallScript (backend, installDeps auto)

```bash
set -e
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
trap '' PIPE
B='/var/www/app/api'
TMP='/tmp/deployhub_REDACTED.tgz'
if [ -z "$B" ] || [ "$B" = "/" ]; then
  echo "refusing unsafe target path" >&2 || true
  exit 1
fi
ITEMS=('src' 'package.json' 'package-lock.json' 'server.js' 'node_modules')
ITEM_KIND=('d' 'f' 'f' 'f' 'd')
N=""
ASIDE="$B/.deployhub-prev"
DEPS_STAGING="$B/.deployhub-deps-staging"
PLAN_ITEMS=()
PLAN_HAD=()
PLAN_KIND=()
SWAP_STARTED=0
RESTORE_FAILED=0

cleanup_run_temps() {
  if [ -n "$N" ]; then
    rm -rf "$N" 2>/dev/null || true
    N=""
  fi
  if [ -n "$TMP" ]; then
    rm -f "$TMP" 2>/dev/null || true
    TMP=""
  fi
  if [ -d "$DEPS_STAGING" ]; then
    rm -rf "$DEPS_STAGING" 2>/dev/null || true
  fi
  return 0
}

rollback_one() {
  local item="$1" had="$2" kind="$3"
  local failed=""
  if [ -e "$ASIDE/$item" ] || [ -d "$ASIDE/$item" ]; then
    failed="live.failed.$$"
    if [ "$kind" = "d" ]; then
      if [ -e "$B/$item" ]; then
        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1
      fi
      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then
        RESTORE_FAILED=1
      fi
      if [ -e "$B/$failed" ]; then
        rm -rf "$B/$failed" 2>/dev/null || true
      fi
    else
      if [ -f "$B/$item" ]; then
        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1
      fi
      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then
        RESTORE_FAILED=1
      fi
      if [ -f "$B/$failed" ]; then
        rm -f "$B/$failed" 2>/dev/null || true
      fi
    fi
    echo "RESTORED:$item" >&2 || true
  elif [ "$had" -eq 0 ]; then
    if [ "$kind" = "d" ]; then
      rm -rf "$B/$item" 2>/dev/null || RESTORE_FAILED=1
    else
      rm -f "$B/$item" 2>/dev/null || RESTORE_FAILED=1
    fi
    echo "REMOVED_NEW:$item" >&2 || true
  else
    echo "SKIPPED:$item" >&2 || true
  fi
  return 0
}

run_rollback_plan() {
  local i item had kind
  i=$((${#PLAN_ITEMS[@]} - 1))
  while [ "$i" -ge 0 ]; do
    item="${PLAN_ITEMS[$i]}"
    had="${PLAN_HAD[$i]}"
    kind="${PLAN_KIND[$i]}"
    rollback_one "$item" "$had" "$kind"
    i=$((i - 1))
  done
  if [ "$RESTORE_FAILED" -ne 0 ]; then
    echo "ROLLBACK INCOMPLETE: aside preserved at $ASIDE" >&2 || true
  fi
  return 0
}

on_exit() {
  local ec=$?
  if [ "$ec" -ne 0 ]; then
    if [ "$SWAP_STARTED" -eq 1 ]; then
      echo "install failed; rolling back from aside" >&2 || true
      run_rollback_plan
    fi
  fi
  cleanup_run_temps
  exit "$ec"
}
trap on_exit EXIT

if [ -e "$ASIDE" ]; then
  echo "A previous deploy did not finish. The previous version may be in $ASIDE. Check it, then delete it and retry." >&2 || true
  exit 1
fi

mkdir -p "$B"
N=$(mktemp -d "$B/.deployhub-stage.XXXXXX")
( umask 022; tar -xzpf "$TMP" -C "$N" )
[ -d "$N/src" ] || { echo "archive is missing src" >&2 || true; exit 1; }
[ -f "$N/package.json" ] || { echo "archive is missing package.json" >&2 || true; exit 1; }
[ -f "$N/package-lock.json" ] || { echo "archive is missing package-lock.json" >&2 || true; exit 1; }
[ -f "$N/server.js" ] || { echo "archive is missing server.js" >&2 || true; exit 1; }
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
if [ ! -d "$N/node_modules" ]; then
  mv "$DEPS_STAGING/node_modules" "$N/node_modules" || exit 1
fi
rm -rf "$DEPS_STAGING"
mkdir -p "$ASIDE"
SWAP_STARTED=1
si=0
while [ "$si" -lt "${#ITEMS[@]}" ]; do
  item="${ITEMS[$si]}"
  kind="${ITEM_KIND[$si]}"
  had=0
  if [ "$kind" = "d" ]; then
    if [ -d "$B/$item" ]; then
      had=1
    fi
  else
    if [ -f "$B/$item" ]; then
      had=1
    fi
  fi
  PLAN_ITEMS+=("$item")
  PLAN_HAD+=($had)
  PLAN_KIND+=("$kind")
  echo "PLAN:$item:$had:$kind"
  si=$((si + 1))
done

si=0
while [ "$si" -lt "${#ITEMS[@]}" ]; do
  item="${ITEMS[$si]}"
  kind="${ITEM_KIND[$si]}"
  if [ "$kind" = "d" ]; then
    if [ -d "$B/$item" ]; then
      if [ -e "$ASIDE/$item" ]; then
        echo "refusing aside mv: destination exists for $item" >&2 || true
        exit 1
      fi
      mv "$B/$item" "$ASIDE/$item" || exit 1
    fi
    if [ -e "$B/$item" ]; then
      echo "refusing promote: live path still exists for $item" >&2 || true
      exit 1
    fi
    mv "$N/$item" "$B/$item" || exit 1
  else
    if [ -f "$B/$item" ]; then
      if [ -e "$ASIDE/$item" ]; then
        echo "refusing aside mv: destination exists for $item" >&2 || true
        exit 1
      fi
      mv "$B/$item" "$ASIDE/$item" || exit 1
    fi
    if [ -e "$B/$item" ]; then
      echo "refusing promote: live path still exists for $item" >&2 || true
      exit 1
    fi
    mv "$N/$item" "$B/$item" || exit 1
  fi
  si=$((si + 1))
done

cleanup_run_temps
echo "ASIDE_READY:$ASIDE" >&2 || true
trap - EXIT
exit 0
```

## buildInstallScript (backend, code-only)

```bash
set -e
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
trap '' PIPE
B='/var/www/app/api'
TMP='/tmp/deployhub_REDACTED.tgz'
if [ -z "$B" ] || [ "$B" = "/" ]; then
  echo "refusing unsafe target path" >&2 || true
  exit 1
fi
ITEMS=('src' 'package.json' 'package-lock.json' 'server.js')
ITEM_KIND=('d' 'f' 'f' 'f')
N=""
ASIDE="$B/.deployhub-prev"
DEPS_STAGING="$B/.deployhub-deps-staging"
PLAN_ITEMS=()
PLAN_HAD=()
PLAN_KIND=()
SWAP_STARTED=0
RESTORE_FAILED=0

cleanup_run_temps() {
  if [ -n "$N" ]; then
    rm -rf "$N" 2>/dev/null || true
    N=""
  fi
  if [ -n "$TMP" ]; then
    rm -f "$TMP" 2>/dev/null || true
    TMP=""
  fi
  if [ -d "$DEPS_STAGING" ]; then
    rm -rf "$DEPS_STAGING" 2>/dev/null || true
  fi
  return 0
}

rollback_one() {
  local item="$1" had="$2" kind="$3"
  local failed=""
  if [ -e "$ASIDE/$item" ] || [ -d "$ASIDE/$item" ]; then
    failed="live.failed.$$"
    if [ "$kind" = "d" ]; then
      if [ -e "$B/$item" ]; then
        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1
      fi
      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then
        RESTORE_FAILED=1
      fi
      if [ -e "$B/$failed" ]; then
        rm -rf "$B/$failed" 2>/dev/null || true
      fi
    else
      if [ -f "$B/$item" ]; then
        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1
      fi
      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then
        RESTORE_FAILED=1
      fi
      if [ -f "$B/$failed" ]; then
        rm -f "$B/$failed" 2>/dev/null || true
      fi
    fi
    echo "RESTORED:$item" >&2 || true
  elif [ "$had" -eq 0 ]; then
    if [ "$kind" = "d" ]; then
      rm -rf "$B/$item" 2>/dev/null || RESTORE_FAILED=1
    else
      rm -f "$B/$item" 2>/dev/null || RESTORE_FAILED=1
    fi
    echo "REMOVED_NEW:$item" >&2 || true
  else
    echo "SKIPPED:$item" >&2 || true
  fi
  return 0
}

run_rollback_plan() {
  local i item had kind
  i=$((${#PLAN_ITEMS[@]} - 1))
  while [ "$i" -ge 0 ]; do
    item="${PLAN_ITEMS[$i]}"
    had="${PLAN_HAD[$i]}"
    kind="${PLAN_KIND[$i]}"
    rollback_one "$item" "$had" "$kind"
    i=$((i - 1))
  done
  if [ "$RESTORE_FAILED" -ne 0 ]; then
    echo "ROLLBACK INCOMPLETE: aside preserved at $ASIDE" >&2 || true
  fi
  return 0
}

on_exit() {
  local ec=$?
  if [ "$ec" -ne 0 ]; then
    if [ "$SWAP_STARTED" -eq 1 ]; then
      echo "install failed; rolling back from aside" >&2 || true
      run_rollback_plan
    fi
  fi
  cleanup_run_temps
  exit "$ec"
}
trap on_exit EXIT

if [ -e "$ASIDE" ]; then
  echo "A previous deploy did not finish. The previous version may be in $ASIDE. Check it, then delete it and retry." >&2 || true
  exit 1
fi

mkdir -p "$B"
N=$(mktemp -d "$B/.deployhub-stage.XXXXXX")
( umask 022; tar -xzpf "$TMP" -C "$N" )
[ -d "$N/src" ] || { echo "archive is missing src" >&2 || true; exit 1; }
[ -f "$N/package.json" ] || { echo "archive is missing package.json" >&2 || true; exit 1; }
[ -f "$N/package-lock.json" ] || { echo "archive is missing package-lock.json" >&2 || true; exit 1; }
[ -f "$N/server.js" ] || { echo "archive is missing server.js" >&2 || true; exit 1; }
mkdir -p "$ASIDE"
SWAP_STARTED=1
si=0
while [ "$si" -lt "${#ITEMS[@]}" ]; do
  item="${ITEMS[$si]}"
  kind="${ITEM_KIND[$si]}"
  had=0
  if [ "$kind" = "d" ]; then
    if [ -d "$B/$item" ]; then
      had=1
    fi
  else
    if [ -f "$B/$item" ]; then
      had=1
    fi
  fi
  PLAN_ITEMS+=("$item")
  PLAN_HAD+=($had)
  PLAN_KIND+=("$kind")
  echo "PLAN:$item:$had:$kind"
  si=$((si + 1))
done

si=0
while [ "$si" -lt "${#ITEMS[@]}" ]; do
  item="${ITEMS[$si]}"
  kind="${ITEM_KIND[$si]}"
  if [ "$kind" = "d" ]; then
    if [ -d "$B/$item" ]; then
      if [ -e "$ASIDE/$item" ]; then
        echo "refusing aside mv: destination exists for $item" >&2 || true
        exit 1
      fi
      mv "$B/$item" "$ASIDE/$item" || exit 1
    fi
    if [ -e "$B/$item" ]; then
      echo "refusing promote: live path still exists for $item" >&2 || true
      exit 1
    fi
    mv "$N/$item" "$B/$item" || exit 1
  else
    if [ -f "$B/$item" ]; then
      if [ -e "$ASIDE/$item" ]; then
        echo "refusing aside mv: destination exists for $item" >&2 || true
        exit 1
      fi
      mv "$B/$item" "$ASIDE/$item" || exit 1
    fi
    if [ -e "$B/$item" ]; then
      echo "refusing promote: live path still exists for $item" >&2 || true
      exit 1
    fi
    mv "$N/$item" "$B/$item" || exit 1
  fi
  si=$((si + 1))
done

cleanup_run_temps
echo "ASIDE_READY:$ASIDE" >&2 || true
trap - EXIT
exit 0
```

## buildInstallScript (frontend dist)

```bash
set -e
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
trap '' PIPE
B='/var/www/app/frontend'
TMP='/tmp/deployhub_REDACTED.tgz'
if [ -z "$B" ] || [ "$B" = "/" ]; then
  echo "refusing unsafe target path" >&2 || true
  exit 1
fi
ITEMS=('dist')
ITEM_KIND=('d')
N=""
ASIDE="$B/.deployhub-prev"
DEPS_STAGING="$B/.deployhub-deps-staging"
PLAN_ITEMS=()
PLAN_HAD=()
PLAN_KIND=()
SWAP_STARTED=0
RESTORE_FAILED=0

cleanup_run_temps() {
  if [ -n "$N" ]; then
    rm -rf "$N" 2>/dev/null || true
    N=""
  fi
  if [ -n "$TMP" ]; then
    rm -f "$TMP" 2>/dev/null || true
    TMP=""
  fi
  if [ -d "$DEPS_STAGING" ]; then
    rm -rf "$DEPS_STAGING" 2>/dev/null || true
  fi
  return 0
}

rollback_one() {
  local item="$1" had="$2" kind="$3"
  local failed=""
  if [ -e "$ASIDE/$item" ] || [ -d "$ASIDE/$item" ]; then
    failed="live.failed.$$"
    if [ "$kind" = "d" ]; then
      if [ -e "$B/$item" ]; then
        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1
      fi
      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then
        RESTORE_FAILED=1
      fi
      if [ -e "$B/$failed" ]; then
        rm -rf "$B/$failed" 2>/dev/null || true
      fi
    else
      if [ -f "$B/$item" ]; then
        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1
      fi
      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then
        RESTORE_FAILED=1
      fi
      if [ -f "$B/$failed" ]; then
        rm -f "$B/$failed" 2>/dev/null || true
      fi
    fi
    echo "RESTORED:$item" >&2 || true
  elif [ "$had" -eq 0 ]; then
    if [ "$kind" = "d" ]; then
      rm -rf "$B/$item" 2>/dev/null || RESTORE_FAILED=1
    else
      rm -f "$B/$item" 2>/dev/null || RESTORE_FAILED=1
    fi
    echo "REMOVED_NEW:$item" >&2 || true
  else
    echo "SKIPPED:$item" >&2 || true
  fi
  return 0
}

run_rollback_plan() {
  local i item had kind
  i=$((${#PLAN_ITEMS[@]} - 1))
  while [ "$i" -ge 0 ]; do
    item="${PLAN_ITEMS[$i]}"
    had="${PLAN_HAD[$i]}"
    kind="${PLAN_KIND[$i]}"
    rollback_one "$item" "$had" "$kind"
    i=$((i - 1))
  done
  if [ "$RESTORE_FAILED" -ne 0 ]; then
    echo "ROLLBACK INCOMPLETE: aside preserved at $ASIDE" >&2 || true
  fi
  return 0
}

on_exit() {
  local ec=$?
  if [ "$ec" -ne 0 ]; then
    if [ "$SWAP_STARTED" -eq 1 ]; then
      echo "install failed; rolling back from aside" >&2 || true
      run_rollback_plan
    fi
  fi
  cleanup_run_temps
  exit "$ec"
}
trap on_exit EXIT

if [ -e "$ASIDE" ]; then
  echo "A previous deploy did not finish. The previous version may be in $ASIDE. Check it, then delete it and retry." >&2 || true
  exit 1
fi

mkdir -p "$B"
N=$(mktemp -d "$B/.deployhub-stage.XXXXXX")
( umask 022; tar -xzpf "$TMP" -C "$N" )
[ -d "$N/dist" ] || { echo "archive is missing dist" >&2 || true; exit 1; }
mkdir -p "$ASIDE"
SWAP_STARTED=1
si=0
while [ "$si" -lt "${#ITEMS[@]}" ]; do
  item="${ITEMS[$si]}"
  kind="${ITEM_KIND[$si]}"
  had=0
  if [ "$kind" = "d" ]; then
    if [ -d "$B/$item" ]; then
      had=1
    fi
  else
    if [ -f "$B/$item" ]; then
      had=1
    fi
  fi
  PLAN_ITEMS+=("$item")
  PLAN_HAD+=($had)
  PLAN_KIND+=("$kind")
  echo "PLAN:$item:$had:$kind"
  si=$((si + 1))
done

si=0
while [ "$si" -lt "${#ITEMS[@]}" ]; do
  item="${ITEMS[$si]}"
  kind="${ITEM_KIND[$si]}"
  if [ "$kind" = "d" ]; then
    if [ -d "$B/$item" ]; then
      if [ -e "$ASIDE/$item" ]; then
        echo "refusing aside mv: destination exists for $item" >&2 || true
        exit 1
      fi
      mv "$B/$item" "$ASIDE/$item" || exit 1
    fi
    if [ -e "$B/$item" ]; then
      echo "refusing promote: live path still exists for $item" >&2 || true
      exit 1
    fi
    mv "$N/$item" "$B/$item" || exit 1
  else
    if [ -f "$B/$item" ]; then
      if [ -e "$ASIDE/$item" ]; then
        echo "refusing aside mv: destination exists for $item" >&2 || true
        exit 1
      fi
      mv "$B/$item" "$ASIDE/$item" || exit 1
    fi
    if [ -e "$B/$item" ]; then
      echo "refusing promote: live path still exists for $item" >&2 || true
      exit 1
    fi
    mv "$N/$item" "$B/$item" || exit 1
  fi
  si=$((si + 1))
done

cleanup_run_temps
echo "ASIDE_READY:$ASIDE" >&2 || true
trap - EXIT
exit 0
```

## buildFinalizeScript

```bash
set -e
B='/var/www/app/api'
if [ -z "$B" ] || [ "$B" = "/" ]; then
  echo "refusing unsafe target path" >&2 || true
  exit 1
fi
ASIDE="$B/.deployhub-prev"
if [ ! -d "$ASIDE" ]; then
  exit 0
fi
br=$(cd "$B" && pwd -P)
ar=$(cd "$ASIDE" && pwd -P)
expected="$br/.deployhub-prev"
if [ "$ar" != "$expected" ]; then
  echo "refusing finalize: aside path escapes base" >&2 || true
  exit 1
fi
rm -rf "$ASIDE"
```

## buildRollbackScript

```bash
set -e
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
trap '' PIPE
B='/var/www/app/api'
PLAN_ITEMS=('src' 'package.json' 'package-lock.json' 'server.js')
PLAN_HAD=(1 1 1 1)
PLAN_KIND=('d' 'f' 'f' 'f')
ASIDE="$B/.deployhub-prev"
RESTORE_FAILED=0
if [ ! -d "$ASIDE" ]; then
  echo "no aside to restore from" >&2 || true
  exit 3
fi

rollback_one() {
  local item="$1" had="$2" kind="$3"
  local failed=""
  if [ -e "$ASIDE/$item" ] || [ -d "$ASIDE/$item" ]; then
    failed="live.failed.$$"
    if [ "$kind" = "d" ]; then
      if [ -e "$B/$item" ]; then
        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1
      fi
      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then
        RESTORE_FAILED=1
      fi
      if [ -e "$B/$failed" ]; then
        rm -rf "$B/$failed" 2>/dev/null || true
      fi
    else
      if [ -f "$B/$item" ]; then
        mv "$B/$item" "$B/$failed" 2>/dev/null || RESTORE_FAILED=1
      fi
      if ! mv "$ASIDE/$item" "$B/$item" 2>/dev/null; then
        RESTORE_FAILED=1
      fi
      if [ -f "$B/$failed" ]; then
        rm -f "$B/$failed" 2>/dev/null || true
      fi
    fi
    echo "RESTORED:$item" >&2 || true
  elif [ "$had" -eq 0 ]; then
    if [ "$kind" = "d" ]; then
      rm -rf "$B/$item" 2>/dev/null || RESTORE_FAILED=1
    else
      rm -f "$B/$item" 2>/dev/null || RESTORE_FAILED=1
    fi
    echo "REMOVED_NEW:$item" >&2 || true
  else
    echo "SKIPPED:$item" >&2 || true
  fi
  return 0
}

run_rollback_plan() {
  local i item had kind
  i=$((${#PLAN_ITEMS[@]} - 1))
  while [ "$i" -ge 0 ]; do
    item="${PLAN_ITEMS[$i]}"
    had="${PLAN_HAD[$i]}"
    kind="${PLAN_KIND[$i]}"
    rollback_one "$item" "$had" "$kind"
    i=$((i - 1))
  done
  if [ "$RESTORE_FAILED" -ne 0 ]; then
    echo "ROLLBACK INCOMPLETE: aside preserved at $ASIDE" >&2 || true
  fi
  return 0
}
run_rollback_plan
exit 0
```

## buildInstallDepsScript (standalone)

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
