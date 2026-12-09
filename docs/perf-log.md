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
