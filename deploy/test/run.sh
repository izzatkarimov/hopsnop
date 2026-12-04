#!/usr/bin/env bash
# The local proof of deploy/ (deploy/test/README.md): the production stack under
# test names, deployed with deploy.sh, checked end to end; then the purge,
# a failing deploy, a backup, its off-site copy, failure alerts, and a restore
# from the off-site copy into a new stack. Everything it creates, secrets
# included, is removed at the end.
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
deploy=$(dirname "$here")
project=hopsnop-localtest
restored=hopsnop-restoretest
canary=caddy@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
# The release binaries, as on the server (deploy/README.md, Off-site copy); from SHA256SUMS, signature checked.
restic_version=0.20.0
restic_sums="21f0070ef2bc6f3da2e33c070628e3e026e5237ba5fcddb1f9e0e8cabdd809d5  restic_0.20.0_darwin_amd64.bz2
0962c515acd9fb6937a658e9d8505200f72a6a0c6a2d334c0290b8002377dfb7  restic_0.20.0_darwin_arm64.bz2
0ccd9fa7885074a24603b051e01bf9bd8b5e45d6a1791e9d9887e9e9372107f7  restic_0.20.0_linux_amd64.bz2
1188daded239bccb5952a01d2ad33e77a0d3dc34f9d9fc1e7fdda618d44938ef  restic_0.20.0_linux_arm64.bz2"
work=$(mktemp -d)
failures=0

export COMPOSE_PROJECT_NAME=$project
export COMPOSE_FILE="$deploy/compose.yml:$here/compose.test.yml"
export COMPOSE_ENV_FILES="$work/test.env"
export HOPSNOP_ENV_FILE="$work/test.env"
export FAKE_RESEND_CERTS="$work/public/fake-resend"
export BACKUP_ROOT="$work/backups"
export HOPSNOP_LOCK="$work/hopsnop.lock"

cleanup() {
  if [ "${HOPSNOP_PROOF_KEEP:-}" = 1 ]; then
    echo "Kept: $work and the projects $project, $restored"
    return
  fi
  for p in "$project" "$restored"; do
    COMPOSE_PROJECT_NAME=$p docker compose --profile tools down --volumes --remove-orphans > /dev/null 2>&1
  done
  docker image rm "$canary" > /dev/null 2>&1
  [ -n "${listener:-}" ] && kill "$listener" 2> /dev/null
  rm -rf "$work"
}
trap cleanup EXIT

ok() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; failures=$((failures + 1)); }
check() {
  local name=$1
  shift
  if "$@"; then ok "$name"; else fail "$name"; fi
}
equals() { [ "$1" = "$2" ] || { printf '        got: %s\n        expected: %s\n' "$1" "$2"; return 1; }; }
contains() { case "$1" in *"$2"*) return 0 ;; *) printf '        lacks: %s\n' "$2"; return 1 ;; esac; }
quiet() { local log=$1; shift; "$@" > "$log" 2>&1; }
secret() { python3 -c "import secrets; print(secrets.token_urlsafe($1))"; }
container() { docker compose ps --all --quiet "$1"; }
inspect() { docker inspect --format "$2" "$(container "$1")"; }
export_root_ca() {
  for _ in $(seq 1 60); do
    docker compose exec -T caddy test -f /data/caddy/pki/authorities/local/root.crt && break
    sleep 1
  done
  docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt "$work/public/root.crt" > /dev/null
  chmod 644 "$work/public/root.crt"
}

echo "Settings: generated for this run, in $work (mode 600), never printed"
umask 022
mkdir -p "$work/public/fake-resend" "$work/bin" "$work/restic-bin"
(
  umask 077
  cat > "$work/test.env" << EOF
SITE_DOMAIN=hopsnop.localhost
API_DOMAIN=api.hopsnop.localhost
POSTGRES_PASSWORD=$(secret 32)
RATE_LIMIT_SECRET=$(secret 48)
TWO_FACTOR_KEY=$(secret 32)
RESEND_API_KEY=re_proof_$(secret 24)
EMAIL_FROM="Hopsnop <no-reply@hopsnop.localhost>"
EOF
  mkdir -m 700 "$BACKUP_ROOT"
)
# flock is util-linux; elsewhere (macOS) the proof runs without the lock.
if ! command -v flock > /dev/null; then
  printf '#!/bin/sh\nexit 0\n' > "$work/bin/flock"
  chmod +x "$work/bin/flock"
