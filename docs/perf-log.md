# Performance log

Budgets and how they're checked are in the frontend brief, §12. This log keeps what was measured,
when, on what, and against which release. Newest first in each table.

## Emulated, on staging

`apps/shopper/e2e/staging/budgets.staging.spec.ts`, nightly in `e2e-staging.yml` and by hand
with `pnpm test:e2e:staging`. Chrome at Pixel 7 size; 3G as the brief defines it (1.6 Mbps down,
150 ms round trip) and the CPU slowed 4×, from the entrance QR to the store's first screen. These
use the deployed app, the CDN and the real API, unlike Lighthouse CI, which loads a local build
with no API on every PR.

| Date       | Web build           | API release | First load (< 4 s)       | Cached (< 1.5 s) | Branding (< 200 KB) | Paid → confirmed |
| ---------- | ------------------- | ----------- | ------------------------ | ---------------- | ------------------- | ---------------- |
| 9 Dec 2026 | `main` at `c6d092e` | `9ade154`   | **5.2–7.6 s** (3 runs) ✗ | 0.95 s ✓         | images 404 ✗        | 6.8 s            |

Where the first load goes (9 Dec, run of 5.2 s): HTML 0.8 s, CSS and entry JS by 1.8 s, Sentry and
Dexie chunks by 2.9 s, then three API calls one after another: register the device (0.4 s), the
profile (0.7 s, always 401 for a new guest) and the check-in (0.8–2.6 s). Changes in flight:

- The check-in no longer waits for the profile (one round trip), and the page preconnects to the
  API while the bundle downloads.
- Still to look at: loading Sentry after the first screen, and Dexie only when it's first used.
- Branding: the API on staging has no `R2_PUBLIC_BASE_URL`, so it hands out `/dev-assets/…` URLs
  that only exist locally; the logo and cover 404 (backend, infra).

## Load tests (k6), on staging

`e2e/k6` (AD §13.6), run from a laptop in Lagos against `api-staging.skipa.ng`. Staging is an
OVHcloud VPS-2 (4 vCores, 8 GB), smaller than production's VPS-3. k6's own times include ~350 ms
of network from Lagos; the AD's p95 < 500 ms is judged on the API's own request log
(`server-times.sh`). CPU from `host.sh`, every 10 s.

| Date        | API release | Scenario      | Load                                       | Server p95 (all) | Client p95 | Errors                  | Host CPU (avg / max) | Result |
| ----------- | ----------- | ------------- | ------------------------------------------ | ---------------- | ---------- | ----------------------- | -------------------- | ------ |
| 10 Dec 2026 | `4d026fb`   | Pilot day ×10 | 4,020 orders across 2 branches in 1 h      | 17 ms            | 763 ms     | 69 (0.23%), all PAY-001 | 5.8% / 10%           | ✗      |
| 10 Dec 2026 | `4d026fb`   | Branch peak   | 500 shoppers on Ikeja GRA, 20 min held     | 14 ms            | 587 ms     | 1 of 26,505             | 8.9% / 14%           | ✓      |
| 10 Dec 2026 | `4d026fb`   | Webhook storm | 1,000 signed webhooks in 8 s, 100 distinct | 5 ms (webhooks)  | 400 ms     | 0                       | 4.6% / 13%           | ✓      |

- **Branch peak** passes every AD §13.6 bar with room to spare: server p95 14 ms (cart sync 11 ms,
  orders 24 ms), exit lookup p95 10 ms on the server and 379 ms from Lagos (bar: 2 s), CPU at most
  14% of a VPS-2 (bar: 70%). The one failure was a cart sync cancelled as the test stopped.
- **Webhook storm:** all 1,000 accepted, 100 stored (one per event, duplicates dropped), the
  worker finished processing 29 s after the last arrived (bar: 2 min).
- **Pilot fails on Paystack's test-mode rate limit, not on Skipa's capacity.** At 19:38 UTC the
  Paystack breaker opened for one minute and 69 order creates got PAY-001. The pilot starts a
  payment on 10% of orders and never pays, so the worker's verify polls (+10 s, +30 s, +2 min,
  +10 min, then the 5-minute sweep of every open attempt 10 min–24 h old) grew to ~200 Paystack
  calls a minute. Test keys allow 100 a minute (live: 600, paystack.com/docs/api/rate-limits), so
  Paystack answered 546 with HTTP 429, and the breaker counts 429 as Paystack failing. Initialise
  never failed (388 of 388). With live keys at pilot volume this stays well under the limit; not a
  pilot blocker. Before scaling: the sweep re-verifies every open attempt at once, so around 20
  stores its bursts near 600 a minute; back it off by age, delay 429 retries, and keep our own
  rate limiting out of the breaker.
- **Production size:** VPS-3 stays (AD-16). A VPS-2 peaked at 14% CPU under branch peak; VPS-4 is
  not needed for the pilot.
- Payment start is the slowest call (server p95 929 ms): it waits for Paystack's initialise.

## Device lab

Weekly and before every release (brief §12): install from `shop-staging.skipa.ng`, check in with a
printed test QR, turn data off, scan 20 products, turn data on, pay with a Paystack test card, show
the receipt QR, scan it with the exit app on a second phone. Time each step with a stopwatch or
`chrome://inspect`; note first-try scan success (switch trigger: below 95%, brief §11).

| Date | Phone                                        | Browser | First load | Scan → cart (median of 20) | First-try scans | Offline → online sync | Pay → receipt | Exit scan | Notes       |
| ---- | -------------------------------------------- | ------- | ---------- | -------------------------- | --------------- | --------------------- | ------------- | --------- | ----------- |
| —    | Android Go, 2 GB (Tecno or Itel entry model) | Chrome  |            |                            |                 |                       |               |           | not run yet |
| —    | Samsung A-series                             | Chrome  |            |                            |                 |                       |               |           | not run yet |
| —    | iPhone, iOS 15–16                            | Safari  |            |                            |                 |                       |               |           | not run yet |

The test QR for Lekki is `QR-LK-ENT-01` (seeded). Typed barcodes work for every seeded product;
the fixture barcodes' check digits aren't valid EAN-13, so print labels from the generated
catalogue for camera scans (see `apps/api/src/db/seed/catalogue-data.ts`).
