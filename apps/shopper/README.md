# apps/shopper

**Owner:** frontend agent. The installable PWA "Skipa" at `shop.skipa.ng` (brief §6.1, §10).

```bash
pnpm --filter @skipa/shopper dev:mocks   # http://localhost:5173 against MSW
pnpm --filter @skipa/shopper build && pnpm --filter @skipa/shopper size && pnpm lhci
```

## Routes

| Route                                  | Screen (canvas)                                                                                                                          | Built in |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `/`, `/stores`, `/support`, `/profile` | Skipa home's four tabs (SH-F10 10.1, 10.3, 10.5, 10.6)                                                                                   | F1       |
| `/stores/:branchId`                    | Store page in the store's brand (10.4)                                                                                                   | F1       |
| `/scan-store`                          | Scan store QR in the app (10.2)                                                                                                          | F1       |
| `/profile/avatar`, `/profile/receipts` | Avatar picker (10.7), receipts across stores (SH-30)                                                                                     | F1       |
| `/q/:qrCode`                           | Check-in: loading, switched off, payments unavailable, first-visit intro, welcome (SH-F01)                                               | F1       |
| `/s/:sessionId/welcome`                | Guest or register (02.1)                                                                                                                 | F1       |
| `/register`, `/sign-in`                | Details, code, consent, registered; "I've used Skipa before" (SH-F02)                                                                    | F1       |
| `/s/:sessionId/scan`                   | Camera permission (01.6), scanner, added + Undo, offline, not included, type the barcode, not on the list, price updating (03.1–03.4)    | F2       |
| `/s/:sessionId/cart`                   | Cart, remove + Undo, price changed, paused item, empty, limit, switched off (03.6–03.10)                                                 | F2       |
| `/s/:sessionId/pay`                    | Choose how to pay, Paystack (inline, redirect fallback), closed without paying, pay at the till (04.1–04.2, 04.6)                        | F3       |
| `/orders/:orderId/confirming`          | Confirming, still confirming (2 min), confirmed, failed (04.3–04.5)                                                                      | F3       |
| `/receipts/:receiptId`                 | Receipt with exit QR (valid, under 5 min, expired, used), email it (05.2), after exit: all done, star, rating, install offer (05.4–05.5) | F3       |
| `/receipts/:receiptId/refund`          | Request a refund, whole order (07.1), kept offline and sent later                                                                        | F3       |
| `/refunds/:refundId`                   | Refund status: requested, waiting for head office, approved, declined, paid by the store                                                 | F3       |
| `/support/:ticketId`                   | A support conversation: messages, reply (kept offline), resolved → rate or reply to reopen                                               | F3       |
| Overlay                                | Need help (SH-F08): answers, payment status, message the store (guest email optional), sent                                              | F3       |
| (scan and cart)                        | Session timed out (01.7): continue with the saved cart (24 h per branch) or start a new one                                              | F2       |
| `/?tour=replay`                        | Skipa home tour (SH-F11), also shown once on a phone's first visit                                                                       | F1       |
| Overlay                                | Add to home screen (SH-F09), offered once after a completed visit (wired in F3)                                                          | F1 / F3  |
| `/open-in-chrome.html`                 | Opera Mini page (AD-11)                                                                                                                  | F0       |

## Try it on the mocks

- Entrance QR: open `/q/QR-ADU-LKI-01` (Adunni Mart Lekki), `/q/QR-ADU-IKJ-01` (Ikeja) or
  `/q/QR-HBR-VIC-01` (Harbour Grocers V.I.). The first visit shows the intro; later ones the welcome.
- Codes: any 6 digits work; `000000` is wrong (locks after 5), `111111` has expired.
- Sign in as the seeded shopper with `0803 000 4471` (Ada Nwosu, 42 stars, two receipts).
- Scenarios (`?scenario=` or the toolbar): `branch-switched-off`, `payments-unavailable`,
  `empty-states`, `offline`, `server-error`; for the cart `price-changed`, `cart-limit` (₦20,000 /
  10 items), `switched-off-mid-visit`, `session-timed-out`.
- Barcodes to type on the scanner (Adunni Mart): `6150000100010` parboiled rice, `6150000100058`
  noodles, `04252614` chewing gum (UPC-E), `6154000057038` till only, `6150000100096` category off,
  `6150000100072` price being updated, `6151100054326` not on the list. Any phone without a
  camera (or a desktop browser) shows "Type the barcode instead".
- Saved cart: add items, then open Skipa home ("Continue at …, N items saved") or scan the same
  entrance QR again; the items come back. `session-timed-out` shows "Welcome back" (01.7) on the
  first cart sync; on the phone it also appears after 60 minutes without a cart change.
- Paying on the mocks: Pay opens a stand-in "Paystack (mock)" window (dev with mocks only). Pay
  → Confirming → Payment confirmed after about 4 s → Show my receipt. Scenarios
  `payment-failed`, `payment-pending-long` (the "taking longer" copy after 2 min), `receipt-used`.
- After paying: `receipt-exits` clears the exit about 20 s after paying (You're all done, rating);
  `email-failed`; refund status scenarios `refund-awaiting-head-office`, `refund-approved`,
  `refund-declined`, `refund-paid` apply to refunds you request.
- Need help is in the header of every store and pay screen and on Skipa home. Try "What can I
  scan here?" or "My payment is taking long" (on Confirming). Anything it doesn't know offers
  Message store support; with `ticket-replied` the store answers about 5 s later.
- `pnpm test:e2e`: scan → cart timing with a fake camera, the zxing reader and the CPU slowed 4×
  (also in CI, `ui` job).

## What stays on the phone

Near me works out distance on the phone; the position is never stored or sent (NF-29, tested).
Analytics go through `@skipa/analytics` (plan-checked, no personal data) to `POST /v1/events`.
The QR and barcode reader's WebAssembly is served from this app, not a CDN, and kept by the
service worker the first time it loads (check-in), so scanning works offline on phones without a
built-in `BarcodeDetector` (iPhone). The branch's catalogue, the cart (24 h) and unknown barcodes
waiting to be sent are in IndexedDB (`skipa-shop`); camera frames are never kept or sent.