fi
export PATH="$work/bin:$PATH"

echo "restic $restic_version, the release binary for this machine"
restic_os=$(uname -s | tr '[:upper:]' '[:lower:]')
case $(uname -m) in x86_64 | amd64) restic_arch=amd64 ;; *) restic_arch=arm64 ;; esac
restic_asset=restic_${restic_version}_${restic_os}_${restic_arch}.bz2
printf '%s\n' "$restic_sums" | grep "  $restic_asset\$" > "$work/restic-bin/SHA256SUMS"
curl -fsSL -o "$work/restic-bin/$restic_asset" "https://github.com/restic/restic/releases/download/v$restic_version/$restic_asset" &&
  (cd "$work/restic-bin" && sha256sum --check --quiet SHA256SUMS) &&
  bunzip2 -c "$work/restic-bin/$restic_asset" > "$work/restic-bin/restic" &&
  chmod 755 "$work/restic-bin/restic" || { echo "no restic: download or checksum failed"; exit 1; }
# Notes every call, so that "not configured" can show restic never ran.
printf '#!/bin/sh\ntouch "%s"\nexec "%s" "$@"\n' "$work/restic-calls" "$work/restic-bin/restic" > "$work/bin/restic"
chmod +x "$work/bin/restic"
check "restic $restic_version, checksum matched" contains "$(restic version)" "restic $restic_version"
rm -f "$work/restic-calls"

echo "Images"
docker compose build --quiet || { echo "build failed"; exit 1; }
docker run --rm --volume "$here/fake_resend.py:/srv/fake_resend.py:ro" --entrypoint python \
  hopsnop-api:latest /srv/fake_resend.py make-certs |
  python3 -c 'import json, sys; [open(sys.argv[1] + "/" + n, "w").write(p) for n, p in json.load(sys.stdin).items()]' \
    "$FAKE_RESEND_CERTS"
chmod 644 "$FAKE_RESEND_CERTS"/*.pem

echo "First deploy (deploy.sh --no-pull)"
check "deploy.sh: exit 0" quiet "$work/deploy1.log" "$deploy/deploy.sh" --no-pull
check "  no backup on a first deploy" test -z "$(ls -A "$BACKUP_ROOT")"
export_root_ca

echo "Containers"
for svc in postgres api frontend caddy; do
  check "$svc: healthy" equals "$(inspect "$svc" '{{.State.Health.Status}}')" healthy
  uid=$(docker compose exec -T "$svc" id -u | tr -d '\r')
  check "$svc: not root (uid $uid)" sh -c "[ -n '$uid' ] && [ '$uid' -gt 0 ]"
  check "$svc: read-only root file system" equals "$(inspect "$svc" '{{.HostConfig.ReadonlyRootfs}}')" true
  check "$svc: every capability dropped" equals "$(inspect "$svc" '{{.HostConfig.CapDrop}}')" "[ALL]"
  check "$svc: no-new-privileges" equals "$(inspect "$svc" '{{.HostConfig.SecurityOpt}}')" "[no-new-privileges:true]"
  check "$svc: restart unless-stopped" equals "$(inspect "$svc" '{{.HostConfig.RestartPolicy.Name}}')" unless-stopped
done
check "migrate: exited 0" equals "$(inspect migrate '{{.State.Status}} {{.State.ExitCode}}')" "exited 0"
check "migrate finished before the API started" python3 -c '
import datetime, sys
t = lambda s: datetime.datetime.fromisoformat(s[:26].rstrip("Z") + "+00:00")
sys.exit(0 if t(sys.argv[1]) < t(sys.argv[2]) else 1)' \
  "$(inspect migrate '{{.State.FinishedAt}}')" "$(inspect api '{{.State.StartedAt}}')"
published=$(docker ps --filter "label=com.docker.compose.project=$project" --format '{{.Names}} {{.Ports}}' | grep -- '->' | sed 's/^\([^ ]*\) .*/\1/' | sort -u | tr '\n' ' ')
check "only Caddy publishes ports" equals "$published" "$project-caddy-1 "
caddy_ports=$(docker port "$(container caddy)" | sed 's/ ->.*//' | sort -u | tr '\n' ' ')
check "  and only TCP 80 and 443" equals "$caddy_ports" "443/tcp 80/tcp "
check "postgres has no published port" test -z "$(docker port "$(container postgres)")"
check "nothing answers on the host's 5432" python3 -c '
import socket, sys
try:
    socket.create_connection(("127.0.0.1", 5432), 2)
