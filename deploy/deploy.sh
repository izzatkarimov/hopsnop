#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# The purge, backup and off-site timers take the same lock.
exec 9> "${HOPSNOP_LOCK:-/run/lock/hopsnop.lock}"
flock 9

if [ -n "$(docker compose ps --quiet --status running postgres)" ]; then
  ./backup.sh
fi

if [ "${1:-}" != "--no-pull" ]; then
  git pull --ff-only
fi

docker compose build
# Run first, or `up` would remove the old API before a migration fails.
docker compose run --rm migrate
docker compose up --detach --wait --remove-orphans
# A plain prune would also remove images pulled by digest, like postgres.
docker image prune --force --filter "label=com.docker.compose.project=${COMPOSE_PROJECT_NAME:-hopsnop}" > /dev/null
echo "Deployed $(git rev-parse --short=12 HEAD)"
