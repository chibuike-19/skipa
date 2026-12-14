# Backend progress

Updated at the end of every working session: done, next, blocked. Times are WAT.

## 2026-11-26

### Done

- Read the backend brief in full and AD §1, §5, §6, §7, §10, §12.3–12.5 and §17. Posted the plan for
  the repository setup and M0. The lead answered the questions:
  - Pack placement: use the lead's table. I moved only the backend's files.
  - GitHub: hand over a local branch for the lead to push.
  - Generated contract matches the agreed file in meaning, not byte for byte.
  - M0 seed leaves out the 30 days of activity; each milestone seeds its own area.
  - Staging: I write the playbook and the compose file; provisioning waits for access.
- PR 1, repository setup (`chore/SKP-0-bootstrap`): monorepo root (pnpm 12.23.0 workspaces,
  Turborepo 2.11.13, Node 24), `packages/config` (ESLint typescript-eslint strict type-checked,
  Prettier, TypeScript base config with `strict` and `noUncheckedIndexedAccess`, Vitest, commitlint),
  skeleton folders for both agents, CODEOWNERS, PR template, `ci.yml`, pack files placed.
  `format:check`, `lint`, `typecheck` and `test` pass locally on Node 24.22.3. CI has not run on
  GitHub yet because there is no remote.
- ADR-32: TypeScript 7.0.2 for type-checking, 6.0.3 only as the typescript-eslint parser.

### Next (M0, one PR each)

1. Database: dev compose (Postgres 18.7), migration `0000_init` from `db/schema.sql`, Drizzle
   schema, invariant tests (append-only, partial unique indexes, RLS isolation DM-04).
2. Platform plumbing: config, logger with redaction, request IDs, errors, idempotency, RLS
   transaction helper, Postgres-backed rate limits, SSE hub, queue, health endpoints.
3. `packages/domain`: `money.ts`, `time.ts`.
4. `packages/contracts`: Zod schemas for 177 operations and 148 schemas, `errors.ts`, `events.ts`,
   `contract:build` / `contract:check`.
5. Full CI: integration tests, contract check, Gitleaks, Semgrep, `pnpm audit`, Trivy;
   `.env.example`; SOPS layout.
6. Seed (without the 30 days of activity).
7. Staging playbook and compose file.

### M0 status (26 Nov 2026, second session)

All eight M0 PRs are on GitHub as a stack. Merge in this order; after each squash-merge I
rebase the next branch onto `main` and retarget it:

| Order | PR  | Branch                         | What                                                                     |
| ----- | --- | ------------------------------ | ------------------------------------------------------------------------ |
| 1     | #1  | `chore/SKP-0-bootstrap`        | Monorepo, tooling, CI                                                    |
| 2     | #2  | `feat/SKP-1-db`                | Migration 0000, Drizzle, invariant tests                                 |
| 3     | #3  | `feat/SKP-2-domain-money-time` | `money.ts`, `time.ts`                                                    |
| 4     | #4  | `feat/SKP-3-platform`          | Platform plumbing, health routes                                         |
| 5     | #7  | `feat/SKP-4-contracts`         | Zod contract, `contract:check` (label: contract-change, formatting only) |
| 6     | #5  | `ci/SKP-5-security-scans`      | Gitleaks, Semgrep, Trivy, audit, SOPS                                    |
| 7     | #6  | `feat/SKP-6-seed`              | Seed data, PII crypto                                                    |
| 8     | new | `feat/SKP-7-staging-infra`     | Image, staging stack, Ansible, deploy                                    |

- PRs 1–7: done, CI green on GitHub.
- PR 8: done except what needs real servers. API image 96 MB compressed; staging compose
  (Caddy, API, Postgres, GlitchTip 7, Loki, Alloy, Grafana) deployed end to end on local
  Docker with `deploy.sh` (migrate, seed, health checks through Caddy over TLS); Ansible
  playbook passes syntax check and ansible-lint; `deploy-staging.yml` builds, scans and pushes
  the image on every merge and deploys once `STAGING_HOST` is set.
- Decision: pg-boss is deferred to M1, where the first jobs arrive. `/health/ready` reports the
  queue as `not_installed`.

## 2026-11-26 (third session)

### Done

- Fixed PR #1 CI: `actions/setup-node@v5` turns on its pnpm cache when `package.json` has
  `packageManager` and calls pnpm before corepack installs it. `package-manager-cache: false`
  on every setup-node step (we cache the store ourselves).
- Pushed PRs 2–7 and fixed what CI found on GitHub: `turbo.json` formatting in the db commit;
  the contract job's Python tools (a venv, since `python3 -I` skips user site-packages); PR
  title case for commitlint; the PR-title check now re-runs on title edits; GitGuardian and
  Gitleaks false positives removed at the source (fake keys built at runtime from the first
  commit, so `.gitleaksignore` is gone; `ggignore` on a compose variable reference); and one
  real Semgrep finding: AES-GCM now sets `authTagLength` explicitly.
- PR 8 (staging infra), see table above. Bug found and fixed on the way: `db:seed` refused to
  run whenever `NODE_ENV=production`, which every deployed container uses, so staging could never
  be seeded. It now allows `APP_ENV` local, test or staging only (config already refuses
  `APP_ENV=production` without `NODE_ENV=production`). AD §7.5 says "refuses when
  `NODE_ENV=production`"; the intent (never in production) is unchanged.
- Docker's published ports skip ufw, so Caddy runs on the host network and the API listens on
  127.0.0.1 only; ufw then really limits 80/443 to Cloudflare.

### Next

- M1 (identity, tenancy, catalogue, check-in) once the M0 stack is merged.
- Staging provisioning as soon as access arrives (see Blocked).

### Questions for the lead (default if no answer by 30 Nov 2026)

- RLS covers only the 46 tables `schema.sql` lists. These tables also hold tenant data but have no
  RLS: `users`, `staff_invites`, `faqs`, `notifications`, `alerts`, `exports`, `error_events`,
  `pii.visited_stores`, `pii.consents`, `pii.data_requests`, `audit.*`, `analytics.events`.
  Default: keep the agreed list; repositories enforce scope. In M1 I propose policies that allow
  NULL organisation_id where it is needed.
- `/docs` OpenAPI UI needs `@fastify/swagger-ui`, which is not in the approved stack. Default: no
  UI; serve the YAML file.
- Draft user copy for SYS-409/410/426/429/003 (in errors.ts) needs the frontend's review.

- **Standard categories:** the AD and brief say 10; PRD v2.0 §7.2 lists 9 (v1.0 lists 6).
  Which is the tenth (design canvas?)? Default: seed the 9 from PRD v2.0; the list is super
  admin data, so adding one later is a data change.
- **Fixture barcodes:** all three barcodes in `catalogue.json` have invalid EAN-13 check digits.
  The brief asks for valid ones and for seed values to match fixtures. Default: the seed reuses
  the fixture barcodes for those three products; every generated barcode is valid. The frontend
  agent owns the fixtures; worth fixing there.
- **Templates and FAQs:** the seed should include notification templates v1 and 30 platform FAQs,
  but no document gives their text. Default: templates arrive with the milestone that sends each
  message; FAQs with the support module (M4), from text you or the canvas provide.

### Blocked

- **CODEOWNERS handles.** Question: which GitHub users or teams are the lead, the backend agent and
  the frontend agent? Default if unanswered by 30 Nov 2026: the placeholders stay, and "Require
  review from Code Owners" stays off until they're replaced.
- **SOPS recipients:** question: what are the age public keys (lead, staging server, production
  server)? Default: the layout and guard are in place; no encrypted files until the keys arrive.
- **Staging provisioning** needs: a Hetzner CPX22 (Ubuntu 24.04) with your root SSH key; DNS for
  `api.staging.skipa.ng` on Cloudflare with a Cloudflare origin certificate; your age public key;
  your SSH admin addresses and public key. Steps: `infra/ansible/README.md`. Default (agreed):
  M0 reports staging as not provisioned.
- **How CI reaches SSH for deploys.** The AD allows port 22 from admin addresses only, but GitHub
  runners have no fixed addresses. Options: (a) Hetzner Cloud Firewall API in the workflow opens
  22 to the runner's address for the deploy and closes it after (no new vendor; needs an
  `HCLOUD_TOKEN` secret); (b) Tailscale (new vendor); (c) 22 open to all with keys only and
  fail2ban (weakens §12). Default if unanswered by 30 Nov 2026: (a); the deploy job stays off
  until `STAGING_HOST` is set, so nothing is exposed meanwhile.

### Contract

- PR #7 (`contract-change`, formatting only): `api/openapi.v1.yaml` is now generated from
  `packages/contracts`; same meaning as the agreed file (checked by `scripts/contract_diff.py`),
  different layout. The frontend agent should confirm their client generation still works.

## 2026-11-28

### Done