except OSError:
    sys.exit(0)
sys.exit(1)'
pg_ip=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$(container postgres)" | tr -d ' ')
check "caddy can't even resolve postgres" contains "$(docker compose exec -T caddy wget -T 3 -q -O /dev/null http://postgres:5432/ 2>&1)" "bad address"
check "frontend can't reach postgres at $pg_ip" docker compose exec -T frontend node -e "
const s = require('net').connect(5432, '$pg_ip');
s.setTimeout(3000, () => process.exit(0));
s.on('error', () => process.exit(0));
s.on('connect', () => process.exit(1));"
check "the frontend has no way out" docker compose exec -T frontend node -e "
fetch('https://example.com', { signal: AbortSignal.timeout(5000) }).then(() => process.exit(1), () => process.exit(0))"

echo "No image library in the frontend"
check "hopsnop-frontend:latest: no sharp or libvips files" test -z "$(docker run --rm --user root --entrypoint find hopsnop-frontend:latest / -xdev \( -iname '*sharp*' -o -iname '*vips*' \) 2> /dev/null)"

echo "No secrets in the images"
for image in hopsnop-api:latest hopsnop-frontend:latest hopsnop-caddy:latest; do
  check "$image: no .env file" test -z "$(docker run --rm --entrypoint find "$image" / -xdev -name '.env*' 2> /dev/null)"
done
docker save hopsnop-api:latest hopsnop-frontend:latest hopsnop-caddy:latest -o "$work/images.tar"
check "no value of test.env in any layer or config" python3 - "$work/images.tar" "$work/test.env" << 'SCAN'
import gzip, sys, tarfile
values = [line.split("=", 1)[1].strip().encode() for line in open(sys.argv[2])
          if line.split("=", 1)[0] in ("POSTGRES_PASSWORD", "RATE_LIMIT_SECRET", "TWO_FACTOR_KEY", "RESEND_API_KEY")]
with tarfile.open(sys.argv[1]) as archive:
    for member in archive:
        if not member.isfile():
            continue
        data = archive.extractfile(member).read()
        if data[:2] == b"\x1f\x8b":
            data = gzip.decompress(data)
        if any(value in data for value in values):
            print("        found in", member.name)
            sys.exit(1)
SCAN
rm -f "$work/images.tar"
check "the pages have the API URL built in" docker compose exec -T frontend grep -rqF "https://api.hopsnop.localhost" /app/.next/static
check "  and no other API URL" test -z "$(docker compose exec -T frontend grep -rlF "localhost:8000" /app/.next/static)"

echo "End to end"
"$here/e2e.sh" "$work" full || failures=$((failures + 1))

echo "Retention purge, as the timer runs it"
sql() { docker compose exec -T postgres psql --username=hopsnop --dbname=hopsnop --tuples-only --no-align --command="$1"; }
# Past their periods: an account never verified, and a picture no row names.
sql "INSERT INTO users (id, username, email, password_hash, display_name, created_at, updated_at)
  VALUES (gen_random_uuid(), 'never_verified', 'never_verified@example.com', 'x', 'Never verified', now() - interval '8 days', now() - interval '8 days')" > /dev/null
orphan=00000000-0000-4000-8000-0000000000e2.webp
docker compose run --rm --no-deps --entrypoint touch purge -d "2 hours ago" "/data/media/$orphan"
verified_before=$(sql "SELECT count(*) FROM users WHERE email_verified_at IS NOT NULL")
docker compose run --rm --no-deps purge > "$work/purge.log" 2>&1
status=$?
check "exit 0" equals "$status" 0
purge_log=$(cat "$work/purge.log")
check "environment production" contains "$purge_log" "environment                   production"
check "the stack's database" contains "$purge_log" "database                      hopsnop on postgres:5432"
check "the stack's pictures" contains "$purge_log" "pictures                      /data/media"
check "unverified accounts on, after 7 days" contains "$purge_log" "unverified accounts           removed after 7 days"
check "removes for real" contains "$purge_log" "Removed:"
check "  not a dry run" test -z "$(grep -i 'dry run' "$work/purge.log")"
check "  the account never verified" equals "$(sql "SELECT count(*) FROM users WHERE username = 'never_verified'")" 0
check "  the picture no row names" docker compose run --rm --no-deps --entrypoint test purge ! -e "/data/media/$orphan"
check "  every verified account kept" equals "$(sql "SELECT count(*) FROM users WHERE email_verified_at IS NOT NULL")" "$verified_before"
sed 's/^/        /' "$work/purge.log"

