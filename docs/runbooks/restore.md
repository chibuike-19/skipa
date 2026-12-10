# Restore

**Alerts:** SYS-004, SYS-005 · **Targets (AD §12.6, NF-04):** RPO 15 min (≈ 1 min with WAL every
60 s), RTO 1 h · **Tools:** pgBackRest 2.60, stanza `skipa` (`infra/pgbackrest`).

Commands assume the server's compose folder and its three env files:

```bash
cd /srv/skipa/compose
dc() { docker compose -f staging.yaml --env-file /etc/skipa/compose-staging.env \
  --env-file host.env --env-file release.env "$@"; }
dc exec -u postgres postgres pgbackrest --stanza=skipa info     # what can be restored
```

## A. Bad data on a healthy server (a migration, a delete, a bug)

Point-in-time restore of the whole database to just before the mistake. Every write after that
moment is lost, so first decide the time from the logs (Grafana) or the audit log.

1. Stop writers: `dc stop api worker`. Shoppers see the "pay at the till" screen; tell the stores.
2. Note the target time in UTC, e.g. `2026-12-10 14:03:00+00`.
3. Restore over the live data directory (`--delta` reuses unchanged files, so it is quick):

   ```bash
   dc stop postgres
   dc run --rm --no-deps -u postgres postgres pgbackrest --stanza=skipa --delta \
     --type=time --target='2026-12-10 14:03:00+00' --target-action=promote restore
   dc up -d --wait postgres
   ```

4. Check: `dc exec postgres psql -U postgres -d skipa -c 'SELECT pg_is_in_recovery(), now()'`
   (`f`), the rows in question, then `dc up -d --wait` and `/health/ready`.
5. Take a full backup at once: `/srv/skipa/pgbackrest/backup.sh full` (a new timeline begins).

Only one table? Restore into the drill container instead (as `restore-drill.sh` does, with
`--type=time --target=…`) and copy the rows across with `pg_dump -t … | psql`.

## B. The server is gone (or its disk)

Needs the off-site repository on R2 (`infra/pgbackrest/README.md`). Without it there is nothing to
restore from: set R2 up before production.

1. Order a new VPS of the same size in Gravelines (another OVHcloud region if Gravelines is down,
   AD §12.7). Ubuntu 24.04, your SSH key.
2. Add the new server's age key: run the playbook once (it stops and prints the key), put it in
   `.sops.yaml`, `sops updatekeys infra/secrets/*`, commit.
3. Run the playbook with the last good image (`-e api_image=ghcr.io/…:<sha>`), **without**
   `--seed`. It installs the stack and starts an empty Postgres with archiving on. Stop the API and
   the worker before they take traffic: `dc stop api worker`.
4. Restore from R2, then start:

   ```bash
   dc stop postgres
   dc run --rm --no-deps -u postgres postgres sh -c \
     'rm -rf /var/lib/postgresql/18/docker/* && pgbackrest --stanza=skipa --repo=2 --type=default restore'
   dc up -d --wait postgres
   /srv/skipa/compose/deploy.sh <same image>       # migrations are already applied: a no-op
   ```

5. Cloudflare: point `api-staging.skipa.ng` (or production) at the new address. Proxied, so it
   takes effect in about a minute.
6. Check `/health/ready`, the alert centre, one test order; take a full backup.
7. Write the drill or incident up below.

Planned timing (AD §12.6): server 5 min, playbook ≈ 15 min, restore ≈ 10 min for < 10 GB, DNS 1
min: 30–40 min.

## Nightly drill

`skipa-restore-drill.timer` restores the latest backup plus WAL into a throwaway container every
night at 04:00 WAT (from R2 when it exists), checks row counts of the main tables against the live
database, and records the time in `backup_runs`. Super admin → Service health → `backups` shows
the last one; SYS-005 fires if it fails, takes over an hour, or stops running.

## Drill log

| Date | Where | What | Data | Time | Result |
| ---- | ----- | ---- | ---- | ---- | ------ |
