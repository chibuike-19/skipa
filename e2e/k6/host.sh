#!/usr/bin/env bash
# CPU of the staging host while a load test runs: vmstat every 10 s for <minutes>,
# then the average and the busiest sample (branch peak passes under 70% CPU).
#   e2e/k6/host.sh 26 > host-cpu.txt &
set -euo pipefail
minutes="${1:?usage: $0 <minutes>}"
host="${STAGING_SSH:-skipa-staging}" # ~/.ssh/config entry, infra/ansible/README.md
ssh -o BatchMode=yes "$host" "vmstat -n 10 $((minutes * 6))" | awk '
  NR > 2 { busy = 100 - $15; sum += busy; n++; if (busy > max) max = busy;
           print "sample", n, "cpu", busy "%", "run queue", $1; fflush() }
  END { if (n) printf "average cpu %.0f%%, busiest %d%% over %d samples\n", sum/n, max, n }'
