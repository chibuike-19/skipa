# infra/ansible

Provisions a Skipa server and deploys the stack in `infra/compose` (AD §12.5). Servers are OVHcloud
VPS in Gravelines (AD-16, `docs/adr/ADR-37-ovhcloud-hosting.md`): VPS-2 for staging, VPS-3 for
production (VPS-4 if the k6 branch-peak test needs it). Staging only for now; production (LUKS data
volume on an OVH additional disk, pgBackRest, Prometheus) follows the same playbook later.

| Role     | What it does                                                                                                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base`   | Updates, unattended security upgrades, UTC, persistent journald, `deploy` user (keys only, sudo), SSH without root or passwords, ufw (22 from `ssh_allowed_cidrs`, 80/443 from Cloudflare), fail2ban |
| `docker` | Docker Engine + Compose plugin from Docker's apt repository; container logs to journald                                                                                                              |
| `skipa`  | Installs the stack at `/srv/skipa`, gives the server its own age key, decrypts `infra/secrets` on the server into `/etc/skipa`, creates the database roles, runs `deploy.sh`                         |
| `tunnel` | Optional: SSH through a Cloudflare Tunnel behind Cloudflare Access (below); closes port 22 to the internet once `ssh_allowed_cidrs` is empty                                                         |

Not yet run against a real server (no access yet). Checked in CI: syntax and `ansible-lint`
(production profile). The compose stack, roles SQL and `deploy.sh` were run end to end on Docker
locally.

## Before the first run (the lead)

1. An OVHcloud **VPS-2** in **Gravelines** (a standard region, not a Local Zone) with Ubuntu 24.04
   and your SSH public key, given when ordering. OVH's Ubuntu images log in as `ubuntu` with sudo,
   not `root`. Leave OVH's optional Edge Network Firewall off; ufw on the server does the job. DNS
   `api-staging.skipa.ng` proxied by Cloudflare, SSL mode Full (strict), and a Cloudflare origin
   certificate for it.
2. In `group_vars/all.yml`: `ssh_allowed_cidrs` (your addresses) and `deploy_authorized_keys`
   (your key and the CI deploy key). The playbook refuses to run without them.
3. A console password for `deploy`, kept in your password manager (at least 20 characters). It
   works only on the OVH web console (KVM), never over SSH, and is your way back in when your
   address changes. Give the playbook its hash: `export SKIPA_DEPLOY_PASSWORD_HASH="$(openssl
passwd -6)"` (it asks for the password twice). The playbook refuses to finish while `deploy` has
   no password.
4. Tools on your machine: `pip install ansible-core==2.21.6`, then
   `ansible-galaxy collection install -r requirements.yml -p .collections`.

## Run

```bash
cd infra/ansible
SKIPA_HOST=<server ip> SKIPA_SSH_USER=ubuntu ansible-playbook -i inventory/staging.yml site.yml
```

The first run connects as OVH's `ubuntu` user (sudo); afterwards only `deploy` can SSH in. It
hardens the server, installs Docker, creates the server's age key, prints its public key and stops,
because the encrypted files do not exist yet. Then:

1. Add your age public key and the server's to `.sops.yaml` (see `infra/secrets/README.md`).
2. Encrypt three files into `infra/secrets/`:
   - `staging.sops.env`: every name in `apps/api/.env.example` (`APP_ENV=staging`, test Paystack
     keys, `DATABASE_*` URLs for `skipa_app`, `skipa_platform`, `skipa_owner` at `postgres:5432/skipa`)
   - `compose-staging.sops.env`: the names in `infra/compose/staging.env.example`
   - `origin-staging.sops.json`: `{"cert": "<origin certificate PEM>", "key": "<private key PEM>"}`
3. Run again, now as `deploy` (`ubuntu` can no longer log in), with an image to deploy:

