#!/usr/bin/env bash
# Run by hopsnop-alert@.service when a unit fails: posts "UNIT failed on host HOST" to
# HOPSNOP_ALERT_URL, and nothing else (deploy/README.md, Failure alerts).
set -euo pipefail

unit=${1:?usage: alert.sh UNIT}
if ! [[ $unit =~ ^[A-Za-z0-9@._-]+$ ]]; then
  echo "Refused: not a unit name." >&2
  exit 2
fi
if [ -z "${HOPSNOP_ALERT_URL:-}" ]; then
  echo "No alert for $unit: HOPSNOP_ALERT_URL is not set."
  exit 0
fi

message="$unit failed on host $(uname -n)"
# The URL is a secret too: curl's own errors would print parts of it.
if ! curl -q --silent --fail --proto =https,http --max-time 10 --retry 2 \
  --header "Content-Type: text/plain" --data-binary "$message" --output /dev/null \
  "$HOPSNOP_ALERT_URL" 2> /dev/null; then
  echo "Alert for $unit not delivered." >&2
  exit 1
fi
echo "Alert sent: $message"
