# infra/kuma

Uptime Kuma (AD §10.5, §12.1): the check from outside, for "everything is down", which the
app's own alerts cannot report. It runs on a separate small server in Lagos (Melbicom VDS-1, AD-16)
so it also sees what Nigerian shoppers see. **Not provisioned yet** (the lead orders the VDS);
until then nothing pages when the API is down.

## Install (on the Kuma server)

```bash
docker run -d --name uptime-kuma --restart unless-stopped -p 127.0.0.1:3001:3001 \
  -v uptime-kuma:/app/data louislam/uptime-kuma:2
```

Reach it through an SSH tunnel (`ssh -L 3001:127.0.0.1:3001 <kuma server>`), create the admin
account, turn on two-factor authentication.

## Notification

Settings → Notifications → Telegram: the on-call group's bot token and chat id (the same group as
the app's alerts, AD-05). Default enabled, applied to every monitor.

## Monitors

| Name        | Type                       | Target                                                                 | Interval | Retries before down | Runbook                                             |
| ----------- | -------------------------- | ---------------------------------------------------------------------- | -------- | ------------------- | --------------------------------------------------- |
| API ready   | HTTP(s) – Keyword          | `https://api-staging.skipa.ng/health/ready`, keyword `"database":"ok"` | 30 s     | 4 (≈ 2 min)         | [health-ready](../../docs/runbooks/health-ready.md) |
| API live    | HTTP(s)                    | `https://api-staging.skipa.ng/health/live`                             | 60 s     | 2                   | [health-ready](../../docs/runbooks/health-ready.md) |
| Shopper app | HTTP(s)                    | `https://shop-staging.skipa.ng/`                                       | 120 s    | 2                   | Cloudflare Pages status                             |
| TLS expiry  | (on the API ready monitor) | certificate expiry notification, 14 days                               | —        | —                   | Cloudflare edge certificate                         |

Production gets the same set with its hostnames. Response time is kept by Kuma: a p95 from Lagos
above 800 ms for a week is one of the hosting switch triggers (AD §5, OVHcloud row).
