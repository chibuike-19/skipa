#!/usr/bin/env bash
# Nightly backup (AD §12.6), run by skipa-backup.timer: to each repository in turn (pgBackRest
# backs up to one repository per run), a full backup on Sundays or when that repository has none,
# otherwise a differential. One row in backup_runs per repository, success or not.
#   /srv/skipa/pgbackrest/backup.sh [full|diff|incr]
set -uo pipefail
# shellcheck source=infra/pgbackrest/lib.sh
. "$(dirname "$0")/lib.sh"

requested="${1:-}"
case "$requested" in "" | full | diff | incr) ;; *) echo "type must be full, diff or incr" >&2; exit 2 ;; esac

numbers=1
[ "$(repos)" = local+r2 ] && numbers="1 2"

failed=0
for repo in $numbers; do
  name=local
  [ "$repo" = 2 ] && name=r2
  pgbr() { compose exec -T -u postgres postgres pgbackrest --stanza=skipa --repo="$repo" "$@"; }

  type="$requested"
  if [ -z "$type" ]; then
    info="$(pgbr info --output=json)"
    if [ "$(date -u +%u)" = 7 ] || [[ "$info" != *'"type":"full"'* ]]; then
      type="full"
    else
      type="diff"
    fi
  fi

  started="$(date -u +%FT%T.%3NZ)"
  out="$(pgbr --type="$type" backup 2>&1)"
  status=$?
  finished="$(date -u +%FT%T.%3NZ)"
  echo "$out" | tail -5

  if [ $status -ne 0 ]; then
    message="$(echo "$out" | grep -E 'ERROR|WARN' | tail -3 | tr -d "'\"\\\\" | tr '\n' ' ')"
    record_run "$type" false "$started" "$finished" "$name" "" "" \
      "{\"repo\": $repo, \"exit\": $status, \"error\": \"${message:0:400}\"}"
    failed=1
    continue
  fi

  read -r label size <<<"$(pgbr info --output=json | python3 -c '
import json, sys
b = json.load(sys.stdin)[0]["backup"][-1]
print(b["label"], b["info"]["repository"]["delta"])
' 2>/dev/null || echo " ")"
  record_run "$type" true "$started" "$finished" "$name" "$label" "$size" "{\"repo\": $repo}"
  echo "repo $repo ($name): $type backup $label"
done
exit $failed
