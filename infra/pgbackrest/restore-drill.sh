#!/usr/bin/env bash
# Nightly restore drill (AD §12.6, NF-04), run by skipa-restore-drill.timer and by hand for the
# timed H1 drill. Restores the latest backup plus the archived WAL into a throwaway container from
# the same image (no network unless the copy is on R2), promotes it, and checks row counts against
# the live database. The time from start to a restored database answering queries is recorded in backup_runs; the
# worker alerts if it fails or takes longer than the 1 h RTO (SYS-005).
#   /srv/skipa/pgbackrest/restore-drill.sh [--repo=2]
set -uo pipefail
# shellcheck source=infra/pgbackrest/lib.sh
. "$(dirname "$0")/lib.sh"

# The off-site copy when there is one: that is the restore a lost server needs.
repo=1
[ "$(repos)" = local+r2 ] && repo=2
case "${1:-}" in
  --repo=1) repo=1 ;;
  --repo=2) repo=2 ;;
  "") ;;
  *) echo "usage: $0 [--repo=1|--repo=2]" >&2; exit 2 ;;
esac
name="skipa-restore-drill"
image="$(compose config --images postgres 2>/dev/null | head -1)"
project="$(compose config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["name"])')"
tables="organisations users orders order_items payment_attempts receipts paystack_events exit_checks"

started="$(date -u +%FT%T.%3NZ)"
t0=$(date +%s)
fail() {
  local finished; finished="$(date -u +%FT%T.%3NZ)"
  echo "restore drill failed: $1" >&2
  record_run restore_drill false "$started" "$finished" "$([ "$repo" = 2 ] && echo r2 || echo local)" "" "" \
    "{\"repo\": $repo, \"error\": \"$(echo "$1" | tr -d "'\"\\\\" | head -c 400)\"}"
  docker rm -f "$name" >/dev/null 2>&1
  docker volume rm "$name" >/dev/null 2>&1
  exit 1
}

counts() { # psql function: "table count" per line
  local q="" t
  for t in $tables; do q="$q SELECT '$t', count(*) FROM $t UNION ALL"; done
  "$@" "${q% UNION ALL}"
}

# Everything committed before this moment must come back: count, then close the WAL segment and
# wait until it is archived.
before="$(counts live_sql)" || fail "could not count live rows"
segment="$(live_sql "SELECT pg_walfile_name(pg_switch_wal())")" || fail "could not switch WAL"
for _ in $(seq 1 60); do
  archived="$(live_sql "SELECT last_archived_wal FROM pg_stat_archiver")"
  [[ "$archived" > "$segment" || "$archived" == "$segment" ]] && break
  sleep 2
done
[[ "$archived" > "$segment" || "$archived" == "$segment" ]] || fail "WAL $segment not archived within 2 minutes"

docker rm -f "$name" >/dev/null 2>&1
docker volume rm "$name" >/dev/null 2>&1
env_args=()
while IFS= read -r line; do env_args+=(-e "$line"); done < <(compose exec -T postgres env | grep '^PGBACKREST_')
# No network for the local repository; R2 needs one (Docker cannot add it to a "none" container).
network=none
[ "$repo" = 2 ] && network=bridge
docker run -d --name "$name" --network "$network" --user postgres \
  -v "$name:/var/lib/postgresql" -v "${project}_backups:/var/lib/pgbackrest:ro" \
  "${env_args[@]}" --entrypoint sleep "$image" infinity >/dev/null || fail "could not start the drill container"

docker exec "$name" pgbackrest --stanza=skipa --repo="$repo" --pg1-path=/var/lib/postgresql/18/docker \
  --archive-mode=off --log-level-console=warn restore || fail "pgbackrest restore failed"
docker exec -d "$name" postgres -D /var/lib/postgresql/18/docker -c archive_mode=off \
  -c listen_addresses='' -c shared_buffers=128MB || fail "postgres did not start"
for _ in $(seq 1 600); do
  state="$(docker exec "$name" psql -U postgres -d skipa -qtA -c 'SELECT pg_is_in_recovery()' 2>/dev/null)"
  [ "$state" = f ] && break
  sleep 1
done
[ "$state" = f ] || fail "the restored database did not finish recovery in 10 minutes"
t1=$(date +%s)
finished="$(date -u +%FT%T.%3NZ)"

drill_sql() { docker exec "$name" psql -U postgres -d skipa -v ON_ERROR_STOP=1 -qtA -c "$1"; }
after="$(counts drill_sql)" || fail "could not count restored rows"
label="$(docker exec "$name" pgbackrest --stanza=skipa --repo="$repo" info --output=json | \
  python3 -c 'import json,sys; print(json.load(sys.stdin)[0]["backup"][-1]["label"])')"
docker rm -f "$name" >/dev/null
docker volume rm "$name" >/dev/null

detail="$(python3 - "$before" "$after" "$repo" "$((t1 - t0))" "$segment" <<'PY'
import json, sys
before = dict(l.split("|") for l in sys.argv[1].splitlines() if l)
after = dict(l.split("|") for l in sys.argv[2].splitlines() if l)
short = {t: [int(before[t]), int(after.get(t, -1))] for t in before if int(after.get(t, -1)) < int(before[t])}
print(json.dumps({"repo": int(sys.argv[3]), "seconds": int(sys.argv[4]), "walTarget": sys.argv[5],
                  "rows": {t: int(after.get(t, -1)) for t in before}, "missing": short}))
PY
)"
ok=true
[[ "$detail" == *'"missing": {}'* ]] || ok=false
record_run restore_drill "$ok" "$started" "$finished" "$([ "$repo" = 2 ] && echo r2 || echo local)" "$label" "" "$detail"
echo "restore drill from repo $repo ($label): $((t1 - t0)) s, ok=$ok"
echo "$detail"
[ "$ok" = true ]
