# infra/secrets

Encrypted environment files for servers (brief §15, AD §11.2: SOPS + age). Local development
uses git-ignored plain files from `pnpm local:env` instead.

| File                                                      | Used by                       | Variable names                      |
| --------------------------------------------------------- | ----------------------------- | ----------------------------------- |
| `staging.sops.env`                                        | staging API and worker        | `apps/api/.env.example`             |
| `production.sops.env`                                     | production API and worker     | `apps/api/.env.example`             |
| `compose-staging.sops.env`, `compose-production.sops.env` | Postgres, GlitchTip, Grafana  | `infra/compose/staging.env.example` |
| `origin-staging.sops.json`, `origin-production.sops.json` | Caddy (Cloudflare origin TLS) | `{"cert": "…", "key": "…"}`         |
| `pgbackrest-r2-staging.sops.env` (optional)               | Postgres (off-site backups)   | `infra/pgbackrest/README.md`        |

Brand images use a second R2 bucket, apart from the backups because its custom domain makes the whole
bucket public: staging's is `skipa-storage`, served at `assets-staging.skipa.ng`. Its token reaches
only that bucket. `R2_PUBLIC_BASE_URL` must match `ASSETS_URL` in `deploy-staging.yml` (the web apps'
CSP).

Rules:

- Only encrypted files are committed here. CI (`security` job, `scripts/check-sops-encrypted.sh`)
  fails if any file in this folder lacks SOPS metadata.
- Paystack: test keys (`sk_test_`/`pk_test_`) in staging; live keys only in production. The API
  refuses to start otherwise (`apps/api/src/platform/config.ts`).
- Decryption happens on the server (infra/ansible, role `skipa`) with the server's own age key
  (`/etc/skipa/age.key`, created by the playbook, which prints its public key). Plain values go to
  `/etc/skipa` (root-owned, readable by the `deploy` group) and never pass through CI.

## Recipients

`.sops.yaml` (repo root) lists the age **public** keys allowed to decrypt: the lead's (age 1.4
post-quantum `age1pq1…` key; sops 3.13.3 encrypts to it, tested 6 Dec 2026) and the staging
server's (`/etc/skipa/age.key`, printed by the first playbook run). Production gets its own rule
when its server exists. When a server is rebuilt (for example staging's move from Singapore to
Gravelines), replace its key in `.sops.yaml` and run `sops updatekeys` on each file. The layout:

```yaml
# .sops.yaml
creation_rules:
  - path_regex: ^infra/secrets/.*\.sops\.(env|json)$
    age: >-
      age1lead...,
      age1stagingserver...
```

Then (sops 3.13.3, age 1.3.2) encrypt and delete the plain files:

```bash
sops --encrypt --filename-override infra/secrets/staging.sops.env --input-type dotenv --output-type dotenv staging.env > infra/secrets/staging.sops.env
sops --encrypt --filename-override infra/secrets/compose-staging.sops.env --input-type dotenv --output-type dotenv compose-staging.env > infra/secrets/compose-staging.sops.env
sops --encrypt --filename-override infra/secrets/origin-staging.sops.json origin-staging.json > infra/secrets/origin-staging.sops.json
```
