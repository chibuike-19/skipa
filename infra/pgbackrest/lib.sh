# shellcheck shell=bash
# Shared by backup.sh and restore-drill.sh: run compose and psql the way deploy.sh does.
env_name="${SKIPA_ENV:-staging}"
export SKIPA_SECRETS_DIR="${SKIPA_SECRETS_DIR:-/etc/skipa}"
compose_dir="${SKIPA_COMPOSE_DIR:-/srv/skipa/compose}"

# Extra compose files, space-separated, as in deploy.sh (only for trying this on a laptop).
extra_files="${SKIPA_COMPOSE_EXTRA:-}"

compose() {
  local files=(-f "$env_name.yaml") f
  for f in $extra_files; do files+=(-f "$f"); done
  (cd "$compose_dir" && docker compose "${files[@]}" \
    --env-file "$SKIPA_SECRETS_DIR/compose-$env_name.env" \
    --env-file host.env --env-file release.env "$@")
}

# psql as the superuser in the running Postgres container; tuples only, '|' separated.
live_sql() {
  compose exec -T postgres psql -U postgres -d skipa -v ON_ERROR_STOP=1 -qtA -c "$1"
}

repos() {
  # shellcheck disable=SC2016 # expands inside the container, not here
  if compose exec -T postgres sh -c 'test -n "${PGBACKREST_REPO2_TYPE:-}"'; then
    echo local+r2
  else
    echo local
  fi
}

# One row in backup_runs (read by the worker's backup watch, SYS-005).
record_run() { # kind ok started_at finished_at repo label size detail_json
  live_sql "INSERT INTO backup_runs (kind, ok, started_at, finished_at, repo, label, size_bytes, detail)
    VALUES ('$1', $2, '$3', '$4', '$5', NULLIF('$6', ''), NULLIF('$7', '')::bigint, \$json\$$8\$json\$::jsonb)"
}
