#!/usr/bin/env bash
# Trillion on a private server. Install:  curl -fsSL <this file> | sudo bash -s setup
# Afterwards:  sudo trillion status | logs | update | import | backup | restore <file> | set-pin
set -euo pipefail

REPO=${TRILLION_REPO:-https://github.com/babney03/trillion.git}
BRANCH=${TRILLION_BRANCH:-claude/trillion-trading-agent-cxyybe}
R=${TRILLION_ROOT:-} # only set by the tests
APP=$R/opt/trillion
DATA=$R/var/lib/trillion
BACKUPS=$R/var/backups/trillion
ENV_FILE=$R/etc/trillion.env
UNITS=$R/etc/systemd/system
BIN=$R/usr/local/bin
LOCK=$R/run/trillion.lock
PORT=${TRILLION_PORT:-4173}
KEEP_BACKUPS=14

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }
as_app() { runuser -u trillion -- env HOME="$APP/home" npm_config_cache="$APP/home/.npm" npm_config_update_notifier=false PATH="$BIN:/usr/bin:/bin" "$@"; }
ask_hidden() { local v; printf '%s' "$1" > /dev/tty; IFS= read -rs v < /dev/tty; printf '\n' > /dev/tty; printf '%s' "$v"; }
lock() { mkdir -p "$(dirname "$LOCK")"; exec 9> "$LOCK"; flock -w 900 9 || die "another Trillion task is still running."; }

health() { # health <version>: waits for that version to answer
  local i
  for i in $(seq 1 "${TRILLION_HEALTH_TRIES:-45}"); do
    if curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" 2> /dev/null | grep -q "\"version\":\"$1\""; then return 0; fi
    sleep 1
  done
  return 1
}

install_node() {
  if [ -x "$BIN/node" ] && "$BIN/node" -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; then return; fi
  local arch base file tmp
  case "$(uname -m)" in aarch64 | arm64) arch=arm64 ;; x86_64) arch=x64 ;; *) die "this kind of processor is not supported." ;; esac
  base=https://nodejs.org/dist/latest-v22.x
  tmp=$(mktemp -d)
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/sums"
  file=$(awk '{print $2}' "$tmp/sums" | grep -E "linux-$arch\.tar\.xz$")
  curl -fsSL "$base/$file" -o "$tmp/$file"
  (cd "$tmp" && grep " $file\$" sums | sha256sum -c - > /dev/null) || die "the Node download did not match its checksum."
  rm -rf "$R/opt/node.new" && mkdir -p "$R/opt/node.new"
  tar -xJf "$tmp/$file" -C "$R/opt/node.new" --strip-components=1
  rm -rf "$R/opt/node" "$tmp" && mv "$R/opt/node.new" "$R/opt/node"
  local b; for b in node npm npx; do ln -sfn "$R/opt/node/bin/$b" "$BIN/$b"; done
}