```bash
SKIPA_HOST=<server ip> GHCR_USER=<github user> GHCR_TOKEN=<read:packages token> \
  ansible-playbook -i inventory/staging.yml site.yml -e api_image=ghcr.io/<owner>/skipa-api:<sha>
```

After that every merge to `main` deploys through `.github/workflows/deploy-staging.yml` once the
repository variable `STAGING_HOST` and the secrets `STAGING_SSH_KEY`, `STAGING_KNOWN_HOSTS` exist.
That workflow's SSH reaches the server only from addresses in `ssh_allowed_cidrs`; opening port 22
to a runner for the job (planned with Hetzner's firewall API) is still to be redone for OVH.

**While GitHub Actions is unavailable** (since 4 Dec 2026), deploy by hand from an admin address:

```bash
docker build --platform linux/amd64 -f apps/api/Dockerfile -t ghcr.io/<owner>/skipa-api:$(git rev-parse HEAD) .
docker push ghcr.io/<owner>/skipa-api:$(git rev-parse HEAD)   # needs a write:packages token
ssh deploy@<host> /srv/skipa/compose/deploy.sh ghcr.io/<owner>/skipa-api:<sha> --seed
```

The server needs `docker login ghcr.io` with a `read:packages` token before the first pull. The VPS is
x86-64, hence `--platform linux/amd64` when building on an Apple-silicon Mac.

## SSH through Cloudflare (the lead's address keeps changing)

MTN mobile addresses change several times a day, and every change locked SSH until
`skipa-ssh-allow` was run from the OVH console. With the tunnel, the server's `cloudflared` connects
out to Cloudflare; Cloudflare Access asks you to sign in (a code sent to your email) and then
forwards SSH to the server's `localhost:22`. Your address no longer matters, and port 22 can close to
the internet. Cloudflare Zero Trust is free up to 50 users; nothing else changes (SSH keys only,
`deploy` only, fail2ban).

**Once, in the Cloudflare dashboard (the lead):**

1. **Zero Trust** (left menu) → choose a team name and the **Free** plan (it may ask for a card;
   the plan costs nothing). Under **Settings → Authentication**, keep **One-time PIN** as a login
   method.
2. **Networks → Tunnels → Create a tunnel** → **Cloudflared** → name `skipa-staging` → **Save**.
   Copy the token from the install command shown (the long `eyJ…` string after `--token`). Do
   **not** run that install command on the server; the playbook installs it.
3. Same tunnel → **Public hostnames → Add**: subdomain `ssh-staging`, domain `skipa.ng`, service type
   **SSH**, URL `localhost:22`. Cloudflare creates the DNS record.
4. **Access → Applications → Add an application → Self-hosted**: name `Skipa staging SSH`, domain
   `ssh-staging.skipa.ng`, session 24 hours. Policy **Allow**, include **Emails**: your email (add
   others later). Save. Without this application, anyone could reach the server's SSH through
   the hostname (keys would still be required); do this step before the playbook run.
5. Encrypt the token for you and the server:

   ```bash
   printf 'Tunnel token: '; read -rs t; echo; printf 'TUNNEL_TOKEN=%s\n' "$t" > cloudflared-staging.env; unset t
   sops --encrypt --filename-override infra/secrets/cloudflared-staging.sops.env \
     --input-type dotenv --output-type dotenv cloudflared-staging.env > infra/secrets/cloudflared-staging.sops.env
   rm cloudflared-staging.env
   ```

**On your machine:** `brew install cloudflared`, then add to `~/.ssh/config`:

```
Host skipa-staging
  HostName ssh-staging.skipa.ng
  User deploy
  ProxyCommand /opt/homebrew/bin/cloudflared access ssh --hostname %h
```

**Then:**

1. Run the playbook once more from an allowed address (`SKIPA_HOST=<server ip>`). The `tunnel` role
   installs `cloudflared` from Cloudflare's apt repository, starts `skipa-tunnel` and waits until
   it is connected. Port 22 stays open from `ssh_allowed_cidrs`.
2. `ssh skipa-staging`: a browser tab asks for your email and the code; after that SSH works for
   24 hours from any address. The playbook, deploys and the k6 scripts work the same way:
   `SKIPA_HOST=skipa-staging ansible-playbook …`, the k6 scripts (`e2e/k6`, which default to `skipa-staging`).
3. When that works, empty the list in `group_vars/all.yml` (`ssh_allowed_cidrs: []`) and run the
   playbook through the tunnel. It closes port 22 to every address (`skipa-ssh-allow --none`), but
   only after checking the tunnel is connected.

**If the tunnel ever breaks** (Cloudflare outage, revoked token): OVH Control Panel → **KVM**,
sign in as `deploy` with the console password, `sudo skipa-ssh-allow <your address>` reopens port
22 for you, and `journalctl -u skipa-tunnel` shows why the tunnel is down.

**Next:** GitHub Actions deploys can use the same tunnel with an Access **service token**
(`cloudflared access ssh --service-token-id … --service-token-secret …`), which removes the last
reason for port 22 (deploys from CI, `deploy-staging.yml`).

## Day to day

- **Your address changed and SSH times out** (only before the tunnel, or if it breaks): OVH Control Panel → your VPS → **KVM**, sign in as
  `deploy` with the console password, run `sudo skipa-ssh-allow <new address>` (several addresses
  or a range down to /16 also work; your old address is removed), then put the same address in
  `ssh_allowed_cidrs` and commit it, so the next playbook run keeps it. Find your address with
  `curl -s https://api.ipify.org`.

- **Deploy or roll back by hand:** `ssh deploy@<host> /srv/skipa/compose/deploy.sh <image> --seed`
  (the previous image is in `/srv/skipa/compose/release.env.previous`).
- **Grafana and GlitchTip** listen on the server's 127.0.0.1 only:
  `ssh -L 3000:127.0.0.1:3000 -L 8000:127.0.0.1:8000 deploy@<host>`, then open
  `http://localhost:3000` (user `admin`, password `GRAFANA_ADMIN_PASSWORD`) and
  `http://localhost:8000`.
- **GlitchTip on staging** (set up 6 Dec 2026): user `lead@skipa.ng` (password in the lead's
  `~/.config/skipa/glitchtip-staging-password`), organisation `skipa`, projects `api` (1),
  `shopper` (2), `exit` (3), `store` (4), `admin` (5). Sign-up is off; more users come from
  `manage.py createsuperuser` in the container. DSNs use the private host `glitchtip:8000`
  (`GLITCHTIP_DOMAIN`): the API reports directly and forwards the web apps' reports through
  `/v1/monitoring/tunnel`; browsers never reach GlitchTip. Where the DSNs live: the API's in
  `SENTRY_DSN`, the four apps' in `SENTRY_FRONTEND_DSNS` (the tunnel's allow-list) in
  `staging.sops.env`, and in the repository variables `STAGING_SENTRY_DSN_<APP>` for the app
  builds. `GLITCHTIP_URL` is `http://localhost:8000/skipa`, so the admin Errors screen's links open
  through the SSH tunnel above.
- **Paystack test subaccounts after a fresh seed:** the seed gives each store a placeholder
  subaccount code (`ACCT_seed<store>`) that Paystack rejects, so payments fail with `PAY-002`.
  Create one test-mode subaccount per store with a real, resolvable bank account and
  `percentage_charge` 0 (docs/paystack-sandbox-findings.md P17), then
  `update organisations set paystack_subaccount_code = '<ACCT_…>' where paystack_subaccount_code = 'ACCT_seed<store>'`.
  Staging since 6 Dec 2026: Adunni `ACCT_3knzrrv1qd80b6q`, Harbour `ACCT_ss6ew0552v4zjf5`.
- **Logs:** Grafana → Explore → Loki, e.g. `{service="api"} | json | request_id="…"`.