echo "Second deploy"
# Untagged and unused, as postgres's image is after a `down`: only a plain prune removes it.
docker pull --quiet "$canary" > /dev/null
api_before=$(container api)
since=$(date +%s)
check "deploy.sh: exit 0" quiet "$work/deploy2.log" "$deploy/deploy.sh" --no-pull
check "  backed up first" test -n "$(ls -A "$BACKUP_ROOT")"
check "  the API paused and resumed during the backup" equals \
  "$(docker events --since "$since" --until "$(date +%s)" --filter "container=$api_before" --filter event=pause --filter event=unpause --format '{{.Action}}' | tr '\n' ' ')" "pause unpause "
check "  nothing changed, so the API was kept" equals "$(container api)" "$api_before"
check "  kept an unused image pulled by digest alone" quiet "$work/canary.log" docker image inspect "$canary"

echo "A deploy whose migration fails"
COMPOSE_FILE="$COMPOSE_FILE:$here/compose.failing-migration.yml" "$deploy/deploy.sh" --no-pull > "$work/deploy3.log" 2>&1
status=$?
check "deploy.sh: fails" test "$status" -ne 0
check "  at the migration" grep -q "migration failed on purpose" "$work/deploy3.log"
check "  the old API is still the one running" equals "$(container api)" "$api_before"
check "  and healthy" equals "$(inspect api '{{.State.Health.Status}}')" healthy
check "  and the site still answers" equals "$(curl -sS -o /dev/null -w '%{http_code}' --cacert "$work/public/root.crt" \
  --resolve api.hopsnop.localhost:443:127.0.0.1 https://api.hopsnop.localhost/health)" 200

echo "Backup"
days_ago() { date -u -v-"$1"d +%F 2> /dev/null || date -u -d "$1 days ago" +%F; }
expired="$BACKUP_ROOT/$(days_ago 6)T235959Z"
recent="$BACKUP_ROOT/$(days_ago 5)T000000Z"
malformed="$BACKUP_ROOT/2020-02-30T033000Z"
mkdir "$expired" "$recent" "$malformed" "$BACKUP_ROOT/notes"
touch -t 202001010000 "$recent"
check "backup.sh with BACKUP_KEEP_DAYS=0: refused" equals "$(BACKUP_KEEP_DAYS=0 "$deploy/backup.sh" > /dev/null 2>&1; echo $?)" 2
check "  before removing anything" test -d "$expired"
check "backup.sh: exit 0" quiet "$work/backup.log" "$deploy/backup.sh"
latest=$(sed -n 's/^Backup written to //p' "$work/backup.log")
check "  database.dump, images.tar.gz, SHA256SUMS" equals "$(cd "$latest" && find . -type f | LC_ALL=C sort | tr '\n' ' ')" "./SHA256SUMS ./database.dump ./images.tar.gz "
check "  checksums match" sh -c "cd '$latest' && sha256sum --check --quiet SHA256SUMS"
check "  folder readable by its owner only" equals "$(stat -f %Lp "$latest" 2> /dev/null || stat -c %a "$latest")" 700
check "  files too" equals "$(stat -f %Lp "$latest/database.dump" 2> /dev/null || stat -c %a "$latest/database.dump")" 600
check "  a backup dated 6 days ago removed" test ! -e "$expired"
check "  one dated 5 days ago kept, whatever its mtime" test -d "$recent"
check "  a name that isn't a date kept" test -d "$malformed"
check "  a folder that isn't a backup kept" test -d "$BACKUP_ROOT/notes"
rows() {
  docker compose exec -T postgres psql --username=hopsnop --dbname=hopsnop --tuples-only --no-align --command="
    SELECT table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I', table_name), false, true, '')))[1]::text
    FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"
}
pictures() { docker compose run --rm --no-deps -T --entrypoint sh backup-images -c 'cd /data/media && find . -type f | sort | xargs -r sha256sum'; }
rows > "$work/rows-before"
pictures > "$work/pictures-before"
check "  the stack had pictures to back up" test -s "$work/pictures-before"

