# infra/pgbackrest

Backups and restore drills (AD §12.6, ADR-18, NF-04). RPO target 15 min (WAL every 60 s gives
≈ 1 min); RTO 1 h.

| File               | What it is                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `Dockerfile`       | `postgres:18.7` plus pgBackRest (`archive_command` runs inside the Postgres container). Built on the server.  |
| `pgbackrest.conf`  | Stanza `skipa`; repo1 on the server, AES-256 encrypted; repo2 (R2) from the environment when set              |
| `backup.sh`        | Nightly backup (`skipa-backup.timer`, 02:00 WAT): full on Sundays or when none exists, else differential      |
| `restore-drill.sh` | Nightly drill (`skipa-restore-drill.timer`, 04:00 WAT): restore into a throwaway container, row counts, timed |
| `lib.sh`           | Shared: compose, psql, `backup_runs` rows                                                                     |

Both scripts write a row to `backup_runs`. The worker's `monitoring.backup_watch` (every 5 min)
raises **SYS-004** (critical) when WAL archiving is more than 10 minutes behind and **SYS-005**
(high) when the last good backup is over 26 h old, the latest backup or drill failed, a drill took
over an hour, or no drill ran for two nights. Super admin → Service health shows a `backups` row.

infra/ansible installs all of it: builds the image, starts Postgres with archiving on, runs
`stanza-create` and `check`, installs the timers.

## By hand on the server

```bash
# As deploy (the timers do the same); the scripts are not executable on the server.
bash /srv/skipa/pgbackrest/backup.sh full          # or diff
bash /srv/skipa/pgbackrest/restore-drill.sh        # --repo=1 (server) or --repo=2 (R2)
cd /srv/skipa/compose && docker compose -f staging.yaml --env-file /etc/skipa/compose-staging.env \
  --env-file host.env --env-file release.env exec -u postgres postgres pgbackrest --stanza=skipa info
systemctl list-timers 'skipa-*'
```

## The encryption passphrase

`PGBACKREST_CIPHER_PASS` in `infra/secrets/compose-<env>.sops.env`. Every backup and archived WAL
segment is encrypted with it: without it the backups are useless. Keep a copy in the lead's
password manager, apart from the SOPS keys. The R2 copy has its own,
`PGBACKREST_REPO2_CIPHER_PASS` in `pgbackrest-r2-<env>.sops.env`: keep that one too.

Postgres reaches R2 over its own `backup` network (`infra/compose`): outbound only, no published
port, and no other container on it. The database network stays internal.

## Off-site copy on Cloudflare R2 (the lead)

repo1 lives on the same server as the database, so it does not survive losing the server. For
that, repo2 on R2:

1. Cloudflare → R2 → create the bucket `skipa-backups` (location hint: Western Europe, no
   jurisdiction: that changes the endpoint). Private: no custom domain, `r2.dev` off.
2. R2 → Manage API tokens → **Object Read & Write**, limited to that bucket. Note the access key
   ID, the secret and the account's S3 endpoint `https://<account id>.r2.cloudflarestorage.com`.
3. Encrypt the settings into `infra/secrets/pgbackrest-r2-staging.sops.env` (see
   `infra/secrets/README.md` for `sops -e`):

   ```dotenv
   PGBACKREST_REPO2_TYPE=s3
   PGBACKREST_REPO2_PATH=/staging
   PGBACKREST_REPO2_S3_BUCKET=skipa-backups
   PGBACKREST_REPO2_S3_ENDPOINT=<account id>.r2.cloudflarestorage.com
   PGBACKREST_REPO2_S3_REGION=auto
   PGBACKREST_REPO2_S3_URI_STYLE=path
   PGBACKREST_REPO2_S3_KEY=<access key id>
   PGBACKREST_REPO2_S3_KEY_SECRET=<secret>
   PGBACKREST_REPO2_CIPHER_TYPE=aes-256-cbc
   PGBACKREST_REPO2_CIPHER_PASS=<another openssl rand -base64 48>
   PGBACKREST_REPO2_RETENTION_FULL_TYPE=time
   PGBACKREST_REPO2_RETENTION_FULL=30
   PGBACKREST_REPO2_BUNDLE=y
   ```

   Bundling matters: without it every small file is its own upload, and staging's first full
   backup took 30 min instead of 32 s (14 Dec 2026).

4. Run the playbook. It writes `/etc/skipa/pgbackrest-r2.env`, restarts Postgres with it and runs
   `stanza-create` and `check` for both repositories; from then on WAL goes to both, the nightly
   drill restores from R2, and the next backup is a full one on R2.

AD §12.6 also wants 12 monthly fulls kept; pgBackRest keeps one retention policy per repository,
so that needs a third repository (or an R2 lifecycle copy) when production is set up.
