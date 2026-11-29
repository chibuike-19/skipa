# apps/shopper

**Owner:** frontend agent. The installable PWA "Skipa" at `shop.skipa.ng` (brief §6.1, §10).

```bash
pnpm --filter @skipa/shopper dev:mocks   # http://localhost:5173 against MSW
pnpm --filter @skipa/shopper build && pnpm --filter @skipa/shopper size && pnpm lhci
```

## Routes

| Route                                  | Screen (canvas)                                                                            | Built in |
| -------------------------------------- | ------------------------------------------------------------------------------------------ | -------- |
| `/`, `/stores`, `/support`, `/profile` | Skipa home's four tabs (SH-F10 10.1, 10.3, 10.5, 10.6)                                     | F1       |
| `/stores/:branchId`                    | Store page in the store's brand (10.4)                                                     | F1       |
| `/scan-store`                          | Scan store QR in the app (10.2)                                                            | F1       |
| `/profile/avatar`, `/profile/receipts` | Avatar picker (10.7), receipts across stores (SH-30)                                       | F1       |
| `/q/:qrCode`                           | Check-in: loading, switched off, payments unavailable, first-visit intro, welcome (SH-F01) | F1       |
| `/s/:sessionId/welcome`                | Guest or register (02.1)                                                                   | F1       |
| `/register`, `/sign-in`                | Details, code, consent, registered; "I've used Skipa before" (SH-F02)                      | F1       |
| `/s/:sessionId/scan`                   | Camera permission (01.6); the scanner replaces it in F2                                    | F1 / F2  |
| `/?tour=replay`                        | Skipa home tour (SH-F11), also shown once on a phone's first visit                         | F1       |
| Overlay                                | Add to home screen (SH-F09), offered once after a completed visit (wired in F3)            | F1 / F3  |
| `/open-in-chrome.html`                 | Opera Mini page (AD-11)                                                                    | F0       |

## Try it on the mocks

- Entrance QR: open `/q/QR-ADU-LKI-01` (Adunni Mart Lekki), `/q/QR-ADU-IKJ-01` (Ikeja) or
  `/q/QR-HBR-VIC-01` (Harbour Grocers V.I.). The first visit shows the intro; later ones the welcome.
- Codes: any 6 digits work; `000000` is wrong (locks after 5), `111111` has expired.
- Sign in as the seeded shopper with `0803 000 4471` (Ada Nwosu, 42 stars, two receipts).
- Scenarios (`?scenario=` or the toolbar): `branch-switched-off`, `payments-unavailable`,
  `empty-states`, `offline`, `server-error`.

## What stays on the phone

Near me works out distance on the phone; the position is never stored or sent (NF-29, tested).
Analytics go through `@skipa/analytics` (plan-checked, no personal data) to `POST /v1/events`.
The QR reader's WebAssembly is served from this app, not a CDN.
