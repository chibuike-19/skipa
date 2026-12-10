#!/usr/bin/env bash
# Disk use for the worker's SYS-007 watch (AD §10.5: disk > 90% is critical), every 5 minutes by
# skipa-disk-check.timer. Writes the fuller of / and Docker's data root to host_checks.
set -euo pipefail
# shellcheck source=infra/pgbackrest/lib.sh
. "$(dirname "$0")/../pgbackrest/lib.sh"

read -r pct mount avail <<<"$(df --output=pcent,target,avail -BG / /var/lib/docker 2>/dev/null |
  tail -n +2 | tr -d '%' | sort -rn | head -1)"
[[ "$pct" =~ ^[0-9]+$ ]] || { echo "could not read disk use" >&2; exit 1; }
live_sql "INSERT INTO host_checks (check_key, value, detail, observed_at)
  VALUES ('disk_used_pct', $pct, '$mount: ${avail} free', now())
  ON CONFLICT (check_key) DO UPDATE
    SET value = EXCLUDED.value, detail = EXCLUDED.detail, observed_at = EXCLUDED.observed_at"
echo "disk $pct% used on $mount, $avail free"