# Fetches the newest code, builds it beside the running version and switches over. If the new version
# does not come up healthy, the previous one is put back and that version is not tried again.
update() {
  lock
  mkdir -p "$APP/releases"
  if [ ! -d "$APP/repo/.git" ]; then as_app git clone -q --single-branch --branch "$BRANCH" "$REPO" "$APP/repo"; fi
  as_app git -C "$APP/repo" fetch -q origin "$BRANCH"
  local sha now prev build
  sha=$(as_app git -C "$APP/repo" log -1 --format=%H FETCH_HEAD -- trillion-app)
  prev=$(readlink -f "$APP/current" 2> /dev/null || true)
  now=$(basename "${prev:-none}")
  if [ "$sha" = "$now" ]; then echo "Trillion is up to date (${sha:0:7})."; return; fi
  if [ "$sha" = "$(cat "$APP/bad-version" 2> /dev/null || true)" ] && [ "${1:-}" != --force ]; then echo "Version ${sha:0:7} did not start last time, so it is skipped."; return; fi
  echo "Building version ${sha:0:7}. This takes a few minutes."
  build=$APP/build
  rm -rf "$build" && mkdir -p "$build" && chown trillion: "$build"
  as_app git -C "$APP/repo" archive "$sha" trillion-app | as_app tar -x -C "$build" --strip-components=1
  as_app bash -c "cd '$build' && npm ci --no-audit --no-fund --loglevel=error && npm run -s build:private && npm prune --omit=dev --no-audit --no-fund --loglevel=error > /dev/null"
  echo "TRILLION_VERSION=$sha" > "$build/version.env"
  chown -R 0:0 "$build"
  rm -rf "$APP/releases/$sha" && mv "$build" "$APP/releases/$sha"
  if [ ! -f "$ENV_FILE" ]; then ln -sfn "$APP/releases/$sha" "$APP/current"; return; fi # first install: started by setup
  if [ -n "$prev" ]; then backup > /dev/null; fi
  ln -sfn "$APP/releases/$sha" "$APP/current"
  systemctl restart trillion
  if health "$sha"; then
    rm -f "$APP/bad-version"
    echo "Now running version ${sha:0:7}."
    local d; for d in "$APP"/releases/*; do [ "$d" = "$APP/releases/$sha" ] || [ "$d" = "$prev" ] || rm -rf "$d"; done
    return
  fi
  echo "$sha" > "$APP/bad-version"
  if [ -n "$prev" ]; then
    ln -sfn "$prev" "$APP/current"
    systemctl restart trillion
    health "$now" || die "version ${sha:0:7} did not start, and going back did not work either. See: sudo trillion logs"
    die "version ${sha:0:7} did not start, so the previous version was put back."
  fi
  die "Trillion did not start. See: sudo trillion logs"
}

backup() {
  mkdir -p "$BACKUPS" && chmod 700 "$BACKUPS"
  [ -d "$DATA/blobs" ] || { echo "Nothing to back up yet."; return; }
  local f; f=$BACKUPS/trillion-$(date -u +%Y%m%d-%H%M%S).tar.gz
  # A file replaced while it is being read is still whole, so tar's "file changed" note (1) is fine.
  (umask 077 && tar -czf "$f.part" -C "$DATA" blobs) || [ $? -eq 1 ] || die "the backup failed."
  mv "$f.part" "$f"
  ls -1t "$BACKUPS"/trillion-*.tar.gz | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -f
  echo "Backed up to $f"
}

restore() {
  local f=${1:-}
  if [ -z "$f" ]; then ls -1t "$BACKUPS" 2> /dev/null; die "say which backup: sudo trillion restore <file>"; fi
  [ -f "$f" ] || f=$BACKUPS/$f
  [ -f "$f" ] || die "there is no backup called $1."
  lock
  rm -rf "$DATA/restore" && mkdir -p "$DATA/restore"
  tar -xzf "$f" -C "$DATA/restore" || die "that backup could not be read, so nothing was changed."
  [ -f "$DATA/restore/blobs/bot%2Fstate" ] || die "that backup has no Trillion data, so nothing was changed."
  systemctl stop trillion
  backup
  rm -rf "$DATA/blobs" && mv "$DATA/restore/blobs" "$DATA/blobs" && rm -rf "$DATA/restore"
  chown -R trillion: "$DATA"
  systemctl start trillion
  echo "Restored $(basename "$f")."
}

import_old() {
  local token
  lock
  token=${NETLIFY_AUTH_TOKEN:-$(ask_hidden 'Paste your Netlify token (it stays hidden and is not saved): ')}
  [ -n "$token" ] || die "no token was given."
  systemctl stop trillion 2> /dev/null || true
  local ok=0
  NETLIFY_AUTH_TOKEN=$token TRILLION_DATA=$DATA NODE_NO_WARNINGS=1 runuser -u trillion -- "$BIN/node" "$APP/current/build/import.mjs" run || ok=$?
  if [ "${1:-}" != --no-start ]; then systemctl start trillion; fi
  return $ok
}

set_env() { # set_env NAME VALUE
  local tmp; tmp=$(mktemp "$ENV_FILE.XXXX")
  { grep -v "^$1=" "$ENV_FILE" 2> /dev/null || true; printf "%s='%s'\n" "$1" "$2"; } > "$tmp"
  chmod 600 "$tmp" && mv "$tmp" "$ENV_FILE"
}

ask_pin() {
  local a b
  while :; do
    a=${TRILLION_NEW_PIN:-$(ask_hidden 'Choose the PIN for your journal and settings: ')}
    if ! [[ $a =~ ^[A-Za-z0-9._-]{4,64}$ ]]; then echo "Use 4 or more letters or numbers." > /dev/tty; continue; fi
    b=${TRILLION_NEW_PIN:-$(ask_hidden 'Type it again: ')}
    [ "$a" = "$b" ] && break
    echo "Those did not match." > /dev/tty
  done
  set_env TRILLION_PIN "$a"
}

write_units() {
  mkdir -p "$UNITS"
  cat > "$UNITS/trillion.service" << UNIT
[Unit]
Description=Trillion
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
User=trillion
EnvironmentFile=$ENV_FILE
EnvironmentFile=$APP/current/version.env
Environment=NODE_ENV=production TRILLION_DATA=$DATA PORT=$PORT
WorkingDirectory=$APP/current
ExecStart=$BIN/node $APP/current/build/server.mjs
Restart=always
RestartSec=5
TimeoutStopSec=40
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectHome=yes
ProtectSystem=strict
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
UNIT
  cat > "$UNITS/trillion-task@.service" << UNIT
[Unit]
Description=Trillion %i
After=network-online.target

[Service]
Type=oneshot
ExecStart=$BIN/trillion %i
UNIT
  cat > "$UNITS/trillion-update.timer" << UNIT
[Unit]
Description=Look for a new Trillion version every hour

[Timer]
OnCalendar=*-*-* *:48:00
RandomizedDelaySec=120
Unit=trillion-task@update.service

[Install]
WantedBy=timers.target
UNIT
  cat > "$UNITS/trillion-backup.timer" << UNIT
[Unit]
Description=Back up Trillion once a day

[Timer]
OnCalendar=*-*-* 10:13:00
Persistent=true
Unit=trillion-task@backup.service

[Install]
WantedBy=timers.target
UNIT
}

setup() {
  say "1 of 6  Installing what Trillion needs"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq && apt-get install -y -qq git curl ca-certificates xz-utils util-linux > /dev/null
  if [ -z "$R" ] && [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 4000000 ] && [ "$(swapon --show --noheadings | wc -l)" -eq 0 ]; then
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile > /dev/null && swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  id trillion > /dev/null 2>&1 || useradd --system --home-dir "$APP/home" --shell /usr/sbin/nologin trillion
  mkdir -p "$APP/home" "$APP/repo" "$DATA" "$BIN" "$BACKUPS" "$(dirname "$ENV_FILE")"
  # The app's own user owns only its data and its build area. Everything root runs belongs to root.
  chown 0:0 "$APP" && chown trillion: "$APP/home" "$APP/repo" "$DATA" && chmod 700 "$DATA" "$BACKUPS"
  install_node

  say "2 of 6  Building Trillion"
  update
  ln -sfn "$APP/current/server/trillion.sh" "$BIN/trillion"

  say "3 of 6  Joining your private network"
  if ! command -v tailscale > /dev/null; then curl -fsSL https://tailscale.com/install.sh | sh > /dev/null; fi
  if ! tailscale status > /dev/null 2>&1; then
    echo "Open the link below and sign in to Tailscale. Use the same account on your phone and laptop."
    tailscale up --hostname=trillion
  fi

  say "4 of 6  Your PIN"
  if grep -q '^TRILLION_PIN=' "$ENV_FILE" 2> /dev/null; then echo "Keeping the PIN already set."; else ask_pin; fi
  if ! grep -q '^VAPID_PRIVATE_KEY=' "$ENV_FILE"; then
    local keys
    keys=$(cd "$APP/current" && "$BIN/node" --input-type=module -e "import w from 'web-push'; const k = w.generateVAPIDKeys(); console.log(k.publicKey, k.privateKey)")
    set_env VAPID_PUBLIC_KEY "${keys% *}"
    set_env VAPID_PRIVATE_KEY "${keys#* }"
  fi

  say "5 of 6  Bringing your data over"
  if [ -f "$DATA/blobs/bot%2Fstate" ]; then echo "Your data is already here. To copy it again: sudo trillion import"; else import_old --no-start; fi

  say "6 of 6  Starting"
  write_units
  systemctl daemon-reload
  systemctl enable -q trillion trillion-update.timer trillion-backup.timer
  systemctl restart trillion trillion-update.timer trillion-backup.timer
  health "$(basename "$(readlink -f "$APP/current")")" || die "Trillion did not start. See: sudo trillion logs"
  tailscale serve --bg "$PORT"
  say "Trillion is running. Open the https address above on any device signed in to your Tailscale."
}

status() {
  systemctl is-active trillion || true
  curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" || echo "Trillion is not answering."
  printf '\n\n'
  free -h | head -2
  df -h "$DATA" | tail -1
  echo "Latest backup: $(ls -1t "$BACKUPS" 2> /dev/null | head -1)"
  tailscale serve status 2> /dev/null || true
}

main() {
  if [ -z "$R" ] && [ "$(id -u)" -ne 0 ]; then die "run this with sudo."; fi
  local cmd=${1:-status}
  shift || true
  case $cmd in
    setup) setup ;;
    update) update "$@" ;;
    import) import_old ;;
    backup) backup ;;
    restore) restore "$@" ;;
    set-pin) ask_pin && systemctl restart trillion && echo "PIN changed." ;;
    logs) journalctl -u trillion -n 200 --no-pager ;;
    status) status ;;
    *) die "unknown command: $cmd" ;;
  esac
}

main "$@"