echo "Off-site copy, not configured"
local_backups() { (cd "$BACKUP_ROOT" && find . -exec ls -ld {} + | LC_ALL=C sort && find . -type f -exec sha256sum {} + | LC_ALL=C sort); }
local_backups > "$work/local-before"
check "offsite.sh without RESTIC_REPOSITORY: exit 0" quiet "$work/offsite0.log" env -u RESTIC_REPOSITORY "$deploy/offsite.sh"
check "  says so" grep -q "not configured" "$work/offsite0.log"
check "  restic never ran" test ! -e "$work/restic-calls"
check "  the backups untouched" diff "$work/local-before" <(local_backups)

echo "Off-site copy into a local restic repository"
export RESTIC_REPOSITORY="$work/offsite-repo" RESTIC_PASSWORD_FILE="$work/restic-password" RESTIC_CACHE_DIR="$work/restic-cache"
(umask 077 && secret 32 > "$RESTIC_PASSWORD_FILE" && secret 32 > "$work/wrong-password")
check "restic init" quiet "$work/restic-init.log" restic init
blobs() { restic list blobs | LC_ALL=C sort; }
seed() {
  mkdir -p "$work/seed/$1" && head -c 300000 /dev/urandom > "$work/seed/$1/data" &&
    TZ=UTC restic backup --quiet --host hopsnop --tag "seed-$1" --time "$2" "$work/seed/$1"
}
seed kept "$(days_ago 5) 00:00:00"
blobs > "$work/blobs-kept"
seed expired "$(days_ago 6) 23:59:59"
blobs | LC_ALL=C comm -13 "$work/blobs-kept" - > "$work/blobs-expired"
check "seeded: a snapshot dated 6 days ago, one dated 5 days ago" test -s "$work/blobs-expired"
snapshots() {
  restic snapshots --json | python3 -c 'import json, sys
for s in json.load(sys.stdin): print(s["time"][:19], *(s.get("tags") or []))' | LC_ALL=C sort
}
today=$(date -u +%u)
check "offsite.sh: exit 0" quiet "$work/offsite1.log" env OFFSITE_READ_DATA_WEEKDAY="$today" "$deploy/offsite.sh"
snapshots > "$work/snapshots1"
check "  forgot the snapshot dated 6 days ago" test -z "$(grep seed-expired "$work/snapshots1")"
check "  and pruned it: none of its $(wc -l < "$work/blobs-expired" | tr -d ' ') blobs left" \
  test -z "$(blobs | LC_ALL=C comm -12 "$work/blobs-expired" -)"
