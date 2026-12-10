#!/usr/bin/env bash
# After the webhook storm: how many Paystack events arrived since <start>, how many distinct, and
# how long until the worker had processed them all (pass: < 2 minutes after the last arrived).
#   e2e/k6/drain.sh 2026-12-10T02:00:00Z
set -euo pipefail
start="${1:?usage: $0 <ISO start time>}"
[[ "$start" =~ ^[0-9T:.Z+-]+$ ]] || { echo "bad time" >&2; exit 2; }
host="${STAGING_SSH:-skipa-staging}" # ~/.ssh/config entry, infra/ansible/README.md
q="SELECT count(*), count(DISTINCT dedupe_key), count(*) FILTER (WHERE processed_at IS NULL),
  max(received_at) - min(received_at), max(processed_at) - max(received_at)
  FROM paystack_events WHERE received_at >= '$start'"
for _ in $(seq 1 40); do
  row="$(ssh -o BatchMode=yes "$host" "cd /srv/skipa/compose && docker compose -f staging.yaml \
    --env-file /etc/skipa/compose-staging.env --env-file host.env --env-file release.env \
    exec -T postgres psql -U postgres -d skipa -qtA -F' ' -c $(printf '%q' "$q")")"
  read -r stored distinct pending spread lag <<<"$row"
  echo "$(date -u +%H:%M:%S) stored $stored, distinct $distinct, unprocessed $pending"
  if [[ "$pending" == "0" ]]; then
    echo "drained: arrivals over $spread; the last processed $lag after the last arrival"
    exit 0
  fi
  sleep 15
done
echo "not drained after 10 minutes" >&2
exit 1