- M0 is merged (PRs #1–#14); the frontend's F0 is merged too (#15–#19).
- M1 plan, one PR each, all based on `main`:

  | Order | Branch                           | What                                                                           |
  | ----- | -------------------------------- | ------------------------------------------------------------------------------ |
  | 1     | `feat/SKP-8-queue-notifications` | pg-boss queue and worker, SMS (Africa's Talking + Termii) and email (Resend)   |
  | 2     | `feat/SKP-9-identity`            | Devices, codes, registration with consents, sessions, auth hook, RBAC map      |
  | 3     | `feat/SKP-10-staff-invites`      | Staff invites (7 days, single use), staff list, invite email                   |
  | 4     | `feat/SKP-11-tenancy`            | Organisations, branches, settings, QR codes, feature flags                     |
  | 5     | `feat/SKP-12-catalogue`          | generic_csv import, mapping, readiness, snapshot with ETag                     |
  | 6     | `feat/SKP-13-shopping`           | Store search, check-in, cart quotes, unknown barcodes, sessions.timeout, tours |

- SKP-8 (queue and notifications):
  - pg-boss 12.39.0. `pnpm db:migrate` installs or upgrades the `pgboss` schema as the owner,
    creates every queue listed in `platform/queue.ts` with the retries and timeouts of brief §8,
    and grants both runtime roles. The API starts an enqueue-only instance; `src/worker.ts` runs
    the jobs as `skipa_platform`. Jobs are enqueued inside the caller's transaction (rollback test).
  - `notifications.send_sms`: Africa's Talking, Termii failover on any send error (NOTIF-003),
    NOTIF-002 after the last retry; permanent errors are not retried; the staging allow-list.
  - `notifications.send_email`: Resend with the notification id as idempotency key; budget guard
    (critical may use the 40/day reserve; normal and bulk are held at limit − reserve, NOTIF-004).
  - Message content (phone, email, code, link) is rendered at enqueue time and travels sealed with
    AES-256-GCM in the job payload; finished jobs are deleted after an hour. No clear-text personal
    data in `notifications` or `pgboss.job` (tested).
  - Templates v1 (`shopper_code`, `staff_code`, `admin_code`, `staff_invite`) are built into the
    code so production can send without seed data; an active row in `notification_templates` wins.
  - `/health/ready` now reports the queue; `worker` service added to the staging stack.
  - ESLint now enforces the module rules of brief §4 (service.ts without Fastify, only repo.ts
    imports the schema, only identity and privacy touch `pii.*`).
- Decision (implementation only): held email is re-queued by the same job with `startAfter` the
  next 06:00 WAT instead of a separate `notifications.email_budget_release` cron; same behaviour.

### Next

- SKP-9 identity. Delivery-report webhooks (Resend, SMS) and the "no report in 60 s → Termii"
  rule come with SKP-9, where codes are first sent.

### Blocked

- Unchanged from 26 Nov (CODEOWNERS handles, SOPS recipients, staging provisioning, CI SSH path).
  The defaults stated there apply from 30 Nov 2026.

### SKP-9 identity (28 Nov, later)

- SKP-8 merged as #20. SKP-9 is on `feat/SKP-9-identity`, based on `main`.
- Built: `POST /v1/devices`; `POST /v1/auth/otp` (+ `/verify`); `POST /v1/auth/register`;
  `GET /v1/auth/session`; sign-out; exit hand-over; my sessions (list, revoke); super admin
  second step (enrol, verify); `GET /v1/auth/invites/{token}`; `GET` and `PATCH /v1/me`.
- `platform/auth.ts`: device token, Bearer or per-surface `__Host-skipa_<app>` cookie, idle and
  absolute timeouts, `requireSession` / `requireStaff` / `requirePermission`, and
  `X-Skipa-Client` required on every mutating `/v1` request (CSRF).
- `platform/route.ts`: routes are registered from the contract operations, so request validation
  and response serialisation use the contract's own Zod objects.
- `packages/domain/rbac.ts`: roles, permissions (AD §6.3 names), who may invite whom.
- Migration `0003`: `otp_challenges.user_id` and `destination_enc` (see question 1).
- Server analytics: `registration_completed`, `returning_sign_in_completed`,
  `staff_invite_accepted` (savepoint, never breaks the flow).
- Tests: 41 integration tests named after the ACs (SH-05–08, RB-02, RB-06, SA-01, NF-11, NF-27,
  NF-28), stable over repeated full runs.

#### Questions (default if no answer by 2 Dec 2026)

1. **Data protection (brief §19).** Registration needs the phone number after the code is
   verified, but `otp_challenges` kept only an HMAC. Migration 0003 adds `destination_enc`
   (AES-256-GCM, shopper_register only, cleared when the code is used, gone with the 10-minute
   challenge) and `user_id` (staff challenges). Default: keep it.
2. **Contract gaps (frontend agent, contract-change if wanted):**
   - "I've used Skipa before" with a number that has no account: the code is checked first, then
     `404 SYS-404`. An additive field such as `next: "register"` would let the app switch to
     registration. Default: 404.
   - `OtpRequest` has no field for a Turnstile token, so the "Turnstile after 2 code requests per
     device" check (brief §12) is not built. Default: add an optional `turnstileToken` in a
     contract-change PR when the frontend is ready.
   - `GET /v1/auth/session` returns `StaffMe`; a shopper session gets `403 AUTH-005` (the shopper
     app uses `GET /v1/me`).
3. **Mock permission strings** (`live.view`, `refunds.decide`, `platform.all`) differ from AD §6.3
   (`live.read`, `refunds.approve`, …). `@skipa/domain/rbac` is now the single source; the
   frontend mocks should import it.
4. **Absolute session lifetimes** (the AD gives idle times only): shopper 365 days, exit 24 h,
   store 7 days, admin 12 h (AD). Store idle is fixed at 8 h until branch settings exist.

#### Not in SKP-9

- Delivery-report webhooks → SKP-14 (next). Staff invite creation → SKP-10.
- `claimGuestStars` (stars, M4); exit heartbeat (M3); Telegram copy of the new-device notice (M6).
- TOTP is written on `node:crypto` (checked against the RFC 6238 vectors) instead of otplib.

### SKP-14 delivery-report webhooks (28 Nov, later)

- SKP-9 merged as #21. SKP-14 on `feat/SKP-14-delivery-webhooks`, based on `main`.
- `POST /v1/webhooks/resend`: Svix signature on the raw body (5-minute tolerance, checked
  against the Svix reference vector); delivered → `delivered`; bounced → `failed` NOTIF-005;
  hard bounce or complaint → address suppressed, and later email to it is not sent.
- `POST /v1/webhooks/sms/{africastalking|termii}?secret=…`: shared secret (timing-safe);
  delivered / failed / interim statuses mapped per provider.
- 60-second rule: after a code SMS from Africa's Talking, `notifications.sms_delivery_check` runs
  60 s later and resends through Termii if the code was not delivered or the report was a
  failure (NOTIF-003). A Termii failure is final (NOTIF-002).
- Migration `0004`: `email_suppressions` (HMAC of the address only, reason) and an index on
  `notifications (provider, provider_message_id)`.
- Provider set-up for staging (when provisioned): Resend webhook to
  `https://api.staging.skipa.ng/v1/webhooks/resend`; Africa's Talking and Termii delivery
  reports to `https://api.staging.skipa.ng/v1/webhooks/sms/<provider>?secret=<SMS_WEBHOOK_SECRET>`.

#### Question (default if no answer by 2 Dec 2026)

- `email_suppressions` keeps an HMAC of bounced or complaining addresses indefinitely (it is
  what stops us emailing them). Default: no expiry; removed when the shopper or staff member's
  data is deleted (privacy jobs, M6).

### SKP-10 staff invites (28 Nov, later)

- SKP-14 merged as #22. SKP-10 on `feat/SKP-10-staff-invites`, based on `main`.
- Store · Staff: `GET /v1/store/staff`, `POST /v1/store/staff/invites` (Idempotency-Key),
  resend, cancel, `PATCH` (suspend/reactivate, role, branches; reason required) and `DELETE`.
- Rules: managers invite and manage exit checkers and managers sharing one of their branches;
  head office any store role in the organisation; an exit checker has exactly one branch; head
  office admins have none. 30 invites per organisation per hour. Changes that alter access end
  the person's sessions at once; every action is in `audit.audit_log` (before, after, reason).
- Invite link: `<EXIT_APP_URL>/invite/<token>` for exit checkers, `<STORE_APP_URL>/invite/<token>`
  for the others; 7 days, single use; resend replaces the link. `invites.expire` runs hourly
  (first cron job: `SCHEDULES` in `platform/queue.ts`, registered by the worker in WAT).
- `StaffService.assertCanInviteSkipaTeam`: AUTH-010 while the second step is off and a super admin
  exists. The admin users endpoints that call it come with M6.
- New config: `STORE_APP_URL`, `EXIT_APP_URL` (required). **Staging secrets need
  `STORE_APP_URL=https://stores.staging.skipa.ng` and `EXIT_APP_URL=https://exit.staging.skipa.ng`**
  (or the agreed staging hostnames) when the SOPS file is created.

#### Decided (lead, 28 Nov 2026)

- **One account per email: confirmed.** An email that already has a Skipa account (any organisation) cannot be invited: one account
  per email, as `users.email` is unique. The error is `SYS-400` with
  `details: {field: "email", reason: "already_registered" | "already_invited"}`, so the frontend
  can show it under the field without a new catalogue code. Default: keep it.

#### Lead answers, 28 Nov 2026

- One account per email across Skipa: confirmed (see SKP-10).
- Staging: no server or domain yet. `STORE_APP_URL` / `EXIT_APP_URL` (and the rest of the staging
  secrets) wait for provisioning; staging stays reported as not provisioned.

### SKP-11 tenancy (28 Nov, later)

- SKP-10 merged as #23. SKP-11 on `feat/SKP-11-tenancy`, based on `main`.
- Store · Settings: `GET`/`PATCH /v1/store/branches/{id}/settings` (CS-06), `switch-off` /
  `switch-on` (SD-03, Idempotency-Key), `GET`/`POST …/qr-codes`, `GET /v1/store/qr-codes/{id}/sign.pdf`.
- `packages/domain/settings.ts`: every exposed setting with its permission group
  (`settings.flagging|limits|channels.update`, AD §6.3) and allowed range; random check rate
  1/2/5/10/15/20 only (EX-11); at least one payment channel stays on (PY-11). The dashboard can use
  the same rules for its forms.
- Settings changes log only what changed (before/after/reason); a random-rate change emits
  `random_check_rate_changed`. Switching logs and emits `branch_switched_off/on` (`by_role` only;
  the typed reason stays out of analytics).
- Public store page (`BranchPublic`): organisation's published branding, else Skipa's default
  look from tokens.css (BR-07). Used by switch-off/on now and by `GET /v1/branches/{id}` in SKP-13.
- QR codes `QR-<branch>-<3 letters>-<nn>` from the location label; the QR encodes
  `<SHOPPER_APP_URL>/q/<code>`; `scans7d` counts check-ins from that code. A4 sign PDF (pdfkit +
  qrcode, approved stack): store name in brand colour, standard black-on-white QR, "Powered by Skipa".
- Feature flags: `TenancyService.flag(key, {organisationId, branchId, subjectId})` with rollout by
  organisation, branch or a stable percentage. Admin flag endpoints come with M6.
- New config `SHOPPER_APP_URL` (staging value waits for the domain, like the other app URLs).

#### Choices made (tell me if any should change)

- Setting ranges (e.g. cart value ₦1,000–₦5,000,000, session timeout 15–240 min, weight tolerance
  0.5–20 %) are guard rails I chose; the schema only fixed the defaults. They live in one table in
  `packages/domain/settings.ts`.
- Managers can read settings but not change them; changing needs head office (AD §6.3).
  Managers can switch their own branches off and on, and add QR codes.

### SKP-12 catalogue (28 Nov, later)

- SKP-11 merged as #24. SKP-12 on `feat/SKP-12-catalogue`, based on `main`. Split: the POS
  product import (PosConnector, `generic_csv`, `mock_pos`, sync) is SKP-15, next.
- `packages/domain/catalogue.ts`: readiness order (missing barcode, sold by weight, variable
  price, missing weight, till-only, category off, stale price), scanner status, GS1 check digits
  (imports only), and the check-level floor.
- Store · Catalogue: categories (list with readiness, custom create, rename/move/raise level,
  per-branch switch), products (list with search/filter/cursor, extra checks, till-only, weight,
  category), weights CSV import (202 + `pos.import_file`). Audit on every change (CT-09).
- Shopper: `GET /v1/branches/{id}/catalogue` serves the stored gzip snapshot with a strong ETag;
  `If-None-Match` or `sinceVersion` → 304 (SH-11). Snapshots are versioned per branch and only
  rebuilt when content changes; `catalogue.rebuild_snapshot` is debounced 30 s per branch;
  `catalogue.stale_price_check` every 15 min.
- Seeded data: ~1,300 products per branch → ~48 KB gzip, built in 20–30 ms.
- Platform: small multipart and CSV readers (no new dependency); query parameters typed as
  numbers or booleans in the contract are converted from text before validation.

#### Decisions to confirm (default if no answer by 2 Dec 2026)

1. **Check-level floor (CT-03).** A product needs extra checks if it is marked extra checks or
   comes from a _standard_ category whose level is extra (e.g. Alcoholic drinks). Moving such a
   product out sets its own `extra_checks` flag, so the requirement travels with it; custom
   categories do not pass "extra" on to ordinary products. Default: keep.
2. **Check digits.** Readiness only needs a barcode in the stored format; GS1 check digits are
   enforced on imported files. The mock fixture barcodes fail the check (noted 26 Nov) and stay
   sellable. Default: keep.
3. **Local data ages.** Seeded prices are older than 24 h after a day, so most products show "price
   updating" until SKP-15's POS sync refreshes them (or the database is re-seeded).

### SKP-15 POS product import (29 Nov)

- On `feat/SKP-15-pos-import`, branched from SKP-12 (#25, not yet merged) and targeting `main`;
  the PR includes #25's commit until that merges.
- Shared format `packages/domain/pos.ts` (PosProduct, PosSale, PosRefund, PosPostResult as AD §6.7)
  and `posProductProblem` (row checks; GS1 check digit for files only).
- `integrations/pos/`: `PosConnector` interface, `generic_csv` (product files, spec in
  `docs/pos/generic_csv.md`, optional `variable_price` / `sold_by_weight` columns), `mock_pos`
  (serves the seed's catalogue for `config.seedOrganisation`; `MockPosState` for price/stock
  changes, removed and added products, and outages), registry (`mock_pos` is left out when
  `APP_ENV=production`).
- New module `modules/pos`: 5-minute `pos.pull_catalogue` (cron fans out one job per API-mode
  organisation, one at a time per organisation; failures are recorded as `POS-002` sync runs and
  the next run retries), product file upload (`uploadPosFile`, 202) and list (`listPosFiles`),
  health (`getPosHealth`: mode, connector, status, last sync/success, failures in 24 h;
  `pendingPostings` 0 until M5). A live connection whose pull fails is marked `failing` and goes
  back to `live` on the next success. `pos.import_file` now routes product files here and weights
  files to the catalogue.
- Catalogue sync (`modules/catalogue/sync.ts`, pure, plus bulk upserts): match on
  `pos_product_id`; the POS owns name, barcode, department, variable price, sold by weight; the
  store keeps weight, extra checks, till-only and category. New products go to their department's
  mapped category, otherwise none (off the shopper catalogue until placed). `active=false` →
  `deleted_in_pos`. Every confirmed price is fresh again; changed or new prices are appended to
  `product_price_history`. Snapshots rebuild (debounced).
- Seed: `pos_connections` (Adunni `mock_pos` API mode, Harbour `generic_csv` file mode, both live,
  config encrypted) and department → category mappings. Re-running `pnpm db:seed` adds them.
- Local smoke: the first pull refreshed all 2,606 stale Adunni prices in 80 ms; an identical pull
  changes nothing (60 ms); the Lekki snapshot rebuilt in 26 ms. This closes SKP-12 note 3 once the
  worker runs.
- Tests: 24 new unit tests (connectors, sync plan, domain row checks); 13 POS integration tests
  (pull, PO-02 price change visible in the snapshot, identical pull, PO-10 till-only, removal,
  2-hour outage and recovery with no duplicate history, scheduling, file import with line errors,
  duplicate file, manager branch scope, refusals, health) and a seed test. 220 integration tests pass.

#### Not in SKP-15 (M5 or later)

- Sale/refund postings, sales and shift-close files, `pos.post`, circuit breaker and alerts.
- `posPush` webhook (no connector pushes yet; `mock_pos` is pull-only) and the admin
  `configurePos` endpoint (M6; the seed creates the connections).
- The `pnpm test:pos-conformance <key>` script: the catalogue half of the suite is in
  `test/int/pos/pos.int.test.ts`; the script wraps it with the posting checks in M5.
- Pushing `catalogue.updated` to active shopping sessions waits for sessions (SKP-13).

#### Choices made (tell me if any should change)

1. **Unmapped departments.** A new product whose POS department has no mapping gets no category,
   so shoppers cannot buy it until head office places it (category create with `posDepartments`,
   or a move). The alternative is a catch-all category, which would put products on sale nobody
   chose.
2. **A pulled product's category never changes after creation.** A later department change in the
   POS does not move it; the store's placement wins.
3. **Barcode clashes.** A product whose barcode already belongs to another live product is
   rejected for that row (`barcode … already belongs to product …`) until the POS is fixed.
4. **Product files from managers** may only contain their own branches; head office may send any
   branch. API-mode stores cannot upload product files.
5. **No history for the seeded prices.** The first pull writes history only for prices that
   change; seeded prices have no history row.

### SKP-13 shopping (29 Nov, later)

- On `feat/SKP-13-shopping`, branched from SKP-15 (#26, which includes #25) and targeting `main`;
  the PR carries both earlier commits until they merge.
- Discovery (tenancy module): `GET /v1/stores` searches store name, branch name, area and city
  (text, not wildcards; limit 1–50, default 20) over trading branches, with today's WAT opening
  hours and "open now" (`openingToday` in `packages/domain/time.ts`) and Skipa on/off.
  `GET /v1/branches/{id}` shows the store page for live or paused branches of pilot, live or paused
  organisations; others are 404.
- New module `shopping`:
  - `POST /v1/check-ins` (SH-01, SH-02): entrance QR → session at that branch with store page,
    limits, payment channels, exit window, timeout and catalogue version (the first snapshot is
    built if missing). Scanning the same store again resumes the session; checking in elsewhere ends
    an unpaid session there (`left`). A switched-off branch gets an ended session
    (`switched_off`) so the visit is counted. Unknown or retired codes → `SYS-400` `unknown_code`.
    `session_started` analytics with `new_device`.
  - `PUT /v1/sessions/{id}/cart` (SH-14–16): server quote from live prices; duplicate lines
    merged; price changes against `expectedUnitPriceKobo`; blocked products with the reason
    (till-only, category off, price updating, not ready or unknown); `limitExceeded` against the
    branch's limits (the order endpoint in M2 enforces CART-004). Ended session → `CART-001`;
    branch switched off → the session ends and `CART-002`.
  - `POST /v1/sessions/{id}/unknown-barcodes` (SH-12, SH-13): stored once per `clientEventId`,
    accepted after the session ended (offline queues), future phone times clamped to now.
  - `POST /v1/sessions/{id}/end` (SH-03): idempotent; a session at checkout is left to the payment.
  - `sessions.timeout` every minute: idle past the branch's `session_timeout_minutes` → `ended`, or
    `abandoned` when the cart had items (`end_reason = timeout`).
- New module `tours`: `PUT /v1/tours/{tourKey}`. Shopper tours (`skipa_home`, `store_first_visit`)
  are saved on the device, staff tours (`dashboard`, `exit_first_shift`) on the user; another
  app's tour → 404.
- Local smoke (seed): Lekki check-in 23 ms (catalogue v2), quote of the three fixture products
  15 ms with Malt available, Stout category off, oil till-only, as in the frontend fixtures.
- Tests: 15 shopping/discovery/tour integration tests and 2 domain tests; 235 integration tests
  pass.

#### Not in SKP-13

- `payments_unavailable` (NF-05 breaker) at check-in and on the store page: M2.
- Pushing `branch.status` and `catalogue.updated` to `session:<id>` over SSE: next, with the
  realtime channel for shoppers.
- Recording visited stores for registered shoppers (`pii.visited_stores`, SH-30) needs an
  identity-module method; it comes with `GET /v1/me/visited-stores`.

#### Choices made (tell me if any should change)

1. **Shopping needs the device token.** Every shopping call needs `X-Skipa-Device`, signed in or
   not; a signed-in shopper is attached to the session. A session can be used from its own device
   or by the shopper attached to it; anyone else gets 404.
2. **Switched-off check-in** still returns a session ID (the contract requires one), already ended.
3. **Unknown barcodes** must be 4–20 digits.
4. **Shopper tours are per device**, also for signed-in shoppers (tour_progress only has device and
   user subjects).

## 2026-11-29 (M2)

M2 is split into four PRs: SKP-16 orders and payment attempts; SKP-17 payment confirmation
(webhook, verify jobs, sweep, late success, stray charges, Paid → receipt, exit plan, POS
posting); SKP-18 receipts for shoppers (exit QR, my receipts, email, rating, `/v1/stream`);
SKP-19 the Paystack availability breaker (NF-05).

### SKP-16 orders and payment attempts

- On `feat/SKP-16-orders` from `main`.
- New module `payments` (owns orders, order_items, order_status_history, payment_attempts):
  - `POST /v1/orders` (PY-01, SH-16, CS-01, CS-03): the cart is re-priced from live prices; any
    moved price or unsellable product → `CART-006` with `priceChanges` and `blocked`, nothing
    charged; over the branch limits → `CART-004`; a switched-off channel → `PAY-003`; Skipa
    switched off → the session ends, `CART-002`. Each line keeps name, barcode, category, check
    level, extra checks, unit price and weight at the time of sale (DM-02). Order numbers are
    gap-free per branch (`SKP-LK-00001`). Skipa's fee is snapshotted on the order: 0 on the pilot
    plan, otherwise `platform_fee_bps` rounded half-up. Idempotency-Key per device, backed by the
    `(device_id, idempotency_key)` unique key.
  - `GET /v1/orders/{id}` (SH-18, SH-19): items, status, `pendingSince` (the open attempt) and
    `pendingTooLong` after 2 minutes. Only the ordering device or the signed-in shopper; others 404.
  - `POST /v1/orders/{id}/payment-attempts` (SH-17, PY-01, PY-11, PY-12): Paystack
    `transaction/initialize` on the store's subaccount, `transaction_charge` = the order's fee,
    `bearer: subaccount`, the one requested channel, the pseudonymous `o-<orderId>@…` email and
    metadata `{order_id, attempt_id, request_id}`. A pending attempt on the same channel under 30
    minutes old is handed back (a double tap, even two at once, makes one attempt and one Paystack
    call); other open attempts are superseded. The order is locked only while choosing the
    attempt, not during the Paystack call. A failed initialise marks the attempt failed (`PAY-002`)
    so a retry never reuses a reference Paystack may have seen. Order → `pending`, session →
    `checkout` (no longer timed out), `payment_started` analytics. Paid or later → `PAY-004`; no
    active subaccount → `PAY-002`.
- `integrations/paystack`: `PaystackHttp` (initialise 8 s, verify 5 s; every call logged with
  method, path, status, duration and reference, never bodies, ER-05) and `FakePaystack` used
  locally and in tests when no keys are set (config already refuses a deployed environment without
  keys).
- Migration `0005_order_number_per_branch`: order numbers unique per branch instead of platform
  wide (see choices).
- Seed: both seeded organisations get a placeholder active subaccount (`ACCT_seedadunni`,
  `ACCT_seedharbour`). Staging needs real test-mode subaccounts from the Paystack dashboard.
- Local smoke (seed): Lekki check-in 27 ms, order for 2 × Malt (₦800) 32 ms → `SKP-LK-00001`,
  start payment 21 ms, read 5 ms.
- Tests: 19 order/payment integration tests, 5 Paystack client unit tests; 254 integration tests
  pass.

#### Not in SKP-16

- Verify jobs, webhook, confirmation, receipts: SKP-17. Until then an order stays `pending`.
- `payments_unavailable` / `PAY-001`: SKP-19.

#### Choices made (accepted by the lead, 29 Nov)

1. **Order numbers are unique per branch, not platform-wide** (migration 0005). The schema made
   `order_number` globally unique, but branch codes are only unique within an organisation, so two
   stores with an `LK` branch would collide on `SKP-LK-00001`. Receipts already work per branch.
2. **Paystack references get a short random tail**: `SKP-LK-00001-A1-4F2C9A` instead of
   `SKP-LK-00001-A1`, because references must be unique across Skipa's whole Paystack account and
   order numbers no longer are.
3. **Every order line must carry `expectedUnitPriceKobo`** (optional in the contract's
   `CartLineInput`). Without the price the shopper saw, the server cannot tell them it changed.
4. **Unsellable products at order time are `CART-006`** (with `blocked`), alongside price changes,
   so the phone has one "your cart changed" path.
5. **A store without an active Paystack subaccount gets `PAY-002`** at "Pay" (logged as an error).
6. **`transaction_charge` is sent even when it is 0** (pilot), so Paystack never falls back to the
   subaccount's percentage. AD §6.6 lists this for the sandbox test.

### SKP-17 payment confirmation

- On `feat/SKP-17-confirm` from `main` (after #30).
- `POST /v1/webhooks/paystack` (PY-04, NF-09): HMAC-SHA512 of the raw body with the secret key,
  constant-time compare; bad signature → 401 `PAY-009`, nothing stored. Each event is stored once
  (`dedupe_key` = sha256 of event, data.id, status, reference) without customer email, names or
  authorisation codes, and `payments.process_webhook` is queued in the same transaction.
- Confirmation (`payments/confirm.ts`), shared by the webhook job, `payments.verify`, the sweep
  and the nudge. Every path asks Paystack's verify endpoint; a webhook alone never pays an order.
  Order and attempt are locked; state decides, so repeats are harmless.
  - `success` with amount, NGN, reference and subaccount all matching → Paid, in one
    transaction: attempt success (fees, channel, card BIN/last 4), other open attempts
    superseded, order Paid (`paid_at` from Paystack), history, receipt (`LK-00001`, gap-free per
    branch, exit token id, dispute evidence), exit plan, POS sale posting row (`sale:<orderId>`,
    PosSale with the POS's product ids and the Skipa till), session ended `paid`, SSE
    `order.updated` + `receipt.issued` on `order:<id>` and `receipt.issued` on `branch:<id>`,
    `payment_succeeded` and `receipt_issued` analytics.
  - Any mismatch → no receipt, attempt failed, `stray_charges` (`amount_mismatch`), `PAY-010`
    critical alert, order failed if nothing else is open.
  - Success on an order already paid → `stray_charges` (`superseded_attempt`, `duplicate_charge`,
    or `order_not_payable` once refunded) and a `PAY-011` alert; never a second receipt.
  - A failed order can still become Paid by a late success (IR-01).
  - `failed`/`reversed` → attempt failed; order failed when no other attempt is open; the session
    goes back to shopping.
- `payments.verify` at +10 s, +30 s, +2 min, +10 min after initialise; `payments.sweep_pending`
  every 5 minutes re-verifies attempts 10 min–24 h old and expires older ones after a last check.
- `POST /v1/orders/{id}/verify` (202, once per 5 s per order) and `GET /v1/payments/return`
  (302 to `/orders/<id>/confirming`, unknown reference → shopper home).
- New modules: `receipts` (issue, receipt id for the order view), `exit` (plan at Paid: flag rules
  from the branch settings and stratified random checks in `random_check_blocks`; pure rules in
  `packages/domain/exit.ts`). Alerts go to the `alerts` table (Telegram fan-out is M6).
- Local smoke (seed): webhook accepted in 5 ms; processing to Paid with receipt `LK-00001` 47 ms.
- Tests: 16 confirmation integration tests (8.5 AC: 10× webhook → one Paid order; 15 minutes late
  → receipt and POS sale; unconfirmed → no receipt; amount mismatch → no receipt + PAY-010; events
  on commit within 5 s), 14 domain tests (random rate within 1 pp over 1,000 receipts at every
  rate); 270 integration tests pass.

#### Not in SKP-17

- The store-initiated refund for a stray charge (IR-02, liability Skipa): refunds, M4. Stray
  charges and alerts are recorded now.
- Dispute webhooks are stored and marked processed; handling is M4.
- The `/v1/stream` SSE endpoint, the receipt endpoints and the receipt email: SKP-18.

#### Choices made (accepted by the lead, 29 Nov)

1. **The exit window starts when the receipt is issued**, not at Paystack's `paid_at`, so a
   late confirmation still gives the full 30 minutes. `paid_at` keeps Paystack's time.
2. **"abandoned" from Paystack is final only after 30 minutes.** Paystack reports `abandoned`
   while the shopper is still on its page; earlier answers are treated as still pending.
3. **A stray charge on a superseded or duplicate attempt is stored on the attempt as
   `superseded`** with the Paystack transaction id, because only one attempt per order may be
   `success`.
4. **Webhook events other than `charge.success`** are stored and marked processed without
   action until M4.

### SKP-18 receipts for shoppers and the event stream

- On `feat/SKP-18-receipts` from `main` (after #31).
- `GET /v1/receipts/{id}` (SH-18–20, SH-23, PY-06): store brand (or the store's name when no
  brand is published), branch, lines, total, payment method and card last 4, exit status (valid,
  used, expired, refunded) and, only while valid, the signed exit QR. `ratingPrompt` once the order
  has exited and is not yet rated. Only the paying device or signed-in shopper; others `RCPT-001`.
- Exit QR (NF-10, `platform/exit-tokens.ts`): `v1.<kid>.<payload>.<sig>`, Ed25519, payload
  `{j: exit token id (16 bytes, base64url), b: last 8 hex of the branch id, e: expiry}`; no
  receipt data. The first key in `EXIT_TOKEN_SIGNING_KEYS` signs, all verify (rotation). 177
  characters with a 2-character kid.
- `GET /v1/me/receipts` (SH-21, SH-30): a signed-in shopper's receipts from every store, else the
  device's; newest first, cursor pages (default 20, at most 50), optional `organisationId`.
- `POST /v1/receipts/{id}/email` (SH-21, NT-06): to the address given, else the signed-in
  shopper's email; bulk priority through the email budget; `receipt_deliveries` with the masked
  address; 3 sends per receipt per hour. "Email my receipts" shoppers get it automatically when the
  order is Paid (same transaction). New `receipt` email template.
- `POST /v1/receipts/{id}/rating` (SH-24): 1–5 and an optional comment (trimmed, ≤ 500).
- `GET /v1/stream` (AD §6.11): SSE for `order`, `session`, `device`, `shopper` (owner only),
  `branch` (staff in scope, head office for its branches), `org` (head office) and `platform`
  (super admins, who may also read any branch or org). One refused channel refuses the stream
  (`AUTH-005`); without `channels`, the caller's own device and shopper channels. The API process
  passes its realtime hub to the routes.
- Local smoke (seed): receipt 5 ms, my receipts 3 ms.
- Tests: 10 integration tests (receipt and QR, expiry/used/refunded, paging, email, opt-in email,
  rating, SSE receipt within 5 s, channel refusals), 4 token unit tests; 280 integration tests
  pass. Test fix: the fake Paystack's transaction ids start at a random offset (test files share
  one database).

#### Not in SKP-18

- Refund details on the receipt (`refund`): M4.
- Stars earned on the receipt screen: M4 (stars).
- `session:<id>` events (`branch.status`, `catalogue.updated`): the channel can be read now; the
  publishers come with the switch-off and catalogue changes follow-up.

#### Choices made (accepted by the lead, 30 Nov)

1. **Receipt email goes through the existing email pipeline** (`notifications.send_email`,
   retried, budget-guarded) instead of a separate `receipts.email` job.
2. **A rating can be given any time after payment and changed later**; the prompt only appears
   after the exit.
3. **A guest must type an email address** to email a receipt; it is used for that send only and
   not stored beyond the masked delivery log.
4. **Super admins can read any branch or organisation stream** (live counters, view-as).

### SKP-19 Paystack availability breaker (NF-05)

- On `feat/SKP-19-availability`, branched from SKP-18 (#32) and targeting `main`; the PR carries
  #32's commit until it merges.
- Every Paystack call (initialise, verify) goes through `MonitoredPaystack`, which records its
  outcome in the new `paystack_calls` table (migration 0006; no personal data, kept a day).
  Timeouts, network errors, 429 and 5xx count as failures; a 4xx answer means Paystack is up.
- `payments.availability` tick every 30 s in the worker (advisory lock, one worker acts): opens the
  breaker when more than half of at least 4 calls in the last 2 minutes failed, or the last 5
  calls all timed out; `PAY-001` critical alert and error log. While open a probe (verify of a
  made-up reference) runs once a minute; an answer closes the breaker and resolves the alert.
  Calls from before a close do not count again.
- While unavailable: store page `skipaStatus: payments_unavailable`, check-in
  `status: payments_unavailable` (the session still opens, the phone says "pay at the till"),
  new orders and payment attempts → 503 `PAY-001`. Verify jobs, the sweep and webhooks keep
  running, so payments already made still get their receipts.
- State lives in `platform_settings.paymentsBreaker` (tenancy owns the table). A super admin can
  force `forced_available` / `forced_unavailable` / back to `auto` through
  `payments.availability.force()`; the HTTP route comes with the admin APIs (M6).
- Tests: 6 integration tests (trip on failures, trip on a timeout run, no trip on too few calls,
  probe and close, forced states, receipts still issued while open), 2 unit tests; 286
  integration tests pass.

#### Not in SKP-19

- **Store search still says `on`**: `StoreSearchResult.skipaStatus` in the contract has only
  `on`/`off`. Showing "pay at the till" in search needs an additive contract change
  (`payments_unavailable`), to agree with the frontend agent.
- The super admin route to force the breaker: M6 admin APIs.
- Cart quotes do not carry the state; the phone learns it at check-in, on the store page and from
  `PAY-001` at "Pay".

#### Choices made (accepted by the lead, 30 Nov)

1. **At least 4 calls in the 2-minute window** before the failure rate can open the breaker, so
   one or two failures at a quiet time do not send every store to the tills.
2. **Check-in still opens a session while payments are unavailable** (status
   `payments_unavailable`), so the visit is counted and the shopper can scan to see prices.
3. **Starting a payment on an existing order is refused while unavailable** (PAY-001), even for
   a pending attempt that could be resumed.

## M2 status

All four M2 backend PRs are open or merged: #30 (orders), #31 (confirmation), #32 (receipts and
stream), SKP-19 (breaker). Covered acceptance criteria (PRD 8.5): webhook ×10 → one Paid order;
15 minutes late → receipt and POS posting; unconfirmed → no receipt; amount mismatch → no receipt

- PAY-010; double tap → one attempt; pending > 2 min → `pendingTooLong`; channels switchable per
  branch (PY-11); receipt event < 5 s. Waiting for staging and the Paystack sandbox: the nightly
  sandbox suite (AD §13.2), including `transaction_charge: 0` and the fee split.

## 2026-11-30 (M3)

M3 is two PRs: SKP-20 exit lookups and checks; SKP-21 exit device heartbeats, the offline monitor
and alert, and checker signals.

### SKP-20 exit lookups and checks

- On `feat/SKP-20-exit-checks` from `main`.
- `POST /v1/exit/lookups` (EX-01–03, EX-07, SH-23, CS-02): the exit QR (Ed25519 token, bad
  signature → `EXIT-002`) or a typed receipt number, on an exit session bound to its branch.
  Invalid receipts are recorded and answered with the reason: `not_found`, `other_branch` (QR or
  number of another branch of the store), `refunded`, `not_paid`, `already_used` (with when),
  `expired`. Otherwise the receipt is claimed with a conditional update (single use: of two scans
  at once only one wins) and:
  - not flagged → a clear check, completed at once; the order becomes Exited (history row,
    `order.updated` to the shopper);
  - flagged → an open check with every line; flagged lines say why (extra-checks category or
    product, over the price threshold); on a random check or after a recent mismatch every line
    is flagged; large baskets get the expected weight and the ±tolerance range.
    A re-scan of a receipt whose check is still open at this branch resumes it.
- `POST /v1/exit/checks/{id}/weight` (EX-04, EX-05): delta in basis points against the branch
  tolerance; outside it every line becomes flagged (full check).
- `POST /v1/exit/checks/{id}/complete` (EX-06, 6.5): `EXIT-007` with the missing items unless every
  flagged line is ticked; a mismatch needs a reason; order → Exited; a mismatch raises a branch
  alert `EXIT-006` (dashboard; the manager email comes with the notification templates).
- `exit.abandon_open_checks` every 5 minutes: open checks older than 30 minutes → `abandoned`.
- Every check is published as `exit.check_recorded` on `branch:<id>` and `org:<id>` (SD-01) and
  logged as `exit_check_completed` analytics.
- `GET /v1/exit/shift-summary` (since the exit session began) and `GET /v1/store/exit-checks`
  (manager: their branches; head office: all; filters and cursor pages of 50).
- Sessions now carry their exit device and start time.
- Tests: 14 integration tests (6.6 AC: one-scan clear; two checkers at once → one clear, one
  "already used"; every check on the stream within 5 s); 300 integration tests pass. The random
  rate property test (6.6 AC) is in SKP-17.

#### Not in SKP-20

- Heartbeats, the 15-second offline monitor and `EXIT-004` (60 s), checker signals: SKP-21.
- Stars for the visit (`stars.award` at exit): M4.
- Hand-over: not in the contract; the next checker signs in on the same phone.

#### Choices made (accepted by the lead, 30 Nov)

1. **A random check, or a recent mismatch, flags every line**; rule flags (extra checks, price)
   flag only their lines; a large basket flags none until the weight is outside tolerance.
2. **An abandoned check leaves the receipt used and the order Paid** (not Exited): the shopper
   cannot reuse the QR, and the store sees the abandoned check in the log.
3. **Receipt numbers typed at the wrong branch say `other_branch`** when that branch of the same
   store has the receipt, otherwise `not_found`.
4. **Invalid lookups are recorded as checks** (result `invalid`), so they show in the log and the
   shift summary.

### SKP-21 exit phones and checker signals

- On `feat/SKP-21-exit-devices` from `main` (after #36).
- `POST /v1/exit/heartbeat` (NF-26, EX-10), every 15 s from the exit app: the session's exit phone
  (registered at sign-in) or, if none, the phone registered now from its device token ("Exit
  phone"). Coming back online publishes `exit.device_status`, logs `exit_device_online` and
  resolves the `EXIT-004` alert.
- `exit.heartbeat_monitor`, a 15-second tick in the worker (advisory lock): silent 45 s → offline
  (`exit.device_status` on branch and org streams); silent 60 s during the branch's opening hours →
  `EXIT-004` branch alert, email to the branch's managers (new `exit_offline` template, critical
  priority), `exit_device_offline` analytics. One alert per outage.
- `exit.checker_signals` at 06:00 WAT (EX-08, Q22): per checker and branch over the last 30 days of
  completed flagged checks: mismatch rate under a third of the branch's (≥ 100 flagged checks);
  median flagged check under 6 s (≥ 20); large baskets completed without a weight (≥ 5 and a fifth
  of them). Stored once per window; `GET /v1/store/exit-checks/signals` lists the latest per
  checker for the manager's branches (head office: all).
- Tests: 4 integration tests (45 s offline, 60 s alert and email, one alert per outage, clear on
  return; no alert while closed; registration by device token; the three signals); 304
  integration tests pass.

#### Choices made (tell me if any should change)

1. **No offline alert outside opening hours**: phones switched off at closing time are not an
   incident. The phone still shows offline on the dashboard.
2. **Signal thresholds** beyond AD §6.5: 30-day window; fast checks need at least 20 flagged
   checks; "not weighed" needs at least 5 large baskets and a fifth of the checker's.
3. **An exit phone without a sign-in label registers itself** on the first heartbeat as
   "Exit phone".

## M3 status

Both M3 PRs are open or merged: #36 (lookups and checks), SKP-21 (phones and signals). 6.6 AC with
tests: one-scan clear; no double use (two checkers at once); random rate within 1 pp over 1,000
receipts (SKP-17); every check on the dashboard stream within 5 s; no endpoint for offline checks;
manager alert within 60 s of the last heartbeat; a rate below 1% (or between the allowed steps) cannot be saved (test added in SKP-21).

## 2026-12-01

### SKP-22 contract gaps from the frontend (contract-change)

- On `feat/SKP-22-contract-gaps` from `main` (after #41). Every change is additive; 178 operations
  (was 177), 148 schemas.
- Errors the API already raised but the contract did not document: new `E422` and `E503`
  responses; `createOrder` (CART-004, PAY-003 → 422; PAY-001 → 503), `startPayment` (PAY-003 →
  422; PAY-001 → 503), `completeCheck` (EXIT-007 → 422).
- Exit (frontend F3 gaps 1–6):
  - `ExitDecision.branchName` for `other_branch` (RCPT-005 "This receipt is for Ikeja GRA"); only
    ever a branch of the checker's own store.
  - `ExitDecision.receipt.exitValidUntil` on every decision that has a receipt ("Exit time ended
    15:06").
  - `ExitDecision.items[].unitPriceKobo` / `lineTotalKobo`.
  - New `GET /v1/exit/checks/{checkId}` (`getExitCheck`): an open flagged check at the checker's
    branch, exactly as the lookup returned it, so a reload can rebuild the checklist. Completed,
    abandoned, clear or other-branch checks → 404 `EXIT-003`.
  - `StaffMe.branches` (`{id, name, code}` in `branchIds` order) for the "Exit · Lekki Phase 1" bar.
  - `POST /v1/events` accepts a staff session (bearer or cookie) as well as the device token, so
    exit and store tour events and `dashboard_viewed` can be sent. Ingest itself is still to come.
- `packages/contracts/src/events.ts` (`@skipa/contracts/events`): the tracking plan's names and
  properties. Client events with the apps that may send them, server events, reserved Phase 2/3
  names. Tests refuse personal-data keys and check the brief §17 server list.
  `ServerAnalytics.track()` is now typed against it, so a server event with an unlisted property no
  longer compiles. The client list matches `packages/analytics/src/plan.ts` as it is today; the
  frontend can derive `PLAN` from it.
- Regenerated `packages/api-client/src/generated/schema.ts` and
  `packages/mocks/src/generated/operations.ts` (generator output only).
- Tests: 3 new exit integration tests, staff session test extended, 5 tracking-plan unit tests;
  308 integration tests pass; `mocks:validate` 0 failures.

#### Not in SKP-22

- `checkIn` and an unknown QR: the API answers 400 `SYS-400` (`unknown_code`), which the contract
  documents and the mocks already do. No change.
- Turnstile token on `OtpRequest` and `payments_unavailable` in store search: separate PRs with
  their implementation (identity; tenancy).
- "I looked for flagged-category items not on the receipt" (exit, gap noted by the frontend): not
  stored anywhere today; needs a lead decision on whether it is recorded before a field is added.

#### Choices made (tell me if any should change)

1. `getExitCheck` serves **open** checks only; the store's exit log is the place for finished ones.
2. Ingest from staff apps is limited per app by `CLIENT_EVENTS[...].apps` (e.g. `dashboard_viewed`
   from store and admin only, tours from shopper, exit and store).

## 2026-12-01 (M4)

M4 is four PRs, each from `main`: SKP-23 refunds; SKP-24 disputes, the chargeback reserve and
receivables; SKP-25 support tickets and FAQs; SKP-26 stars.

### SKP-23 refunds (recorded, off-platform)

- On `feat/SKP-23-refunds` from `main`. Independent of #42 (contract gaps).
- New module `refunds` (owns `refunds`, `refund_status_history`), all seven refund operations:
  - `POST /v1/receipts/{id}/refund-requests` (SH-22, Q04): the paying device or signed-in shopper;
    always the whole order (`amountKobo` = order total; the contract has no item or amount field).
    One live refund per order → 409 `PAY-020`; only `paid` or `exited` orders (else `SYS-409`
    `not_refundable`). Order → `refund_requested`, or `awaiting_head_office` above the branch's
    `refund_head_office_threshold_kobo` (₦20,000, PY-08). Managers get `refund_requested` by email;
    above the threshold head office gets `refund_head_office` and a `PAY-021` dashboard alert.
  - `GET /v1/me/refunds/{id}` (SH-32) and the receipt's `refund` field (was always null).
  - `GET /v1/store/refunds` (status filter, comma-separated; branch scope; cursor pages of 25).
  - `POST /v1/store/refunds` (store-initiated, HP-11): approved at once when the person may
    approve that amount, otherwise waits for head office.
  - `approve` / `decline` (reason ≥ 5 characters): managers up to the threshold, head office any;
    a manager on a refund above it → 403 `PAY-021`. A decline puts the order back to Paid or
    Exited.
  - `payment` (PY-10): only after approval; method and date required, reference for bank
    transfers (`PAY-023`); the date cannot be in the future or before the request. Order →
    `refunded`; POS refund posting `refund:<id>` with the whole order's lines (PO-04).
  - Every change: `refund_status_history`, `audit.audit_log` (before/after/reason), SSE
    `refund.updated` on order, device, shopper, branch and org, and the shopper's email (their
    account email, else the guest's contact email) with the new `refund_update` template.
    Analytics `refund_requested` and `refund_resolved` (with `hours_to_record`).
- `refunds.record_reminder` (hourly): approved and not recorded after 24 h → `PAY-022` branch alert
  and email to the branch managers; after 48 h → organisation alert and email to head office.
  Once per stage; recording the payment resolves both.
- No Paystack refund call exists; Skipa's fee is untouched (AD-07, AD-08).
- `packages/domain/refunds.ts`: threshold, who decides, the payment record checks, order status
  rules.
- Migration `0007_refund_contact` (data protection, see question 1).
- Templates: `refund_update`, `refund_requested`, `refund_head_office`, `refund_record_reminder`.
- Tests: 10 refund integration tests (ac-SH-22, ac-PY-08, ac-PY-10, guest email, decline after exit,
  other store, store-initiated, list paging, reminders), 5 domain tests; 318 integration tests pass.

#### Not in SKP-23

- Stars reversal when a refund is paid (ST-06): SKP-26, with the stars module.
- Refunds for stray charges (IR-02, liability Skipa): see question 2.
- Linking a refund to a support ticket (`ticketId`): SKP-25.

#### Questions (default if no answer by 4 Dec 2026)

1. **Guest contact email for refunds (data protection, brief §19).** `RefundRequest.contactEmail`
   is in the agreed contract but had nowhere to live. Migration 0007 lets `pii.contact_details`
   hold `refund_update` emails (encrypted, masked copy for display) and links the refund to it; it
   expires 90 days after the refund is resolved (AD §7.6, like support replies). Default: keep.
2. **Stray-charge refunds (money flow, IR-02).** AD §6.4 says a duplicate or superseded charge on
   a paid order opens a store refund with `liability = skipa`. Three things need your call before I
   build it: (a) `one_live_refund_per_order` would then block the shopper's own whole-order
   refund on that order, so the index should exclude `origin = 'stray_charge'`; (b) `Refund` in the
   contract has no `origin`/`liability`, so the store could not tell these apart (additive contract
   change); (c) who pays the shopper when the liability is Skipa's, and how Skipa settles that with
   the store. Default: not built until answered; stray charges stay recorded and alerted (PAY-011).
3. **Disputed orders** cannot get a refund (only Paid or Exited), to keep refunds and chargebacks
   from paying the same money twice. Default: keep.

### SKP-24 chargebacks, the reserve and receivables

- On `feat/SKP-24-disputes` from `main` (after #43).
- New module `disputes` (owns `disputes`, `chargeback_reserve_ledger`, `financial_adjustments`):
  - **From Paystack** (PY-09): `charge.dispute.*` webhooks are stored as before and the job now
    fetches the dispute from Paystack (`GET /dispute/:id`); the webhook body is never trusted. A
    new dispute is stored once per Paystack id, the order becomes `disputed`, head office gets the
    new `chargeback_raised` email, and `disputes.respond` is queued in the same transaction.
  - **`disputes.respond`** (no manual step): evidence PDF (receipt, items as charged, payment with
    card BIN/last 4, every exit check with checker and time, refund record), a copy in
    `FILES_DIR/evidence/`, then upload URL → PUT → evidence → resolve `declined`. Status
    `evidence_submitted` with file name, SHA-256 and size. A Paystack failure leaves it open for
    the job's retries; a re-run after success sends nothing.
  - **`disputes.deadline_watch`** (every 15 min): `PAY-012` platform alert (high) 2 h after a
    dispute opened without evidence, critical with under 8 h left; both clear when evidence goes.
  - **Outcome**: won → order `chargeback_won`. Lost or accepted → order `chargeback_lost`,
    `financial_adjustments` `chargeback_receivable` (+amount, store owes Skipa), reserve
    `chargeback_debit` (−amount), POS chargeback posting `chargeback:<disputeId>` with the whole
    order; reserve below its low-water mark (platform setting, default ₦100,000) → platform alert.
  - Endpoints: `GET /v1/store/disputes` (branch scope); admin `GET /v1/admin/disputes`,
    `POST /v1/admin/disputes/{id}/evidence` (re-send while open, 202), `GET` and
    `POST /v1/admin/chargeback-reserve(/entries)` (top-up and recovery > 0, adjustment ≠ 0, note,
    audited), `GET /v1/admin/receivables`.
- Paystack client: `fetchDispute`, `disputeUploadUrl`, `uploadDisputeFile`, `addDisputeEvidence`,
  `resolveDispute` (checked against Paystack's API reference on 1 Dec 2026), not part of the
  payments breaker; fake Paystack supports disputes for tests.
- Stored dispute webhooks drop nested transaction customers, messages and notes; their reference
  is taken from `transaction.reference`.
- A refund on an order that is now disputed keeps its own history and leaves the order's dispute
  status alone.
- `docs/paystack-sandbox-findings.md` started: what the code assumes until the sandbox run.
- Tests: 7 dispute integration tests (ac-PY-09 automatic evidence, Paystack failure and retry,
  PAY-012 at 2 h and 8 h, lost → receivable + reserve + POS, won, lists and re-send, reserve
  entries), 9 domain tests; 325 integration tests pass.

#### Not in SKP-24

- Telegram delivery of platform alerts (they are in the alert centre now): M6.
- Recording a store's receivable payment (`receivable_payment`): no endpoint in the contract yet;
  M5/M6 with billing.
- Stars reversal on a lost chargeback: SKP-26.

#### Questions (default if no answer by 4 Dec 2026)

1. **Data protection: what goes to Paystack as evidence.** Paystack requires a customer email,
   name and phone with the evidence. Default: no personal data: the order's pseudonymous payment
   address (`o-<orderId>@pay.skipa.ng`, as at initialise), "Skipa shopper", and the branch's public
   phone (or a placeholder if the branch has none). Sending the shopper's real phone or name would
   be a new place for personal data; if a bank needs them we decide case by case.
2. **Money flow: accepted vs lost.** A dispute that resolves against us without our evidence is
   `accepted`; both `accepted` and `lost` create the store receivable and the reserve debit.
   Default: keep.
3. **Liability.** Every dispute starts with `liability = store`; a `skipa` liability (no
   receivable, reserve only) is supported in code but nothing sets it yet. Default: a super admin
   control for it comes with the admin APIs (M6).

### SKP-25 help chat, support tickets and FAQs

- On `feat/SKP-25-support` from `main` (after #44). New module `support` (owns `support_tickets`,
  `support_messages`, `faqs`, `faq_synonyms`); all 19 help, support and FAQ operations.
- **Help chat** (HP-01–05, HP-15, AD §6.12): `POST /v1/help/match` matches with Postgres full-text
  search over word groups expanded by `faq_synonyms` ("debited" finds "charged") plus trigram
  similarity of the question; confidence ≥ 0.35 answers, otherwise `offerSupport`. Platform FAQs
  everywhere, a store's own FAQs only inside that store (they win ties). Payment, refund and exit
  topics always offer support (HP-07). **HP-04:** a payment question about the shopper's own order is
  answered from the order's real state (`packages/domain/support.ts`); nothing says "went through"
  before Paid; someone else's order is ignored. 30 matches/min per device.
  `GET /v1/help/faqs` suggests FAQs for the screen and order state.
- **Tickets** (HP-07–09, HP-11, HP-14, SH-27): once per `clientRequestId`; numbers `T-LK-00001`
  (migration 0008 adds the `ticket` counter); HP-08 snapshot (order number, status, total, receipt,
  every payment attempt with its Paystack reference, refund, chat transcript, recent request ids,
  app version; no contact details) shown to the store only; optional guest email in
  `pii.contact_details` (90 days after resolution). The branch and organisation streams hear
  `ticket.updated` at once (9.3 AC). Messages idempotent per `clientMessageId`; store internal
  notes never reach the shopper; a store reply moves the ticket in progress, reaches the shopper's
  device and account streams (`ticket.message`) and their email (account, else guest) with the new
  `support_reply` template; a shopper message on a resolved ticket reopens it. Rating after
  resolution only.
- **Store inbox** (HP-10–13): branch scope, status filter, `late=true`; status changes audited,
  `support_ticket_resolved` with first reply and resolve times; escalation to Skipa (HP-13) adds an
  internal system note and a `SUPP-002` platform alert.
- **`support.sla_watch`** (every 5 min, HP-12): no first reply by the branch's
  `support_first_reply_minutes` while the branch is open → `SUPP-004` organisation alert and the
  `ticket_late` email to head office, once per ticket.
- **FAQs**: store FAQs (every store role reads, head office writes, audited); platform FAQs for the
  super admin (`admin.config`). Seed: the five platform FAQs from the frontend mocks (same ids)
  and five synonym entries.
- Error catalogue: **`SUPP-002` "Ticket escalated to Skipa by a store"** (high, never an HTTP
  error) fills the gap between SUPP-001 and SUPP-003.
- Tests: 9 support integration tests (ac-9.3 inbox within 10 s with order details, ac-HP-04,
  store reply to Support tab and email, notes stay internal, FAQs and scopes, synonyms, resolve
  and rate and reopen, outbox replay, HP-12 and HP-13), 6 domain tests; 334 integration tests pass.

#### Not in SKP-25

- Linking a store refund to a ticket (`Refund.ticketId`): `StoreRefundCreate` has no ticket field;
  an additive contract change if the dashboard wants it.

#### Questions (default if no answer by 4 Dec 2026)

1. **The other 25 platform FAQs** (brief §9 asks for 30): their wording is product copy I should
   not invent. Default: the five from the frontend mocks are seeded; the super admin adds the rest
   through `POST /v1/admin/faqs` once written.
2. **First reply time outside opening hours:** the due time is counted from when the ticket was
   sent; the head office alert only fires while the branch is open. Default: keep.

### SKP-26 stars

- On `feat/SKP-26-stars` from `main` (after #45). New module `stars` (owns `star_ledger`,
  `star_rules`); `GET /v1/me/stars`, `GET` and `PUT /v1/admin/loyalty`.
- **Earning** (ST-01, ST-03): a clear exit, or a flagged check completed as `match`, queues
  `stars.award` in the exit transaction; a mismatch or abandoned check queues nothing. The job
  awards the rules' stars a visit to a registered, active shopper, capped per store per WAT day of
  the exit (default 1 a store a day); one `visit` row per order, so retries add nothing.
- **Reversals** (ST-06): a refund recorded as paid, or a chargeback lost or accepted, queues
  `stars.reverse`, which adds minus what the order still holds (`refund_reversal` /
  `chargeback_reversal`), once.
- **Guest claim** (ST-07): `claimGuestStars: true` at registration awards the device's guest
  visits from the last 30 days that walked out clear or matched (`guest_claim`, same daily cap).
- **Balance** (ST-05, ST-04, ST-08): total, per store and the 20 latest entries; registered shoppers
  only.
- **Rules** (ST-02, ST-10): each save is a new version (the next number, else 409); per visit and
  daily cap 1–10; tiers and bonuses refused for the MVP; audited. With no rules stored the
  built-in v1 applies (production is never seeded).
- `packages/domain/stars.ts`; analytics `stars_awarded` / `stars_removed`.
- Tests: 6 stars integration tests (ac-ST-01 with the daily cap and retries, mismatch, suspended,
  ac-ST-06, ac-ST-07 with the 30-day limit and opt-in, rules versions), 4 domain tests;
  340 integration tests pass.

#### Choices made (tell me if any should change)

1. The daily cap counts by the WAT day of the **exit** (for guest claims too).
2. Guest stars are claimed only when a new account is created with `claimGuestStars`, not when an
   existing shopper signs in on a new phone.
3. A refund still being decided does not cancel a visit's stars; only a paid refund reverses them.

## M4 status

All four M4 PRs: #43 refunds, #44 chargebacks, #45 support, SKP-26 stars. Acceptance criteria with
named tests: whole-order refunds only (ac-SH-22); above ₦20,000 waits for head office (ac-PY-08);
no `paid` without method and date, reference for transfers (ac-PY-10); every test chargeback
answered without manual action (ac-PY-09); support message in the branch inbox within 10 s with
order details (ac-9.3); store reply to the Support tab and email; chatbot answers from the real
order state and offers support when unsure (ac-HP-04); stars ST-01, ST-03, ST-06, ST-07.
Waiting for staging: the Paystack sandbox dispute run (`docs/paystack-sandbox-findings.md`).
Open questions for the lead are listed under each M4 PR above (defaults from 4 Dec 2026).

## 2026-12-01 (M5)

M5 is split into four PRs: SKP-27 POS postings worker, SKP-28 daily sales files and shift-close,
SKP-29 settlements, three-way reconciliation and payout reports, SKP-30 monthly billing.

### SKP-27 POS postings worker (PO-03–05, 12.5)

- **`pos.post`**: sales, refunds and chargebacks already queued in `pos_postings` (by Paid, a
  recorded refund and a lost chargeback) are now sent to API-mode POSes on the Skipa till. Each
  posting is queued straight away (it reaches the POS seconds after Paid); a minute dispatch picks up
  anything due. A posting is claimed with a 60-second lease and the POS is called outside any
  transaction; the POS gets the idempotency key and the receipt number.
- **Retries** (PO-05): 1, 2, 5, 10 minutes, then every 10 minutes; dead 24 hours after it was queued
  (POS-012). A rejection the POS will never accept stops at once (POS-010 sale, POS-011
  refund/chargeback).
- **Circuit breaker**: 5 failures in a row pause the organisation's postings for 10 minutes
  (migration 0009: `pos_connections.posting_failures`, `postings_paused_until`). Health shows
  `failing` while paused and `pendingPostings`.
- **Alerts**: one open alert per organisation, on the dashboard and as a platform alert (Telegram
  from M6). Head office gets an email the first time (`pos_posting_failing` template). The
  "failing" alert closes when postings get through again; the "dead" one stays for
  reconciliation.
- **mock_pos** now takes postings, once per receipt number (a repeat returns the first reference),
  and simulates outages, rejections and lost answers.
- **Conformance suite** (AD §13.3): `pnpm --filter @skipa/api test:pos-conformance <key>`. It covers
  sale, refund and chargeback posts, duplicate posts, a 2-hour outage with a lost answer, price
  change on pull, and malformed rows with their line numbers. It runs for `mock_pos` and
  `generic_csv` in the unit suite.
- Tests: 6 postings integration tests, including ac-12.5-3: 30 sales during a 2-hour outage all
  post once, within 30 minutes of the POS coming back, with fewer than 140 calls. 4 domain tests,
  8 conformance tests. 346 integration tests pass. No contract change.

#### Choices made (tell me if any should change)

1. "Alert after 5 failures" also fires when the breaker opens (5 failures in a row across the
   organisation). Otherwise, during an outage, the pause would keep any single sale from reaching
   5 failures for hours.
2. One alert per organisation, not per sale. Head office gets one email per incident, not one per
   receipt.
3. Only failures the POS might recover from (outage, timeout) count towards the breaker; a rejected
   sale does not pause the others.
4. An API-mode POS whose connector cannot post a kind (no `postSale`/`postRefund`) gets those
   postings through the daily file instead (SKP-28).
5. A dead posting is retried from its reconciliation item (`retryPosting`, SKP-29), since the
   contract puts retry on the item.

### SKP-28 daily sales files and shift-close (PO-03 file mode, PO-06) (contract-change)

- **`pos.build_daily_files`** at 23:30 WAT: one job per organisation with a live POS connection, for
  that WAT date. Per branch with activity it writes:
  - the **sales/refunds file**, with every posting the POS API does not take (all of them in file
    mode). Those postings become `exported`.
  - the Skipa till's **shift-close**.
    Running it again writes nothing new. Files are stored under `FILES_DIR/pos-files/<org>/<id>/`.
- `generic_csv` builds both files, laid out in `docs/pos/generic_csv.md`: one row per line,
  amounts in naira with 2 decimals, times in WAT, and cells that would run as spreadsheet formulas
  defused. The connector interface gains `buildSalesFile` and `buildShiftClose`, and the
  conformance suite checks the file round trip.
- **`getShiftClose`** (PO-06): live per branch and day, from the Skipa till's postings. Sales count
  by their paid time, refunds by their recorded time; channels always appear, with zeros. Branch
  is required (400); another organisation's branch is 404, and someone else's branch is 403 for a
  manager.
- **`listPosFiles`** now includes generated files, each with its `downloadUrl`.
- **`downloadPosFile`** (new, contract-change): `GET /v1/store/pos/files/{fileId}/download`
  returns the CSV as an attachment. The first download of a generated file marks it `downloaded`.
  Managers see only their branches' files.
- **`confirmPosFile`** (PO-03): marks the sales file `confirmed` and its postings `confirmed` (in
  the POS, for reconciliation); audited. Confirming again is a no-op (204). Anything other than a
  sales file returns 409.
- Tests:
  - 5 integration tests: ac-PO-03 (files per branch, once; next day's file only new sales), the
    download with branch scoping, confirm, ac-PO-06 (the live totals match the file), and an
    API-mode POS getting no files.
  - generic_csv file tests and CSV writer tests, plus domain tests: shift-close totals,
    `nairaDecimal`, `watDateTime`.
  - 351 integration tests pass. The contract is now 179 operations.

#### Choices made (tell me if any should change)

1. **Download route:** the contract had `downloadUrl` but no route to serve files, so I added
   `downloadPosFile`. It is a relative API path authorised by the session cookie or token, rather
   than a signed link. The frontend needs to approve the label.
2. **Lost chargebacks in the shift-close:** they count under `refunds`, since the contract has no
   chargeback line. Both are money given back at the till.
3. **Quiet days:** files are written only for branches with activity that day. A quiet branch gets
   no empty file.
4. **Shift-close files:** only connectors whose shift-close mode is `file` get one (`generic_csv`).
   For API-mode POSes, the shift-close comes from the vendor connector, when we know the pilot
   POS.
5. **How long files are kept:** generated files stay on disk with the product files. Question for
   the lead: how long to keep them? The default is the same as orders (financial records).

### SKP-29 settlements, three-way reconciliation and payout reports (PO-07, PO-08, PY-13, 12.4, 12.5)

- **`recon.fetch_settlements`** runs hourly from 07:00 to 21:00 WAT. For each active subaccount
  it fetches the last 7 days of Paystack settlements, with their transactions, into
  `paystack_settlements` and `settlement_lines`. A new settlement, or one whose status moved,
  queues `recon.daily` for the days it pays out. If one store's fetch fails, that store gets
  RECON-001 (log and platform alert) and the others still run. The Paystack client, the fake and
  the monitored wrapper gain `listSettlements` and `settlementTransactions`; these calls are kept
  out of the payments circuit breaker.
- **`recon.daily`** runs at 02:00 WAT for the day before, plus any day in the last 14 still
  awaiting a payout or with open items. It also runs when a settlement arrives. Every order paid
  that day is matched three ways (`packages/domain/recon.ts`):
  - the receipt;
  - the POS sale, posted or confirmed, with the same total;
  - the settlement line, with the same amount and Skipa's share equal to the order's fee (± ₦1).
- **What may still arrive waits:** postings and file imports until the end of the next day,
  payouts until 2 business days after the sale.
- **Item causes:** `pos_missing`, `pos_amount_mismatch`, `payout_missing`,
  `payout_amount_mismatch`, `fee_split_mismatch`, `duplicate_charge` (from stray charges),
  `refund_not_recorded` (approved more than 24 h ago), `refund_not_posted` (paid refunds and lost
  chargebacks not in the POS) and `unknown_settlement_line`.
- **Running again** keeps existing items, closes the ones that now match ("Matched on a later
  run") and never reopens a manual resolution.
- **Payout report** (PO-08, PY-13), written by every run: sales − Paystack fees − Skipa fee −
  chargebacks = payout. Refunds paid by the store are shown beside it, not inside it. Status is
  `tied`, `mismatch` or `awaiting_payout`, and the report includes the bank account's last 4
  digits.
- **Alerts:** one store alert per day while items are open (RECON-002, -003 or -004), with one
  email to head office (`recon_items`). There is also a platform alert when the money doesn't tie
  (RECON-003). Both close when the day has no open items.
- **Store endpoints:**
  - `listReconDays`: last 14 days by default; payout shown only without a branch filter.
  - `listReconItems`: by date and status, with a cursor; reference, amount and liability included.
  - `resolveReconItem`: reason of at least 10 characters, audited, 409 if already resolved.
  - `retryPosting`: sends the sale, refund or chargeback to the POS again now (202); 409 for
    anything else.
  - `getPayoutReport`: 404 before the day's first run.
  - Managers act only on their branches' items; store-wide items (unknown payout lines) are
    for head office.
- Tests:
  - 5 reconciliation integration tests. **ac-12.5-1** is a 500-order day with 11 seeded problems:
    every order is matched (492) or has an item with its cause, and running again changes nothing.
  - A later payout closes its item; retry and resolve.
  - **ac-12.5-4**: the day awaits its payout, then ties, with the Skipa fee equal to the fee split
    by Paystack.
  - The 02:00 scheduling and a failed fetch; scoping to the organisation.
  - Domain tests (fee, business days, match, payout) and a settlement-parsing test.
  - 356 integration tests pass. No contract change.

#### Choices made (tell me if any should change)

1. **Missing fee split:** when Paystack sends no `fees_split`, Skipa's share is stored as 0, so a
   day with fees shows as `fee_split_mismatch` instead of silently tying. Sandbox row P16b.
2. **No adjustment on manual resolve:** resolving an item does not create a
   `financial_adjustments` row (there is no amount to post). Money corrections come with the
   admin's manual correction in M6.
3. **One item per problem:** an order can have more than one item, for example a POS problem and
   a payout problem, so each can be resolved on its own.
4. **Public holidays:** the payout deadline counts weekdays only, so a Nigerian public holiday can
   make a payout show as missing a day early. Question: should we keep a holiday calendar?
5. **Unknown payout lines** belong to the earliest sales day their settlement pays out.
6. **`price_mismatch`** (a POS price different from the receipt) is not detected yet. It needs
   the POS's line prices, which only an API connector can give.
7. **`listPlatformRecon`** (admin) is left for M6. Contract gap: its `ReconDay` rows carry no
   store id, so a per-store list cannot say which store each row is.

## 2026-12-02

### SKP-30 monthly billing (SA-08, PY-13)

- **`recon.billing_monthly`** runs at 03:00 WAT on the 1st and covers the month before (a month
  can also be passed). For every store with settled Skipa payments that month, by settlement date,
  it writes `billing_statements`:
  - settled sales;
  - the fee rate;
  - the fee those orders carried (never reversed by refunds, AD-08);
  - Skipa's share as split by Paystack;
  - a status: `matched`, `mismatch` or `pilot_no_fee`.

  It is safe to repeat. A mismatch raises RECON-005 for the super admin; it closes when a re-run
  matches.

- **Matching rule:** each payment may be off by ₦1 for rounding, but any single payment off by
  more is a mismatch. A month-wide tolerance alone (₦1 × 500 payments) would hide a payment with
  no Skipa share at all.
- **`listBilling`** (`GET /v1/admin/billing?month=2026-11`): super admins, and support agents
  read-only. Defaults to last month; mismatches first.
- **Fix:** the hourly settlement fetch now looks up to a day ahead. Paystack dates settlements at
  00:00 UTC, so just after midnight WAT today's settlement was outside the window. A test caught
  this at 00:30 WAT.
- Tests: ac-SA-08 integration test (one payment with no share → mismatch by exactly its fee,
  RECON-005, idempotent, the admin list, 400 and 403) and domain tests. 357 integration tests
  pass. No contract change.

#### Choices made (tell me if any should change)

1. A month is counted by **settlement date**, not sale date, because the fee is deducted when
   Paystack settles.
2. `feeRateBps` is the highest rate on that month's orders (they snapshot it). A mid-month plan
   change shows the new rate, while the fee totals use each order's own fee.

## M5 status

All four M5 PRs: #53 postings worker, #54 daily files and shift-close, #55 settlements and
reconciliation, and SKP-30 billing. Acceptance criteria with named tests:

- ac-12.5-1: a 500-order day matched or listed with causes;
- ac-12.5-3: 2-hour POS outage, all sales post once;
- ac-12.5-4: the payout's Skipa fee equals the Paystack split;
- ac-PO-03, ac-PO-06, ac-SA-08.

Not done:

- PO-02 in API mode, "a price change shows within 5 minutes", needs the pilot store's POS
  connector. The pull already runs every 5 minutes against `mock_pos`, and the conformance suite
  checks a price change on the next pull.
- The vendor API connector itself waits for the pilot POS to be known.
- The Paystack settlement rows (P16a–c) wait for staging.
- `listPlatformRecon` is in M6; its contract has no store id.

## 2026-12-02 (M6)

M6 plan:

- SKP-31: alerts, Telegram, preferences, templates and the daily summary.
- SKP-32: analytics ingest, reports, PostHog and the weekly loss report.
- SKP-33: admin stores and setup.
- SKP-34: admin shoppers, transactions and audit.
- SKP-35: exports and privacy.
- SKP-36: errors and health.

### SKP-31 Telegram alerts, alert centre, preferences, templates, daily summary (PRD 9, 14.4, NT-03, NT-04, AD-05, AD §6.9)

- **Telegram (AD-05):**
  - A new critical or high platform alert queues `notifications.send_telegram`. The message is
    one line: severity marker, code, title, store, count and admin link.
  - `alerts.renotify` (every 5 min) re-sends open critical alerts every 30 minutes.
  - `alerts.digest` (08:00 WAT) sends the last day's medium and low alerts in one message. It
    also raises NOTIF-004 when receipt emails were held by the budget on 3 days in a week (the
    AD-14 switch trigger).
  - After the last failed retry, or with no bot configured, the alert is emailed to
    `PLATFORM_ALERT_EMAIL` (NOTIF-006, `email_fallback_sent`).
  - Acknowledged or resolved alerts are not sent.
  - Migration 0010 adds `alerts.telegram_sent_at`. New config `ADMIN_APP_URL` (for the links)
    defaults to `https://admin.skipa.ng`.
  - The Telegram client is the Bot API, or the console locally and in tests.
- **Alert centre:**
  - `listStoreAlerts` / `ackStoreAlert`: the organisation's alerts; a manager sees only their
    branches and store-wide alerts.
  - `listPlatformAlerts` / `ackPlatformAlert`.
  - Status filter `active` (default), `open`, `acknowledged`, `resolved` or `all`; cursor pages.
  - Acknowledging twice is fine; a resolved alert gives 409.
- **Preferences (NT-04):**
  - `get/setNotificationPrefs` for any staff session: 12 alert kinds (from the AD §6.9 table) on
    the dashboard and by email.
  - Critical kinds are locked on, and switching one off gives 409.
  - A kind switched off hides its dashboard alerts for that person, and its staff emails are not
    sent (`sendAlertEmail`, now used by refunds, disputes, support, exit, POS and
    reconciliation).
- **Templates (NT-03):**
  - `listTemplates` lists the built-ins and every saved version.
  - `saveTemplate` adds a new version, optionally active. It may only use the placeholders the
    built-in fills; email needs a subject; SMS must stay within 160 characters. Audited.
- **Daily summary (21:30 WAT):**
  - Each manager gets their branches' day; head office gets every branch: sales, exit checks,
    mismatches, refund requests and open alerts.
  - Sent as bulk email (the budget guard applies), respecting the person's preference. Nobody
    gets a summary of an empty day.
- **Fix to #55:** the reconciliation routes now check permissions. `recon.read` covers the days
  and items lists and retry, `recon.resolve` (head office) covers resolve, and `payouts.read`
  covers the payout report. Before, any store staff session passed, so managers could resolve
  items.
- Tests: 9 integration tests (Telegram once, fallback email, renotify and digest, store and
  platform alert centres, preferences, templates, daily summary) and domain tests. No contract
  change.

#### Choices made (tell me if any should change)

1. **Critical alert kinds:** exit phone offline, POS failing, payout mismatch and chargeback raised
   are locked on. The PRD is not in the repo, so the list follows the AD §6.9 table.
2. **Who gets Telegram:** only the Skipa team's platform alerts go to Telegram. Store alerts stay
   on the dashboard and in email.
3. **Template versions:** the built-in templates are version 1, and saved ones start at 2.

### SKP-32 analytics ingest, PostHog, live view and overview (AN-01–11, SD-01, SD-04, SA-02, 13.6)

- **`POST /v1/events`** (`ingestEvents`):
  - Who may send: the shopper app with its device token or a shopper session; the exit, store
    and admin apps with their own staff session. Rate limit 60 batches/min per person or device.
  - Each event is checked against the tracking plan (`@skipa/contracts/events`). Dropped and
    logged, never stored:
    - unknown names;
    - events from an app the plan doesn't list for them;
    - times more than 5 min ahead or 7 days old;
    - properties the plan doesn't list, and non-plain values.
  - Standard properties are added: app, version, platform, device class and browser from the
    User-Agent (no model strings), network type, screen, device/shopper/user and request ID.
  - Organisation and branch come from the shopping session if it belongs to the caller
    (shoppers), or from the staff member's own branches. They are never taken from the event.
  - A retry is stored once: migration 0011 adds a unique index on
    `(client_event_id, occurred_at)`.
- **Partitions (AN-11):** `analytics.partitions_maintain` (01:00 WAT) keeps 3 months ahead and
  drops partitions older than 24 months. It works through two `SECURITY DEFINER` functions,
  because the worker role cannot create tables. Before this, partitions stopped at December 2026,
  so events from 1 January would have failed.
- **PostHog (AD §9.2, AN-07):** `analytics.forward_posthog` runs every 5 min.
  - Batches go to `/batch/` with person profiles off. `distinct_id` is the shopper, else the
    device, else the staff member. Properties are the plan's and the standard ones, so no
    personal data.
  - The cursor (`analytics.forward_state`) only moves after PostHog accepts a batch, and
    `$insert_id` lets PostHog drop repeats. It starts at its first run: history is not
    back-filled.
  - Over `POSTHOG_MONTHLY_CAP`, client events are sampled 1 in 10 (stable per event) and server
    events always go. Without `POSTHOG_API_KEY` nothing is forwarded.
- **`getLive`** (store): today's sales, receipts, unique devices, exit checks and mismatches;
  shoppers in store (active in the last 30 min); payments confirming; exit phones (online when the
  last heartbeat was under 45 s ago); open alerts as "needs action". All from our own tables
  (AN-10). Branch-scoped: a manager asking for another branch gets 403.
- **`getOverview`** (admin): the same across every store, with offline exit phones and open
  critical and high platform alerts.
- Tests:
  - 6 integration tests. **ac-13.6-1** sends every client event in the plan from its app and
    checks the standard properties.
  - Also covered: dropping and trimming, ownership of sessions and branches, the live view and
    overview, the partitions, and PostHog forwarding (retry on failure, no personal data).
  - Domain tests. 363 integration tests pass. No contract change.

#### Choices made (tell me if any should change)

1. **Unique visitors (AN-09):** counted as distinct devices, never mixed with shoppers.
2. **PostHog history:** forwarding starts from the forwarder's first run.
3. **Over the cap:** client events are sampled 1 in 10, stable per event.
4. **Shoppers in store:** a session active in the last 30 minutes.
5. **Migration numbering:** this PR's migration is 0011, after #59's 0010 (merged into this branch).

### SKP-33 store and platform reports, loss programme (13.3, 13.4, AN-08–10, SD-07, CT-08, D-21)

- **`getStoreReport`** (8 reports: traffic, funnel, sales, products, exit_loss, payments, shoppers,
  support):
  - SQL over our own tables (AN-10), bucketed by hour, day or week in WAT. Weeks start on Monday.
  - Default range: the last 7 days by day. Ranges are capped at 7 days by hour, 92 by day and 366
    by week.
  - Each key's series is zero-filled over every bucket. Totals are additive sums plus rates worked
    out from the totals, never averaged over buckets:
    - average basket;
    - mismatch rate;
    - payment success rate;
    - conversion rate;
    - average seconds to confirm a payment;
    - median minutes to the first ticket reply.
  - Products adds the top 10 by units.
  - Each report returns the metric-dictionary definitions it used (AN-08).
  - Branch-scoped: a manager asking for another branch gets 403.
  - Visits are sessions; visitors are distinct devices (AN-09).
- **`getPlatformReport`** (8 reports: growth, engagement, conversion, revenue, product_health,
  store_comparison (one series per store), skipa_home, loss): by day, `admin.read`.
- **Loss programme (pilot stores only, CS-07):**
  - **`recordBaseline`:** a category's loss before Skipa; margin 300 bps (3%) by default.
  - **`recordLossCount`:** the week's stock-count loss (the week starts on a Monday). Skipa's sales
    of that category that week are taken from the receipts. A second count for the same week is 409.
  - **`getLossReport`:** each branch and category's loss rate for a week (default: last full week)
    against the baseline + margin (`within`, `over`, `no_baseline`, `no_count`, `no_sales`), with
    8 weeks as series.
  - **`reports.weekly_loss`** (Mondays 08:00 WAT): last week to head office (`weekly_loss` email,
    preference-aware).
  - Paid-plan stores get 403 from all three.
- New module `modules/reports`; domain `packages/domain/reports.ts`.
- Tests: 6 integration tests and 5 domain tests. 377 integration tests pass. No contract change.

#### Choices made (tell me if any should change)

1. **Plan gating:** the loss report and counts are pilot-only like baselines (CS-07 lists the loss
   report as plan-gated). Paid stores get 403 rather than an empty report.
2. **Loss count vs sales:** a week's loss is divided by Skipa's sales of the category (the PRD 2.4
   comparison), not by the store's whole till.
3. **Margin:** the allowed rate is the baseline rate + the agreed margin (300 bps unless set).
4. **Platform reports:** by day only; the contract has no granularity parameter for them.

### SKP-34 super admin: stores and platform configuration (11.1, 7.2, SA-04, SA-09, CS-06, CS-07, PY-12, 12.1) (contract-change)

- **Stores** (`tenancy/admin.ts`):
  - **List and read:** search by name, filter by status. Includes branches, POS status and
    30-day sales.
  - **Create:** the store starts in `onboarding`, and its first head office admin is invited by
    email in the same transaction. If that email already has an account, the request is 409 and
    nothing is created. A pilot needs an end date.
  - **Update:** name, status or fee, with a reason (at least 5 characters). The reason is audited,
    and an ended store can no longer change.
  - **Plan change (SA-09):** pilot ↔ paid, with a reason. Asking for the plan the store already
    has is 409.
  - **Paystack subaccount (PY-12):** created once (409 after that), with Skipa's percentage at 0
    because the fee is charged per order. Only the account's last 4 digits are kept. A refusal
    from Paystack is a 400 asking to check the bank details. The Paystack client, the fake and
    the monitored wrapper gain `createSubaccount`.
  - **Branch:** created in onboarding with Skipa off; the code is unique per store (409).
  - **POS connection:** the connector must exist and match the mode. Credentials are encrypted
    (NF-08), never returned and never audited.
- **Onboarding checklist:** migration 0012 adds `onboarding_steps`, which the app role cannot
  reach. Rules are in `packages/domain/onboarding.ts`.
  - Steps Skipa can see are derived: subaccount, POS live, products, weights, staff, QR signs
    printed, baselines (pilot only; not applicable for paid stores).
  - The super admin ticks the rest, adds notes, or marks a step not applicable. The first open
    step is "now".
  - Go-live can only be approved once every other step is done (409 otherwise). Ticking the
    agreement records its date.
- **Feature flags (SA-04):** on/off and rollout (store ids, branch ids, percent 0–100), with a
  reason, audited.
- **Platform settings (CS-06):** `defaults`, `timeouts`, `emailDailyReserve` (0–100) and
  `chargebackReserveLowWaterKobo` (already read by disputes). Only the keys sent change; audited.
- **Standard categories (7.2):** list, and create with a unique key (409).
- **Users (11.1):** every staff account, with its store, status, last sign-in and active
  sessions; search and role filter.
- **Permissions:** GETs need `admin.read`, so support agents can read them. Changes need
  `admin.stores` (stores, onboarding, branches, POS), `admin.billing` (plan, subaccount),
  `admin.flags` (flags) or `admin.config` (settings, standard categories).
- **Contract change:** `configurePos` had no request body. It now takes `PosConnectionInput`
  (`connectorKey`, `mode`, `config`, `skipaTillId`, `status`). The contract is now 179 operations
  and 149 schemas.
- Tests: 9 integration tests and 2 domain tests. 386 integration tests pass.

#### Choices made (tell me if any should change)

1. **Default fee:** a new store's fee is 200 bps unless given. A pilot store pays 0 anyway, because
   the fee is only charged on the paid plan.
2. **Email reserve:** `emailDailyReserve` is stored but the worker still reads `EMAIL_DAILY_RESERVE`
   from config. Using the setting is a small follow-up if you want it live-editable.
3. **Contract quirk:** `createStandardCategory`'s request uses the full `StandardCategory` schema,
   so clients must send an `id`, which the server ignores. A small contract fix
   (`StandardCategoryInput`) could come with the next contract PR.
4. **Paystack errors:** a refusal from Paystack is a 400 telling the admin to check the bank
   details. Retryable Paystack errors surface as 500 so the admin can try again.

### SKP-35 super admin: shoppers, reason gate, view-as, switches, audit logs (RB-04/05/07, SA-03, SA-05, SA-07, SD-20, 11.1)

SKP-35 is split: this PR covers people and access. SKP-36 will cover transactions, receipt lists
and traces, store shoppers, visited stores and the platform reconciliation list.

- **Reason gate (RB-05):** `requestPersonalDataAccess` gives a 30-minute grant for a shopper, a
  store's shoppers or an order.
  - A reason of at least 10 characters is required. The grant is logged in
    `audit.personal_data_access` and only works for the admin who asked.
  - Requests that send it as `X-Skipa-Access-Grant` see that shopper unmasked: name, phone and
    email.
  - Without a grant, lists show the first initial and the masked phone.
- **Shoppers:**
  - `searchShoppers`: search by phone (matched on its lookup key, never stored in clear) or by a
    receipt they paid.
  - `getShopper`: includes receipts, stars and stores visited.
  - `suspendShopper`: needs a reason. All the shopper's sessions are revoked and the suspension
    is audited. Suspending twice is 409.
- **View as store (SA-03):** migration 0013 adds `sessions.view_as_organisation_id`.
  - `startViewAs` (with a reason) returns a store-surface token that acts as that store's head
    office, for all branches or one, idle 30 min, at most 1 h.
  - Every write in that session is 403 AUTH-008 (checked in the auth hook, before any route). It
    only works for super admins and support agents.
  - The view is written to the store's own audit log.
- **Store visibility (RB-07):** `getAdminAccessLog` shows the store's head office the grants for
  its shoppers and every view-as of the store, with who and why.
- **Audit logs:** `getAuditLog` (admin: by store, action prefix and WAT dates) and
  `getStoreAuditLog` (head office: `audit.read`). Actors are shown by name.
- **Switches (SA-05):**
  - `adminSwitchBranch` switches one branch on or off for any store.
  - `platformSwitch` switches Skipa off everywhere; every branch then shows `off` and check-ins
    stop, until it is switched back on. Discovery, the store page and the check-in guard all read
    it.
  - Switching off needs a reason and the typed confirmation `SWITCH OFF SKIPA`. Asking for the
    state it is already in is 409. Audited.
- **Permissions:**
  - `admin.read`: lists and logs (support agents too);
  - `admin.view_as`: grants and view-as;
  - `admin.users`: suspending shoppers;
  - `admin.platform_switch`: the switches.
- Tests: 5 integration tests (masked, then grant, expiry and owner; suspension; view-as with
  AUTH-008 and both store logs; branch and platform switches). 391 integration tests pass. No
  contract change.

#### Choices made (tell me if any should change)

1. **Grant scope:** a `shopper` grant unmasks that shopper on its own record and in search
   results. Store and order grants are logged (so the store sees them), but only shopper records
   unmask today.
2. **Masked names:** a masked name shows only the first initial ("C.").
3. **View-as limits:** a view-as session lasts at most an hour and cannot be extended. It uses the
   store surface, so the store dashboard works unchanged.
4. **Platform switch vs payments:** the platform switch is separate from the payments breaker
   ("pay at the till"). Off means Skipa is off.

### SKP-36 transactions, traces, store shoppers, visited stores, platform reconciliation (11.1, 11.3, SA-06, SD-02, SD-05, CS-01, ST-09, SH-30, PO-07) (contract-change)

- New module `transactions`, which owns no tables. It reads receipts, orders, attempts, history,
  exit plans, POS postings, payout reports and the star ledger, and reuses the other modules'
  views.
- **Receipt lists:**
  - `listReceipts` (store; `receipts.read`, branch-scoped) and `listTransactions` (admin, any
    store).
  - Filters: text (receipt, order or payment reference prefix), status, channel, amount range and
    WAT dates.
  - Newest first; keyset cursor; `limit` 1–100.
  - Shows payment channel and whether the exit plan flagged it. The phone is never shown here.
- **Traces:** `getReceiptTrace` (store; another store's or another branch's receipt is 404) and
  `getOrderTrace` (admin). They return:
  - the receipt, without the exit QR (staff must never hold a usable exit token);
  - the order;
  - the CS-01 history with who made each change;
  - the payment (reference, channel, Paystack fee, Skipa fee, card BIN and last 4);
  - exit checks, the POS posting, the refund and chargebacks;
  - the day's payout.
    The receipts, payments and disputes modules now expose their staff views (`staffViewIn`,
    `staffOrderView`, `disputesOfOrderIn`).
- **Store shoppers (ST-09):**
  - Registered shoppers by visits, with the stars they hold at this store.
  - Names are first name and last initial only; no phone. The reference is a stable `S-XXXXXXXX`,
    not the internal id.
  - `starRange` is `5-9`, `10+` or `10` (a lone number means "or more", because an unencoded `+`
    arrives as a space).
- **Visited stores (SH-30):** a registered shopper's stores, most recent first, with logo and last
  branch.
- **Platform reconciliation (`listPlatformRecon`):** one row per store for a WAT date (default
  yesterday): receipts, sales, POS sales, payout, open items and status.
- **Contract change (additive):** `ReconDay` gains optional `organisationId` and `storeName`
  (filled on the admin list only). This closes the gap noted in SKP-29.
- Tests: 6 integration tests (lists and scoping, cursor, traces, shoppers, visited stores, platform
  reconciliation). 397 integration tests pass.

With this PR, M6's admin APIs are done except exports and privacy (SKP-37) and errors and health
(SKP-38).

#### Choices made (tell me if any should change)

1. **Shopper names (Q12):** stores see the first name and last initial only, never the phone.
2. **Exit QR:** traces never include the exit QR, even while it is still valid.
3. **Phone in lists:** `phoneMasked` stays empty in receipt lists, for stores and the admin alike;
   the admin uses the reason gate (SKP-35) to see a shopper.

### SKP-37 exports (SD-05, SA-07, RB-07) (contract-change)

The rest of M6 is split: SKP-37 exports, SKP-38 privacy (shopper data requests, retention purge,
store offboarding), SKP-39 errors and health.

- New module `exports`, which owns the `exports` table.
  - `createExport` (store, `exports.create`) and `createAdminExport` (admin) queue the export.
    Both are idempotent (`Idempotency-Key`), and every export is written to the audit log, so head
    office sees who exported what (RB-07).
  - `exports.build` writes the CSV under `FILES_DIR/exports/` (up to 100,000 rows).
  - `getExport` / `getAdminExport` report status. The link works for 24 hours, then the status
    reads `expired`.
- **Datasets:** receipts, exit_checks, refunds, disputes, support_tickets, reconciliation,
  audit_log, shoppers (by reference, with visits and stars), and for the Skipa team only
  `transactions` and `stores`.
  - Times are WAT and amounts are naira with 2 decimals.
  - No personal data: shoppers appear only as `S-XXXXXXXX`.
  - Filters: `from` / `to` (WAT dates) and `branchId`, plus `organisationId` for the admin.
    Unknown filters are 400.
- **Who sees what:**
  - `audit_log` and `shoppers` exports are for head office only.
  - Managers export only their own branches and see only their own exports; head office sees all
    of the store's.
  - Admin exports are invisible to stores.
- **Contract change (additive):**
  - `getAdminExport` (`GET /v1/admin/exports/{id}`): the admin could create an export but not
    follow it.
  - `downloadExport` (`GET /v1/exports/{id}/download`, store or admin session): `downloadUrl` had
    no route to point at.
  - The contract is now 181 operations.
- Tests: 5 integration tests (head office export end to end, manager scoping and refusals, expiry,
  admin export kept from stores, every dataset building). 402 integration tests pass.

#### Choices made (tell me if any should change)

1. **xlsx:** refused (400) for now. It needs a spreadsheet library, which is a new dependency for
   you to approve; CSV opens in Excel and Sheets.
2. **Old files:** export files are removed after 7 days by the retention purge, which comes in
   SKP-38. Until then they stay on disk.
3. **Size cap:** 100,000 rows per export. A larger export needs a narrower date range.

### SKP-38 privacy: shopper data requests, retention purge, store offboarding (NF-16, NF-17, AD §7.6, §11.5) (contract-change)

The lead chose the defaults on 2 Dec (asked before coding, brief §19): deletion runs at the next
hourly run, deletion removes the profile and its links (not support text), offboarding queues the
store's exports and purges after 30 days, and a shopper's export downloads for 7 days.

- New module `privacy`, which owns `pii.data_requests` (migration `0014`: the stores a shopper had
  visited are copied onto the request, so stores still see it after a deletion; one offboarding per
  store).
- **Shopper requests** (`createDataRequest`, `listDataRequests`): `?type=export|delete` (export if
  left out); one open request of each kind (409); due in 30 days; audited.
- **`privacy.process_requests`** (hourly):
  - Export: a JSON file under `FILES_DIR/data-requests/` with the profile (phone and email
    decrypted), consents, stores visited, devices, orders with items and receipts, refunds, stars
    and support conversations (store internal notes left out). Downloadable for 7 days.
  - Delete: the profile becomes a tombstone (name "Deleted shopper", phone and email removed,
    status `deleted`); devices unlinked; visited stores deleted; sessions revoked; guest contact
    emails, sign-in codes and masked destinations on notifications removed; the shopper's own
    export files deleted. Orders, receipts, refunds, disputes, stars, consents and tickets stay,
    pointing at the tombstone id (AD §7.6).
  - A request still open 5 days before its deadline raises **PRIV-001** (new code, high) for the
    Skipa team.
- **Store view** (`listStoreDataRequests`, head office only, `data_requests.read`): requests from
  shoppers who had visited the store; never a download link.
- **`privacy.retention_purge`** (03:30 WAT): guest contact emails past their date (kept while the
  ticket or refund is open again), sessions and sign-in codes 30 days after they ended, idempotency
  keys after 24 h, `error_events` after 24 months, export files after 7 days (status `expired`),
  shopper export files after 7 days.
- **`privacy.store_offboarding`**: setting a store to `ended` enqueues it in the same transaction.
  It opens the offboarding (due 30 days after the end, `data_deletion_due_on` set) and queues one
  CSV export per store dataset as the super admin who ended it (ids in the audit log). The daily
  run (04:00 WAT) starts any missed one (no exports; medium PRIV-001 alert to make them by hand)
  and, once due, anonymises the store's staff and signs them out, cancels invites, deletes its
  shoppers' visited-store links and guest contact emails, clears the head office email. Sales,
  receipts, refunds, disputes and the audit log stay.
- **Contract change (additive):** `downloadDataRequest`
  (`GET /v1/me/data-requests/{requestId}/download`): `DataRequest.downloadUrl` had no route. 182
  operations. `packages/api-client` types regenerated.
- Tests: 11 integration tests (export end to end, store visibility, deletion, PRIV-001, retention,
  offboarding start, missed start, purge after 30 days, export link expiry). 413 integration tests
  pass.

#### Choices made (tell me if any should change)

1. **Store offboarding exports** are platform exports (made as the super admin who ended the store)
   so the Skipa team hands them over; the store's own staff are removed 30 days later anyway.
2. **Audit logs older than 24 months** are not archived yet: AD §7.6 says "archived encrypted to
   R2", which needs R2 access (staging). They are kept until then.
3. **Suspended shoppers** may still ask for their data or deletion (a legal right).
4. **Known gap:** `@skipa/api-client`'s realtime test times out locally on clean `main` too (MSW
   timing on this machine); it passes in CI.

### SKP-39 errors index, service health and the Sentry tunnel (ER-01, ER-02, ER-09, ER-11, AD §10.1)

- **Error index** (`platform/error-index.ts`): every catalogue code logged at warn or above by the
  API or the worker becomes an `error_events` row, sampled to one per app, code, store and minute
  per process (AD §10.1). The logger feeds it, so no call site changes; writes never block or fail
  a request. Severity `warning` is stored as medium and `store` as low (the table allows four).
- **Log context:** a staff request now puts the user's role, store and (exit phones) branch on the
  request context, so log lines carry `org_id` and `role` as AD §10.2 shows, and errors are
  attributed to a store.
- **`listErrors`** (`GET /v1/admin/errors`, super admin, support agent read): one row per code and
  store with the sampled count, newest severity, release and last seen; filters `from` (WAT date
  or ISO time, default 7 days, at most 366), `module` (code prefix such as `PAY`),
  `organisationId`, `release`. `glitchtipUrl` links to GlitchTip's issue search for the code when
  `GLITCHTIP_URL` is set.
- **`getServiceHealth`** (`GET /v1/admin/health`): api (release), database (query time), queue
  (jobs waiting, oldest, failed in the last hour; bad above 500 waiting, AD §10.5), paystack
  (breaker and forced modes), pos (failing connections), sms (delivery rate over 30 min; warn
  below 90%), email (sent today, held by the budget, failed), telegram (failed alert sends in
  24 h). `/health/ready` now reports the Paystack breaker (`degraded` while payments are off).
- **`sentryTunnel`** (`POST /v1/monitoring/tunnel`): no session or `X-Skipa-Client` (the SDK posts
  a simple request), 60/min per IP, 1 MB. Only envelopes for the web apps' own DSNs
  (`SENTRY_FRONTEND_DSNS`) are forwarded to GlitchTip, so the API is no open relay; only event,
  session and client-report items are kept (attachments dropped); events are scrubbed again on the
  server (browser and OS name kept); coded API errors the apps report (`error_code` tag) are
  indexed with app, release, screen, browser and request ID. Always 200.
- New optional env: `SENTRY_FRONTEND_DSNS` (comma list), `GLITCHTIP_URL`. Staging needs both set
  in `staging.sops.env` once the four GlitchTip projects exist.
- No contract change.
- Tests: 5 integration tests (logged code indexed once per minute with its store, Errors filters
  and validation, Service health incl. a forced-off breaker and failing SMS, tunnel forwarding and
  scrubbing and indexing, foreign DSN and malformed envelopes dropped), 6 unit tests (envelope
  parser, sampling, severity mapping, logger feed). 418 integration tests pass.

With this PR the backend side of M6 is done except branding (next PR) and the POS push webhook.

#### Choices made (tell me if any should change)

1. **Every coded error is indexed**, including low ones such as AUTH-001 and SYS-404; sampling
   keeps the volume bounded and the screen can filter by module. Uncoded browser crashes stay in
   GlitchTip only (AD §10.1 indexes "errors with a Skipa code").
2. **Counts are sampled:** a code that fires 300 times in one minute for one store counts 1. The
   Errors screen shows trends, GlitchTip the exact numbers.
3. **The tunnel answers 200 for dropped envelopes**, so a misconfigured app does not retry forever
   and nobody learns which DSNs are accepted.

### SKP-40 store branding (PRD 10.3, BR-01–11, AD §6.13) (contract-change)

- **`packages/domain/contrast.ts`** (shared with the branding editor): WCAG contrast, the brand
  slots and the contrast report. Slots follow the design canvas, which reproduces tokens.css v1.1
  exactly for Adunni, Harbour and Skipa: hover/pressed = each sRGB channel × 0.86 / × 0.72,
  subtle = 10% of the colour on white, text on the primary always white (SD-Branding), text on
  the accent white or ink, brand text darkened until it reads on white, paper and the subtle tint.
  A failing colour gets a suggested shade: same hue, darker in OKLCH until white text reaches
  4.5:1. Report pairs: `onPrimary/primary|primaryHover|primaryPressed`,
  `primaryText/surface|page|primarySubtle`, `onAccent/accent`. 100% line coverage.
- **New module `branding`** (owns `branding_versions` writes and the new `brand_assets` table,
  migration `0015`):
  - `getBranding` (managers and head office): draft, live and history, newest first.
  - `saveBrandingDraft` (head office, `branding.publish`): the whole draft; validates colours
    (`#RRGGBB`), the store's own images of the right kind, text limits, social links; returns the
    tokens and the contrast report. One draft per store, edited in place.
  - `uploadBrandAsset` (BR-05): JPEG, PNG, WebP or SVG up to 10 MB → WebP with `sharp`, orientation
    applied, metadata stripped, inside 512×512 (square logo), 960×320 (wide logo) or 1440×720
    (cover), quality then size stepped down until ≤ 50 KB / ≤ 150 KB; hashed immutable keys
    `o/<org>/<kind>.<hash>.webp`.
  - `publishBranding` (idempotent): recomputes the report and refuses (409, report in `details`)
    unless every pair passes (BR-04); the old live version becomes history; audited;
    `branding_published` tracked with `fields_changed`.
  - `restoreBranding` (BR-03): an old version is copied into the draft; shoppers see nothing new
    until it is published.
  - `listAllBranding` and `resetBranding` (BR-09): every store's live branding; a reset (reason
    required) returns the store to Skipa's colours with its own name, keeps the history, is
    audited and emails head office (`branding_reset` template).
- **Storage:** Cloudflare R2 through its S3 API with hand-written SigV4 (no S3 SDK) when the four
  `R2_*` keys are set; otherwise local disk under `FILES_DIR/brand-assets`, served by the API at
  `/dev-assets/*` outside production (`.env.example`: `R2_PUBLIC_BASE_URL=http://localhost:4000/dev-assets`).
- **Dependency:** `sharp` 0.34.5 (approved, brief §3), pinned; its build script stays off
  (`allowBuilds`), as the prebuilt libvips binaries for macOS and Debian ship as optional
  packages.
- **Default look (BR-07):** a store without published branding now shows Skipa's colours with its
  own name (was "Skipa"), as the canvas reset copy says.
- **Seed:** Adunni Mart and Harbour Grocers have published branding; Adunni's tokens equal
  `check-in.json`, and with `R2_PUBLIC_BASE_URL=https://assets.skipa.ng` the URLs do too.
- **Contract change (additive):** `BrandingVersion` gains optional `organisationId` and `storeName`
  (the admin list did not say whose branding each entry was). `packages/api-client` and the mocks'
  operation list regenerated.
- Tests: 8 integration tests (images within limits and served, validation, draft slots, publish
  blocked with a suggestion, publish with store page, audit, analytics and idempotent replay,
  history and restore, admin list and reset with email), plus the seed brand check; unit tests
  for contrast (10), images (2) and SigV4 (4, including AWS's published signing-key example).
  427 integration tests pass.

With this PR the backend side of M6 is done except the POS push webhook (below).

#### Choices made (tell me if any should change)

1. **Slot formulas from the canvas, not the AD:** AD §6.13 says "darkened 8%/16% in OKLCH", but
   tokens.css v1.1 (canvas, AD-01) is RGB × 0.86 / × 0.72, and only that reproduces the agreed
   tokens and fixtures.
2. **Suggested shade = nearest passing** (just over 4.5:1, e.g. #F2C94C → #917300). The canvas
   mock shows a deeper #7A5B00 (5.9:1); a margin can be added if you prefer.
3. **Images are processed in the request**, not by a `branding.process_asset` job: the upload
   returns the final size and dimensions (the contract's `UploadedAsset`), and sharp works off the
   event loop.
4. **Managers can view branding but not change it**; head office edits and publishes
   (`branding.publish`, AD §6.3). The per-branch welcome override (BR-01) has no field in the
   contract and is not built.
5. **Reset needs `admin.stores`**; support agents can only list.

### POS push webhook (PO-02, AD §6.7; brief §10)

- `POST /v1/webhooks/pos/{connectorKey}/{organisationId}` (`posPush`, no contract change): the
  connector's `verifyPush()` checks the signature on the raw bytes with the organisation's own
  secret (from `pos_connections.config_enc`), then the products are applied in one transaction
  through `catalogue.applyPosProducts` (`source = 'pos_push'`), with a `catalogue_push` sync run.
  Answers 202 with no body.
- A push only names what changed: products it leaves out are untouched (removal is `active:false`,
  as in pulls). Price history, fresh prices and the debounced snapshot rebuild work as for pulls.
- **`mock_pos` now pushes:** `config.pushSecret` (≥ 16 characters) turns it on. Headers
  `X-Mock-Pos-Timestamp` (unix seconds) and `X-Mock-Pos-Signature: sha256=<HMAC-SHA256 of
"<timestamp>.<raw body>">`; a timestamp more than 5 minutes off is refused (no replays). Body
  `{"products": [PosProduct…]}`, at most 5,000 products; the route takes up to 2 MB.
  `signMockPush()` builds the headers for tests and local demos.
- Errors: unknown connector or one without pushes → 404; bad signature, old timestamp, or an
  organisation not on that connector in API mode (or switched off, or ended/paused) → 401
  `POS-003`, logged as `webhook.rejected` with the code, so it shows in the error index; a signed body that
  is not a push → 400 `SYS-400`; bad rows → 202 with the run's `POS-004` detail, as for pulls.
- Rate limit 120 per minute per connector and organisation.
- Tests: 8 integration tests (signed change applied with others untouched, history and run,
  `last_success_at` kept; new product in its mapped category with a bad row; inactive → removed;
  wrong secret, replay and unsigned refused with nothing changed; other organisation, unknown
  organisation and disabled connection alike; 404s; non-push body; failing → live) and 3 unit tests
  for `verifyMockPush`. 435 integration tests pass.

With this, the backend side of M6 is done.

#### Choices made (tell me if any should change)

1. **Applied in the request, not queued:** a push is at most 5,000 products and applies in
   well under a second (a full 2,606-product pull takes 80 ms locally), and the POS gets a real
   answer. 202 is kept as the contract says.
2. **One answer for everything we cannot verify:** "not connected", "connector switched off" and
   "wrong signature" are all `POS-003`, so the endpoint cannot be used to learn which stores use
   which POS. Only an unknown connector key (public knowledge) is 404.
3. **A push does not move `last_success_at`:** that is the next pull's `since`, and a partial
   push says nothing about the products it left out. It does update `last_sync_at` and turns a
   `failing` connection `live` (the POS is clearly reachable).
4. **Rejected pushes leave no sync run,** so a stranger cannot fill the store's health view with
   failures; they are in the logs and the error index instead.

## 2026-12-05

### Hosting moves to OVHcloud (AD-16, ADR-37)

The lead approved OVHcloud VPS over Hetzner Cloud for both staging and production. Hetzner raised
prices twice in 2026: in Helsinki a CPX22 is now €16.99 and a CPX32 €30.49. The OVH plans:

- **Staging:** VPS-2 (4 vCores, 8 GB, 75 GB NVMe) in Gravelines, €7.21 a month. It has the same CPU
  and RAM class as production, so the k6 runs on it count.
- **Production:** VPS-3 (6 vCores, 12 GB, 100 GB) at €10.40, provisional until the k6 branch-peak
  test passes on staging; VPS-4 (€19.96) if it does not.

Updated:

- `docs/adr/ADR-37-ovhcloud-hosting.md` (new).
- AD: AD-16 added, and §1.1–1.4, §2.5, §3.2, §4, §11.2, §11.5, §12, §13.6, §14, §15, §17.
  Pilot run cost goes from ≈ $47 to ≈ $25 a month; staging from $18.52 to $7.86.
- Backend brief §3 (both briefs now point at AD-01…AD-16).
- `infra/ansible` README and inventory: the first run is as OVH's `ubuntu` user; manual deploy
  steps while GitHub Actions is unavailable.
- `infra/compose/staging.yaml` header.

The 26 Nov "Staging provisioning" and "CI SSH" items under Blocked are replaced by the list below.
Plan (a) relied on Hetzner's firewall API and has to be redone for OVH. Until Actions is back,
deploys are manual.

### Blocked (staging)

- An OVH VPS-2 in Gravelines, Ubuntu 24.04, with the lead's SSH key; its IP.
- **Domain:** `skipa.ng` cannot be bought through Cloudflare Registrar (it does not sell .ng). It
  must be registered with a NiRA-accredited registrar, then its nameservers pointed at Cloudflare
  (Free plan). After that: `api.staging.skipa.ng` proxied, SSL Full (strict), and an origin
  certificate.
- The lead's admin addresses and SSH public key (`group_vars/all.yml`), and an age public key.
- Paystack test keys.
- GHCR tokens: `write:packages` for pushing by hand, `read:packages` for the server.

## 2026-12-06

### Staging SSH access

- The lead's address (MTN Nigeria mobile) and SSH key are in `infra/ansible/group_vars/all.yml`.
- Mobile addresses change, so the lead chose a recovery path. `deploy` gets a console-only password
  (hash from `SKIPA_DEPLOY_PASSWORD_HASH`, never committed; SSH stays keys only). The new
  `sudo skipa-ssh-allow <address>` replaces the allowed SSH addresses from the OVH web console.
  The playbook refuses to finish while `deploy` has no password.
- Tested: `skipa-ssh-allow` against ufw in an Ubuntu 24.04 container (address change, several
  addresses, Cloudflare rules untouched, bad input refused); shellcheck; playbook syntax check and
  ansible-lint (production profile), run locally because Actions is unavailable.
- **Domain:** `skipa.ng` returns NXDOMAIN from every .ng registry server: it has no delegation.
  Changing the nameservers fails in Whogohost's panel; Whogohost support has been asked.
- **Staging server: temporarily Singapore.** OVH's order API showed no Linux VPS in stock in any EU
  location (only Singapore and Sydney). The lead chose to start staging on a VPS-2 in Singapore
  (`139.99.43.73`, 355 ms from Lagos) and move it to Gravelines when stock returns. Test and seed
  data only, so EU hosting for personal data is unaffected; production stays EU. Note in ADR-37.
- **Staging server hardened** (first playbook run, 6 Dec). Checked on the server: SSH as `deploy`
  with the lead's key only; `ubuntu` refused and its password locked; password logins refused; ufw
  on (22 from the lead's address, 80/443 from Cloudflare's 44 ranges); Docker 29.10, Compose 5.8,
  sops 3.13.3, fail2ban; the server's age key exists (root only).
- Two playbook bugs that only show on a real server, now fixed: `/etc/systemd/journald.conf.d` is
  missing on OVH's image, and `sshd -t` needs `/run/sshd`, which Ubuntu 24.04 creates only while
  sshd runs (socket activation). Also new: the provider's first user (`ubuntu`) gets its password
  locked.
- `.sops.yaml` added with the lead's key and the staging server's key. Both decrypt a test file.
- Next: the three encrypted files. `compose-staging` can be made now. `staging.sops.env` waits for
  the Paystack test keys. The origin certificate waits for the domain; until then a temporary
  self-signed certificate lets the stack start, checked over SSH.
- **Domain live on Cloudflare.** Whogohost fixed the delegation: the .ng registry now points
  `skipa.ng` at Cloudflare (`vick` and `meiling.ns.cloudflare.com`).
- **Staging hostnames are one level deep** (lead, 6 Dec): `api-staging.skipa.ng`, and later
  `shop-staging`, `exit-staging`, `stores-staging` and `admin-staging`. Cloudflare's free Universal
  SSL covers `skipa.ng` and `*.skipa.ng` only, so `api.staging.skipa.ng` would fail TLS at the edge
  without Advanced Certificate Manager (about $10/month). The contract's staging server URL changed
  (contract-change). For the frontend agent: `apps/shopper/src/lib/qr.test.ts` and the comment in
  `packages/api-client/src/client.ts` still use the old names (harmless, frontend-owned).
- **Cloudflare origin certificate** (`skipa.ng`, `*.skipa.ng`, valid to Dec 2041; key checked
  against the certificate) is encrypted in `infra/secrets/origin-staging.sops.json` for the lead and
  the staging server; both decrypt it. Plain copies deleted. `compose-staging.sops.env` holds the
  four generated passwords (Postgres superuser, GlitchTip DB and secret key, Grafana admin). `api-staging.skipa.ng` is proxied to
  the staging server; SSL mode Full (strict).
- **`staging.sops.env`** (44 variables): generated database passwords, the seven app keys, an
  Ed25519 exit-token key (`kid` `stg1`), the SMS webhook secret; the lead's Paystack test keys,
  Africa's Talking sandbox key (username `sandbox`), Termii key, and Resend key and webhook secret.
  Staging hostnames `*-staging.skipa.ng`; email from `onboarding@resend.dev` until `skipa.ng` is
  verified in Resend. The API's own `loadConfig` accepts the file.
- **The repository is public** (lead, 6 Dec), so GitHub Actions runs again at no cost. Before
  relying on that: gitleaks over all 139 commits on every branch found no leaks; every file in
  `infra/secrets` is SOPS-encrypted. Public now: commit author emails, the lead's SSH address and
  the staging server's address (firewall: 80/443 from Cloudflare only, 22 from the lead only).
- **Staging is live** at `https://api-staging.skipa.ng` (6 Dec): image
  `ghcr.io/chibuike-19/skipa-api:ede40e6e…` (built and scanned by `deploy-staging.yml` from #98's
  branch; GHCR serves it publicly, so the server needs no registry login), deployed with the
  playbook as `deploy` from the lead's address, migrated and seeded (50 shoppers, 2,603 products).
  `/health/ready` reports database, queue and Paystack ok through Cloudflare; the origin refuses
  direct connections; an unsigned Paystack webhook gets 401. Eight containers up.
- **Next:** CI deploys over SSH still cannot reach the server (port 22 is open to the lead only);
  until that is solved, merges build the image in Actions and the lead's machine deploys. The `ui`
  job fails on `main` because the admin dashboard screenshots have no committed baselines
  (frontend agent).
- **Email from `skipa.ng`** (6 Dec): the lead verified the domain in Resend (DKIM on `skipa.ng`,
  return path `send.skipa.ng`); staging's `EMAIL_FROM` is now `Skipa <no-reply@skipa.ng>` (brief
  §15). DMARC `p=none` added by the lead. Staging runs `main` (`c41a9209`).
- **Deploy smoke test retries for 30s.** Caddy marks the API down while it restarts and up at its
  next 10s health check, so the first check after `up` could get 503 ("no upstreams available"). A
  failed smoke test also leaves `release.env` naming the previous image while the new one runs,
  which would make a rollback target the wrong release.
- **Web apps on Cloudflare (in progress, 6 Dec).** `deploy-staging.yml` now also runs on every merge
  to `main` and has a `web` job: builds each app against `api-staging` with mocks forced off, writes
  `_headers` (`infra/cloudflare/write_headers.py`: AD §11 CSP with inline scripts allowed by hash
  only, HSTS, nosniff, Permissions-Policy for camera and location), and deploys one Workers
  static-assets Worker per app (AD-16 / ADR-16, not Pages) on `shop-`, `exit-`, `stores-` and
  `admin-staging.skipa.ng`. Tested locally with `wrangler dev` and headless Chrome: SPA fallback,
  headers, no CSP violations on the shopper screens reachable without sign-in. Paystack's window
  is not exercised yet. Needs a token with Workers Scripts Edit (account) and Workers Routes, DNS
  Edit and Zone Read on `skipa.ng`. For the frontend agent: `apps/shopper/src/routes/__root.tsx`
  loads the mock ScenarioBar on `VITE_USE_MOCKS === 'true'` without the `import.meta.env.DEV`
  guard `main.tsx` has, so a production build with that variable set ships the mock toolbar.
- **Web apps live on staging** (6 Dec, run 47653472702 from #100's branch): all four load in
  Chrome on their `*-staging.skipa.ng` addresses and reach the API (check-in at `QR-LK-ENT-01`
  opens Adunni Mart Lekki with its catalogue). Only console error besides expected 401s: Cloudflare
  Web Analytics injects its beacon, which the CSP blocks; the lead is turning the injection off
  rather than widening the CSP (PostHog is the AD's analytics).
- **GlitchTip on staging** (6 Dec): organisation `skipa`, projects api, shopper, exit, store,
  admin; DSNs on the private host `glitchtip:8000` (`GLITCHTIP_DOMAIN`), `CSRF_TRUSTED_ORIGINS`
  `http://localhost:8000` so the UI works through the SSH tunnel. `SENTRY_DSN`,
  `SENTRY_FRONTEND_DSNS` and `GLITCHTIP_URL` in `staging.sops.env`; app DSNs as repository
  variables passed to the builds. Checked: an API event and a browser envelope through the public
  tunnel both arrive; login through the tunnel works. Not yet: source map upload (ER-12).
- **Staging payments fixed** (6 Dec): every payment failed with `PAY-002` (Paystack 404 on
  initialize) because the seeded stores carried placeholder subaccount codes that do not exist in
  the Paystack test account. The lead made Adunni's test subaccount in the dashboard; I set its
  `percentage_charge` to 0, created Harbour's through the API and pointed both stores at the real
  codes. Initialize now succeeds for both. Paystack's test bank `001` is refused for subaccounts
  (findings P17); runbook in `infra/ansible/README.md`. For the frontend agent: the pay screen
  shows "You're offline" for any unrecognised API error, including `PAY-002`; it should say
  payments are unavailable instead.
- **HTML emails (lead, 6 Dec).** Every email is plain text today (templates are text; the Resend
  client sends no `html`). The canvas has an HTML design only for the store summary emails
  (SD-Email); the shopper receipt email was never designed. Decided: the lead designs the receipt
  email on the canvas first and the backend builds it from there. Meanwhile the backend adds HTML
  support (HTML part plus the plain-text fallback) and builds the summary emails from SD-Email,
  closing the frontend review's findings (`docs/reviews/2026-12-03-summary-emails.md`). The receipt
  email can show: store and branch name, receipt number, date and time (WAT), each line (quantity,
  name, line total), total, payment method, and a link to the receipt and exit code in the app.
- **For the frontend agent: staff sign-in fails on staging with AUTH-001 "device token required"**
  (6 Dec, exit app; store and admin are the same). `requestOtp` and `verifyOtp` need a device token
  for staff too (contract: `security: deviceToken`; the API binds each challenge to the device that
  asked for it, labels exit devices by it and sends super admins a new-device notice from it). The
  exit, store and admin apps never call `POST /v1/devices` or send `X-Skipa-Device`; their mocks do
  not enforce it, so it only shows against the real API. Fix in each staff app as the shopper does
  (`apps/shopper/src/session.tsx` `ensureDevice` + `X-Skipa-Device` on every request): register
  once with `{ platform: 'web', appVersion: '<app>@<version>' }`, keep the token, send it with the
  sign-in calls and after. Worth making the mocks reject `requestOtp`/`verifyOtp` without the
  header so this is caught locally.

## 2026-12-07

### HTML emails from the canvas (15 Emails EM-F00–F03, SD-Email; review 2026-12-03)

Every email now has a designed HTML part beside its plain-text part. The lead added the email
designs to the canvas (`EmailSpec`, `EmailBoard`, `EmailT`, `SD-Email`).

- **Layout** (`notifications/email-layout.ts`): one 600 px single column built from tables with
  inline styles and the tokens.css v1.1 colours written out. Below 480 px the rows stack and the
  button goes full width (EM-01m, EM-11m). It has three headers: the store's brand on shopper
  emails (D-13, with "Powered by Skipa"), Skipa indigo with the wordmark on staff and account
  emails, and red for critical alerts only. Status callouts always use Skipa's fixed colours, with
  a mark and a title (BR-06). There is a hidden preview line. Every value is escaped and only
  http(s) links are used.
- **Designs** (`notifications/email-designs.ts`): one per template. The receipt has the lines,
  total, exit window (only while it is open) and card last four, and thanks the shopper by first
  name only when they are signed in. There are designs for the three refund decisions, the
  support reply as a quote, codes in a box (never in the subject or preview), and the staff alerts
  EM-12 to EM-17. The super admin code, new-device notice and critical alert use the security and
  alert senders. The canvas has no design for `exit_offline`, `refund_requested`,
  `refund_record_reminder` or `branding_reset`, so they use the staff alert style.
- **Super admin wording wins** (NT-03): when a template has a published custom version, its text
  goes into the same frame (header, footer, links made clickable) instead of the built-in design.
- **Senders** (EM-F00 catalogue): "Adunni Mart via Skipa" `<receipts@>` / `<help@>`, "Skipa"
  `<team@>`, "Skipa alerts" `<alerts@>`, "Skipa for Adunni Mart" `<reports@>`, "Skipa security"
  `<security@>`. The domain always comes from `EMAIL_FROM` (`skipa.ng` is verified in Resend).
  On Resend's test domain only the name changes. Names are cleaned so they cannot add headers.
- **List-Unsubscribe** on emails people can switch off (NT-04). It points to the dashboard's
  Settings → Notifications. Critical kinds have none.
- **Daily summary** (review findings 4–8): the subject is "Today at Adunni Mart · ₦3,412,800
  through Skipa". It has the day's total and four figures: sales against the same weekday last
  week, shoppers and the share returning, exit checks with flags and mismatches, and refunds
  waiting for this person (a manager: requested; head office: requested and awaiting head office).
  Then the top 3 products, the 2 busiest hours (WAT), and each branch with its open problem named
  in red.
- **Pilot loss report** (findings 9–13): the subject is "Pilot loss report · 16–22 Nov · loss
  down 31% on baseline". It has four figures: loss against baseline, the agreed margin and
  whether the store is inside it, mismatches out of flagged baskets, and skipped flagged checks.
  Each category reads "1.2% (was 0.9%)", marked when over its allowance (no capitals).
  Uncounted categories say "Not counted yet: enter it in the report". "Worth a look" covers
  categories over their allowance and checker patterns.
- New subjects as the canvas writes them: receipt with its total, the refund decision, "X
  invited you to Y on Skipa", "Refund of ₦32,600 needs your approval · Lekki Phase 1",
  "Chargeback raised · amount · receipt", "Your super admin sign-in code", "New sign-in to Skipa
  super admin". Old placeholders are still filled, so custom versions saved earlier keep working.
- Tests: 26 unit tests (escaping, link safety, every design renders, codes kept out of the
  preview, brand and sender, AD-07 wording, List-Unsubscribe, custom wording, From header
  injection, summary figures, loss email). Integration tests now check the HTML of the receipt,
  daily summary and loss report. All 602 API tests pass. Screenshots at 600 and 375 px were
  compared with the canvas.

#### Where the canvas and the AD disagree (the AD wins, as the brief says)

- EM-10 note "Exit checkers get an SMS invite": every role is invited by email (AD-04).
- EM-22 "Also by SMS to the on-call number": alerts are never sent by SMS (AD-05). The email is
  only Telegram's fallback.
- EM-02 and EM-04 "We're sending it back to your card", "Paystack confirms the refund": the store
  pays and records it (AD-07). The emails say "The store pays refunds itself, not through Skipa"
  and show the recorded method, date and reference.
- EM-05 "Same reply also… by SMS": Support tab and email only (AD-03).

#### Not in this change

- **Logos:** headers show the store's name as text, not its logo. Brand images are WebP, which
  Outlook does not show, and the canvas asks for PNG at 2×. Next: `branding.process_asset` also
  writes a PNG copy of the wide logo for emails.
- EM-06 "Your data is ready": data requests do not send an email yet (the shopper downloads in
  the app). EM-14 "Exit checks worth a look": checker signals show on the dashboard only. Both
  wait until those flows send email.
- No "Sign out everywhere" link on the new-device notice (there is no endpoint for it) and no
  device or place rows on sign-in codes (we do not look up locations).
- No web fonts: loading Inter from Google would tell Google whenever someone opens an email.
  Clients that have Inter use it; the others use Arial.
- Gmail, Outlook and Apple Mail rendering (including dark mode) is still to be checked on staging
  with real sends.

## 2026-12-07 (frontend gaps, batch 1)

### Store dashboard and sign-in contract gaps (contract-change)

Additive only. Closes these gaps from the frontend agent's list in `docs/progress/frontend.md`:
F5 gaps 1–4 and 7, gap 22 (typed error details) and gaps 71–73.

- `LiveSnapshot.branches[]` (store pages; the platform overview has none): each branch in view
  with its Skipa switch (`skipaStatus` from the staff switch), when it was switched off, who
  switched it and why. Also today's shoppers in store, sales, receipts and mismatches, POS sync
  (`ok`, `failing`, `not_connected`) and open alerts. This gives the top bar chip and the
  "Skipa is off at Lekki Phase 1 since 14:58" banner. Head office gets one row per branch.
- `LiveSnapshot.sameDayLastWeek` (`salesKobo`, `receipts`, `shoppers`): the same weekday last
  week up to the same time of day, for "12% more than last Saturday".
- `Alert.branchId` and `Alert.branchName` on Needs action and the alert centre. `listStoreAlerts`
  takes a `branchId` (that branch plus store-wide alerts; a manager gets AUTH-005 for a branch
  that isn't theirs), so the bell can follow the top bar.
- `StaffMe.organisationName` ("for Adunni Mart"). For super admins, `StaffMe.secondStep`
  (`not_required`, `pending` or `passed`) and `secondStepEnrolled`.
- `Error.details` lists its known keys: `field`, `reason` and `attemptsLeft`; other keys are still
  allowed. AUTH-009 now carries `details.reason`: `required`, `wrong_code` (with `attemptsLeft`),
  `not_enrolled`, `already_enrolled` or `off`. AUTH-002 carries `attemptsLeft`.
- Tests: live view branch rows, last week, the switched-off branch, the alert branch and filter;
  the session's organisation name and second-step states; tries left on shopper codes and
  authenticator codes.

#### Still open from F5 part 2

Gaps 5 and 6 (who is in the store now, the activity feed) need a new read model. They come in a
later batch.

## 2026-12-07 (frontend gaps, batch 2)

### Store list contract gaps: refunds, chargebacks, exit checks, tickets, receipts (contract-change)

Additive. Closes frontend gaps 8–11, 13–19, 21, 39, 41, 81 and 85, plus part of 38.

- **Shopper label for store staff (lead, 7 Dec 2026).** A registered shopper whose latest
  `store_profile_sharing` consent for this store is a yes shows as first name and initial
  ("Ngozi A."). Any other registered shopper shows as their masked number
  ("Shopper · 803 \*\*\* 1180"), a guest as "Guest", and a deleted account as "Former shopper".
  The label is on `Refund`, `Ticket` and `ReceiptListItem`, in store views only; the super admin
  lists stay masked (RB-05). Built in identity (`shopper-label.ts`, `storeShopperLabelsIn`),
  because only identity may read `pii.*`.
  **Nothing records `store_profile_sharing` consent yet**: no endpoint or screen lets a shopper
  agree. So every registered shopper shows as a masked number until that flow exists. It belongs
  with gap 62. The older `shopperLabelsIn` used by the store Shoppers list still names every
  shopper whether or not they consented (gap 62, next batch).
- `Refund`: `branchId`, `approvedAt` on every view. On the store list also `branchName`,
  `shopperLabel` and `findings` (Paystack charges that succeeded, the latest exit result).
- `Dispute`: `createdAt`, `organisationId`, `storeName`, `branchId`, `branchName`.
  `listStoreDisputes` takes `branchId`, and a branch that isn't yours gets AUTH-005.
- `ExitCheck`: `checkerId` and `paidAt`. `CheckerSignal.metrics` now lists its keys
  (`flaggedChecks`, `mismatchRateBps`, `branchMismatchRateBps`, `medianDurationMs`,
  `largeBaskets`, `notWeighed`); the API sends only those.
- `Ticket`: `subject` (first shopper message, 80 characters), `lastMessagePreview` (120),
  `firstRepliedAt`, `escalatedAt`, `escalatedToHeadOfficeAt`, `shopperLabel`. `context` is now
  `TicketContext`, which lists the HP-08 snapshot's fields; extra keys are still allowed.
  `escalateTicket` takes an optional `{ reason?, note? }`. Both go into the internal note, the
  SUPP-002 alert and the audit entry. An empty body still works.
- `ReceiptListItem`: `orderId`, `exitResult` (the latest check's result; `waiting` for a flagged
  basket not yet checked), `shopperLabel`. On the store list's first page,
  `PageReceiptListItem.totals` gives `{ count, totalKobo }` for every receipt the filters match.
- `resendInvite` and `cancelInvite` document the 400 the API already sends.
- Mock validator: an optional request body may be left out, as OpenAPI says
  (`packages/mocks/scripts/contract.ts`).
- Tests: unit tests for the label; integration tests for the refund list fields, chargeback
  fields and branch filter, the exit log's checker and paid time, typed signal figures, ticket
  fields and escalation with a reason, receipt totals and labels (including the consent turning
  a label from masked number to name and back).

#### For the frontend agent

- Mock tickets write the chat transcript and payments with keys the API doesn't use. The API
  writes `chatTranscript[] { from, text }` and `payments[] { reference, channel, status,
amountKobo, createdAt }`. Mock checker signals use other metric names. The contract allows
  extra keys so the fixtures still pass, but the screens should read the documented keys.

#### Not in this batch

- Gap 40 (search receipts by phone): it needs a lookup by phone HMAC for store staff, which is
  a data-protection decision. Gap 87 (evidence upload attempts): it needs new columns.
- Gaps 12 and 42 need no change or come with later work (payout account, check-in device).

## 2026-12-07 (frontend gaps, batch 3)

### Staff, catalogue, help and settings contract gaps (contract-change)

Additive: 7 operations and 5 schemas (189 operations, 156 schemas). Closes frontend gaps 20, 23,
24, 25, 27, 29, 30, 31, 32, 33, 34 and 35.

- **Help chat questions (lead, 7 Dec 2026).** New table `help_questions` (migration 0016, RLS by
  organisation). When a shopper asks the help chat a question at a branch, the API stores which
  answer matched, or none. It never stores the shopper or their account, only the device that
  asked. Text is kept **only for unmatched questions**, scrubbed first (`question-scrub.ts`
  removes phone, card and account numbers of 7+ digits, emails and links; at most 300
  characters). The nightly retention purge deletes rows after **30 days**.
  - `matchFaq` returns `questionId` at a store. `POST /v1/help/questions/{questionId}/feedback`
    `{ helped }` takes the shopper's "Did this help?" from the device that asked. The first
    answer counts, and an unmatched question gets 409.
  - `Faq.askedCount` and `helpedPct` on the store list cover 30 days. `helpedPct` is null when
    nobody answered.
  - `GET /v1/store/faqs/unmatched?from=&branchId=` lists unmatched questions, grouped (case and
    punctuation ignored), most asked first, top 50. The default is 7 days, and 30 at most.
  - `POST /v1/store/faqs/match` lets staff try the help chat: same answer, nothing stored.
- **Staff.** `GET /v1/store/staff/{userId}/sessions` (reuses `SessionInfo`) and
  `DELETE /v1/store/staff/{userId}/sessions/{sessionId}` sign one device out without suspending
  the person. The revoke reason is `ended_by_manager`, audited as `staff.session.end`.
  `removeStaff`, `cancelInvite` and session sign-out take an optional `{ reason }` (`StaffRemoval`)
  that goes into the audit log. The same rule applies: managers act only on the staff they manage.
- **Catalogue.** `Category.readiness` adds `total`, `variablePrice` and `soldByWeight` (the
  buckets add up to `total`). `Category.branches[].hasBaseline` (CT-08). `listProducts?readiness=`
  takes several values comma-separated, or `not_ready` for what the product itself lacks: the
  scanner's "not ready" (missing barcode or weight, sold by weight, variable price).
  `GET /v1/store/pos-files/{posFileId}` returns the file with `result { applied, rejected,
errors[] }` once processed (the first 20 bad rows).
- **Settings.** `LiveSnapshot.branches[]` adds `lastSwitch { offAt, onAt, byName, reason }` (from
  the audit log; null if never switched off) and `randomChecks7d { checked, baskets }`. They sit
  on the live snapshot, not `BranchSettings`, because `BranchSettings` is also the PATCH body.
  `GET /v1/store/branches/{branchId}/payment-channels` gives each channel's finished `attempts`,
  `successPct` and `sharePct` of paid baskets over 7 days.
- Platform: a route whose request body is optional (`required: false`) now accepts no body. Until
  now `escalateTicket` needed `{}`.
- Tests: unit tests for scrubbing. Integration tests cover:
  - questions, feedback, usage, unmatched list, test match, 30-day purge;
  - staff sessions and reasons;
  - readiness totals and filters, baselines, file result and its isolation;
  - last switch and random checks;
  - payment channel figures and isolation;
  - `help_questions` in the RLS table list.

#### Not in this batch

- Gap 28 (price threshold per category): the threshold is a branch setting
  (`BranchSettings.priceThresholdKobo`, CT-03 rule), the same for every category. The column
  should show the branch value.
- Gap 36 (SMS alerts on preferences): declined. AD-05 sends staff alerts by dashboard, email and
  Telegram, never SMS.
- Gap 26 (a different answer per branch) and gap 37 (sign preview as PNG): not started. 26 needs
  a new table, and 37 a renderer, so both wait for a design decision.

## 2026-12-07 (frontend gaps, batch 4)

### Reconciliation, exports, branding, shoppers and data request gaps (contract-change)

Additive: 2 operations and 3 schemas (191 operations, 159 schemas), and migration 0017. Closes
frontend gaps 43, 44, 45, 46, 48, 49, 61, 64, 65, 66, 67, 69 and 70; gap 47 needed nothing.

- **Reconciliation.**
  - `getPayoutReport` documents its 400.
  - New `GET /v1/store/reconciliation/summary?branchId=` covers the last 30 days: `orders`,
    `matchedFirstTime`, `matchedFirstTimeBps` (orders that never had an unmatched item) and
    `openItems`. It also gives `skipaFeesThisMonthKobo`, from this month's payout reports; head
    office only, as on the payout report.
  - `ReconItem` adds `branchId`, `branchName` and `businessDate`.
  - `PayoutReport` adds `bankName` and `paidOutOn`, the day Paystack paid out. Paystack doesn't
    give the time the bank credited it, so the canvas's "10:14" can't be shown.
  - Gap 47 already works: `createExport` takes `dataset: 'reconciliation'`.
- **Exports.** New `GET /v1/store/exports` (`PageExport`). Head office sees all of the store's
  exports, and a manager sees their own. Exports Skipa made for the store aren't listed. `Export`
  adds `filters`, `completedAt`, `expiresAt` and, on the list, `requestedByName`. `status` is
  already `expired` once the 24-hour link has lapsed.
- **Branding (migration 0017).** New columns `branding_versions.updated_at` and `updated_by` are
  set on every draft save; `brand_assets.file_name` keeps the uploaded name, cleaned to its last
  path part, printable characters and 200 at most.
  - `BrandingVersion` adds `updatedAt`, `updatedByName` and
    `images { logoSquare, logoWide, cover }` (`BrandImage`: `assetId`, `url`, `fileName`, `bytes`).
  - `UploadedAsset` adds `fileName`.
- **Shoppers.** `listStoreShoppers` takes `branchId`, and a branch that isn't yours gets
  AUTH-005. On the first page, `summary` adds: `shoppers`, `newThisWeek`, `repeat30dPct`,
  `starsIssuedThisMonth`, `avgVisits90d`, and `byStars` (0-4, 5-9, 10-19, 20+; each `range` can be
  passed back as `starRange`).
- **Data requests and Skipa's access (lead, 7 Dec 2026: the store label rule).** These follow
  the rule from batch 2: a name if the shopper consented to share with this store, otherwise
  their masked number.
  - `DataRequest` on the store list adds `createdAt`, `completedAt` and `shopperLabel`. The label
    reads "Former shopper" once the account is deleted.
  - `AdminAccessEntry` adds `subjectLabel`: the shopper by the same label, an order by its number,
    "All shoppers", or null for a view-as session.
  - Identity supplies the labels to privacy and audit (`labels` dependency), since only identity
    reads `pii.*`.
- Platform: the transactions service now takes the shared clock.
- Tests: integration tests cover the recon summary, item fields, payout bank and the 400; the
  export list and its scope; draft editor, time and image names; shopper figures, star ranges and
  branch filter; data request labels and dates; and access log labels.

#### Not in this batch (lead, 7 Dec 2026)

- **Gaps 62 and 63 (consented-only Shoppers list, masked phone): left as they are for now.** The
  store list still names every paying shopper, which the architecture (ST-09) says should be
  consented ones only, and there is still no way for a shopper to give that consent.
- **Gap 68 (store approves deletions, reviews files, resends links): declined.** Skipa handles
  requests itself within 30 days, and the store page stays read-only.
- Gap 50 (a brand per branch) and gap 51 (social links in the editor) need a design first.

## 2026-12-07 (frontend gaps, batch 5: analytics)

### Breakdowns beside each chart and "What stands out" (contract-change)

Additive: 1 schema (`ReportInsight`, now 191 operations and 160 schemas), no migration. Closes
frontend gaps 52–60 and 91–95. The new figures go in each report's `totals`, which was already an
open object; its contract description now lists them. Numbers are snake_case and lists camelCase,
like the existing totals, and every new number has a definition.

- **Store reports.**
  - traffic: `byQrLocation`.
  - funnel: `new_visitors`, `returning_visitors`, `abandonReasons` (session end reason) and
    `abandonedAt` (last screen), for carts that ended unpaid.
  - sales: `byCategory`.
  - products: `notFound` and `notIncluded` barcodes, with their counts.
  - exit_loss: `byChecker` and `byReason`.
  - payments: `failureReasons` (Paystack's gateway response, or "Abandoned"); refunds paid and
    chargebacks opened and lost.
  - shoppers: `ratings`, `average_rating`, `byRating` and the latest 20 `comments`.
  - support: `byCategory`, and `byBranch` with median first reply.
- **Comments (lead, 7 Dec 2026): shown with the store label.** That is a name if the shopper
  consented to share with this store, otherwise their masked number, and "Guest" for guests. The
  shopper id never leaves the API, and a manager sees their own branches' comments only.
- **"What stands out" (lead, 7 Dec 2026: simple fixed rules).** Every report now has `insights`.
  Each report's headline figures (`HEADLINES` in `@skipa/domain/reports`) are compared with the
  previous period of the same length. A note is written for a change of 10% or more, largest
  first, at most 3. Counts under 5 in the earlier period are skipped, and rates show both values.
  Each note has a good or bad tone.
- **Platform reports.**
  - growth: `active_shoppers`, `cross_store_shoppers`, `registered_shoppers` (from identity, which
    owns `pii.*`), `week2_retention`, and weekly `cohorts` by the week of a shopper's first paid
    visit. Retention is in growth's totals rather than a new report, so the report list is
    unchanged.
  - conversion: `byNetwork` (from the app events' network type) and `byBrowser`.
  - revenue: `byChannel`, `skipa_cost_kobo` (refunds and lost chargebacks with Skipa liability),
    `pilot_sales_kobo`.
  - product_health: p75 page load, scan and payment confirmation from the event plan's timing
    properties, `errors_per_100_sessions` (shopper app), `pos_sync_success_rate`.
  - store_comparison: `stores`, with sales, sessions, conversion, rating and mismatch rate.
    `adoptionPct` is null: Skipa has no till transaction counts to measure it against, as on the
    stores list.
  - loss: every pilot store's `categories` for the last full week, with `storeName` (the
    repository's loss rows now take any scope); `checkerAlerts`, and `byStore` (checks, flagged,
    random and mismatch rates, median seconds from paying to exit).
- Tests: unit tests cover the insight rules; integration tests cover every new breakdown, the
  comment labels and branch scope, and the insights against the previous day.

## 2026-12-07 (frontend gaps, batch 6: super admin overview and stores)

### Overview, store list, branches, banks and onboarding context (contract-change)

Additive: 2 operations and 4 schemas (now 193 operations and 164 schemas), migration 0018 and one
realtime event type. Closes frontend gaps 74–80. The rest of the super admin gaps come in two more
batches: 81–84 (transactions and shoppers), then 85–90 (money) and 96–100 (errors, support,
configuration, users).

- **Admin overview (74–76).** `LiveSnapshot` gains four fields, sent on the admin overview only:
  - `errorRatePct`: shopper app errors per 100 check-ins today. `error_events` has no session,
    so this counts errors per check-in rather than sessions with an error.
  - `errorRateAlertPct`: 2.
  - `organisations[]`: every store not ended, with branches live, shoppers in store now, sales
    today and its own error rate.
  - `platform {on, since, reason, by}`.

  Switching the platform now publishes `platform.switched {on, at}` on the `platform` channel,
  so other super admins' pages refetch.

- **Branches (77).** New `GET /v1/admin/organisations/{id}/branches` (`AdminBranch`): code, name,
  area, city, status, the Skipa switch, and when and why it was switched off.
- **Store list (78).** `Organisation` gains:
  - `city`: where most of its branches are.
  - `branchesLive` and `branchesOnboarding`.
  - `syncFailures24h`: failed POS sync runs plus failed or given-up postings in the last 24 hours.
- **Onboarding (79, migration 0018).** New `organisations` columns: `target_go_live_on`, the IT
  contact (name, email, phone) and `skipa_lead_user_id`.
  - `OrganisationPatch` sets them, with a reason as before. The lead must be an active super admin
    or support agent; null clears each field.
  - Store offboarding clears the IT contact with the head office email (NF-17).
  - `OnboardingChecklist` adds `targetGoLiveOn` and `contacts`. The head office contact is the
    first head office admin.
  - It also adds `stagingTest`: not_run, running, failed, catalogue_only or passed. This comes from
    the last POS catalogue sync and the first sale posted; a file-mode store passes on the sync
    alone.
  - Each step gets a `detail` line, e.g. "3,920 products · 41 departments mapped", or
    "ACCT_… · bank" for the subaccount.
- **Banks (80).** New `GET /v1/admin/banks` returns Paystack's active Nigerian banks (code and
  name), sorted and cached for a day per process. The Paystack client gains `listBanks`.
- Tests: integration tests cover the overview's rows and switch state, the branch list, the store
  list figures, the bank cache, and the onboarding contacts, validation, staging test and detail.

## 2026-12-07 (frontend gaps, batch 7: super admin transactions and shoppers)

### Transaction list, trace detail and shopper detail (contract-change)

Additive: 1 operation and no new schemas (now 194 operations and 164 schemas), and no migration.
Closes frontend gaps 81–84. Gap 81 already worked: `ReceiptListItem.orderId` came in batch 2.

- **Transaction list (82).**
  - `listTransactions` takes `channel`.
  - Each item adds `paymentState`: `charged_twice` when Paystack took a second payment for the
    order (a stray charge), otherwise `confirmed`.
  - Each item also adds `posPostingStatus` (`exported`: in the end-of-day file) and
    `posAttempts`.
  - The list is receipts, which exist only once an order is paid, so a payment still verifying
    never appears in it. A list of unpaid orders would be a new endpoint.
- **Trace (83).**
  - `ReceiptTrace` adds `requestId`, the request that created the order, for the API logs. Each
    timeline step has its own `requestId`.
  - It also adds `checkIn` (when, branch, entry point, device as "web · chrome", app version) and
    `cart` (items, and minutes from check-in to the order).
  - `payout` adds `batchKobo` and `settledOn`, from the Paystack settlement the day went out in.
  - `Dispute` adds `reference` (Paystack's dispute ID) and `resolvedAt`.
- **Shopper detail (84).** Personal data stays behind the grant (RB-05).
  - Any admin sees `lastVisitAt`, `totalSpentKobo`, `openRefunds`, `devices` and
    `privacyNoticeVersion`.
  - `stores` (which stores, visits, spend, stars there and whether the profile is shared with each)
    shows only with a grant for that shopper, like the name and phone; it is null otherwise.
  - New `GET /v1/admin/shoppers/{id}/orders` lists the shopper's receipts across stores. It is
    refused with AUTH-005 without that grant.
- Tests: integration tests cover the stray charge and failed posting on the list, the channel
  filter, the trace's check-in, cart, request ID and payout batch, and the shopper figures, stores
  and orders with and without a grant.

## 2026-12-08 (frontend gaps, batch 8: super admin money)

### Refunds, unmatched items, a re-run, evidence attempts and receivable payments (contract-change)

Additive: 4 operations and 3 schemas (now 198 operations and 167 schemas), and migration
0019_dispute_evidence_attempts. Closes frontend gaps 85–90. Gap 85 already worked: `Dispute` has
carried `organisationId`, `storeName` and `createdAt` since the admin dispute list.

- **Refunds across stores (86).** New `GET /v1/admin/refunds` (status, liability, organisationId,
  cursor). `Refund` adds `organisationId`, `storeName` and `liability` on this list only. It has no
  shopper label: personal data stays masked for the super admin.
- **Evidence upload state (87).** `Dispute` adds `evidenceAttempts`, `evidenceLastError` and
  `evidenceLastAttemptAt`.
  - Each try of `disputes.respond` that gets as far as sending to Paystack is counted. The
    successful try counts too, and clears the error.
  - The error is Paystack's or the network's message, cut to 300 characters, never personal data.
- **Unmatched items across stores (88).** New `GET /v1/admin/reconciliation/items` (status,
  organisationId, cause, cursor). `ReconItem` adds `organisationId` and `storeName` there.
- **Run again now (89).** New `POST /v1/admin/reconciliation/run` (`date`, optional
  `organisationId`, super admin only) answers 202 with how many stores were queued.
  - It queues the same `recon.daily` job with the trigger `manual`, for one store or every store
    with sales or a payout that day. Each store's run is audited.
  - Only a day that has ended can be run. A repeat within a minute is one run.
- **Receivable payments (90; lead, 8 Dec 2026: super admin with a reason).**
  - `Receivable` adds `items`: the latest 20 chargebacks and payments behind each balance.
  - New `POST /v1/admin/receivables/{organisationId}/payments` (`admin.billing`, so super admin
    only) records what the store paid with a reason of at least 10 characters.
  - It writes a new `receivable_payment` entry that lowers the balance (CS-04), and is audited with
    the balance before and after.
  - It refuses more than the store owes, with SYS-409. Payments against one store are serialised
    by a transaction lock, so two can't overpay it together.
  - A mistake is put right with a new correcting entry, never an edit.
- Tests: integration tests cover the admin refund list and its filters, the store-wide items and
  the manual run (permission, today refused, job and audit), the attempt count and error after a
  Paystack failure and its clearing, and the payment rules (short reason, over the balance, a store
  user refused, part then full payment, nothing left, audit).

## 2026-12-08 (frontend gaps, batch 9a: super admin users and configuration)

### Skipa team invites, ending sessions, audit search and IP, configuration authors and defaults (contract-change)

Additive: 4 operations and 4 schemas (now 202 operations and 171 schemas), and migration
0020_audit_ip_masked. Closes frontend gaps 99 and 100. Gaps 96–98 (errors and support) follow in
their own PR.

- **Users (100; lead, 8 Dec 2026).**
  - New `POST /v1/admin/users` (`admin.users`, so super admin only) invites a super admin or
    support agent.
    - The link opens the admin app and is single-use for 7 days, like store invites.
    - A second super admin still needs the second sign-in step switched on (AUTH-010).
    - Removed team members can be invited back. It is rate-limited and audited.
  - New `GET /v1/admin/users/summary` gives counts: all, Skipa team, signed in now, pending and
    suspended. `listUsers` takes `scope` (`skipa_team` or `live_sessions`).
  - New `DELETE /v1/admin/users/{id}/sessions` (super admin) signs someone out everywhere.
    - It takes a reason of at least 10 characters and is audited with it.
    - It is refused on your own account (sign out instead). The person can sign in again unless
      suspended.
- **Audit log (100; lead, 8 Dec 2026: store a masked IP).**
  - `getAuditLog` takes `q`: free text over the action, reason, who, the store and the target
    type, or a target ID exactly. `%` and `_` are matched as themselves.
  - The super admin's entries add `organisationName` and `ip`.
  - The IP is the caller's network only (`102.89.•.•`, or the first two IPv6 groups), from new
    column `audit.audit_log.ip_masked`.
    - Each request sets `skipa.ip_masked` in its transactions, and the column defaults to it, so
      every audit write records it without code changes.
    - Jobs, and entries from before this migration, have none.
  - The store's own log is unchanged.
- **Configuration (99).**
  - `FeatureFlag` adds `updatedByName`. `Template` adds `updatedAt` and `updatedByName` (null for
    the version built into Skipa).
  - New `PATCH /v1/admin/standard-categories/{id}` changes the name, description or check level,
    or retires a category (`active: false`). The key never changes. It is audited.
  - The platform's `defaults` are now checked: numbers only, and any branch setting within that
    setting's own limits.
  - They are what new branches start with: the branch settings row when first made, and the
    branch's random check rate when created. Branches that exist keep their settings.
  - Other keys (for example `platformFeeBps`) are stored as before.
- Tests: a `maskIp` unit test. Integration tests cover the invite (permission, admin link,
  duplicate, counts and scope), ending sessions (permission, reason, own account, revoked, audited
  with the masked IP), audit search (by reason, by store, wildcards), the flag and template authors,
  category edit and retire (audit before and after), and defaults (limits, then a new branch's
  rate and settings).

## 2026-12-08 (frontend gaps, batch 9b: super admin errors and support)

### Error figures, one error event and resolving it, support figures, ticket thread, FAQ topics (contract-change)

Additive: 5 operations and 5 schemas (now 207 operations and 176 schemas), and migration
0021_error_sessions_resolutions. Closes frontend gaps 96–98.

- **Error figures (96).** New `GET /v1/admin/errors/summary` (`from`, default 7 days).
  - It gives the web apps' sessions, sessions with an error and the error rate, with the alert line
    at 2% (ER-12).
  - It also gives the last 10 releases, each with its own rate and indexed events, so a release can
    be compared with the one before, and error events by browser.
  - `uptime30dPct` is null until the uptime monitor (Kuma) is set up (lead, 8 Dec 2026).
  - Sessions are counted by the GlitchTip tunnel from the SDK's session items. New table
    `client_sessions` holds one row per random session id with its release and whether it had an
    error. Nothing about the person, and only the platform role can read it.
  - `ErrorSummary` adds `browser` (the most common), `organisationId` and `resolution`, and
    `listErrors` takes a `browser` filter.
- **One error event and resolving it (97).** New `GET /v1/admin/errors/{code}/latest` (optional
  `organisationId`) returns the newest indexed event.
  - It gives the store and branch, screen, browser, device, role, release, request ID, a GlitchTip
    link, and Grafana links to the request in the API logs and to its Paystack calls.
  - `error_events` adds `role` and `device`, from the tags and contexts the web apps already send.
    The API's own errors take the role from the request.
  - The steps before an error (breadcrumbs) stay in GlitchTip; Skipa stores no copy (lead, 8 Dec
    2026).
  - New `POST /v1/admin/errors/{code}/resolve` (`admin.config`) takes a `release` and a note. It
    writes to append-only `error_resolutions` and is audited.
  - The list shows the code as `reopened` when it is seen again after that in another release.
  - New `GRAFANA_URL` setting: without it the log links are null.
- **Support across stores (98).** `Ticket.subject` and `escalatedAt` already existed.
  - New `GET /v1/admin/support/tickets/{id}` gives the ticket and its whole thread, internal notes
    included (HP-13).
  - New `GET /v1/admin/support/summary` gives open and escalated tickets now, and for 30 days the
    median first reply and the share of help chat questions whose answer the shopper said helped.
  - `Faq` adds `topic` (new column `faqs.topic`, the ticket categories plus `account`), settable on
    create and update.
  - The super admin's FAQ list now gives `askedCount`, `helpedPct` and `notHelpedCount` across
    every store.
- Tests: integration tests cover session counting and the rate per release, the browser filter and
  breakdown, the latest event with role, device and parsed Grafana queries, resolve (permission,
  unknown code, audit, reopened in a later release), the admin ticket thread with internal notes,
  the support figures, and the FAQ topic and usage. `error_resolutions` joins the append-only table
  checks.

## 2026-12-08 (frontend gaps, batch 10: who is in the store and the live feed)

### Shoppers in store now and the activity feed (contract-change)

Additive: 2 operations and 2 schemas (now 209 operations and 178 schemas). There is no migration:
both read tables that already exist. Closes frontend gaps 5 and 6 (SD-Live).

- **Shoppers in store now (5).** New `GET /v1/store/live/shoppers` (`branchId` optional; `live.read`,
  scoped like `getLive`).
  - It lists open sessions active in the last 30 minutes, the same rule as the live count. Each
    has the branch, the shopper label, the state (`shopping` or `paying`), items, cart value, start
    time and last activity.
  - Rows come longest in store first, at most 100, with the total.
- **Live activity feed (6).** New `GET /v1/store/live/activity` (`branchId`, `since`).
  - It returns the newest 50 of: check-ins, paid orders, finished exit checks, refund requests and
    new tickets.
  - Each item is typed (kind, time, branch, shopper label, amount, order or ticket number, and a
    `detail` such as the payment channel or check result). The app writes the line from these.
  - `since` defaults to the start of today in Lagos and must be within the last 7 days.
- **Shopper labels.** Both use the existing store labels (lead, 7 Dec 2026): first name and
  initial only for a shopper who shares their profile with the store, else the masked number, or
  Guest. No new personal data reaches the store.
- Tests: integration tests cover a paying shopper with their label, items and cart; a quiet
  session left out; branch scope for a manager, including a 403 on another branch; and the feed's
  check-in, payment and exit check items in newest-first order. They also check that a bad or
  out-of-range `since` is refused.

## 2026-12-08 (frontend gaps, batch 11: receipt search, branch answers, sign preview)

### One search box, a different answer per branch, and the sign as data (contract-change)

Additive: 1 operation and 1 schema (now 210 operations and 179 schemas), new optional fields, and
migration 0022_faq_branch_answers. Closes frontend gaps 26, 37 and 40 with the lead's decisions of
8 Dec 2026.

- **Receipt search in one box (40).** `q` on the store's receipt list (and the super admin's
  transactions) now also matches:
  - an amount in naira against the order total: `8950`, `₦8,950` and `8950.50` all work.
  - exactly 4 digits against the last 4 digits of the shopper's masked number (lead's choice).
    Stores already see the masked number in the shopper label, so this shows them nothing new. The
    full number is never searched or shown.
  - Results stay within the staff member's own store and branches. A guest's receipt has no phone
    to match.
- **A different answer at one branch (26).** Store FAQs take an optional
  `branchAnswers: { branchId, answer }[]`.
  - Head office sets them on create and update. A list replaces them all, `[]` removes them, and
    leaving the field out keeps them.
  - Each branch must be the store's own and appear once, with an answer of 3–2,000 characters.
    Platform FAQs refuse them.
  - The help chat (match and suggested) gives a branch's own answer to shoppers at that branch.
    Shoppers never see the list itself.
  - New table `faq_branch_answers` is isolated per store like FAQs, deleted with its FAQ, and the
    change is audited with the FAQ.
- **Sign preview (37).** New `GET /v1/store/qr-codes/{id}/sign` returns what the PDF sign shows:
  the QR link and code, store and branch name, location, brand colours, and the sign's fixed words.
  The words come from the same constants the PDF uses, so the two stay in step. The dashboard draws
  the preview (lead's choice), and viewing it doesn't count as printing.
- Tests:
  - Unit tests for reading amounts and the last 4 digits from `q`.
  - Integration tests for amount and last-4 search (including another store and the manager's
    branches).
  - Branch answers: set, shown at the branch and not at another, swapped in suggestions,
    validation, kept when omitted and removed with `[]`.
  - The sign content, which is not counted as printed and gives 404 for an unknown code.
  - `faq_branch_answers` joins the row-level security table checks.

## 2026-12-10

### Emails in Gmail dark mode, and numbered exit phones

The lead's "Exit phone is offline" email in Gmail on iPhone (dark mode) didn't match the canvas.
Gmail's apps invert every colour written into an email in dark mode, and ignore the light-only
`color-scheme` meta. The indigo header turned lavender, the cream wordmark dark grey, and indigo
buttons the same. EM-F00 says header colours must stay; the white body may invert.

- **Backgrounds:** header and button colours are also painted as a one-colour gradient image, which
  Gmail leaves alone. `bgcolor` stays for Outlook on Windows.
- **Text on those backgrounds** (header label, store name, CRITICAL, button text): normal inline
  colour, plus a Gmail-only rule (`u + .body`, so `<body class="body">`) that paints the text from a
  one-colour background image. Other apps ignore the rule.
- **Wordmark:** now the canvas logo ("skipa" with the dots) as hosted PNG at 2x, as EM-F00 asks.
  The old text wordmark (amber "a") never matched it. The footer's "Powered by" wordmark sits on its
  own sand tile, so it stays readable when Gmail darkens the footer. The PNGs come from
  `apps/api/scripts/build-email-assets.ts` and are served by the API at `/email-assets/<name>`.
  Without an assets URL (tests) the layout falls back to the text wordmark.
- **Tested with real sends to the lead's Gmail** (staging Resend, 4 test emails, wordmark from
  the public branch). Five ways of keeping the text colour compared. The chosen one works in Gmail
  for iPhone (dark and light) and Gmail on the web. Not checked yet: Outlook, Apple Mail.
- **Exit phones:** the exit app sends no name, so every phone was called "Exit phone" and the email
  read "Exit phone is offline" with a repeated row. Unnamed phones are now "Exit phone N", numbered
  per branch, both at sign-in and on the first heartbeat. Migration `0023_exit_phone_names` renames
  existing ones.
- Staging still runs `9ade154`: the redeploy waits for the lead's new address on the SSH allow list
  (`sudo skipa-ssh-allow 102.88.167.250` from the OVH console).

## 2026-12-10 (H1)

H1 (brief §6): PRD 17.1 scenarios on staging with the pilot POS's test data, k6 load tests, a timed
restore drill under 1 h, the pen test and its fixes, and runbooks for every critical alert.

| PR   | What                                                                     | State                                                       |
| ---- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| #149 | Paystack sandbox suite (brief §11)                                       | Merged. P13/P14 fee split as AD §6.6; one parsing bug fixed |
| #150 | Security review (brief §12), route-guard audit, Renovate                 | Open                                                        |
| #151 | pgBackRest backups, nightly restore drill, SYS-004/SYS-005               | Open; tested on local Docker, not yet on staging            |
| #152 | Watches and runbooks for every critical alert (PAY-013/014, SYS-006/007) | Open; includes #151, merge that first                       |
| #153 | k6 load tests (pilot, branch peak, webhook storm)                        | Open; first run not valid, see below                        |

- **k6 first run (10 Dec) is not valid.** The pilot run took 8 h instead of 1 h: the laptop running
  it slept or changed network part-way, so requests "took" up to 2 h 26 min and 2.9% failed with
  timeouts and resets. Up to then staging's CPU was 5–7% and medians 340–750 ms (network included).
  Branch peak and the webhook storm did not run. Nothing goes in `docs/perf-log.md` from it.
- **Non-root Postgres image.** Trivy (DS-0002) wanted a `USER` in `infra/pgbackrest/Dockerfile`;
  the image now runs as `postgres`. Checked: initdb, stanza-create, WAL archive check and a full
  backup all work as uid 999 on a fresh volume. The staging data volume is already owned by
  `postgres`.

### Next

1. Once SSH works: deploy `main`, run the playbook (backups), the first timed restore drill on
   staging, and the three k6 runs with the laptop kept awake. Record both in `docs/perf-log.md` and
   decide VPS-3 or VPS-4.
2. Turnstile on shopper code requests (needs a contract field and the shopper app).

### Blocked

- **SSH to staging.** This machine's address is now `102.88.167.66` (not `.250` as above):
  `sudo skipa-ssh-allow 102.88.167.66` from the OVH console. Default: nothing on staging moves
  until then.
- **PRD 17.1 with the pilot POS's test data, the POS API connector and the SSRF guard** wait for
  the pilot store's POS to be known.
- **Pen test**: external; the tester's brief is in `docs/security-review.md` (#150).
- **Uptime Kuma** needs its Lagos server (Melbicom VDS-1, €5.70/month) ordered by the lead.
- **Off-site backups** need an R2 bucket and token (`infra/pgbackrest/README.md`); until then
  backups live only on the staging server.
- **Paystack**: the `PAYSTACK_TEST_SECRET_KEY` repository secret for the nightly sandbox job, and
  one assisted run with the test card.

## 2026-12-10 (H1, evening)

SSH to staging now goes only through the Cloudflare tunnel (#155, merged); port 22 is closed to
the internet. Staging runs `main` at `4d026fb` with pgBackRest Postgres and the backup, drill and
disk timers.

- **Timed restore drill: passed, 7 s** (target 1 h). Full backup `20261210-181106F` (118.7 MB),
  restored with the WAL since into a throwaway container; every row counted before came back
  (4,749 orders, 34,343 items, 461 payment attempts). Recorded in `backup_runs`. The staging
  database is small, so this proves the procedure, not a production-sized restore time.
- **k6, valid run** (results in `docs/perf-log.md`): branch peak and webhook storm pass; staging
  (VPS-2) peaked at 14% CPU, so production stays VPS-3. The pilot failed on 69 PAY-001s: the
  worker's verify polls for unpaid attempts hit Paystack's rate limit (HTTP 429), and the breaker
  counts a 429 as Paystack failing, so it opened for a minute.
- `infra/pgbackrest/README.md`: the scripts are run with `bash` (they are not executable on the
  server).

### Next

1. Payments: back the pending-attempt sweep off by age and keep Paystack 429s out of the breaker,
   then re-run the pilot scenario.
2. Turnstile on shopper code requests (needs a contract field and the shopper app).

### Blocked

- PRD 17.1 with the pilot POS's test data, the POS connector and the SSRF guard: the pilot POS.
- Pen test (external), Uptime Kuma's Lagos server, the R2 bucket for off-site backups, and the
  `PAYSTACK_TEST_SECRET_KEY` secret plus an assisted test-card run: all with the lead.

## 2026-12-11 (head office sessions list their branches)

- **Reported by the frontend agent (#168):** `GET /v1/auth/session` gave head office admins no
  branches, so the store's Settings had nothing to show and the branch picker was empty. Head office
  has no rows in `user_branches` (it covers every branch), and `resolveSession` only read those rows.
  It now lists the organisation's branches for them, as "view as store" already did.
- Permission checks were never affected: they let head office through by role.

## 2026-12-11 (no document codes in the API's text)

- **Reported by the frontend agent (#171):** text the API supplies still showed planning-document codes,
  such as "(AN-09)". Gone from the metric tooltips, feature flag descriptions, the alerts email, the
  email-limit alert and one star rules error. Migration `0029_flag_descriptions_plain` updates
  databases already seeded.
- `apps/api/src/copy.test.ts` fails if a code gets back into the API's or the domain package's text.
  Contract descriptions keep theirs: they are for developers and never shown.

## 2026-12-14 (H1: off-site backups on R2)

- **Staging** runs `main` at `9abcab0`.
- **Backups also go to Cloudflare R2** (`skipa-backups`, private, encrypted with its own passphrase).
  WAL goes to both copies, and the nightly drill now restores from R2.
  - Full backup to R2: 32 s (23 MB). Timed restore drill from R2: passed, 34 s, every row counted
    before came back (9,786 orders, 70,838 items). The database is small, so this proves the
    procedure, not a production-sized restore time.
- Turning it on showed four things that had never run, now fixed:
  - Postgres sat only on the internal network, so it could not reach R2. It has its own outbound
    network, `backup`: no published port, no other container on it.
  - The Postgres image had no CA certificates, so R2's TLS could not be verified.
  - The restore drill could not attach a network to its container, so every drill from R2 would
    have failed.
  - Without bundling the first full backup to R2 took 30 min.
- WAL archiving was held up for about 14 min (13:58–14:12 UTC) while these were found. Nothing was
  lost; the backlog was archived.
- The log above misses #157–#164 (10–11 Dec), all merged: device registration limit, one-minute
  stream tickets for guests, a staging code for the test accounts, alerts that close once handled,
  exit mismatch resolution, exit phone offline as a dashboard-only alert, and the exit log's summary
  and search. #149–#153 are merged too.

### Brand images on R2

- Staging's API stores brand images in R2 (`skipa-storage`, a bucket of its own because it is public)
  and serves them from `https://assets-staging.skipa.ng`.
- The seeded stores pointed at six image files that were never made, so every one was a 404 and the
  nightly staging run failed. Placeholder logos and covers for Adunni and Harbour are now uploaded
  under the same keys.
- The web apps' CSP allows the assets address. It takes effect when they next deploy (on merge).
- **Returning shoppers still saw no images** (lead, 14 Dec). The service worker saves `index.html` with
  its headers, and refreshes it only when the page's contents change; a CSP change alone never reached
  them. `write_headers.py` now puts the headers into the saved page's revision, so any header change
  replaces it. It takes effect the second time the app is opened after a deploy: the new worker
  waits until the old one has no open tabs.

### Live updates blocked in browsers

- `GET /v1/stream` answered without CORS headers: it writes to the socket itself, which skips the
  headers Fastify's hooks set. Browsers refused every stream from the apps, which fell back to
  polling, so nothing looked broken. Seen in a staging e2e trace.
- The stream now sends the CORS and security headers every other response has. The tests open it with
  an `Origin`, as a browser does; before, they sent none. Staging needs an API deploy to get this.

### For the frontend agent: signing in with a number that has no account

**Seen on staging (14 Dec), by the lead.** On `/sign-in`, a correct code for a number with no account
shows "We couldn't find that." under the code field. It reads as a wrong code. Trying the same code
again says it has expired, because the first try used it up.

**What the API does.** `POST /v1/auth/otp/verify` with a correct `shopper_sign_in` code and no account
answers `404 SYS-404`. This is the only case where that call answers `SYS-404`. The code is spent
either way.

**Where.** `apps/shopper/src/features/entry/CodeStep.tsx`: `SYS-404` falls through to
`describeError()`, which gives the catalogue's general text. `/register` uses the same step but never
gets this answer.

**Asked for**

1. On `SYS-404`, replace the code field and the Verify and resend buttons with a message. Changing
   only the error text would leave a field that can only answer "expired". Copy, approved by
   the lead:
   - Title: "No account with this number"
   - Body: "+234 803 123 4567 isn't registered with Skipa. You may have signed up with a different
     number."
2. Offer three ways on:
   - "Use a different number": back to the phone step (`onChangeNumber`).
   - "Create an account": `/register`, keeping `?session=` so a shopper in a store stays in it. If the
     number is carried over, keep it out of the URL.
   - "Continue as guest" (`onGuest`).
3. Registration sends its own code; the sign-in code can't be reused. Each number gets 5 codes per
   15 min across both, then `SYS-429`.
4. Saying there is no account is safe here: it only shows after the person has proved the number is
   theirs. Don't show it before the code is checked.

**Tests.** The mocks sign in any number, so no test could catch this. `verifyOtp` in
`packages/mocks/src/handlers/platform.ts` needs a number with no account that answers `SYS-404`. Then,
in `entry.test.tsx`: the message shows, the code field is gone, and each way on goes to the right
place with `session` kept.

**Contract.** 404 is now listed for `verifyOtp` (contract-change, additive; approved by the lead on
14 Dec). The API has always sent it.

### For the frontend agent: the rating thank-you can vanish

`e2e/p4-refund-request.spec.ts` failed in CI on three unrelated PRs on 14 Dec (#174, #176, #178), each
time waiting for "Thanks for your rating". It is a race in the app, not a slow runner:

- `receipts.$receiptId.tsx` shows `ExitedView` only while `rating` isn't a number and `ratingPrompt` is
  true. Once the rating is saved, the next refresh of the receipt (a live event, the stream opening or
  the 15 s poll) makes that false, and the plain receipt replaces the thank-you.
- The rating is kept, but the shopper may not see the thanks. With the live stream now working on
  staging, refreshes can come sooner.
- Suggested: once `ExitedView` has been shown, keep it until the shopper leaves or opens the receipt.
  Add a test that refreshes the receipt right after the rating is sent.

### Next

1. Payments: back the pending-attempt sweep off by age and keep Paystack 429s out of the breaker
   (needs the lead's approval), then re-run the k6 pilot scenario.
2. Turnstile on shopper code requests, and Excel exports (`exceljs` is approved in brief §3).

## 2026-12-14 (temporary: add real products to the staging stores)

Asked for by the lead, so people can test with things they have at home. **Staging only, temporary.**

- `POST /v1/staging/products` adds a product to every branch the signed-in person works at, or changes
  one added this way before. It goes through the POS sync, so price history, audit and the phones'
  product list work as usual. The route is not registered when `APP_ENV` is `production` (tested).
- Prices normally expire after 24 h unless the POS confirms them. No POS knows these products, so their
  price is dated a year ahead.
- Left out of the API contract on purpose, so it can be deleted without a contract change. What to
  delete is listed at the top of `apps/api/src/modules/catalogue/staging-products.ts`.

### For the frontend agent: "Add a test product" page

A page in the **store dashboard**, built for a phone, so the lead can add many products quickly.

**Show it only when `import.meta.env.VITE_STAGING_TOOLS === 'true'`**: the route and its link. The
staging deploy sets this; production must not. Label it "Staging only".

**Request**: `POST /v1/staging/products`, with the dashboard's usual session and headers. It isn't in the
generated client, so call it with `fetch` (`credentials: 'include'`, `X-Skipa-Client`).

| Field         |                                                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `barcode`     | Required. EAN-13, EAN-8 or UPC-A, digits only, as text. Expand UPC-E first, as the shopper app does (`apps/shopper/src/lib/barcode.ts`). |
| `name`        | Required, 2–200 characters. Include the size: "Peak milk 160 g".                                                                         |
| `priceKobo`   | Required whole number. Ask for naira and multiply by 100. Up to ₦1,000,000.                                                              |
| `categoryId`  | Required. From `GET /v1/store/categories`.                                                                                               |
| `weightGrams` | Optional. 500 for a new product if left out.                                                                                             |

**Answer**: `200` with the contract's `Product`. `readiness: "ready"` means shoppers can scan it, usually
within a minute. `category_off` means its category is switched off at the branch, so say so.

**Errors**: `400 SYS-400`, with `details.field` and `details.reason`:

- `barcode` / `invalid`: mistyped; the check digit is wrong.
- `barcode` / `in_use`: the store already sells it, as `details.productName`.
- `categoryId` / `not_found`.

`403 AUTH-005`: this person can't change the catalogue.

**What makes it quick**

1. Scan the barcode with the phone's camera, or type it. The scanner is in the shopper app today.
2. After saving, keep the category, clear the rest and go straight back to scanning.
3. List what was added in this sitting; tapping one fills the form to correct it. Sending the same
   barcode again updates the product.

Sign in as Adunni's or Harbour's head office to reach all of that store's branches. There is no
delete: turn off "Sold through Skipa" on the product instead.