check "  no unused data left in any pack" equals "$(restic prune --dry-run --max-unused 0 --json | python3 -c 'import json, sys
s = [m for m in map(json.loads, sys.stdin) if m.get("message_type") == "summary"][0]
print(s["bytes"]["unused"], s["bytes"]["unreferenced"], s["packfiles"]["partly_used"])')" "0 0 0"
check "  kept the one dated 5 days ago" grep -q seed-kept "$work/snapshots1"
name=${latest##*/}
check "  uploaded the latest backup, dated by its name" grep -qx "${name:0:13}:${name:13:2}:${name:15:2} $name" "$work/snapshots1"
finished=$(cd "$BACKUP_ROOT" && for d in 20*/SHA256SUMS; do printf '%s ' "${d%/*}"; done)
check "  every finished backup, and nothing else" equals "$(awk '$2 !~ /^seed-/ { printf "%s ", $2 }' "$work/snapshots1")" "$finished"
check "  skipped the unfinished one dated 5 days ago" grep -q "Skipping ${recent##*/}: not a finished backup" "$work/offsite1.log"
check "  read and verified every pack" grep -q "read all data" "$work/offsite1.log"
check "  no errors found" grep -q "no errors were found" "$work/offsite1.log"
check "a second run: exit 0" quiet "$work/offsite2.log" env OFFSITE_READ_DATA_WEEKDAY=$((today % 7 + 1)) "$deploy/offsite.sh"
check "  uploaded nothing again" diff "$work/snapshots1" <(snapshots)
check "  checked the structure only, on another weekday" test -z "$(grep "read all data" "$work/offsite2.log")"
RESTIC_PASSWORD_FILE="$work/wrong-password" "$deploy/offsite.sh" > "$work/offsite3.log" 2>&1
status=$?
check "a wrong password: fails" test "$status" -ne 0
check "  saying so" grep -q "wrong password" "$work/offsite3.log"
check "  nothing changed off-site" diff "$work/snapshots1" <(snapshots)
RESTIC_REPOSITORY="$work/no-repository" "$deploy/offsite.sh" > "$work/offsite4.log" 2>&1
status=$?
check "a repository that isn't there: fails" test "$status" -ne 0
check "  every local backup still there, untouched" diff "$work/local-before" <(local_backups)
check "fetch latest: exit 0" quiet "$work/fetch.log" "$deploy/offsite.sh" fetch latest "$work/fetched"
fetched="$work/fetched/$name"
check "  the latest backup, byte for byte" diff -r "$latest" "$fetched"

echo "Failure alerts (alert.sh, a local listener)"
mkdir "$work/alerts"
python3 -I - "$work/alerts" << 'LISTENER' &
import http.server, json, pathlib, sys
out = pathlib.Path(sys.argv[1])
class Handler(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        with open(out / "requests", "a") as f:
            f.write(json.dumps({"path": self.path, "headers": dict(self.headers), "body": body.decode("latin-1")}) + "\n")
        self.send_response(404 if self.path == "/broken" else 200)
        self.end_headers()
    def log_message(self, *args):
        pass
server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
(out / "port").write_text(str(server.server_port))
server.serve_forever()
LISTENER
listener=$!
disown "$listener"
for _ in $(seq 1 50); do [ -s "$work/alerts/port" ] && break; sleep 0.1; done
alert_url="http://127.0.0.1:$(cat "$work/alerts/port")"
check "alert.sh without HOPSNOP_ALERT_URL: exit 0" quiet "$work/alert0.log" env -u HOPSNOP_ALERT_URL "$deploy/alert.sh" hopsnop-offsite.service
check "  sent nothing" test ! -e "$work/alerts/requests"
check "alert.sh with it: exit 0" quiet "$work/alert1.log" env HOPSNOP_ALERT_URL="$alert_url/ping/fail" "$deploy/alert.sh" hopsnop-offsite.service
check "  one POST, to that URL" equals "$(python3 -c 'import json, sys
print(*[r["path"] for r in map(json.loads, open(sys.argv[1]))])' "$work/alerts/requests")" "/ping/fail"
check "  saying which unit failed on which host, and nothing else" equals "$(python3 -c 'import json, sys
print(json.loads(open(sys.argv[1]).readline())["body"])' "$work/alerts/requests")" "hopsnop-offsite.service failed on host $(uname -n)"
check "  no secret in it" python3 - "$work/alerts/requests" "$work/test.env" "$RESTIC_PASSWORD_FILE" << 'SCAN'
import sys
sent = open(sys.argv[1]).read()
values = [line.split("=", 1)[1].strip() for line in open(sys.argv[2]) if "=" in line]
values.append(open(sys.argv[3]).read().strip())
sys.exit(1 if any(v and v in sent for v in values) else 0)
SCAN
check "  the URL not printed" test -z "$(grep -F "ping/fail" "$work/alert1.log")"
HOPSNOP_ALERT_URL="$alert_url/ping/fail" "$deploy/alert.sh" 'hopsnop backup; and more' > "$work/alert2.log" 2>&1
status=$?
check "anything but a unit name: refused (exit 2)" equals "$status" 2
HOPSNOP_ALERT_URL="$alert_url/broken" "$deploy/alert.sh" hopsnop-backup.service > "$work/alert3.log" 2>&1
status=$?
check "an endpoint that answers an error: fails" test "$status" -ne 0
check "  without printing the URL" test -z "$(grep -F broken "$work/alert3.log")"
check "  two requests in all" equals "$(wc -l < "$work/alerts/requests" | tr -d ' ')" 2

echo "Restore from the off-site copy into a new stack ($restored)"
docker compose down > /dev/null 2>&1
export COMPOSE_PROJECT_NAME=$restored
check "restore.sh: exit 0" quiet "$work/restore.log" "$deploy/restore.sh" "$fetched"
export_root_ca
rows > "$work/rows-after"
pictures > "$work/pictures-after"
check "every table has the same number of rows" diff "$work/rows-before" "$work/rows-after"
check "every picture is back, byte for byte" diff "$work/pictures-before" "$work/pictures-after"
"$here/e2e.sh" "$work" restored || failures=$((failures + 1))
"$deploy/restore.sh" "$fetched" > "$work/restore2.log" 2>&1
status=$?
check "a second restore over it is refused (exit 2)" equals "$status" 2
check "  saying why" grep -q "Refused: the database already has" "$work/restore2.log"

echo
echo "Proof: $failures failed"
[ "$failures" -eq 0 ]
