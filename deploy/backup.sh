#!/usr/bin/env bash
# The database and the pictures, into BACKUP_ROOT/<UTC time>/, deleted before BACKUP_KEEP_DAYS days old.
# Run nightly by hopsnop-backup.timer and before every deploy (deploy/README.md, Backups).
set -euo pipefail
cd "$(dirname "$0")"

root=${BACKUP_ROOT:-/srv/hopsnop-backups}
keep_days=${BACKUP_KEEP_DAYS:-7}
if ! [[ $keep_days =~ ^[1-9][0-9]*$ ]]; then
  echo "BACKUP_KEEP_DAYS must be a whole number of days, 1 or more, not '$keep_days'." >&2
  exit 2
fi
umask 077

stamp=%Y-%m-%dT%H%M%SZ
now=$(date -u +%s)
# BSD date first (deploy/test on a Mac), then GNU (the server).
utc() { date -u -r "$1" "+$2" 2> /dev/null || date -u -d "@$1" "+$2"; }
parse() { date -u -j -f "$stamp" "$1" +%s 2> /dev/null || date -u -d "${1:0:10} ${1:11:2}:${1:13:2}:${1:15:2}" +%s 2> /dev/null; }

# By the UTC date in the name, before the backup. Deletion wins on purpose: after more than
# keep_days - 1 days off, a failed backup leaves no copy. Unparsable names and future dates stay.
last_expired=$(utc $((now - (keep_days - 1) * 86400)) %F)
for dir in "$root"/20??-??-??T??????Z; do
  name=${dir##*/}
  [ -d "$dir" ] && [ ! -L "$dir" ] || continue
  epoch=$(parse "$name") && [ "$(utc "$epoch" "$stamp")" = "$name" ] || continue
  [[ ${name:0:10} > $last_expired ]] && continue
  echo "Removing $dir"
  rm -rf "$dir"
done

target="$root/$(utc "$now" "$stamp")"
mkdir -p "$target"

# Paused, requests wait: no row can lose its picture between the dump and the archive.
docker compose pause api
trap 'docker compose unpause api' EXIT
docker compose exec -T postgres pg_dump --username=hopsnop --dbname=hopsnop --format=custom > "$target/database.dump"
docker compose run --rm --no-deps -T --name hopsnop-backup-images backup-images > "$target/images.tar.gz"
docker compose unpause api
trap - EXIT
# Docker reports a paused container unhealthy until its next check passes; a deploy waits on that.
api=$(docker compose ps --quiet api)
for _ in $(seq 1 60); do
  [ "$(docker inspect --format '{{.State.Health.Status}}' "$api")" = healthy ] && break
  sleep 1
done

# A dump that pg_restore can't read is no backup.
docker compose exec -T postgres pg_restore --list > /dev/null < "$target/database.dump"
tar -tzf "$target/images.tar.gz" > /dev/null
(cd "$target" && sha256sum database.dump images.tar.gz > SHA256SUMS)
echo "Backup written to $target"
