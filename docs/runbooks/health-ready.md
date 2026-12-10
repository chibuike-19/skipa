# health-ready: `/health/ready` failing for 2 minutes (critical)

**Means:** Uptime Kuma, outside our server (AD §10.5: a Melbicom Lagos VDS), could not get a 200
from `https://<api host>/health/ready` for 2 minutes. It covers "everything is down", which the
app's own alerts cannot report because they need the app.

`/health/ready` answers 503 (error `SYS-001`) when the database is unreachable. Otherwise it is
200; `status` is `degraded` when the queue schema is missing or Paystack is unavailable (the
breaker, PAY-001), which Kuma does not page on.

**Check (2 min)**

1. From your machine: `curl -si https://<api host>/health/ready`.
   - Cloudflare error page (521/522/523): the origin is down or unreachable. SSH in.
   - Cloudflare 1xxx/challenge: a Cloudflare setting changed (WAF, Bot Fight Mode). Undo it.
   - 503 with a JSON body: it names the failing check (`database`: [SYS-001](SYS-001.md)).
2. On the server: `dc ps`, `dc logs --since 10m caddy api | tail -50`, `uptime`, `df -h /`.
3. Server not answering SSH: OVHcloud console (KVM) → is it running? Reboot from the OVH manager.
   If it does not come back: [restore](restore.md), section B.

**Uptime Kuma monitors:** `infra/kuma/README.md` (not provisioned yet: until the Kuma server
exists, nothing pages when the API is down).
