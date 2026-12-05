# ADR-37: OVHcloud VPS instead of Hetzner Cloud for staging and production

|           |                                                                                |
| --------- | ------------------------------------------------------------------------------ |
| Status    | Accepted (lead, 5 Dec 2026). Replaces ADR-15's vendor                          |
| Milestone | H1 (staging provisioning)                                                      |
| AD        | AD-16; changes AD §1.2, §1.3, §2.5, §3.2, §4, §11.5, §12, §13.6, §14, §15, §17 |

**Context.** ADR-15 chose Hetzner Cloud: CPX32 in Helsinki for production, CPX22 for staging.
Hetzner raised cloud prices twice in 2026 (1 April and 15 June). In Germany a CPX22 went from €5.99
in January to €19.99. Helsinki prices are lower but still high: CPX22 €16.99, CPX32 €30.49
(hetzner.com/cloud/regular-performance, checked 5 Dec 2026). The prices could rise again. Staging
had not been provisioned yet, so switching costs nothing now.

**Options.**

1. Stay on Hetzner (staging CPX22 €16.99, production CPX32 €30.49).
2. OVHcloud VPS (ovhcloud.com/en-ie/vps, checked 5 Dec 2026, ex. VAT):

   | Plan  | vCores | RAM   | NVMe   | Bandwidth | From (€/month) |
   | ----- | ------ | ----- | ------ | --------- | -------------- |
   | VPS-1 | 2      | 4 GB  | 40 GB  | 500 Mbps  | 3.81           |
   | VPS-2 | 4      | 8 GB  | 75 GB  | 1 Gbps    | 7.21           |
   | VPS-3 | 6      | 12 GB | 100 GB | 2 Gbps    | 10.40          |
   | VPS-4 | 8      | 24 GB | 200 GB | 3 Gbps    | 19.96          |

   Every plan includes unlimited traffic, a daily backup, anti-DDoS protection and a 99.9% SLA.

3. A Lagos provider (Melbicom). ADR-15 already rejected it as the main host: no backups, a weaker SLA.

**Decision.** Option 2, in **Gravelines (France, EU)**, on Ubuntu 24.04:

- **Staging: VPS-2 (€7.21).** It has the same CPU and RAM as the production candidate, so the k6
  load tests (AD §13.6) say something about production.
- **Production: VPS-3 (€10.40), provisional.** Confirm it when the k6 branch-peak test passes on the
  staging VPS-2 (p95 < 500 ms, CPU < 70%). If it fails, move up to VPS-4 (€19.96). Production needs
  at least 100 GB for Postgres, 90 days of Loki logs, GlitchTip and files, so VPS-2's 75 GB is too
  small. Add an OVH additional disk if space runs short.
- Production's LUKS data volume (AD §12.5) goes on an OVH additional disk. Additional disks are not
  offered in OVH Local Zones, so use a standard region.

**Consequences.**

- Pilot server cost falls from $33.23 to $11.34 a month, and staging from $18.52 to $7.86.
- The data still stays in the EU. Only the data centre and the processor change: we need OVHcloud's
  DPA in place of Hetzner's. The NDPA transfer analysis (AD §2.5) and the need for legal
  confirmation are unchanged.
- OVH bills VPS monthly, not hourly, so stopping staging between test cycles no longer saves money.
  The AD §13.6 "platform claim" test needs a VPS-4 for a month (€19.96) or an hourly OVH Public
  Cloud instance.
- On OVH's Ubuntu images the first SSH login is `ubuntu` with sudo, not `root`. The playbook already
  uses `become`, so only the first-run user changes (`SKIPA_SSH_USER=ubuntu`). After the first run
  only `deploy` can SSH in.
- Plan (a) for CI deploys over SSH used Hetzner's Cloud Firewall API to open port 22 for the job.
  That plan has to be reworked against OVH's network firewall API. It is not urgent: GitHub Actions
  is unavailable (since 4 Dec 2026), so staging deploys are manual from an admin address.
- Both vendors sell shared vCPUs, and CPU performance has not been measured on OVH. The k6 run on
  staging is the check.
- Backups stay off-provider on Cloudflare R2 (pgBackRest). An OVH-wide incident therefore cannot
  take out the backups. Disaster recovery rebuilds in another OVH region (Roubaix, Strasbourg or
  Frankfurt) or with Melbicom Lagos.
- OVH's largest published VPS is VPS-4. Past about 20 stores, the scaling path (AD §15) has to be
  priced against OVH Public Cloud or bare metal at that step.

**Update, 6 Dec 2026.** OVH had no Linux VPS in stock anywhere in Europe (all EU locations out of
stock; only Singapore and Sydney available). With the lead's agreement, staging runs on a VPS-2 in
Singapore until Gravelines has stock, then is rebuilt there with the playbook. Staging holds only
seed and test data (AD §12.1), so the EU-hosting rule for personal data is not affected. Production
stays EU-only: if EU stock is still short near go-live, decide again (another EU region, OVH Public
Cloud, or another provider). Singapore is about 355 ms from Lagos (measured), so k6 capacity tests
must run near the server, not from Lagos.

**Revisit when.** The k6 branch-peak test fails on a VPS-3/VPS-4. Or p95 from Lagos exceeds 800 ms.
Or the SLA is missed twice in a quarter. Or OVH's prices rise past Hetzner's.
