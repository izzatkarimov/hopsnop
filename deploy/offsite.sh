#!/usr/bin/env bash
# The backups in BACKUP_ROOT, encrypted into the restic repository RESTIC_REPOSITORY
# (deploy/README.md, Off-site copy). Does nothing unless that is set.
#   offsite.sh                     forget and prune by date, upload, check (hopsnop-offsite.timer)
#   offsite.sh fetch SNAPSHOT DIR  one snapshot, or latest, into DIR/<its folder name>/
set -euo pipefail
cd "$(dirname "$0")"

if [ -z "${RESTIC_REPOSITORY:-}" ]; then
  if [ "${1:-}" = fetch ]; then
    echo "RESTIC_REPOSITORY is not set." >&2
    exit 2
  fi
  echo "Off-site copy not configured (no RESTIC_REPOSITORY): nothing done."
  exit 0
fi

root=${BACKUP_ROOT:-/srv/hopsnop-backups}
keep_days=${BACKUP_KEEP_DAYS:-7}
if ! [[ $keep_days =~ ^[1-9][0-9]*$ ]]; then
  echo "BACKUP_KEEP_DAYS must be a whole number of days, 1 or more, not '$keep_days'." >&2
  exit 2
fi
read_data_weekday=${OFFSITE_READ_DATA_WEEKDAY:-7}
if ! [[ $read_data_weekday =~ ^[1-7]$ ]]; then
  echo "OFFSITE_READ_DATA_WEEKDAY must be 1 (Monday) to 7 (Sunday), not '$read_data_weekday'." >&2
  exit 2
fi
umask 077
# restic reads --time and prints times in this zone.
export TZ=UTC

stamp=%Y-%m-%dT%H%M%SZ
now=$(date -u +%s)
# BSD date first (deploy/test on a Mac), then GNU (the server).
utc() { date -u -r "$1" "+$2" 2> /dev/null || date -u -d "@$1" "+$2"; }
parse() { date -u -j -f "$stamp" "$1" +%s 2> /dev/null || date -u -d "${1:0:10} ${1:11:2}:${1:13:2}:${1:15:2}" +%s 2> /dev/null; }

fetch() {
  local snapshot=${1:?usage: offsite.sh fetch SNAPSHOT DIR} target=${2:?usage: offsite.sh fetch SNAPSHOT DIR}
  mkdir "$target"
  restic restore "$snapshot" --target "$target/.restic" --quiet
  local sums
  sums=$(find "$target/.restic" -type f -name SHA256SUMS)
  if [ -z "$sums" ] || [ "$(printf '%s\n' "$sums" | wc -l)" -ne 1 ]; then
    echo "Snapshot $snapshot is not one backup folder." >&2
    return 1
  fi
  local name
  name=$(basename "$(dirname "$sums")")
  mv "$(dirname "$sums")" "$target/$name"
  rm -rf "$target/.restic"
  (cd "$target/$name" && sha256sum --check --quiet SHA256SUMS)
  echo "Fetched into $target/$name"
}

if [ "${1:-}" = fetch ]; then
  shift
  fetch "$@"
  exit
fi
[ $# -eq 0 ] || { echo "usage: offsite.sh | offsite.sh fetch SNAPSHOT DIR" >&2; exit 2; }

# The same rule as backup.sh, by the snapshot's own date: never by what is left on this server.
last_expired=$(utc $((now - (keep_days - 1) * 86400)) %F)

snapshots() {
  restic snapshots --json | python3 -c '
import datetime, json, re, sys
for s in json.load(sys.stdin) or []:
    base, offset = re.fullmatch(r"(\S{19})(?:\.\d+)?(Z|[+-]\d\d:\d\d)", s["time"]).groups()
    t = datetime.datetime.fromisoformat(base + ("+00:00" if offset == "Z" else offset))
    print(s["id"], t.astimezone(datetime.timezone.utc).date().isoformat(), *s.get("tags") or [])'
}

failed=0
listing=$(snapshots) || { echo "Off-site: can't read the repository." >&2; exit 1; }

# Deletion first, as in backup.sh. --max-unused 0: no pack keeps a forgotten snapshot's data.
expired=$(printf '%s\n' "$listing" | awk -v last="$last_expired" 'NF && $2 <= last { print $1 }')
if [ -n "$expired" ]; then
  echo "Forgetting $(printf '%s\n' "$expired" | wc -l | tr -d ' ') snapshot(s) dated $last_expired or earlier"
  printf '%s\n' "$expired" | xargs restic forget || failed=1
fi
restic prune --max-unused 0 || failed=1

uploaded=" $(printf '%s\n' "$listing" | awk '{ for (i = 3; i <= NF; i++) printf "%s ", $i }')"
for dir in "$root"/20??-??-??T??????Z; do
  name=${dir##*/}
  [ -d "$dir" ] && [ ! -L "$dir" ] || continue
  epoch=$(parse "$name") && [ "$(utc "$epoch" "$stamp")" = "$name" ] || continue
  [[ ${name:0:10} > $last_expired ]] || continue
  [[ $uploaded == *" $name "* ]] && continue
  if [ ! -f "$dir/SHA256SUMS" ]; then
    echo "Skipping $name: not a finished backup"
    continue
  fi
  if ! (cd "$dir" && sha256sum --check --quiet SHA256SUMS); then
    echo "Not uploading $name: its checksums don't match." >&2
    failed=1
    continue
  fi
  echo "Uploading $name"
  restic backup --quiet --host hopsnop --tag "$name" --time "$(utc "$epoch" '%Y-%m-%d %H:%M:%S')" "$dir" || failed=1
done

# Nightly the structure (a few MB); once a week every pack, downloaded and verified.
if [ "$(date -u +%u)" = "$read_data_weekday" ]; then
  restic check --read-data || failed=1
else
  restic check || failed=1
fi

if [ "$failed" -ne 0 ]; then
  echo "Off-site copy: a step failed (above)." >&2
  exit 1
fi
echo "Off-site copy up to date"
