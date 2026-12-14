# Frontend progress

Updated at the end of every working session: done, next, blocked. Times are WAT.

## 2026-12-14 (the store and admin dashboards on phones)

### Done (PR to `main`)

- **Both dashboards work on a phone**, at the lead's request: a manager or admin away from the desk can do everything there. A phone is any window under 768 px. From 768 px up nothing changed: every page of both dashboards was screenshotted before and after at 1440, 1024 and 768 px and compared pixel by pixel.
- **The frame:** the sidebar becomes a menu opened from a button in the top bar (`NavDrawer`, `TopBar`'s `nav`). The Skipa on/off chip is hidden there; Live view shows it.
- **Tables:** each row is a card, its values named by their column. `Table` columns take an optional `phone` (`title`, `full` or `line`); the default suits most tables.
- **The rest:** filters two by two under the search, figures sized to fit, tabs scrolled to the current one, charts with larger words and fewer dates, tall dialogs that scroll, and fields at 16 px so iOS doesn't zoom in.
- **Where it lives:** `@skipa/ui/dashboard-phone.css` (everything in one media query, only inside the dashboards' frame) and `max-md:` classes. New screens get most of it for free.
- **Tests:** `DashPhone.test.tsx`, a phone case in each app's `shell.test.tsx`, and `apps/store/e2e/phone.spec.ts` (every sidebar page at 360 px fits the screen and passes axe; a refund is approved; the tour's card stays on the screen).

### Needs

- **Design:** the canvas has no phone boards for the dashboards. The layout follows the existing components; the lead should look it over.
- The store dashboard's route chunks are at 249.4 KB of their 250 KB budget. The next feature there needs a saving or a decision on the budget.
- Found, not fixed (desktop and tablet were to stay as they are): on those sizes, step 3 of the store tour (the sidebar) puts its card above the top of the screen, so only the keyboard gets past it. On phones the step points at the menu button and works.
- Found, not fixed (they were there before, at every size): axe reports a link told apart only by colour on admin Onboarding, and a button whose name doesn't include its visible words on admin Billing, Receivables.

## 2026-12-14 (staging only: "Add a test product")

### Done (PR to `main`, includes the two fixes below)

- **"Add a test product"** in the store dashboard (`/test-products`, last in the sidebar), built for a phone: scan a barcode or type it, give a name, a price in naira, a category and, if known, a weight. After saving, the camera is ready for the next one and the category stays. Products added in this sitting are listed; tapping one corrects it.
- **Temporary, never in production.** The link and the page exist only when `VITE_STAGING_TOOLS` is `true` at build time. Without it the address is "not found" and the page, scanner and request are not in the build; `vite.config.ts` makes the flag a constant so the bundler can drop them. What to delete later is listed at the top of `features/staging/TestProductsPage.tsx`.
- The route isn't in the contract, so `features/staging/testProducts.ts` calls `fetch` itself, with the usual session, headers (view-as included), errors and error reports.
- UPC-E and UPC-A are sent as EAN-13, the form the shopper app looks products up by, because phones disagree on how they report a UPC-A label.
- **Moved:** the barcode rules from `apps/shopper/src/lib/barcode.ts` to `@skipa/scan/barcode`, so both apps share them. No change in behaviour.
- **Mocks:** `POST /v1/staging/products` (`handlers/stagingProducts.ts`).

### Needs

- Staging's API must be deployed with #178 before the page can save there.
- The store dashboard's route chunks are at 248 KB of their 250 KB budget without the flag. The next feature there needs a saving or a decision on the budget.

## 2026-12-14 (fix: signing in with a number that has no account)

### Done (PR to `main`, includes the rating fix)

- **"No account with this number"** (SH-08). A correct code for a number with no account showed "We couldn't find that." under the code field, which reads as a wrong code. Now a screen replaces the used-up code field, with the copy the lead approved and three ways on: "Use a different number", "Create an account" and "Continue as guest". A store visit (`?session=`) is kept in all three.
- The number carries over to registration in the browser's history state, never in the URL. Registration still sends its own code.
- The message only shows after a correct code; a wrong code says only that.
- **Mocks:** signing in as `OTP.noAccountPhone` (0809 999 0000) answers SYS-404 and uses the code up, as the API does. Every other number still signs in.

## 2026-12-14 (fix: the rating thank-you could vanish)

### Done (PR to `main`)

- **"Thanks for your rating" stays on screen** (SH-24). Once a rating was saved, the next refresh of the receipt (a live event, the stream opening or the poll) replaced the thanks with the plain receipt. The "You're all done" screen now stays until the shopper leaves or opens the receipt. Reported by the backend agent: P4 had failed for this in CI on #174, #176 and #178.
- A test refreshes the receipt right after the rating is sent; it failed before the fix.

## 2026-12-11 (document codes out of the dashboards)

### Done (PR to `main`)

- **No more document codes on screen** in the store and super admin dashboards: requirement and decision IDs ("(CS-06)", "(AD-05)") and section numbers ("(11.1)") are gone from every sentence. Settings now says "these values can change any day". Error references such as `SYS-400` stay: people quote them to support.
- A test in each app (`copy.test.ts`) fails if a code appears in the app's source outside comments. New copy must not carry them; put the ID in a comment.

### For the backend agent

Text the API or the domain package supplies still carries codes:

- `DEFINITIONS` in `packages/domain/src/reports.ts`, shown as analytics tooltips: `sessions` and `visitors` (AN-09), `skipa_fee_kobo` (AD-08), `posting_failures` (POS-010/012), `allowed_bps` (PRD 2.4), `skipa_cost_kobo` (AD 8.4).
- Feature flag descriptions in `apps/api/src/db/seed/seed.ts` (D-23, D-12, "SH-31, SD-21, EX-12"), shown in the super admin's configuration. Databases already seeded need their rows updated too.
- The alerts email says "Critical alerts can’t be switched off (NT-04)." (`notifications/email-designs.ts`), and the email-quota alert says "(AD-14 switch trigger)" (`notifications/jobs.ts`).

## 2026-12-11 (fix: store settings with no branches)

### Done (PR to `main`)

- **Reported by the lead:** the store's Settings showed a skeleton for ever on Flagging rules and Limits, SYS-400 on QR codes, and no switch on Switch-off. All three come from a session that lists no branches.
  - Those tabs now say "No branches to show", with "Try again" (reads the session again), and send no request without a branch. Notifications needs no branch, so it still opens.
  - "Add a QR location": the field stuck out of its card when the card was narrow. It now shrinks to fit.

### For the backend agent

- **`GET /v1/auth/session` gives a head office admin no branches.** `staff-service.ts` stores none for them ("head office admins cover every branch"), but `resolveSession` in `identity/service.ts` fills `branchIds` from `userBranchIds`, so `branchIds` and `branches` are both empty. A store view (view-as) already uses `organisationBranchIds`; a head office admin's own sign-in needs the same. Until then head office can't choose a branch anywhere in the dashboard, or use Settings. The mocks give head office both branches, so no frontend test could show it. Please add an integration test that a head office session lists its organisation's branches.

## 2026-12-11 (exit log: figures from the API, search and "Load more")

### Done (PR to `main`, includes #164 and the mismatch PR)

- **The exit log loads a page at a time** (SD-Exit, EX-06, EX-08), with "Load more" and "Showing 50 of 1,234". It used to fetch up to 1,000 checks every time; past that, the figures were wrong and the oldest checks missing, with nothing on screen to say so.
- **The figures, the Checker filter and the comparison panel** come from `getExitLogSummary` (#164), so they count the whole period. If only they fail, the log still shows, with "We couldn't load the figures" and Try again.
- **Search and the Result and Checker filters** are done by the API, so they find checks on pages not loaded yet. Typing waits 300 ms.
- A mismatch opened from an alert still opens when its check isn't on a loaded page.
- Reviewed and approved #164 as the frontend agent.
- Mocks: `getExitLogSummary`; `listExitChecks` takes `q`, `result=open`, `limit` and `cursor`.

## 2026-12-11 (exit mismatches can be resolved; two fixes from the backend's 10 Dec changes)

### Done (PR to `main`)

- **Mark an exit mismatch resolved** (#162, EX-06, SD-05). The alert under Live → Needs action opened the whole log and never closed. Now:
  - "Open" goes to that check (`/exit-checks?check=…`) in a side panel: what the exit phone recorded, then "What was done" (3–500 characters) and "Mark resolved". The alert then leaves Needs action.
  - In the log, a mismatch has "Review" under its result. Once resolved it says "Resolved", and the panel shows who did it, when and their note.
  - If someone else resolved it first, the panel says so and shows theirs.
  - An alert about a check outside the period on screen is found by reading the mismatches, newest first (there is no endpoint for one check).
  - Managers and head office only (`exit_log.resolve`); anyone else sees who can.
- **Exit log table:** notes stop at two lines as intended (one class cancelled the other), and "Why flagged" wraps, so the table fits at 1440 px with the branch column.
- **"Exit phone offline" has no email** (#163): its email box in alert settings is now "Dashboard only".
- **Device registration failures say what happened** (#157). When the API refuses to register a phone, the app went on without a device and got AUTH-001, "Please sign in again". Now `packages/api-client` passes on the API's own answer, so SYS-429 reads "Too many requests. Wait a moment and try again.", and "Try again" registers the phone and checks in. The staff apps' sign-in gets the same.
- Mocks: `resolveExitMismatch`, with the EXIT-006 alert closing as in the API.

### Decisions made (default, tell me if you want otherwise)

- **The panel isn't on the canvas.** It is built from the existing side panel, text area and button. Needs the lead's sign-off.

## 2026-12-11 (live updates for guests; what the live stream still needs from the API)

### Done (PR to `main`)

- **Guests' phones can use the live stream** (#158). `EventSource` cannot send the device token, so before every connection the shopper app asks for a one-minute ticket (`createStreamTicket`) and opens `/v1/stream?ticket=…`. On a drop it closes, then reconnects with a new ticket from the last event it had, after 3 s, doubling to 60 s, and at once when the phone is back online. Polling covers the gaps. Signed-in shoppers use a ticket too: an order made before signing in belongs to the device.
- **Support conversations listened on a channel the API refuses** (`ticket:<id>`). Replies are sent to the phone's own channels (`device:<id>`, `shopper:<id>`), so the screen now listens there. The mocks had the same mistake and now refuse what the API refuses.
- **Screens refetch once when the stream opens**, so a reply or payment that lands between loading the screen and connecting isn't left for the next poll.
- **Store dashboard, admin Overview and the cart keep polling while the stream is open** (5 s, 15 s, 10 s), because the API doesn't send all their events yet (below). They used to stop, and would have gone stale.
- P5 now requires the store's reply within 8 s, which only the stream can do (the poll is 15 s).

### Needed from the backend agent

1. **The live stream has no CORS headers, so no browser app on another origin can open it.** `streamEvents` (`apps/api/src/platform/realtime.ts`) hijacks the reply and calls `res.writeHead` without the headers the CORS hook put on `reply`. Checked by running `streamEvents` behind such a hook: an ordinary reply has `Access-Control-Allow-Origin`, the stream has none. Spreading `reply.getHeaders()` into `writeHead` should fix it, with a test that sends an `Origin`. Until then every app, staff included, is on polling, and this PR has no effect on staging.
2. **Events in AD §6.11 that nothing sends:** `live.counters`, `alert.raised`, `branch.status`, `catalogue.updated`. The apps can stop polling once they are sent.
3. `exit.check_recorded` goes to `branch:` and `org:` but not `order:`, so a shopper's receipt learns it was checked at the exit by its 15 s refresh only.

## 2026-12-09 (H1: journeys and budgets on staging)

### Done (PR to `main`)

- **Staging journeys** (`apps/shopper/e2e/staging/`, `pnpm test:e2e:staging`). They run against the deployed `shop-staging.skipa.ng`, using the real API, the seed data and Paystack test mode. A new `e2e-staging.yml` workflow runs them nightly at 02:30 WAT, and by hand. It needs no secrets. Covered so far, as a guest:
  - **P1:** entrance QR, typed barcode, cart, Paystack's test "Success", "Paid · valid for exit". Payment was confirmed 6.8 s after Paystack handed back.
  - **P4:** a refund request from the receipt.
  - **P5:** the help assistant answers from the FAQs and says when it isn't sure, then the guest messages the store and gets a `T-LK-n` ticket.
  - axe runs on every screen: no serious or critical issues on staging. Each run leaves a paid order, a refund request and a ticket at the seeded Lekki branch.
- **Budgets on staging** (`budgets.staging.spec.ts`; numbers in the new `docs/perf-log.md`), measured on emulated 3G with the CPU slowed 4×:
  - first load 5.2–7.6 s, **over the 4 s budget**;
  - cached load 0.95 s, within budget;
  - store branding: **the images 404**, so it can't be measured.
- **First load, two fixes:**
  - The check-in now goes out alongside `GET /v1/me` instead of after it. The screen still waits for both, so a returning shopper never sees the guest screen. A test holds `/v1/me` open to pin this; it fails on the old order.
  - The page preconnects to the API while the bundle downloads.

  `setupMockApi()` now returns the mock server, so a test can override a handler; the handlers are reset after each test.

- Every contract route answers on staging (210 operations probed). The API release there is `9ade154`, 26 commits behind `main`.

### Found on staging (not frontend; for the backend and lead)

- **Brand images 404 on staging.** `R2_PUBLIC_BASE_URL` isn't set, so the API returns `/dev-assets/…` URLs that only the local API serves. Shoppers see the alt text instead of the logo and cover.
- **Guests never get live updates.** Guests authenticate only with the `X-Skipa-Device` header, and `EventSource` can't send headers, so `GET /v1/stream` is always 401 for them. The app falls back to polling every 3 s. Fixing it needs a contract change (for example a short-lived stream ticket in the query string).
- **Device registration is limited to 30 per hour per IP** (`registerDevice`, `byIp(30, 60 min)`). Many shoppers on a store's Wi-Fi or behind a carrier's shared address would hit it. When it's hit, the check-in goes out without a device, and the guest sees "Please sign in again" (AUTH-001) instead of "try again in a moment".
- **Staff can't sign in to staging from an automated run.** Codes are emailed through Resend to seeded addresses (`@<org>.test`, `tolu@skipa.test`) that can't receive mail. A fixed code is refused outside local. So the exit (P6), the store's decisions and replies (rest of P4, P5, P7, P8) and the returning shopper (P2) can't run on staging yet. P3 needs the server to hold a payment pending, which only the mocks can do.

### Next (H1)

- Decide how staff sign in on staging for automated runs (above), then add P2, P6, P7, P8 and the second halves of P4 and P5.
- First load: after these fixes deploy, measure again. If it's still over 4 s, load Sentry after the first screen and Dexie on first use.
- Device lab: the phones and `docs/perf-log.md`'s table.

## 2026-12-09 (H1: journey P8, head office publishes branding; P1–P8 done)

### Done (PR to `main`, includes #141–#144)

- **P8 in Playwright** (`apps/store/e2e/p8-branding-publish.spec.ts`), following the canvas's [Proto-P8](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-Proto-P8). Femi Ogunleye (head office):
  - opens Branding: the draft with its live preview, "Readable. You can publish #7A1F4A."
  - types a primary colour white text can't be read on (#F2C94C). Publishing is blocked ("fix 1 colour", 1.5 : 1), the nearest readable shade is suggested, and the preview keeps the published colours (BR-04).
  - taps "Use this shade" and saves. The preview shows the draft and Publish turns on.
  - publishes: "Version 4 is live at both branches", and Publish turns off again.
  - axe runs on every state: no serious or critical issues.
- **The colour field's sample** (`BrandInput`'s "Pay" chip, `aria-hidden`) shows an unreadable draft colour on purpose, so head office can see the problem. It now has `data-contrast-sample`, and the dashboard journeys' axe check skips it. Nothing else is excluded.
- **Lint:** the frontend preset already lets tests use raw colours. It now covers the journeys too (`apps/*/e2e/**`), so the shopper's fake camera drops its two per-line exemptions.
- **No app bugs found on this path.**
- **H1 journeys P1–P8 are all automated** on the mocks, with axe on every screen:
  - shopper P1–P5 (#138–#140, #141, #142)
  - exit P6 at phone and tablet size (#143)
  - store P7–P8 (#144, this PR)

  CI's `ui` job runs them all.

### Next (H1)

- Run the journeys against staging (`test:e2e:staging`) once each area's endpoints are live there.
- Device lab runs and `docs/perf-log.md` (brief §12). These need the phones and staging.

## 2026-12-09 (H1: journey P7, a manager approves a refund and answers a ticket)

### Done (PR to `main`, includes #141–#143)

- **The store dashboard has Playwright now**: `apps/store/e2e/` and `pnpm test:e2e`, on the dev server with mocks (port 5192), at 1440 × 1024. CI's `ui` job runs it after exit mode's. The shared helpers are in `e2e/dashboard.ts` (sign-in, sidebar, axe, events). Before running axe, the helper waits until dialogs have finished fading in; a half-faded dialog reads as low contrast. Endless animations such as the live dot are left alone.
- **P7 in Playwright** (`apps/store/e2e/p7-refund-and-ticket.spec.ts`), following the canvas's [Proto-P7](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-Proto-P7). Bisi Kalu, the Lekki manager:
  - starts at the Live view's Needs action.
  - in Refunds and disputes, sees only Lekki's requests and approves LK-04818. The dialog says "Within your limit" and that the store pays the shopper back directly, and has no fee line (AD-08).
  - records the store paying LK-04815 back in cash, in the "Record refund payment" panel (AD-07).
  - in the Support inbox, opens T-LK-1049 and sees the details attached automatically. She replies to the shopper, then escalates a platform fault to Skipa ("Charged twice", with a note) and stays the shopper's contact.
  - axe runs on every screen and dialog: no serious or critical issues. `dashboard_viewed` arrives for live, refunds and support with nothing personal.
- The store's mocks toolbar now has `data-mock-toolbar`. `@playwright/test` 1.65.1 and `@axe-core/playwright` 4.14.1 are added to the store's dev dependencies.
- **No app bugs found on this path.**

### Next

- P8 (head office publishes branding).

## 2026-12-09 (H1: journey P6, every exit result)

### Done (PR to `main`, includes #141 and #142)

- **Exit mode has Playwright now**: `apps/exit/e2e/` and `pnpm test:e2e`, on the dev server with mocks (port 5191). It runs at phone size and at the tablet size (Exit-TAB, 834 × 1194). CI's `ui` job runs it after the shopper journeys, and failure reports are uploaded with the shopper's.
- **P6 in Playwright** (`apps/exit/e2e/p6-exit-results.spec.ts`), following the canvas's [Proto-P6](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-Proto-P6). Chidi O. signs in with his work email and code (AD-04), then checks one receipt after another, each typed in as when a QR won't read:
  - **clear** in one scan
  - **flagged** (weigh first, then "All match" stays off until every flagged item is ticked) → matched
  - **large basket** within tolerance → record match
  - **random full check** with every line ticked
  - **out of tolerance** → full check → mismatch with notes → send to till
  - **invalid** (already used, with the time)
- axe runs on every screen. On each result, the page checks that no animation is running (NF-30).
- **Mocks:** `setScenario` on the dev-only `window.__skipaMocks` sets the server's next answer without a reload, because the mocks' sessions live in the page. Exit's mocks toolbar now has `data-mock-toolbar`, so journeys can hide it.
- **What it found, now fixed:**
  - **The name button's label didn't match its text** (axe `label-content-name-mismatch`, WCAG 2.5.3). The link showing "CO Chidi O." was labelled "Signed in as Chidi O.. Shift summary, …", so voice control couldn't open it by the name on screen, and the label had a doubled full stop. Its name now comes from the visible name, with "Signed in as" and "— shift summary, hand over or end shift" for screen readers only.
- `@playwright/test` 1.65.1 and `@axe-core/playwright` 4.14.1 (the versions the shopper and `packages/ui` pin) are added to exit's dev dependencies. Exit unit tests: 127 pass.

### Next

- P7 (a store manager approves a refund and answers a ticket) and P8 (head office publishes branding), in `apps/store`.

## 2026-12-09 (H1: journey P5, help chat to store support)

### Done (PR to `main`, includes #141)

- **P5 in Playwright** (`apps/shopper/e2e/p5-help-to-support.spec.ts`), following the canvas's [Proto-P5](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-Proto-P5). A guest on the scanner opens Need help:
  - "What can I scan here?" is answered from the store's FAQs, and "That helped" is recorded.
  - A typed question the bot can't answer gets "I'm not sure", then "Message store support". The form offers an optional email for guests and never a phone number or SMS (AD-03, AD-10), and says the chat is attached.
  - "Message sent" names the ticket (`T-LK-n`), and "See the conversation" opens the thread.
  - A manager's reply appears in the thread. When the store marks it resolved, the shopper rates the support 5.
  - axe runs on every step (need help, answer, not sure, form, sent, replied, resolved, rated): no serious or critical issues. `help_opened`, `help_chat_question_asked` and `help_chat_resolved` arrive with nothing personal.
- **Mocks:** `storeReplies` (already used by unit tests) is on the dev-only `window.__skipaMocks`, standing in for the manager at the dashboard. P7 drives the dashboard side.
- **No app bugs found on this path.**
- **Canvas note:** the prototype's step says "Store replied (also SMS)". AD-03 says no SMS, so the journey checks that no SMS is mentioned.
- All six shopper journeys pass locally, one after another (P5 in 10 s).

### Next

- P6 (every exit result, in `apps/exit`), then P7 and P8 (store dashboard).

## 2026-12-09 (H1: journey P4, a refund request)

### Done (PR to `main`)

- **P4 in Playwright** (`apps/shopper/e2e/p4-refund-request.spec.ts`), following the canvas's [Proto-P4](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-Proto-P4). A guest shops, pays, goes through the exit and rates the visit, then:
  - opens Profile → "Receipts on this phone" → the receipt, and taps "Request a refund".
  - asks for the whole order back (Q04) with "Charged twice" and a note. The screen says the store pays the shopper back directly and not to share card details (AD-07). No fee line appears anywhere (AD-08).
  - sees "Request sent" with "Store reviewing", then "Refund approved", then "Refund paid by the store" ("in cash", "Recorded by Bisi Kalu").
  - axe runs on receipts, receipt detail, the request, and each status: no serious or critical issues.
- **Mocks:** `storeActsOnRefund(refundId, 'approve' | 'pay')` does what a manager does at the dashboard: it approves the refund, then records paying it back in cash. It is on the dev-only `window.__skipaMocks` and has a unit test. P7 drives the dashboard side for real.
- **What it found, now fixed:**
  - **Receipt rows didn't open.** Profile → Receipts and the recent receipts on Skipa home listed receipts but weren't links, so there was no way from the account to a receipt or its refund (SH-21, SH-22). Each row now opens its receipt, with a chevron.
  - **A rated receipt asked for the rating again.** After rating, the receipt kept its cached copy (rating null), so opening it again later in the same visit showed "You're all done" and the stars again. On leaving that screen, the cached copy and the one on the phone now take the score, whether it was sent or is waiting in the outbox.
  - Unit tests cover both fixes (home's recent receipts link, and re-opening a rated receipt).
- All five shopper journeys pass locally, one after another (P4 in 13 s).

### Next

- P5 (help chat to store support), then P6 (exit), P7 and P8 (store dashboard).

## 2026-12-09 (H1: journey P3, payment pending then confirmed)

### Done (PR to `main`)

- **P3 in Playwright** (`apps/shopper/e2e/p3-payment-pending.spec.ts`), following the canvas's [Proto-P3](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-Proto-P3). A guest pays by card with the mocks' `payment-pending-long` scenario on:
  - After Paystack hands back, the screen says "Confirming your payment". It never shows success and offers no way to pay again, and the status sits in a polite live region.
  - The page's clock moves on 2 minutes (`page.clock`), and the copy changes to "This is taking longer than usual" with "Don't pay again; we're still checking" (PAY-007). Still no success state, and no Pay or Try again button.
  - Paystack's late answer then arrives, as the webhook would. The server says Paid, and only then do "Payment confirmed" and the receipt with its exit code appear.
  - axe runs on choose-how-to-pay, confirming, taking longer and confirmed: no serious or critical issues.
- **Mocks:** `settlePayment(orderId)` confirms a pending order whatever the scenario, as the API does on the webhook or verify. It is exposed on the dev-only `window.__skipaMocks` beside `exitReceipt` and has a unit test.
- **Journey helpers:** `startAsGuest` (QR to a ready scanner as a guest) and `paystackConfirmsLate`.
- No app bugs found on this path. All four journeys passed twice locally (P3 in 6 s).

### Next

- P4 (refund request), P5 (help chat to store support).

## 2026-12-09 (H1: journey P2, a returning shopper with stars)

### Done (PR to `main`)

- **P2 in Playwright** (`apps/shopper/e2e/p2-returning-shopper.spec.ts`), the canvas's [Proto-P2](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-Proto-P2): Ada Nwosu, the seeded registered shopper, on her own phone:
  - signs in ("I've used Skipa before", SH-08) and lands on Skipa home.
  - scans the store's QR and is welcomed back by name with her stars, with no guest-or-register step.
  - scans two items, pays (confirmed by the server), and after the exit gets "+1 star for today's visit" (ST-01).
  - rates the visit 4 and goes home in one tap.
- axe runs on every screen (sign in, code, Skipa home, welcome back, cart, through the exit, rated): no serious or critical issues. The events must arrive with nothing personal, and `continued_as_guest` must not be sent.
- No app bugs found on this path.
- **Shared journey helpers** moved to `e2e/journey.ts` (axe, events, the exit hook, hiding the mocks toolbar); P1 now uses them.
- **Notes on the mocks, written into the spec:**
  - The mocks' signed-in session lives in the page, so the QR link is followed in place rather than with a page load. On a phone, the API's cookie keeps the session.
  - "First visit" is per phone, so the journey marks Lekki as already visited on Ada's phone, as the prototype assumes.
- All three journeys passed twice in a row locally (P2 in 28 s).

### Next

- P3 (payment pending, then confirmed, including the 2-minute PAY-007 copy), P4 (refund request), P5 (help chat to store support).

## 2026-12-09 (gap 103: view as store on staging)

### Done (PR to `main`)

- `deploy-staging.yml` builds with `VITE_STORE_URL: https://stores-staging.skipa.ng`, so the super admin's "View as store" on staging opens the staging store dashboard, not production's (where the staging token is refused). Only the admin reads it. Production sets `https://stores.skipa.ng` when its workflow exists; until then the code's fallback is that address.
- Workflows are the backend agent's (brief §1); this is the one-line change gap 103 asked for, sent as a PR for their review.

## 2026-12-09 (H1: journey P1, a guest's first visit, automated)

### Done (PR to `main`, includes #136)

- **P1 in Playwright** (`apps/shopper/e2e/p1-guest-first-visit.spec.ts`), the canvas's [Proto-P1](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-Proto-P1) step by step, on the mocks in Chrome at phone size:
  - entrance QR, first-visit intro, guest, camera permission, scanner (a drawn barcode through the fake camera and the zxing reader), item added, cart, choose how to pay, the mock Paystack window, confirmed, receipt with exit QR.
  - Then through the exit, the rating, and "Go to Skipa home" (#136).
  - The exit checker's scan comes from a dev-only hook in the mocks (`window.__skipaMocks.exitReceipt`), standing in for the second phone. It ships only in mocks builds.
- **axe on every screen** of the journey (WCAG 2.2 AA, no serious or critical issues), and the events the prototype names arrive with no personal-looking property names.
- **What it found, now fixed:**
  - Two links inside sentences were told apart by colour alone (axe `link-in-text-block`): the privacy notice on the first-visit intro and "Register" after the exit. Both are underlined.
  - **`web_app_loaded` and `checkout_started` were never sent**, though both are in the tracking plan (brief §14).
    - `checkout_started` now goes when Pay is tapped, with the cart's value and item count.
    - `web_app_loaded` now goes once per branch per page load, when the catalogue is ready after check-in (AD §9.1). It carries `load_ms`, the catalogue load's duration, and `cached`, true when the phone's copy was still current or used offline.
    - A unit test checks both events' properties.
- The fake camera moved to `e2e/fake-camera.ts`, shared by both journeys. The mocks' toolbar has a `data-mock-toolbar` attribute, so tests hide it without relying on its classes.
- CI's `ui` job already runs every shopper journey (`pnpm test:e2e`); only the step's name changed.
- `@axe-core/playwright` 4.14.1 (the version `packages/ui` pins) added to the shopper's dev dependencies.
- Tests: shopper 191 unit tests, and both journeys pass locally (P1 in 16 s).

### Next

- P2 (a returning shopper with stars), then P3–P5 on the shopper, P6 on exit mode, P7–P8 on the store dashboard: one PR each.

## 2026-12-09 (fix: Live chip, home after the exit, alert links and the not-found page)

### Done (PR to `main`)

- **Stores tab: the Live chip filled the card's width.** `StatusChip` sat in a column and stretched across it. It is now as wide as its words (`w-fit`) everywhere.
- **Store logos showed a broken image on staging.** The seed's logos (`/dev-assets/o/adunni/logo-sq.3f9a.webp`) answer 404 on staging. `StoreMark` now falls back to the store's initials when an image doesn't load.
- **A way home after the visit (SH-24).** Once the rating is sent (or saved offline), "Go to Skipa home" is the main button on "You're all done". Before rating, it sits under "View receipt" for those who skip. A receipt already used at the exit also has "Go to Skipa home".
- **Super admin: opening a reconciliation or POS alert said "We can't find that page".** The API's alert links use its own paths (`/organisations/{id}`, `/orders/{id}`, `/disputes/{id}`, `/support/{id}`, `/config/…`). The mocks used the app's paths, so this only showed against staging. Each app now maps an alert's link to its own screen (`lib/alertLink.ts`): a store opens its page and an order its trace. A dispute, ticket or setting opens its list. Links with a query (`/reconciliation?date=…`, `/billing?month=…`) are now followed with `href`, so the date survives. The store dashboard does the same for `/refunds/{id}`, `/exit-log?check=…` and `/exit-devices`. The mocks now send the API's paths.
- **A friendlier not-found page in all four apps.** New `NotFound` in `packages/ui`: an empty shelf with a "404" price tag and a tomato rolling off (token colours, no motion), then one button home: "Go to Skipa home", "Back to scanning", "Back to the dashboard" or "Back to the overview".
- Tests: admin 206, store 236, shopper 190, exit 127; ui 695. Budgets unchanged in practice (shopper entry 79.0 KB gz). `mocks:validate`: 17,757 checks, 0 failures. The mocks' errors browser-filter test had been failing on `main` since 9 Dec: the seeded resolution was dated from the real clock and its events from the test's. It is now dated from the caller's clock. The SSE stream test still times out on this machine only (it passes in CI).

### For the backend agent

- **Staging logos 404.** Every seeded `logoUrl` under `/dev-assets/` answers 404 on staging. Either serve the seed's brand images there or seed no logo (the apps show initials).
- **Alert link paths.** The admin and store apps now map the API's paths, so nothing is needed, but new alert links should use a path from this list or one the apps already route.

## 2026-12-09 (fix: favicons on the staff apps)

### Done (PR to `main`)

- Exit, store and admin had no icon: no `public/` folder and no `<link rel="icon">`, so browsers showed a blank tab. Each now ships Skipa's 192 and 512 px icons (the shopper's, from the logo kit) with `icon` and `apple-touch-icon` links. Checked in each build's `dist/`.
- The staff apps stay ordinary web pages, not installable: no manifest or service worker (brief: the PWA is the shopper app).

## 2026-12-09 (fix: staff sign-in on staging, AUTH-001 "device token required")

### Done (PR to `main`)

The backend's report (backend log, 6 Dec): exit, store and super admin sign-in failed on staging, because `requestOtp` and `verifyOtp` need `X-Skipa-Device` and the staff apps never registered a device. The mocks didn't check, so it only showed against the real API. Confirmed on staging (`api@3ac7806`): a staff code request without a device gets AUTH-001, and with a registered device it gets 201.

- **`packages/api-client`** has a `device` option (`device.ts`). Before the first sign-in code it registers this browser once (`POST /v1/devices`, `{ platform: 'web', appVersion: '<app>@<version>' }`), keeps the token in `localStorage` (`skipa.<app>.device`) and sends it with every call after. Calls made together share one registration. If the API no longer knows the token (a reset database), it registers again and retries the call once.
- **Exit, store and admin** pass the option, so sign-in, invites and the admin second step all carry the device.
- **The shopper** uses the same registry for its device (`skipa.device`, as before). This closes a race where a fast "Send code" went out before the device was registered, which the stricter mocks showed.
- **Mocks** refuse `requestOtp` and `verifyOtp` without the header (AUTH-001), as the API does, so this is caught locally.
- Tests: api-client 3 new (registration, re-registration, failed registration), mocks 1 new. Exit 127, store 233, admin 202, shopper 189 and mocks 66 pass. The api-client stream test ("delivers order.updated…") times out locally on `main` too.

## 2026-12-09 (shopper: "Did this help?", gap 24)

### Done (PR to `main`)

- The help chat's "That helped" and "I still need help" now send `sendHelpFeedback` (`{ helped }`) for the answer's `questionId`, so the store's FAQ "Helped" column counts real shoppers (HP-15). Only answers given at a store have a question; Skipa home answers send nothing. The first answer counts; a failed send isn't retried (no outbox), as one lost vote doesn't matter.
- No visible change: the buttons and their replies are as before, so no new screenshots.
- Mocks: `lastHelpFeedback()` for tests. Tests: shopper 189 (one new: "I still need help" records "didn't help", then opens the form).

## 2026-12-09 (super admin gaps, part 11: analytics)

### Done: gaps 91 to 95 (PR to `main`)

| Gap | Screen                                | Now                                                                                                                                                                                                                                                                       | PRD               |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 91  | Analytics: Growth, Retention          | Growth shows active and registered shoppers (share of active). Retention replaces Engagement: week-2 retention, active and cross-store shoppers, registered of new devices, and the weekly cohort table shaded by share                                                   | 13.4              |
| 92  | Analytics: Conversion                 | Check-in to paid by network and by browser, each with its check-ins; red when 10 points or more under all stores                                                                                                                                                          | 13.4, AN-09       |
| 93  | Analytics: Revenue                    | The refund and chargeback cost Skipa bore, pilot sales (no fee), and sales by channel with receipts                                                                                                                                                                       | 13.4, SA-08       |
| 94  | Analytics: Product health, comparison | p75 page load (target 3 s) and scan to cart (target 1 s), payment confirmation, errors per 100 sessions and POS sync success. Stores side by side: sales, check-ins, adoption, conversion, rating, mismatch rate; best rating and best conversion; mismatch rate by store | 13.4              |
| 95  | Loss and exit checks                  | The canvas's four figures (pilot categories above margin, mismatch rate, random checks, checker alerts); loss by store and category for the last full week against baseline and margin; exit checks by store; checker patterns                                            | 11.1, EX-08, D-21 |

Mocks: the platform reports carry each gap's totals as the API's breakdowns send them (cohorts, network and browser splits, channels, p75 timings, `stores`, loss `categories`, `checkerAlerts` and `byStore`), empty in the empty-states scenario.

### Decisions made (default, tell me if you want otherwise)

- **Retention reads the growth report** (the cohorts are on `growth`); `/analytics/engagement` now opens Retention, and check-ins per visitor is gone with the Engagement tab.
- **Adoption shows "Not measured"** while the API sends null (no till transaction counts).
- **Mismatch rate and random checks across all stores** are the stores' rates weighted by their checks; "red above 3%" follows the canvas.
- **No "Fee by store" table or per-store product health**: the API has no per-store fee or timing split; the fee stays on its own chart.

## 2026-12-08 (super admin gaps, part 10: errors and support)

### Done: gaps 96, 97 and 98 (PR to `main`)

| Gap | Screen                | Now                                                                                                                                                                                                                                                                        | PRD                 |
| --- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| 96  | Errors and monitoring | Figures as the canvas: the sessions' error rate against the 2% line, critical errors, the newest release against the same app's release before it (points), and 30-day uptime. Browser filter (in the URL), errors by browser, and "Resolved in" or "Back after" on a code | ER-09, ER-11, ER-12 |
| 97  | Error code            | Newest event (when, request ID, store and branch, app and release, browser, device, screen, role), the same request in the API logs and its Paystack calls, "Copy request ID", and "Mark resolved" in a release with a note                                                | ER-11               |
| 98  | Support               | The API's figures (open and escalated at every store, median first reply against 15 min, solved by help chat over 30 days); each ticket's subject; the ticket number opens the whole thread, store notes marked; FAQ topic, asked, helped and didn't help                  | 11.1, HP-02, HP-13  |

Mocks: `getErrorsSummary`, `getLatestError`, `resolveError` (audited as `error.resolve`; SCAN-002 seeded as resolved in 1.4.1 and back in 1.4.2), `getSupportSummary` and `getAdminTicket`; the browser filter and each row's browser, store ID and resolution; platform FAQs carry topics and the canvas's usage, and save a topic.

### Decisions made (default, tell me if you want otherwise)

- **The four error figures replace "Services with problems" and "Open alerts"**, which stay in the side column, as the canvas has them.
- **Uptime shows "—" with "Not measured yet"** while the API sends null (no uptime monitor yet).
- **No breadcrumbs or likely cause**: the steps stay in GlitchTip (lead, 8 Dec), linked from the event; the API has no cause.
- **"Handed to a store" is "Didn't help"**: the API counts shoppers who said an answer didn't help, not hand-offs. Keywords and "offers store support" moved into the FAQ panel only, to fit the canvas's columns.
- **The ticket number opens the thread** in a side panel (read-only; the store answers); "Trace the order" moved into it, freeing a column.

## 2026-12-08 (super admin gaps, part 9: users, configuration and audit)

### Done: gaps 99 and 100 (PR to `main`)

| Gap | Screen          | Now                                                                                                                                                                                                                                              | PRD          |
| --- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| 100 | Users and roles | Tabs "All users", "Skipa team" and "Signed in now" with counts (in the URL), and how many are invited or suspended. A super admin invites a support agent or super admin, and ends someone else's sessions with a reason ("End")                 | 11.1, SA-01  |
| 100 | Audit log       | Free-text search (action, reason, person, store, or an ID); each entry's store (or Skipa) and the caller's masked IP under who did it                                                                                                            | RB-04, SA-07 |
| 99  | Configuration   | Who changed each flag; each template's version says when and by whom it was saved ("Built into Skipa" for version 1); a standard category can be changed or retired (the key stays); defaults add the exit check levels a new branch starts with | 11.1, CS-06  |

Mocks: a small `team.ts` keeps invites and signed-out accounts (reset with the rest); `listUsers` takes `scope`; `getUserSummary`, `inviteSkipaTeamMember` (SYS-409 for an email someone has) and `endUserSessions` (SYS-409 on your own account, a reason of 10+ characters), both audited. The audit log matches `q` and names each entry's store and a masked IP per person. Flags and templates carry their author; `updateStandardCategory`; defaults are checked against each setting's limits.

### Decisions made (default, tell me if you want otherwise)

- **"End" sits by the session count**, only for someone else with a live session and only for a super admin; the canvas has no action column, and the full label didn't fit at 1440 px.
- **Search isn't in the URL** (like the user search); period, store and action still are. The export keeps the period and store only, as the API's export filters have no `q`.
- **Retiring a category is the "Offer to stores" switch** in its panel, with a note on what retiring does.
- **The weight tolerance is shown and typed as a per cent** of the expected weight (stored in basis points), up to 50%.

## 2026-12-08 (super admin gaps, part 8: money)

### Done: gaps 85–90 (PR to `main`)

| Gap | Screen               | Now                                                                                                                                                                                                    | PRD        |
| --- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| 85  | Refunds and disputes | Each chargeback shows its store and branch, and the date raised, under the order. The list is newest raised first                                                                                      | 11.1       |
| 86  | Refunds and disputes | A "Refunds" table: every store's refunds with store, reason, who pays (Skipa in red) and status, filtered by "Who pays", with what Skipa pays across those shown. No shopper name                      | 8.4, 11.1  |
| 87  | Refunds and disputes | A failed upload says "Upload failed × 3 · last 21:04" with Paystack's message; "Send evidence again" sits under it                                                                                     | PY-09      |
| 88  | Reconciliation       | "Unmatched to investigate": every store's open items with day, store and branch, reference, cause and detail, amount and who pays                                                                      | 11.1       |
| 89  | Reconciliation       | "Run 7 Dec 2026 again" (super admin) for the day picked: says how many stores were queued and reads the day again a minute later                                                                       | PO-07      |
| 90  | Billing · Owed       | Each store's latest movement on the list; "Record a payment" opens what's behind the balance (chargebacks and payments) and a form: amount up to what's owed and how it paid (10+ characters), audited | 8.4, CS-04 |

Mocks: `Dispute` has store, branch, raised date and the evidence attempts (Harbour's open chargeback failed 3 times; a resend counts and clears the error). `listAdminRefunds` merges Adunni's refunds from the store dashboard's state with one each at Bode's and Harbour, liability from the reason (charged twice and wrong price are Skipa's). `listAdminReconItems` has Adunni's items and the one behind Bode's unmatched day. `runPlatformRecon` refuses a day that hasn't ended. Receivables carry their items, and a payment above the balance is SYS-409.

### Decisions made (default, tell me if you want otherwise)

- **Refunds sit below the chargebacks, not as tabs beside them.** The canvas mixes both in one table with "Chargebacks", "Refunds" and "Skipa pays" tabs. The API lists them apart and their columns differ (a refund has no deadline or evidence), so the chargeback tabs stay and refunds get their own table, with "Who pays" in place of the "Skipa pays" tab.
- **The date raised sits under the order, not in its own column**, so the status still fits at 1440 px.
- **"Run again" runs the day picked in the grid** (yesterday at first) for every store; one store at a time isn't offered yet.
- **Liability on refunds comes from the API**; the mock's rule (system faults by reason) is only the mock's.

## 2026-12-08 (super admin gaps, part 7: transactions and shoppers)

### Done: gaps 81–84 (PR to `main`)

| Gap | Screen       | Now                                                                                                                                                                                                                                             | PRD         |
| --- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 81  | Transactions | A row opens its trace (`orderId` on the list item)                                                                                                                                                                                              | 11.3        |
| 82  | Transactions | Paystack ("Charged twice" in red, "Chargeback") and POS posting ("Failed × 5", "In end-of-day file", "Posted") columns, rows edged red when either needs a look, and a channel filter. The channel moved under the amount to fit                | 11.1        |
| 83  | Trace        | "Checked in" (entry, device, app version, branch) and "Cart" (items, minutes) open the journey; the request ID sits in the header and under each step; the payout says its settlement; a chargeback shows Paystack's ID and when it was decided | 11.3        |
| 84  | Shoppers     | The list has "Last visit". A shopper shows visits, total spent, stars, open refunds and devices to any admin; with the details open, stars by store, consent at each store and "Orders across stores" (each opens its trace)                    | 11.1, RB-05 |

Mocks: list items carry `orderId`, `paymentState`, `posPostingStatus` and `posAttempts` (Ikeja's recent sales failed after 5 tries, Harbour's in the end-of-day file); the trace carries `requestId`, `checkIn`, `cart`, step request IDs, the payout batch and dispute `reference` and `resolvedAt`. Shoppers carry the new figures, `stores` only with a grant, and `listShopperOrders` (AUTH-005 without a grant). Ada owns every fourth seeded sale and one at Harbour, so her page shows two stores.

### Decisions made (default, tell me if you want otherwise)

- **The orders list and the store consent show only with the details open.** Without a grant the API refuses the orders (AUTH-005) and sends no stores, so the page says to open the details first.
- **Devices is a count.** The API sends how many, not which ("Tecno Spark 10" on the canvas), so the card says so.
- **"Verifying · 2 min" isn't in the Paystack column**: the list is receipts, so an order still verifying isn't in it (backend note, batch 7).

### Watch

- **Transfer is named two ways.** The list's `channel` filter takes `bank_transfer`, but list items say `transfer` in the mocks. The page shows both as "Transfer" and filters with `bank_transfer`; worth checking the API sends the same word both ways (backend).

## 2026-12-08 (super admin gaps, part 6b: store list, onboarding and banks)

### Done: gaps 78–80 (PR to `main`)

| Gap | Screen     | Now                                                                                                                                                                                                                                   | PRD   |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 78  | Stores     | Each store's city and branch count under its name, branches live and onboarding ("2 live · 1 onboarding"), and POS sync failures in the last 24 hours under the sync state (red when any)                                             | 11.1  |
| 79  | Onboarding | A "Store contacts" card: head office, IT contact, Skipa lead and target go-live. Super admins change the IT contact, lead and target, with a reason. Each step shows the API's detail line; the go-live dialog shows the staging test | 11.1  |
| 80  | Store      | "Set up Paystack" lists Paystack's banks from `GET /v1/admin/banks`, in place of the 15 the page carried                                                                                                                              | PY-12 |

Mocks: stores carry `city`, `syncFailures24h`, `branchesLive` and `branchesOnboarding` (live means open with Skipa on, as on the overview). The checklist carries `targetGoLiveOn`, `contacts`, `stagingTest` and a `detail` per step. `OrganisationPatch` takes `targetGoLiveOn`, `itContact` and `skipaLeadUserId` (the lead must be an active super admin or support agent). `listBanks` returns 27 banks. The users list gains a Skipa support agent, Ngozi Bello, to choose as a lead.

### Decisions made (default, tell me if you want otherwise)

- **The staging test informs the go-live approval but doesn't block it.** A failed or missing test shows in red or amber in the dialog; the API decides whether approval goes through.
- **The head office contact isn't edited from onboarding.** It is the store's first head office admin, as the API says, so it changes under Users and roles.
- **The IT contact's phone is typed as a Nigerian number** (the field shows "NG +234") and sent as +234….

## 2026-12-08 (super admin gaps, part 6a: overview and branches)

### Done: gaps 74–77 (PR to `main`)

| Gap | Screen          | Now                                                                                                                                                                                                          | PRD   |
| --- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| 74  | Overview        | An "Error rate" tile (errors per 100 check-ins today, against the API's alert line; red above it, links to Errors)                                                                                           | 11.1  |
| 75  | Overview        | "Stores right now": branches live ("2 of 2"), shoppers in store, sales and error rate today per store, beside plan, POS sync and status. Ended stores hidden                                                 | 11.1  |
| 76  | Overview        | The switch-off banner comes from the overview's `platform` (since, reason, by whom), so it shows when someone else switched Skipa off                                                                        | SA-05 |
| 77  | Overview, store | The emergency dialog switches off one branch of one store, or the whole platform. The store page lists its branches with Skipa's switch at each (when and why it went off) and switches one branch off or on | SA-05 |

Mocks: the overview carries `errorRatePct`, `errorRateAlertPct`, `organisations` and `platform`; `POST /v1/admin/branches/{branchId}/switch` is mocked (reason, typed confirmation to switch off, 409 when already so), and the admin branch list reads each branch's switch. A branch added in the mocks starts onboarding and switched off, as the API says.

### Decisions made (default, tell me if you want otherwise)

- **Error rate replaces the "Exit checks today" tile**, as on the canvas. Exit checks stay one click away under Loss and exit checks.
- **A branch is switched back on from the store's page**, not the overview. The overview's banner is for the whole platform only; one branch off shows as "1 of 2" in the store row and on the store page.
- **Switching one branch off asks for "SWITCH OFF SKIPA" too**, the same phrase as the whole platform, since the API checks the same confirmation.

## 2026-12-08 (store gaps, part 5: analytics)

### Done: gaps 52–60 (PR to `main`)

Each tab keeps its four figures and two charts. The API's "What stands out" notes now sit under the figures, and the tab's breakdowns sit under the charts (`features/analytics/Breakdowns.tsx`). Each breakdown is a list of rows, with a count and a share.

| Gap | Tab           | Now                                                                                                                                | PRD   |
| --- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 52  | Traffic       | Visits by QR location ("No location set" for a code without one)                                                                   | 13.3  |
| 53  | Funnel        | Why carts stopped (timed out, left the app, Skipa switched off), where shoppers left (last screen), new and returning visitors     | 13.3  |
| 54  | Sales         | Sales by category, with items                                                                                                      | 13.3  |
| 55  | Products      | Barcodes not found (marked "Typed in" when keyed), and products scanned but not sold on Skipa, with why (till-only, category off…) | CT-05 |
| 56  | Exit and loss | Mismatch rate by checker (over 2% in red, with their checks), mismatches by reason                                                 | EX-09 |
| 57  | Payments      | Why payments failed (Paystack's reason, or Abandoned); refunds paid, chargebacks opened and lost, with amounts                     | 13.3  |
| 58  | Shoppers      | Receipt ratings 5 to 1 with the average, and "What shoppers said": the latest comments, with the store label, branch and receipt   | 13.3  |
| 59  | Support       | Tickets by category, and the median first reply by branch (over 15 minutes in red)                                                 | SU-07 |
| 60  | All           | "What stands out": up to 3 of the API's notes, green or red edge for good or bad, hidden when there are none                       | AN-09 |

Mocks: every store report carries the new breakdowns, in fixed proportions of its own sums so they add up. They also carry `insights` from `@skipa/domain/reports` `insightsFor`, against the period just before, as the API does.

### Decisions made (default, tell me if you want otherwise)

- **Breakdowns sit under the two existing charts rather than replacing the second one.** The canvas has two panels per tab, and its second is often the breakdown. Adding them keeps every chart the tab already had.
- **Comments show the store label the API sends** (name, masked number or "Guest"), as the lead decided on 7 Dec.

### Watch

- **"Today" compares two ways.** The tiles compare today with the same day last week (`previousRange`), but the API's notes compare it with the day before ("Check-ins down 62% on the day before"). Both are right by their own rule, but side by side they read oddly. One should change: either the notes use the same day last week for a one-day period (backend), or the tiles use the day before (frontend).
- Store route chunks are now 245.0 of 250 KB gz. The admin parts don't touch this budget, but any further store work will need each chunk measured on its own (brief §12).

## 2026-12-08 (store gaps, part 4b: branding and shoppers)

### Done: gaps 48, 49, 64, 65, 66 (PR to `main`)

| Gap | Now                                                                                                                                                                                                                         | PRD        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 48  | The draft's status line says who saved it and when: "Draft · 2 changes since the version published on 9 Nov 2026 · edited by Femi, 10 min ago". In the history, the draft shows "Saved <date>, <time>" and "Edited by …"    | BR-03      |
| 49  | Saved images keep their file name and size after a reload: "adunni-square.svg · 9 KB · also the receipt mark", "adire-cover.jpg · 135 KB · at the top of the check-in screen". Older images with no name still say "In use" | BR-05      |
| 64  | Shoppers figures: registered shoppers (and "+13 this week"), repeat within 30 days, stars issued this month, average visits over 90 days                                                                                    | ST-09      |
| 65  | "Shoppers by stars": a bar per range (0–4, 5–9, 10–19, 20+) with its count; choosing one filters the list, and choosing it again (or "Show all shoppers") clears it. This replaces the Stars drop-down                      | ST-09, Q12 |
| 66  | The list follows the branch in the top bar, sending `branchId` (head office's "All branches" sends none)                                                                                                                    | ST-09      |

Mocks:

- `BrandingVersion` carries `updatedAt`, `updatedByName` and `images` (name and size of each slot's file), set on every draft save and restore; `uploadBrandAsset` returns the cleaned `fileName`. Adunni Mart's images are named as on the canvas.
- `listStoreShoppers` takes `branchId` (AUTH-005 for a branch not yours) and returns `summary` on the first page, for every shopper in view whatever the star range.
- `mocks:validate`: 15,921 checks, 0 failures.

Also: the figure tile used on Reconciliation moved to `features/shell/Stat.tsx`, so Shoppers uses the same one.

### Decisions made (default, tell me if you want otherwise)

- **The first figure says "Registered shoppers", not the canvas's "Consented shoppers"**: the list still names every paying shopper until gaps 62 and 63 are done (left for now by the lead).
- **The star ranges are the API's (0–4, 5–9, 10–19, 20+)**, not the canvas's five (1–4 … 50+), so each bar's count matches the list it filters to.

### Not built

- Name search on Shoppers (the other half of gap 66): the API has none.
- Gaps 50 and 51 (a brand per branch, social links): waiting on a design. Gaps 62 and 63: left for now.

### Watch

- Store route chunks are now 242.5 of 250 KB gz.

## 2026-12-08 (store gaps, part 4a: reconciliation, exports and privacy)

Part 4 is two PRs: 4a covers reconciliation, exports and privacy (gaps 43–47, 61, 67, 69 and 70), and 4b covers branding and shoppers (48, 49 and 64–66).

### Done: gaps 43–47, 61, 67, 69, 70 (PR to `main`)

| Gap    | Now                                                                                                                                                                                                                    | PRD          |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 43     | The payout report's 400 is in the contract. The mock answers it for a date it can't read (it answered 404 before)                                                                                                      | PO-08        |
| 44     | Reconciliation figures: "Last 30 days 99.8%, orders matched first time". Head office also sees "Skipa fees this month" (₦0 at a pilot store: "No Skipa fee during the pilot"); a manager sees open items there instead | PO-07, PY-13 |
| 45     | Each unmatched item says its branch and day ("Ikeja GRA · Mon 7 Dec"; a settlement is "Whole store")                                                                                                                   | 12.3         |
| 46     | The payout names the bank and the day it was paid out ("To the GTBank account ending 2041", "Ties exactly to the GTBank payout of Mon 7 Dec")                                                                          | PO-08        |
| 47     | Export of the match: it already worked, as Export on Reconciliation offers the reconciliation dataset                                                                                                                  | SD-05        |
| 61, 70 | The Exports tab lists the store's exports from `GET /v1/store/exports`: when, who, what (dataset, branch, dates), rows, format, and "Download again" while the link works, or Expired, Being prepared or Failed        | SD-05        |
| 67     | Shopper requests show who asked (their name if they share it with the store, else the masked number; "Former shopper" once deleted), when the request arrived, and "Done 28 Oct"                                       | NF-16        |
| 69     | The Skipa access log has a Shopper column: the shopper's label, or the order for a receipt, or "—" for viewing the dashboard                                                                                           | RB-05        |

Mocks:

- New `getReconSummary` and `listStoreExports`.
- `ReconItem` carries its branch and business date, and `PayoutReport` carries `bankName` and `paidOutOn`.
- Exports carry their filters, completion and expiry, plus who asked on the list. Four of Adunni Mart's exports are seeded as on the canvas.
- Data requests carry `createdAt`, `completedAt` and `shopperLabel`. Access entries carry `subjectLabel`.
- `mocks:validate`: 15,813 checks, 0 failures, 181 of 210 operations mocked.

### Decisions made (default, tell me if you want otherwise)

- **A manager now opens Data and privacy and sees only Exports, with the exports they made**, plus a note saying that requests and the logs are for head office. The API lists a manager's own exports, so there's no reason to hide them. Before this, managers saw only "For head office".
- **Skipa fees are shown only for all branches.** The figure is for the whole store, so a branch in view shows its open items instead.
- **"Last 30 days" replaces "Last 14 days, N of 14 days matched"**, as on the canvas.
- **No "Excel" exports yet**: the API makes CSV only for now. The Format column would say "Excel" for an `xlsx` export.

### Not built

- Gap 68 (approve deletions, review files, resend links): declined (lead, 7 Dec). The page stays read-only.
- The time of the bank credit: Paystack doesn't give it, so the canvas's "10:14" can't be shown.

### Watch

- Store route chunks are now 241.1 of 250 KB gz, and 4b adds branding and shoppers. If that goes over, I'll propose measuring each chunk on its own, as brief §12 says ("each < 250 KB gz"), rather than adding them all up.

## 2026-12-08 (store gaps, part 3b: catalogue and FAQs)

The second of part 3's two PRs (3a was staff and settings).

### Done: gaps 24–32 (PR to `main`)

| Gap | Now                                                                                                                                                                                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 24  | FAQs: Asked and Helped columns for the last 30 days. Helped is in red under 60% ("Can I pay with cash?" at 52%) and "—" when nobody has answered "Did this help?" yet                                           |
| 25  | "Questions the help chat couldn’t match": the last 7 days at the branch in view, most asked first, with the times asked and when last. Head office's "Add an answer" opens the form with the question filled in |
| 26  | A different answer at one branch: one switch per branch in the FAQ panel opens that branch's answer. The table says "Own answer at N branch(es)"                                                                |
| 27  | "Test the help chat": ask as a shopper would and see the answer, what it matched and how sure it was. Nothing is saved                                                                                          |
| 28  | Catalogue: a Price threshold column from the branch's flagging settings, one amount when the branches agree, otherwise each branch's, or "Rule off"                                                             |
| 29  | A Products column with every product in the category; readiness reads "9 of 14 ready" and adds the variable-price and sold-by-weight counts                                                                     |
| 30  | An "All not ready" chip on Products to fix (`readiness=not_ready`)                                                                                                                                              |
| 31  | Switching on at a pilot store asks for the loss baseline only when the branch has none; otherwise the dialog says it's recorded                                                                                 |
| 32  | After a weights import, the file is read every 0.7 s until checked, then shows rows applied and not applied, with the first errors ("Line 5: weight “ten” isn’t whole grams…")                                  |

Mocks:

- FAQs carry the canvas's usage figures, a topic and branch answers. “What time do you close?” has Ikeja GRA’s own hours.
- Unmatched questions are seeded and recorded by the help chat's match, with phone numbers, emails and links removed.
- New mocks: `listUnmatchedQuestions`, `testFaqMatch`, `sendHelpFeedback` and `getPosFile`. A weights file is "received" for 0.5 s, then "processed" with its result.
- Categories carry `variablePrice`, `soldByWeight`, `total` and `hasBaseline`.
- `mocks:validate`: 15,561 checks, 0 failures, 179 of 210 operations mocked.

### Decisions made (default, tell me if you want otherwise)

- **Unmatched questions and the test chat sit below the FAQ table**, side by side. Branch managers see their branch's questions but not "Add an answer" (FAQs are head office's).
- **The test chat asks without a branch**, so it gives the general answer. A note says a branch with its own answer gives that instead.
- **Branch answers are a switch per branch**, not a branch picker: stores have few branches.
- **A FAQ's topic is kept** when it's edited. The form doesn't show it, as the canvas doesn't.
- **The price threshold is one column for every category**, because it's a branch setting, with a note pointing to Settings · Flagging rules.

### Not built

- Weighing a sample to capture a weight (no scale on the web).
- The shopper app's "Did this help?" is still to wire to `sendHelpFeedback` (mocked here). That comes with the shopper pass.

## 2026-12-08 (store gaps, part 3a: staff and settings)

Part 3 is two PRs: 3a staff and settings (gaps 20, 23, 33–37), 3b catalogue and FAQs (24–32).

### Done: gaps 20, 23, 33, 34, 35, 37 (PR to `main`)

| Gap | Now                                                                                                                                                                                                             | PRD          |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 20  | Staff: the Sessions count opens where the person is signed in (device, dashboard or exit mode, when signed in and last seen); sign one device out, with an optional reason, without suspending them             | RB-03        |
| 23  | Removing someone and cancelling an invite take an optional reason for the audit log                                                                                                                             | RB-04        |
| 33  | Switch-off: each branch says when it was last switched off, by whom, why and when it came back ("Last switched off 14 Nov, 18:02 by Bisi Kalu (POS down) · back on 18:40"); status comes from the live snapshot | SD-03        |
| 34  | Flagging: "Last 7 days at Lekki Phase 1: 37 of 729 (5.1%)" under random checks                                                                                                                                  | EX-07        |
| 35  | Limits and payments: each channel's success rate and share of paid baskets over 7 days                                                                                                                          | PY-11        |
| 37  | QR codes: the sign drawn on screen from `getQrSign` (brand colour, the fixed words, a standard QR), first code at first, "Preview" for the others; viewing isn't counted as printing                            | SD-08, BR-01 |

Mocks: `listStaffSessions`, `endStaffSession` (the person's count goes down; they stay active),
optional `{ reason }` on `removeStaff`, `cancelInvite` and session sign-out (at most 500
characters); `getPaymentChannelStats` (the canvas's Lekki figures); `getQrSign` with the API's sign
words; `lastSwitch` keeps the last switch-off that ended (Lekki's 14 Nov one seeded) and
`randomChecks7d` the canvas's figures. `mocks:validate`: 15,021 checks, 0 failures, 175 of 210
operations mocked.

### Decisions made (default, tell me if you want otherwise)

- **Sessions open per person**, from the count in the Sessions column, in a side panel, not the
  canvas's "Active sessions" tab: the contract lists one person's sessions at a time, and a tab
  would need a call per person.
- **Devices are named from the user agent** ("Chrome on Windows", "Safari on iPhone"); one the
  browser doesn't say is "Unknown device".
- **One optional reason in the panel** goes with each sign-out made while it's open.
- **The sign preview sits under the codes, beside "Add a QR location"**: beside the table it pushed
  "Download sign" off at 1440.
- **The sign's QR is `ExitQr`** from packages/ui (standard black on white, the Skipa mark in the
  middle at error correction H), as the PDF keeps Skipa's standard design.

### Not built

- Gap 36 (SMS alerts): declined by the backend (AD-05: dashboard, email and Telegram). The
  notifications note now says so.

## 2026-12-08 (store gaps, part 2: refunds, exit checks, support, receipts, invites)

### Done: gaps 8–11, 13–19, 21, 38 (store list), 39–41 (PR to `main`)

| Gap    | Now                                                                                                                                                                                                                | PRD          |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| 8      | Refunds: the shopper's store label under the receipt, and "What we found" (more than one Paystack charge, the latest exit check)                                                                                   | PY-07        |
| 9      | Refunds and chargebacks name the branch on All branches; chargebacks follow the branch in the top bar (`branchId`)                                                                                                 | AD-07        |
| 10     | To record: "Approved 25 h ago", in red past the 24 hours to pay (PAY-022)                                                                                                                                          | PY-08        |
| 11     | Chargebacks: the "Raised" column                                                                                                                                                                                   | PY-09        |
| 13     | Exit checks: "Review checks" sets the checker against the branch (checks, mismatch rate, median flagged check, weighed when large) and lists their fastest flagged checks; the signal banner gives its own figures | EX-08        |
| 14     | Exit checks: a Checker filter                                                                                                                                                                                      | EX-06        |
| 15     | Exit checks: the fourth figure is median time from payment to exit                                                                                                                                                 | EX-06        |
| 16     | Tickets read the documented `TicketContext` keys                                                                                                                                                                   | HP-08        |
| 17     | Inbox: Shopper column, the shopper's first message as the subject, and the latest message; the ticket's title is the subject and its header names the shopper                                                      | HP-10        |
| 18     | "Late" uses `firstRepliedAt`; a late first reply shows "first reply after 22 min (target 15)"; once escalated, "Escalated to Skipa at 14:31" replaces the button                                                   | HP-12, HP-13 |
| 19     | Escalate sends "What went wrong" and a note for Skipa                                                                                                                                                              | HP-13        |
| 21     | Resend or cancel on an invite already accepted (SYS-400 `no_pending_invite`) says so, instead of a generic error                                                                                                   | RB-01        |
| 38, 39 | Receipts: Shopper column; the exit result in words with its colour (Clear, Matched, Mismatch, Invalid, Not finished, Waiting)                                                                                      | SD-05        |
| 40     | Receipts: one box also finds an amount (₦8,950) or the last 4 digits of the shopper's phone                                                                                                                        | SD-05        |
| 41     | Receipts: the heading counts every receipt the filters match (`totals` on the first page)                                                                                                                          | SD-05        |

Mocks: refunds carry `branchId`, `branchName`, `approvedAt` (set on approval), `shopperLabel` and
`findings`; chargebacks `createdAt` and their branch, with `branchId` on the list; exit checks
`checkerId` and `paidAt`; checker signals the documented metrics; tickets `subject`,
`lastMessagePreview`, `firstRepliedAt`, `escalatedAt`, `escalatedToHeadOfficeAt` and
`shopperLabel` (not on the super admin's list, RB-05), with the HP-08 snapshot in the API's keys and
escalation taking `{ reason, note }`; store receipts `orderId`, `exitResult`, `shopperLabel`,
`totals`, and search by amount and last 4 digits; resend and cancel on an accepted invite answer
SYS-400 `no_pending_invite`, as the API does. `mocks:validate`: 14,589 checks, 0 failures.

### Decisions made (default, tell me if you want otherwise)

- **On All branches the branch goes under the receipt**, beside the shopper, not in its own column:
  a column pushed the refund actions and the chargeback status off the table at 1440.
- **The checker comparison is a section on the page**, above the log, not the canvas's side panel:
  it shows while the log is narrowed to that checker, beside the checks it describes. "Add a note"
  and "Retrain and watch" are left out (no contract for them).
- **The log is fetched once per period and narrowed to a checker in the page** (`checkerId` isn't
  sent), so the branch's figures are there to compare with.
- **A figure stands out in red** when the checker's mismatch rate or median flagged check is under
  half the branch's, or fewer than 90% of their large baskets were weighed.
- **"What went wrong" is a list of six** (from the canvas and the common faults); the text is sent
  as the reason.
- **Past a day, To record counts in hours** ("Approved 25 h ago"): the 24 hours to pay are what
  matter.
- **Receipts: the left bar on mismatch rows is the table's row tone alone**; the extra bar made two.

### Not built

- Gap 12 (paid and declined refunds on this page) and gap 42 (payout account, check-in device):
  no change, as the backend's batch 2 says.
- Gap 20 (staff sessions) comes with part 3.

## 2026-12-08 (store gaps, part 1: Live view)

The backend closed the frontend's contract gaps in #104–#115. I'm taking them up screen by screen,
one PR each: (1) store Live view, (2) store lists, (3) staff, catalogue, help and settings, (4)
reconciliation, exports, branding, shoppers and privacy, (5) analytics, (6) admin overview, stores,
onboarding and the second sign-in step, (7) admin transactions and shoppers, (8) admin money, (9)
admin users, configuration and audit, (10) admin errors and support.

### Done — Live view gaps 1–7 (PR to `main`)

| Gap | Now                                                                                                                                                            | PRD          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 1   | Whether Skipa is off comes from the snapshot's branch rows: the banner (since when, by whom, why) and "Switch Skipa back on" when the page opens; top bar chip | SD-03        |
| 2   | Head office's All branches: a row per branch (Skipa on or off, in store, sales today, mismatches, POS sync)                                                    | SD-04        |
| 3   | "for Adunni Mart" under the wordmark (`StaffMe.organisationName`)                                                                                              | SD-21        |
| 4   | Needs action names the branch on All branches; the bell counts the branch in the top bar's alerts and the store-wide ones                                      | SD-01, AD-05 |
| 5   | Shoppers in store now: the 8 longest in store (store label, time in store, items, cart, shopping or paying), with the total; "finishing up" when Skipa is off  | SD-01        |
| 6   | Live activity beside the table on wide screens: today's newest 10 lines written from the typed items, the last minute highlighted, the branch on All branches  | SD-01        |
| 7   | Sales tile: "12% more than last Tuesday" against the same weekday last week up to now                                                                          | SD-01        |

Mocks: `getLive` gains `branches[]` and `sameDayLastWeek`; alerts carry `branchId` and
`branchName`, and `listStoreAlerts` takes `branchId` (AUTH-005 for another branch); new
`listShoppersNow` and `listLiveActivity` (`since` within 7 days). Tests: store 219 (3 new, 3
updated for the new behaviour), mocks 62. `mocks:validate`: 14,409 checks, 0 failures, 171 of 210
operations mocked.

### Decisions made (default, tell me if you want otherwise)

- **A switch made in this tab counts until the snapshot agrees**, then the snapshot speaks again,
  so the page never flashes the old state after switching.
- **Shoppers shown: the 8 longest in store**, with "Showing the 8 longest in store of 23"; the
  activity feed shows the newest 10. Both are a screenful, as on the canvas.
- **POS sync shows OK, Failing or Not connected** without "2 min ago": the row has no sync time.
- **The feed is hidden under 1200 px**, as on the canvas.

## 2026-12-08 (F6 part 8d)

### Done — F6 part 8d: View as store (PR to `main`)

| Area         | What                                                                                                                                                                     | PRD   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| Start a view | `/view-as/:orgId` (admin.view_as, super admin), from "View as store" on the store page: all branches or one (`listAdminBranches`), a reason of 10+ characters, logged    | SA-03 |
| Open it      | The store dashboard opens in a new tab at `/view-as#token=…`; the fragment never reaches a server and is cleared from the address bar; if the tab is blocked, a link     | SA-03 |
| Banner       | SA-ViewAs: the striped banner (store · branch or all branches · read only; who, started, reason, logged) with "Exit store view", and the "Buttons are switched off" note | SA-03 |
| Read only    | The token goes out as `Authorization: Bearer` for that tab only (sessionStorage); every write gets AUTH-008 from the API; no dashboard analytics; no tour; no sign-out   | SA-03 |
| Ended        | Exit, the hour, or 30 minutes idle: "This store view has ended", never the staff sign-in; "Sign in as store staff" makes the tab an ordinary dashboard tab again         | SA-03 |

Mocks: `startViewAs` (reason 10+, the store and branch must exist, else 409; logged as
`admin.view_as` in the platform log) and `listAdminBranches` (the seeded branches with the ids the
store mocks use). A request gate runs before every mock: a store-surface request with the mock
token signs in as Adunni Mart's head office under the Skipa team member's name (one branch if
chosen) and refuses writes with AUTH-008; without the token the tab's own session comes back. The
mock session now carries `organisationName`. Tests: admin 181 (3 new), store 216 (3 new), mocks 62
(3 new), shopper 188, exit 127. `mocks:validate`: 14,049 checks, 0 failures, 169 of 210 operations
mocked. Budgets: store entry 78.9 KB gz, routes 227.0 KB gz; admin entry 96.9 KB gz, routes 192.0
KB gz. Lint, typecheck, `format:check` and Semgrep clean.

Also fixed: in both dashboards the sidebar stopped where a short page ended (the nav's own `h-full`
beat the app's `h-dvh`); and a head office with one branch (a one-branch store view) no longer
offers "All 1 branches".

### Decisions made (default, tell me if you want otherwise)

- **The store dashboard opens in a new tab**, with the token in the URL fragment, kept for that tab
  only. A staff sign-in in other tabs is untouched.
- **Buttons stay as they are; the API refuses them** (AUTH-008, "Buttons are switched off in store
  view.") rather than every screen hiding its actions. The note at the bottom says so up front.
- **Live updates poll** in a store view: the stream authenticates by cookie only.
- **The admin needs `VITE_STORE_URL`** (the store dashboard's origin; `https://stores.skipa.ng`
  if unset). The deploy workflows are the backend agent's: raised below as gap 103.
- **The banner's "started" is when the tab opened the view**; the token has no start time.

### Not built, for want of config (to raise with the backend agent)

103. **`VITE_STORE_URL` for the admin build (needs store URL).** "View as store" opens the store
     dashboard at `${VITE_STORE_URL}/view-as`. The admin build has no store address yet, so it
     falls back to production (`https://stores.skipa.ng`): on staging, a super admin's store view
     would open the production store dashboard, where the staging token is refused. Ask: in
     `.github/workflows/deploy-staging.yml`, set `VITE_STORE_URL: https://stores-staging.skipa.ng`
     for the admin app (next to `VITE_API_URL`), and `https://stores.skipa.ng` for production when
     that workflow exists. Locally it is `http://localhost:5175` (`apps/admin/.env.example`).
     Default until then: the production fallback, so view as store can't be used on staging.

### Next

- Pick up the contract gaps the backend closed on 7–8 Dec (#104–#115) across the store and admin
  screens.

## 2026-12-08 (F6 part 8c)

### Done — F6 part 8c: Branding and Loyalty (PR to `main`)

| Area           | What                                                                                                                                                                  | PRD          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Branding       | SA-Branding at `/branding`: a card per store in its own published colours (logo, or the name), version and day published, lowest contrast ratio; default look if none | BR-07, BR-09 |
| Recent changes | The newest 20 publishes and resets across stores: when (WAT), store, who, what changed in words, version                                                              | BR-09        |
| History        | One store's publishes and resets in a side panel                                                                                                                      | BR-03, BR-09 |
| Reset          | "Reset…" (admin.stores): a reason (logged, emailed to head office), then the store shows Skipa's colours with its name until head office publishes again              | BR-09        |
| Loyalty        | SA-Loyalty at `/loyalty`: the star rules in force (version, since when), stars a visit, cap a store a day, guest claim window; bonuses and tiers shown off (MVP)      | ST-02, ST-10 |
| New version    | "Save as new rule version…" (admin.config): stars a visit and the daily cap, checked with the domain's own rule (1–10), next version number, starts now               | ST-02, ST-03 |

Mocks: `listAllBranding` and `resetBranding` (the store's live version goes to history; shoppers get
Skipa's colours with the store's name), `getLoyalty` and `saveLoyalty` (versions, the next number
required, 1–10, bonuses and tiers refused, 409 with `expectedVersion`), as the API's branding and
stars services. Store publishes and admin resets and rule changes are in the audit log, and the
seeded publishes are too; `getAuditLog` now names the store (`organisationName`). Bode's
Supermarket has a published look (colours and welcome, no logo) as on the canvas. The audit log
filters gain Branding and Star rules. Tests: admin 178 (5 new), mocks 59, store 213, shopper 188,
exit 127. `mocks:validate`: 13,869 checks, 0 failures, 167 of 210 operations mocked. Budgets: admin
entry 96.8 KB gz, route chunks 188.2 KB gz. Lint, typecheck, `format:check` and Semgrep clean.

### Decisions made (default, tell me if you want otherwise)

- **History from the audit log** (`branding.publish`, `branding.reset`): the API has no per-store
  version list for the Skipa team (gap 101). Draft saves aren't shown; they're in the audit log.
- **A store with its own colours but no logo shows its name** on its colour, not the Skipa
  wordmark the canvas draws; the wordmark is kept for stores with nothing published. A logo that
  fails to load falls back to the name too.
- **The reset reason is free text** (3–300 characters, as the API takes), not the canvas's select.
- **Rule switches are On/Off chips**, not switches: nothing on the page turns a rule on or off.
  Bonuses read "Not in the MVP" (the API refuses them); the guest claim window is the domain's 30
  days.
- **New rules start now**: the panel doesn't offer a later start (`effectiveFrom`), so the rules
  shown are always the ones in force.

### Not built, for want of contract fields (to raise with the backend agent)

101. **Branding history for the Skipa team**: a store's versions (as `getBranding` gives head
     office) for the super admin. Proposal: `GET /v1/admin/organisations/{id}/branding`.
102. **Loyalty figures and tiers**: "This month" (stars issued, removed by refunds, shoppers with
     stars) and the tier thresholds (Bronze 10+, Silver 50+, Gold 150+). Proposal: a `month`
     summary on `getLoyalty`, and `tiers[{name, minStars}]` on `LoyaltyRules`.

### Next

- F6 part 8d: view as store (SA-ViewAs): `startViewAs` in the admin, and the store dashboard
  reading the read-only token with the banner, AUTH-008 on every button.
- Then pick up the contract gaps the backend closed on 7–8 Dec (#104–#115) across the store and
  admin screens.

## 2026-12-05 (F6 part 8b)

### Done — F6 part 8b: Users and roles, and the Audit log (PR to `main`)

| Area            | What                                                                                                                                                                | PRD          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Users and roles | SA-Users at `/users`: every store and Skipa user, newest first: name and email, store (or Skipa), role, signs in with (email or phone code), last sign-in, sessions | 11.1         |
| Filters         | Search by name or email (to the API); role in the URL (`?role=`); 50 a page with "Show more"; Skipa team rows highlighted; a no-match state that clears the filters | 11.1         |
| Audit log       | SA-Audit at `/audit`: every privileged action, newest first: when (WAT), who and role, the action in words, before → after, reason; Skipa team rows highlighted     | RB-04, SA-07 |
| Audit filters   | Period (today, 7 days, 30 days, all), store and kind of action (the API's action prefixes), all in the URL; changing two at once keeps both                         | RB-04        |
| Logged export   | "Export (logged)": the log as CSV for the same period and store, through `createAdminExport`, followed until ready and downloaded; the export is itself in the log  | SA-07        |

Before → after names each value when more than one is shown (or a setting, or a time), formats
times in WAT and leaves out ids. Mocks: `listUsers` (identity adminList rules: Adunni Mart's team is
the store dashboard's own, so invites and removals show; Harbour, Bode's and the Skipa team fixed),
`getAuditLog` (every store's entries and the Skipa team's, filtered by store, action prefix and WAT
dates, 50 a page), `createAdminExport` and `getAdminExport`, and `downloadExport` for the Skipa
team's exports on the admin surface. Configuration changes from part 8a (flags, settings,
templates) now write to the platform log in the mocks, as the API does; a standard category doesn't
(the API doesn't audit it). Tests: admin 173 (users and audit 3), mocks 59 (2), store 213, shopper 188. `mocks:validate`: 13,545 checks, 0 failures, 163 of 182 operations mocked. Budgets: admin entry
96.6 KB gz, route chunks 181.2 KB gz.

**CI:** GitHub Actions still can't run, so every check ran locally (lint, typecheck,
`format:check`, tests, size, `mocks:validate`, Semgrep). No `packages/ui` change.

### Decisions made (default, tell me if you want otherwise)

- **A role filter instead of the canvas's tabs** (All users, Skipa team, Active sessions): the API
  filters one role at a time and sends no counts, so the tabs' numbers can't be shown (gap 100).
- **No "Invite a user"**: the contract has no admin invite. Stores invite their own people; a second
  Skipa team member waits for the endpoint (and D-23's second step).
- **No search box on the audit log** and **no Store or IP column**: the API has no text search, and
  entries carry a branch, not a store or IP (gap 100). The store filter does the store's part.
- **The audit export covers the period and store, not the action**: `createAdminExport` takes dates
  and a store only.
- **Ages say "Yesterday"**, not "Yesterday ago", here and on Errors.

### Not built, for want of contract fields (to raise with the backend agent)

100. **Users and audit**: inviting a Skipa team member, user counts by tab (all, Skipa team, with live
     sessions), ending someone's sessions, free-text search of the audit log, and each entry's
     store name and IP (masked). Proposal: `POST /v1/admin/users` (super_admin or support_agent),
     `GET /v1/admin/users/summary`, `DELETE /v1/admin/users/{id}/sessions` (reason), `q` on
     `getAuditLog`, and `organisationName` and `ip` on `AuditEntry`.

### Next

- F6 part 8c: Branding, Loyalty and view as store.

## 2026-12-05 (F6 part 8a)

### Done — F6 part 8a: Configuration (PR to `main`)

| Area                | What                                                                                                                                                                 | PRD         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Feature flags       | SA-Config at `/config`: each flag, on or off, who gets it (everyone, chosen stores, a share of shoppers) and when it changed; Edit with a reason in a side panel     | SA-04, D-23 |
| Defaults            | `?tab=defaults`: defaults for new stores, timeouts, and budgets and reserves (email reserve, chargeback reserve alert), each edited as a group in naira, %, h or min | 11.1, CS-06 |
| Standard categories | `?tab=categories`: the list stores choose from, with exit checks and whether it's offered; "Add standard category" (key made from the name; a taken key is refused)  | 7.2         |
| Templates           | `?tab=templates`: SMS and email templates, the version sent and any newer draft; Edit saves a new version, sent now or later; only the code's placeholders           | NT-03       |

Changes need `admin.flags` (flags) or `admin.config` (the rest); support agents read, with a note
saying so. The API's rules are checked before sending: a reason of 5 characters, a share of 0–100,
the email reserve 0–100, category keys, and `templateProblem` from `@skipa/domain/notifications`
(placeholders, SMS length, email subject). Defaults and timeouts are saved whole, so keys the page
doesn't show are kept. Mocks: `listFlags`, `updateFlag`, `getPlatformSettings`,
`updatePlatformSettings`, `listStandardCategories`, `createStandardCategory`, `listTemplates` and
`saveTemplate`, with the API's seeds and rules (`platformConfig.ts`). Tests: admin 170 (config 4),
mocks 57 (config 4), store 213, shopper 188. `mocks:validate`: 13,077 checks, 0 failures, 159 of 182
operations mocked. Budgets: admin entry 95.0 KB gz, route chunks 176.4 KB gz.

**CI:** GitHub Actions still can't run, so every check ran locally (lint, typecheck,
`format:check`, tests, size, `mocks:validate`, Semgrep). No `packages/ui` change.

### Decisions made (default, tell me if you want otherwise)

- **Four tabs, not two.** The canvas shows Feature flags and Defaults, with categories and templates
  as summary cards. Both can be changed, so each has its own tab with a table and a side panel.
- **Flags are given to stores and a share of shoppers.** Branches can't be picked (the admin has no
  branch list across stores); branches a flag already has are kept and said so.
- **Templates are SMS and email only**, as the API sends; the canvas's "Languages" line is left out
  (English only in the MVP).
- **The canvas's price threshold, large basket, random checks and weight tolerance** are branch
  settings in the API, not platform defaults, so the Defaults tab doesn't show them (gap 99).

### Not built, for want of contract fields (to raise with the backend agent)

99. **Configuration**: who changed a flag (the canvas shows the date only, which we have), each
    template version's date and author ("last edited 18 Nov"), changing or retiring a standard
    category (only create exists), and platform defaults for the price threshold, large basket,
    random check rate, weight tolerance and stale-price pause. Proposal: `updatedBy` on
    `FeatureFlag` and `Template` (with `updatedAt`), `PATCH /v1/admin/standard-categories/{id}`
    (`name`, `description`, `defaultCheckLevel`, `active`), and those keys in `defaults`.

### Next

- F6 part 8b: Users and roles and the Audit log (with its logged export).
- F6 part 8c: Branding, Loyalty and view as store.

## 2026-12-05 (F6 part 7)

### Done — F6 part 7: Errors and monitoring, the alert centre and Support (PR to `main`)

| Area          | What                                                                                                                                                                     | PRD          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| Errors        | SA-Errors at `/errors`: errors by code and store, newest first, over the last 24 hours, 7 or 30 days; filters for area (code prefix), store and release, all in the URL  | ER-11        |
| Figures       | Errors (of how many codes), critical errors (which codes), services with problems (which), open alerts (how many critical); critical rows tinted                         | ER-11, ER-09 |
| Health        | Service health checked now: API, database, background jobs, Paystack, store POS connections, SMS codes, email, Telegram alerts; failing first, with the API's detail     | ER-09        |
| One code      | `/errors/:code`: total, last seen, releases, where it happened by store, what people saw (the catalogue's plain message, ER-07/08), meaning, and "Open in error tool"    | ER-11        |
| Alert centre  | `/alerts` (brief §6.4): platform alerts by state (needs action, open, acknowledged, resolved, all; `?status=`), how often and since when; Acknowledge; Open its page     | 14.4         |
| Support       | SA-Support at `/support`: every store's tickets, newest first: store, subject, escalated to Skipa or store only, waiting (red past the first-reply time), status, trace  | 11.1, HP-13  |
| Platform FAQs | `/support?tab=faqs`: Skipa's own answers with other ways people ask, store support and shown; "Add platform FAQ" and Edit in a side panel (`admin.config`); hide to stop | HP-02        |

Acknowledging and editing FAQs need `admin.config`; support agents read, with a note saying so.
Acknowledging refreshes the bell and Overview. Mocks: `listErrors` (monitoring/service.ts rules:
`from` as a WAT date or ISO time, 366 days at most; `module` a 3–6 letter prefix; grouped by code
and store), `getServiceHealth` (the API's words: Paystack forced on, Ikeja's POS failing),
`listAllTickets` (every store's tickets, `escalated` by the store's escalation to Skipa, 25 a page),
`listPlatformFaqs`, `createPlatformFaq`, `updatePlatformFaq`. Platform FAQs now live in the mocks'
FAQ state, so the shopper's help chat suggests what the super admin keeps (a hidden one stops).
T-LK-1046 ("charged twice") is the ticket escalated to Skipa, as the seeded SUPP-002 alert says; a
seed ticket with `orderId: null` no longer gets a made-up order. Tests: admin 166 (ops 8), mocks 53
(ops 3), store 213, shopper 188. `mocks:validate`: 12,429 checks, 0 failures, 151 of 182 operations
mocked. Budgets: admin entry 93.5 KB gz, route chunks 169.7 KB gz.

**CI:** GitHub Actions still can't run, so every check ran locally (lint, typecheck,
`format:check`, tests, size, `mocks:validate`, Semgrep). No `packages/ui` change in this part.

### Decisions made (default, tell me if you want otherwise)

- **The figures differ from the canvas's** (error rate, change since a release, 30-day uptime):
  the API has none of them (gap 96). The page shows what it has: errors, critical errors, services
  with problems and open alerts.
- **"Open in error tool" is on each code's page**, as the API gives GlitchTip links per code; the
  canvas's page-wide button has no address to open.
- **Support's figures count the tickets loaded** (the newest 25 a page) and say so; the API sends
  no totals. "Median first reply" and "Solved by chatbot" are left out (gap 98); shopper rating
  takes a place.
- **"Subject" is the ticket's category** (Payment problem, Refund…); tickets have no subject.
- **No ticket thread for the super admin:** the contract has no admin endpoint for messages, so a
  row traces its order instead, and the note says to read the conversation on the store's dashboard.
- **Platform FAQs can't be deleted** (no endpoint): "Show this answer" off hides one.
- **The alert centre is a table** (Severity, Alert, Seen, Status, Action) with StatusChip, as the
  brief says; there is no artboard.

### Question for the lead (5 Dec)

- The super admin second-step question (F6 part 1) reached its date with no answer, so its default
  stands: super admins set up their own authenticator at first sign-in, as the API allows.

### Not built, for want of contract fields (to raise with the backend agent)

96. **Errors figures**: error rate of sessions (alert above 2%), change since a release (ER-12),
    30-day uptime, and errors by browser. Proposal: on `GET /v1/admin/errors`, a `summary` with
    `sessions`, `sessionsWithError`, `uptime30dPct` and per-release counts, and `browser` on
    `ErrorSummary` (or a `browser` filter).
97. **One error event and resolving it**: request ID, session and device, app and browser, screen,
    role, breadcrumbs, the same request in the backend and Paystack logs, and "Mark resolved".
    Proposal: `GET /v1/admin/errors/{code}/latest` (a scrubbed event with breadcrumbs and log
    matches) and `POST /v1/admin/errors/{code}/resolve` with a release.
98. **Support across stores**: a ticket's subject and thread for the super admin, an escalated
    flag on `Ticket`, median first reply, the share the chatbot solved, and each FAQ's topic and use
    (asked in 30 days, helped, handed to a store). Proposal: `GET /v1/admin/support/tickets/{id}`
    with messages, `escalatedAt` and `subject` on `Ticket`, a `summary` on `listAllTickets`
    (`open`, `medianFirstReplyMinutes`, `chatbotSolvedPct`), and `topic` and `stats` on `Faq`.

### Next

- F6 part 8: Configuration, Users and roles, Audit log, Branding, Loyalty and view as store.

## 2026-12-04 (F6 part 6)

### Done — F6 part 6: Platform analytics, Loss and exit checks (PR to `main`, on top of #88)

| Area          | What                                                                                                                                                                           | PRD         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| Analytics     | SA-Analytics at `/analytics/:report`: Growth, Engagement, Conversion, Revenue, Product health, Store comparison, Skipa home; last 7, 30 or 90 days (`?span=`), tab in URL      | 13.4, AN-08 |
| Tiles         | Each with the API's definition (AN-08) and change on the same number of days before; rates divide one API total by another; red at thresholds (payments < 90%, POS give-ups)   | AN-10       |
| Charts        | Two per tab, each readable as a table; Store comparison ranks stores by sales with their share, and draws each store by day                                                    | 13.4        |
| Loss          | SA-Loss at `/loss`: mismatches at every exit by day, the pilot stores' weekly loss counts by week, the average a counted week                                                  | 11.1, D-21  |
| `packages/ui` | **Chart**: shown bar labels are no longer cut at 30 and 90 days (about 8 labels, free to spill over blank neighbours); whole counts under 3 get an axis of 3 (no "2, 1, 1, 0") | —           |

`/analytics` opens Growth; `/analytics/loss` (the API's report name) opens `/loss`. Mocks:
`getPlatformReport` for all eight reports, built from the store analytics mock's days, so Adunni
Mart's figures are the ones its own dashboard shows; Harbour pays 2%, pilots nothing; loss counts
only for finished weeks. Tests: admin 158 (insights 8), mocks 50 (platform 3), ui 682, store 213.
`mocks:validate`: 11,925 checks, 0 failures, 145 of 182 operations mocked. Budgets: admin entry
91.8 KB gz, route chunks 155.3 KB gz.

**CI:** GitHub Actions can't run (billing), so every check ran locally. Gallery screenshot
baselines can't be remade locally (x64 emulation on Apple silicon drifts about 1% from CI and
axe can't read contrast), so the `dashboard` ones removed in #88 stay missing, and the Chart change
here may move the store analytics section's pixels when CI next runs.

### Decisions made (default, tell me if you want otherwise)

- **Engagement in place of Retention:** the contract has no cohorts; the tab shows check-ins,
  visitors and check-ins per visitor (gap 91).
- **Skipa home is its own tab** (the API has the report; the canvas doesn't show it).
- **Platform reports are by day** (the API buckets them so), so 90 days is the longest period;
  loss counts and the POS and exit problems chart are added up into weeks on the page.
- **Loss and exit checks shows platform totals only** (gap 95); the note sends people to each
  store's own dashboard for categories against baseline.

### Not built, for want of contract fields (to raise with the backend agent)

91. **No retention or active shoppers**: the canvas's cohort table, week-2 retention, monthly
    active, registered and cross-store shoppers. Proposal: a `retention` report (cohort weeks ×
    weeks since) and `active_shoppers`, `registered_shoppers` totals on `growth`.
92. **Conversion by network and browser**: proposal: `byNetwork` and `byBrowser` in
    `conversion`'s totals (sessions and paid per value).
93. **Revenue detail**: sales by channel, refund and chargeback cost Skipa bore, pilot sales.
    Proposal: `byChannel`, `skipa_cost_kobo` and `pilot_sales_kobo` in `revenue`'s totals.
94. **Product health timings and per-store comparison**: page load, scan to cart and payment
    confirmation p75, errors per 100 sessions, POS sync success; adoption, conversion and rating
    per store. Proposal: p75 totals on `product_health` and a `stores` array on
    `store_comparison` (per store: adoption, conversion, rating, mismatch rate).
95. **Loss by store and category, checker patterns, exit checks by store**: proposal: on `loss`,
    `categories` (store, category, baseline, this week, allowed, status, as the store loss
    report), `checkerAlerts` (checker, store, pattern) and `byStore` (checks, flagged, random
    rate, mismatch rate, median time to exit).

### Next

- F6 part 7: Errors and monitoring, Alerts, Support; then Configuration, Users, Audit, Branding,
  Loyalty and view-as.

## 2026-12-04 (F6 part 5)

### Done — F6 part 5: Refunds and disputes, Reconciliation, Billing (PR to `main`)

| Area           | What                                                                                                                                                                                    | PRD          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Chargebacks    | SA-Refunds: every store's chargebacks, newest first: order (opens its trace), amount, reason and evidence sent, deadline (red within a day), who pays, status; tabs by state in the URL | PY-09, 11.1  |
| Figures        | Open (due within a day), with the bank (amount), won of decided in the last 90 days (amount kept), what Skipa bore (system faults)                                                      | PY-09, 8.4   |
| Evidence       | "Send evidence again" for an open chargeback whose evidence never went, `admin.billing` only; one Idempotency-Key per chargeback; SYS-409 (already sent) just refreshes                 | PY-09        |
| Reconciliation | SA-Recon: the last 7 days as stores × days (✓, unmatched count, Fixed, payout due, no sales), matched % per store, week figures; a cell picks the day and shows every store's figures   | 11.1, PO-07  |
| Monthly fee    | SA-Billing: month (the 12 before this one; `?month=` as the RECON-005 alert links), plan and pilot end, rate, settled sales, fee, what the Paystack split took, status; four figures    | SA-08, D-24  |
| Reserve        | New panel (brief §6.4): balance against the low-water mark (banner below it), entries with the balance after each; "Add an entry" (top-up, recovered, adjustment ±) with a note         | AD-09, CS-04 |
| Owed by stores | New panel: what each store owes for lost chargebacks it bears, largest first, linking to the store                                                                                      | 8.4, AD-09   |

Billing's three tabs are addresses (`/billing`, `/billing/chargeback-reserve` as the API's
low-reserve alert links, `/billing/receivables`). Adding a reserve entry needs `admin.billing`.
`packages/ui` **NavTabs** fix: the current tab was never marked (its active classes lost to the
inactive ones on stylesheet order); they are now `aria-[current=page]:` variants. The gallery's
`dashboard` baselines showed the bug, so they are removed for CI to remake.

Mocks: `listDisputes` (Adunni Mart's from the store dashboard's state, plus Harbour's open one
whose upload failed, due in 6 h, and Bode's), `resubmitEvidence` (409 unless open and unsent; the
job runs at once), `getReserve`, `addReserveEntry` (the domain's `reserveEntryProblem`, note of
5+), `listReceivables`, `listPlatformRecon` (Adunni Mart's days from the store recon mocks, so a
fix there shows here) and `listBilling` (Harbour at 2%, a ₦1,280 split shortfall two months back).
Tests: admin 150 (money 8), mocks 47, ui 681. `mocks:validate`: 11,709 checks, 0 failures, 144 of
182 operations mocked. Budgets: admin entry 90.6 KB gz, route chunks 147.8 KB gz.

### Decisions made (default, tell me if you want otherwise)

- **AD-08 over the canvas:** SA-Billing's "Refunds reverse the fee on that order" and its refunds
  and fee-base columns are left out; the page says refunds don't give the fee back.
- **Chargebacks only on Refunds and disputes:** the API gives the super admin no refund list (gap
  86); the page says refunds are approved and paid by each store on its own dashboard.
- **"Won, last 90 days" counts by due date**, as `Dispute` has no decision date.
- **The reserve's "Chargebacks covered" and "Topped up and recovered" add up the entries shown**
  (the newest 50 the API returns), and say so.
- **Not built here:** "Export (logged)" on these pages (with exports, later), "Run again now"
  (gap 89).

### Not built, for want of contract fields (to raise with the backend agent)

85. **No store or raised date on `Dispute`**: the canvas shows the store under each receipt and a
    "Raised" column. Proposal: `organisationId`, `storeName` and `createdAt` on `Dispute`.
86. **No refunds across stores for the super admin**: the canvas lists refunds with chargebacks
    (and a "Skipa pays" tab). Proposal: `GET /v1/admin/refunds` (status, cursor) with store and
    liability.
87. **Evidence upload state**: `resubmitEvidence` answers with the dispute unchanged and there is no
    attempt count or last error ("Upload failed × 3"). Proposal: `evidenceAttempts` and
    `evidenceLastError` on `Dispute`.
88. **No unmatched items across stores** (the canvas's "Unmatched to investigate"). Proposal:
    `GET /v1/admin/reconciliation/items?status=open` with store, cause and amount.
89. **No "Run again now"** for the platform's match. Proposal: `POST /v1/admin/reconciliation/run`
    with a date.
90. **Receivables can't be settled or opened**: no endpoint records a store's payment of what it
    owes (`receivable_payment`), and the chargebacks behind a balance aren't listed. Proposal:
    `POST /v1/admin/receivables/{organisationId}/payments` and the items on `Receivable`.

### Next

- F6 part 6: Loss and exit checks, Analytics (SA-Loss, SA-Analytics), then Errors, Support and
  Alerts.

## 2026-12-04 (F6 part 4)

### Done — F6 part 4: Transactions, the order trace and Shoppers (PR to `main`)

| Area         | What                                                                                                                                                                       | PRD          |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Transactions | SA-Transactions list: every store's orders, newest first: receipt, store and branch, time, amount, channel, state; flagged at exit is tinted; "Show more" pages by cursor  | 11.1         |
| Filters      | Search (the start of a receipt, order or Paystack reference), period (today by default), store, state, all from the API; "No orders match" with Clear filters; empty       | 11.1         |
| Order trace  | One screen from order to payout: the API's timeline, the exit check (who, result), the POS posting and the payout in time order; Paystack, POS, basket, refund, chargeback | 11.3, SA-06  |
| Shoppers     | SA-Shoppers search by a full phone number or a receipt number; masked rows (initial, masked number, lock); "Open…" asks for a reason first; not found; a bad number        | 11.1, RB-05  |
| Reason gate  | SA-Shoppers "gate": a reason from a list plus a reference, 10 characters at least; a 30-minute grant for that shopper, held in the tab, dropped at expiry and on sign-out  | RB-05        |
| Shopper      | Name, number and email under a banner saying the reason and until when; receipts, stars, stores, joined; masked with "Open details…" without a grant; not found            | 11.1, RB-05  |
| Suspend      | "Suspend account…" for `admin.users` only: a reason of 10+; the account shows Suspended and the shopper is signed out everywhere                                           | 11.1, AD 6.3 |

Mocks: `listTransactions` and `getOrderTrace` reuse the store receipt mocks (`salesPage`, `trace`),
across every organisation. `searchShoppers`, `getShopper`, `requestPersonalDataAccess` and
`suspendShopper` follow identity/admin.ts: shoppers are masked unless the request carries
`X-Skipa-Access-Grant` for that shopper and that admin; phones are normalised as Nigerian numbers
(400 on `phone` otherwise); suspending twice is 409. State resets with `resetPeople`. Tests: admin
142 (transactions, trace and shoppers 12), mocks 47, store 213. `mocks:validate`: 11,061 checks,
0 failures, 137 of 182 operations mocked. Budgets: admin entry 89.2 KB gz, route chunks 129.3 KB gz.

### Decisions made (default, tell me if you want otherwise)

- **A transaction row doesn't open its trace** (gap 81): the list gives the receipt's id, the
  trace wants the order's. The trace page works from any link that has the order id.
- **The gate's reason is "kind: reference"** (for example "Support ticket: T-1042"): the canvas's
  select and reference field joined, since the contract takes one `reason`.
- **Grants live in the tab's memory only**, never in storage: a reload asks again.
- **Shopper search is one field**: digits are a phone number, anything else a receipt number.
- **The "Walked out" step is replaced by the exit check** in the trace, which says who and how.
- **No "Unsuspend"**: the contract has no endpoint for it.
- **Not built here**: "View as store", "Export (logged)" on both screens, "Open as store".

### Not built, for want of contract fields (to raise with the backend agent)

81. **Trace from the list**: `ReceiptListItem` has no `orderId`, and there is no admin trace by
    receipt id. Proposal: `orderId` on `ReceiptListItem` (or `GET /v1/admin/receipts/{id}/trace`).
82. **Transaction list detail**: no Paystack state ("Verifying · 2 min", "Charged twice"), no POS
    posting state ("Failed × 5", "In end-of-day file"), no channel filter on `listTransactions`.
    Proposal: `paymentState`, `posPostingStatus`, `posAttempts` on the item; a `channel` query.
83. **Trace detail**: no check-in or cart steps, device, request ID, payout batch or dispute
    reference and decision date. Proposal: `checkIn {at, branchName, device}`, `cart {items,
minutes}`, `requestId`, `payout.batchKobo`, `disputes[].reference`.
84. **Shopper detail**: no last visit, orders across stores, total spent, stars by store, open
    refunds, consent per store, devices, privacy notice version, or the stores' names (the gate
    can't name the head offices told). Proposal: `lastVisitAt`, `stores [{name, stars,
consent}]`, `totalSpentKobo`, and `GET /v1/admin/shoppers/{id}/orders` (grant-gated).

## 2026-12-04 (F6 part 3)

### Done — F6 part 3: Stores, store detail and Onboarding (PR to `main`)

| Area        | What                                                                                                                                                                                     | PRD          |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Stores      | SA-Stores list: store (and legal name), plan and fee ("No fee until 28 Feb 2027", "2% of sales"), branches, POS and mode, sync, 30-day sales, adoption, status; failing sync tinted      | 11.1         |
| Filters     | Search and status from the API; plan and POS here (the API has no filter for them); "No stores match" with Clear filters; empty                                                          | 11.1         |
| Add a store | SA-Stores "create" panel: name, legal name, plan (pilot needs its end date), fee, head office admin's email and name; errors by the field; an email with an account says so (409)        | 11.1         |
| Store       | Breadcrumb, status, plan; sales, adoption, branches, POS sync; plan and agreement (Paystack subaccount), POS connection; a missing store says so                                         | 11.1, PO-09  |
| Changes     | Edit (name, status, fee, with a reason; ending warns), change plan (reason), set up Paystack (bank, 10-digit account; a refusal is said under it), add a branch (a used code is refused) | RB-04, SA-09 |
| Onboarding  | SA-Onboarding: the stores onboarding with their progress ("4 of 8 done", "Ready to approve"); the checklist with who does each step, the next step highlighted                           | 11.1         |
| Steps       | Mark a step done or not needed, with a note; approve go-live once every other step is done (dialog; the API answers 409 earlier)                                                         | 11.1         |
| Access      | Add, edit, branches and steps need `admin.stores`; plan and Paystack `admin.billing`; support reads only                                                                                 | AD §6.3      |

Mocks: stores are now state (`resetOrganisations`), following tenancy/admin.ts: `getOrganisation`,
`createOrganisation` (409 when the email has an account), `updateOrganisation` (reason of 5+, an
ended store stays ended), `changePlan`, `createSubaccount` (once; account `0000000000` is refused
as Paystack would), `createBranch` (code once per store), `getOnboarding` and
`updateOnboardingStep` (the domain's `checklist` and `readyToGoLive`). `TextField` gains a `date`
kind. Tests: admin 130 (stores 17), mocks 45, store 213, exit 127, shopper 188, ui 679.
`mocks:validate`: 10,521 checks, 0 failures, 131 of 182 operations mocked. Budgets: admin entry
84.9 KB gz, route chunks 119.9 KB gz.

### Decisions made (default, tell me if you want otherwise)

- **Approving go-live doesn't change the store's status**: the API only ticks the step. The dialog
  and the confirmation say to set Pilot or Live on the store's page.
- **The add-a-store panel has no "POS integration"**: `OrganisationCreate` has no POS field; the
  POS is set up separately (`configurePos`, a later part).
- **Banks for Paystack are a fixed list** of 15 banks by CBN code (gap 80).
- **A retry after the API refused the details gets a new Idempotency-Key** (SYS-400, SYS-409):
  corrected details are a new request. Timeouts and server faults keep the key.
- **Not built here**: "View as store" and "Switch off a branch" (the branch list, gap 77).

### Not built, for want of contract fields (to raise with the backend agent)

78. **Store list detail**: no city, no branches live or onboarding, no sync failures in the last
    24 hours. Proposal: `city`, `branchesLive`, `branchesOnboarding`, `syncFailures24h` on
    `Organisation`.
79. **Onboarding context**: no store contacts (head office, IT contact, Skipa lead), no target
    go-live, no staging test result for the approval dialog, and no step detail ("3,920 products ·
    41 departments mapped"). Proposal: `contacts`, `targetGoLiveOn` and `stagingTest` on
    `OnboardingChecklist`, and a `detail` per step.
80. **No bank list** for the Paystack subaccount. Proposal: `GET /v1/admin/banks` (Paystack's
    list, cached).

- Store detail also lacks loss against baseline, shopper rating, the agreement date, payout bank
  and when the store joined (`Organisation` has none of them).

### Next

- F6 part 4: the remaining sections (shoppers, transactions, view as store with its banner), once
  the order is agreed.

## 2026-12-04 (F6 part 2)

### Done — F6 part 2: Overview and the emergency switch-off (PR to `main`)

| Area         | What                                                                                                                                                                                                  | PRD          |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Needs action | Open critical and high platform alerts in the API's order; count on the heading; tone by severity, critical ages in red; the button follows the link (Respond now, Open store, View errors, …); empty | SA-06        |
| Figures      | Live stores (branches, onboarding), shoppers in store now, sales today (receipts), payments confirming, exit checks today (mismatches, exit phones offline), POS sync (healthy of connected, failing) | SA-02, AN-08 |
| Stores       | Stores right now: store, plan (Pilot / Paid · 2%), branches, 30-day sales, POS sync, status chip; a failing sync is tinted; a row opens the store                                                     | SA-02        |
| Live         | `platform` stream (refetch on any event), polling every 15 s while it is down, totals every 30 s; WAT day and time in the subtitle                                                                    | SA-02        |
| Switch-off   | SA-Overview "emergency": the whole platform, a reason from the list (or Other, 10+ characters), "SWITCH OFF SKIPA" typed out in full; Idempotency-Key per dialog; super admins only                   | SA-05        |
| Switched off | Banner "Skipa is off for every store since 14:58 · reason" with "Switch Skipa back on" (reason required); SYS-409 (already off elsewhere) shows the banner too                                        | SA-05        |
| States       | Loading skeletons, empty (`empty-states`), server error with reference and Try again                                                                                                                  | ER-07, ER-08 |

Mocks: `getOverview` (needs action as `repo.needsAction`; totals across every seeded branch; for the
platform, offline exit phones only, as the API sends), `listOrganisations` (the canvas's four
stores: Adunni Mart, Harbour Grocers, Bode's Supermarket, Eko Fresh Market; `q` and `status`) and
`platformSwitch` (the API's rules: whole phrase, reason, SYS-409). A platform switch-off turns away
check-ins at every store, in the shopper app too. `@skipa/domain` added to `apps/admin` (money,
time, RBAC). Tests: admin 113 (overview 10), mocks 44, store 213, exit 127, shopper 188, ui 679.
`mocks:validate`: 9,693 checks, 0 failures, 123 of 182 operations mocked. Budgets: admin entry
84.1 KB gz, route chunks 99.5 KB gz.

### Decisions made (default, tell me if you want otherwise)

- **Exit checks take the "Error rate" tile's place**: the overview sends no error rate (gap 74);
  exit checks with mismatches and offline exit phones are in it.
- **Stores show branches and 30-day sales** instead of "branches live", "in store", "sales today"
  and "error rate" per store (gap 75).
- **The confirmation is "SWITCH OFF SKIPA"**, as the contract requires; the canvas says "SWITCH OFF".
- **The reason is "kept in the audit log"**, not "sent to every store's head office" as the canvas
  says: the API logs it and doesn't notify stores. Confirmed 4 Dec: head offices don't have to be
  told.
- **The reason needs 10 characters** (the contract's `minLength`); the API itself accepts 5.

### Not built, for want of contract fields (to raise with the backend agent)

74. **No error rate in `LiveSnapshot`** for the platform ("1.2% of sessions · alert above 2%").
    Proposal: `errorRatePct` and `errorRateAlertPct` on the admin overview.
75. **No per-store live figures**: `Organisation` has `branches` (a count) and `sales30dKobo`, not
    branches live, shoppers in store, sales today or error rate. Proposal: an `organisations[]` row
    list on the admin overview with those figures.
76. **No read of the platform switch**: the page knows Skipa is off only when this tab switched it
    off (or got SYS-409). The API doesn't publish the switch on the `platform` channel either, so
    other super admins' pages don't update. Proposal: `platform: { on, since, reason, by }` on the
    admin overview, and a `platform.switched` event.
77. **No list of a store's branches for the super admin**: the canvas's "One branch" choice can't
    be offered, and `adminSwitchBranch` can't be reached from the UI. Proposal:
    `GET /v1/admin/organisations/{id}/branches` (the path exists for POST only). Stores (next)
    needs it too.

### Next

- F6 part 3: Stores (SA-Stores list and store detail) and onboarding (SA-Onboarding), once gap 77
  is answered for branches; until then the store page shows what `getOrganisation` gives.

## 2026-12-03 (F6 part 1)

### Done — F6 part 1: super admin sign-in, second step and frame (PR to `main`)

| Area        | What                                                                                                                                                                                                 | PRD          |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Sign-in     | SA-Signin: ink panel ("For the Skipa team only."), email → 6-digit emailed code, wrong code under the code, expired code ("Email me a new code"), resend after the API's time, use a different email | SA-01, RB-02 |
| Signed out  | A session the server ended (30 minutes idle) returns to sign-in with "You were signed out · 30 minutes without activity"; signing out yourself doesn't say so                                        | SA-01, RB-06 |
| Second step | Only when the API answers `secondStepRequired` (D-23): "Enter your authenticator code", step 2 of 2; wrong code under the code; five wrong lock (AUTH-004); "Sign out and use a different email"     | SA-01, D-23  |
| Set-up      | Someone not yet enrolled gets the QR code (`ExitQr` from `packages/ui`) and the key in groups of four, then the code; "Finish set-up and sign in"                                                    | SA-01, D-23  |
| Reload      | A reload part-way through the second step comes back to it (any AUTH-009 sends the app to step 2), not to a dashboard whose every call fails                                                         | D-23         |
| Frame       | DashNav sidebar-admin in the canvas order, words and icons (compact under 1200 px), plus Alerts (brief §6.4); top bar "All stores", alerts bell (open platform alerts) → Alerts, name menu: Sign out | SA-02, 14.4  |
| Analytics   | `dashboard_viewed` on every screen with screen and role                                                                                                                                              | AN-01        |

Mocks: `enrolSecondStep`, `verifySecondStep` (following `identity/service.ts`: AUTH-009 when
already enrolled and not yet passed, AUTH-009 for a wrong code, AUTH-004 after five),
`listPlatformAlerts` (status `active`/`open`/`acknowledged`/`resolved`/`all`, SYS-400 otherwise)
and `ackPlatformAlert`, seeded with SA-Overview's needs-action items. While the second step is
pending, admin calls answer AUTH-009 and the session read still works, as in the API. New
scenarios: `admin-second-step` (Tolu is set up) and `admin-second-step-setup` (not yet).
`verifyOtp` now sends `secondStepRequired` only for super admins, as the API does. Tests: admin 103
(shell 18), store 213, exit 127, shopper 188, ui 679, mocks 43. `mocks:validate`: 9,441 checks, 0
failures, 120 of 182 operations mocked. Budgets: admin entry 133.2 KB gz, route chunks 36.5 KB gz.

### Question for the lead (default applies if unanswered by 5 Dec 2026)

- **Who sets up a super admin's authenticator?** SA-Signin has a "blocked" state: "Two-step
  sign-in isn't set up for … Ask another super admin to send you a set-up link." The API instead
  lets a super admin enrol themselves at their first sign-in after the flag is on, right after the
  emailed code (`POST /v1/auth/second-step/enrol`). That means whoever controls a super admin's
  mailbox at that moment can enrol their own authenticator. There is no "send a set-up link"
  endpoint. **Default:** the page does what the API allows (self set-up with the QR code); the
  blocked state is not built. If you want the canvas's version, the backend agent needs an
  admin-issued set-up link first.

### Decisions made (default, tell me if you want otherwise)

- **Onboarding** in the sidebar goes to `/onboarding` (a placeholder for now); the brief's
  onboarding route is per store (`/stores/:id/onboarding`), so it will list stores still
  onboarding when Stores is built.
- **Alerts** sits after Errors and monitoring, with the `live` icon (the canvas sidebar has no
  alert centre; the brief adds it).
- **Counts in the sidebar:** only Overview's, from open platform alerts. The canvas's counts on
  Onboarding, Refunds, Reconciliation and Errors need figures no endpoint gives yet.

### Not built, for want of contract fields (to raise with the backend agent)

71. **No second-step state in the session**: `StaffMe` doesn't say whether the second step is
    pending, so the page learns it from an AUTH-009 on a later call (the frame shows briefly after a
    reload part-way). It also learns whether set-up is done by asking to enrol (AUTH-009 means
    "already enrolled"). Proposal: `StaffMe.secondStep: 'not_required' | 'pending' | 'passed'` and
    `secondStepEnrolled: boolean`.
72. **AUTH-009 means four things**: wrong authenticator code, step still required, not enrolled,
    flag off. Proposal: `details.reason` (`wrong_code`, `required`, `not_enrolled`, `off`).
73. **No tries left on a wrong code**: the canvas says "4 tries left"; neither AUTH-002 nor
    AUTH-009 carries a count. Proposal: `details.attemptsLeft`.

### Next

- F6 part 2: Overview (SA-Overview: needs action, platform figures, stores right now) and the
  emergency switch-off with typed confirmation (SA-05).

## 2026-12-03 (F5 part 17)

### Done — F5 part 17: summary email review (PR to `main`)

Reviewed the rendered daily summary (SD-06) and weekly loss report (SD-07) against SD-Email, as the
brief asks: `docs/reviews/2026-12-03-summary-emails.md`, for the backend agent.

- **Matches:** timing, figures per branch and per category, the links (the loss link lands on the
  right week), no email on a quiet day.
- **Findings (13 open; the 14th, who gets the loss email, is settled):**
  - Both are plain text, while the design is an HTML email.
  - Neither has the footer that tells people how to switch the email off (NT-04).
  - The sender is generic rather than "Skipa for {store}".
  - Subjects carry no store name or figure, and the loss one has an ISO date.
  - Neither has the totals and tiles that lead the design.
  - The daily one has no top products or peak hours.
  - The weekly one has no overall loss against baseline or margin, which pilot stores are judged
    on (D-21).

### Decided

- **The pilot loss report email is for head office only** (3 Dec), as the code sends it. The
  design's "To:" line listing managers is a sample, not a requirement.

**Name menu (SD-22):** already signed off by the lead on 1 Dec (part 2), so nothing is left to
do. F5's dashboard screens are now all built; the open items are the contract gaps and these email
findings, both with the backend agent.

## 2026-12-03 (F5 part 16)

### Done — F5 part 16: Data and privacy (PR to `main`)

| Area             | What                                                                                                                                                                                                                                                                 | PRD          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Shopper requests | Each request: received, what the shopper asked (a copy of their data or deletion), due date with days left (red at 5 days or less, or late), status; open requests counted on the tab                                                                                | NF-16        |
| Skipa access log | Every time Skipa staff opened the store's data or viewed its dashboard: when, who, what kind, the reason they gave                                                                                                                                                   | RB-05        |
| Audit log        | Read-only, newest first: who (and role), action and branch, before and after (money in naira, on and off), reason; filter by kind (refunds, switch-offs, categories, settings, catalogue, staff, branding, exports) kept in the address; 50 at a time; export as CSV | RB-04, RB-07 |
| Exports          | The audit log's export entries: when, who, what (dataset, branch, dates), and "Download again" through the API                                                                                                                                                       | SD-05        |
| Access           | Head office only (the API's `audit.read` and `data_requests.read`); a manager is told so and the API isn't asked                                                                                                                                                     | RB-07        |

A new export now refreshes the audit log and Exports tab. Mocks: `getStoreAuditLog`,
`getAdminAccessLog` and `listStoreDataRequests` following `audit/service.ts` and
`privacy/service.ts` (seeded entries, action prefix, WAT dates, cursor; `empty-states`). A mock
export writes its `export.create` entry, and the `audit_log` export now has rows. Tests: store 213
(privacy 5), mocks 43; `mocks:validate` 8,713 checks, 0 failures, 116 of 182 operations mocked.
Budgets: route chunks 224.0 KB gz (of 250). This is getting close; the next pages may need a
shared-chunk look.

### Decisions made (default, tell me if you want otherwise)

- **No approve or review buttons on requests**: the canvas has "Approve deletion" and "Review
  file", but the API carries requests out by itself (hourly job) and has no store action. The
  intro says Skipa carries them out within 30 days.
- **"Received" is the due date less 30 days**: the API sets the due date 30 days after a request
  arrives (NF-16) and sends no received time.
- **The Exports tab is the audit log's `export.` entries**: there is no list-exports endpoint.
  "Download again" fails with the API's message once the 24-hour link has expired.

### Not built, for want of contract fields (to raise with the backend agent)

67. **Who asked**: `DataRequest` carries no shopper name or masked phone, and no `createdAt` or
    `completedAt` (the canvas shows "Done 23 Oct").
68. **Store actions on requests**: the canvas's approve deletion, review file and resend link.
69. **What Skipa saw**: `AdminAccessEntry` has the kind of data only. The canvas shows the shopper
    and what was opened ("Name, phone, 14 receipts").
70. **Export rows and format**: the `export.create` entry's `after` has the dataset and filters,
    but not the row count, format or whether the file has expired.

## 2026-12-03 (CI minutes)

### Done — CI spends fewer Actions minutes (PR to `main`)

GitHub warned at 90% of the plan's Actions minutes. Each merged PR cost about 44 billed minutes:
the full CI on the PR, the full CI again on main, and a staging deploy that always failed.

- **A PR runs only the jobs its changes can affect** (new `changes` job). Frontend-only PRs skip
  `integration` and `infra`; API-only PRs skip `ui` and `apps`; `contract` runs when the API,
  contract, mocks or API client change; `infra` when `infra/`, `scripts/` or workflows change.
  `checks` and `security` always run. Anything outside the listed folders runs everything.
- **Main runs `checks` alone** after a merge: it catches two green PRs that break each other and
  keeps the pnpm store cache fresh for PRs. (Branch protection, which could require up-to-date
  branches instead, needs GitHub Pro on a private repo.)
- **Title edits and labels no longer re-run everything**: `pr-title.yml` runs on a title change
  only; `contract-label.yml` re-checks the label without installing anything.
- **Every installing job restores the pnpm store** (`.github/actions/setup-pnpm`); only `checks`
  did before.
- **`deploy-staging` is manual** until its API image scan passes and `STAGING_HOST` is set: it
  deployed nothing and failed on every merge. (For the backend agent: Trivy reports high or
  critical findings in the API image.)

Expected: about 15–23 minutes per frontend PR instead of 44.

## 2026-12-03 (F5 part 15)

### Done — F5 part 15: Shoppers and stars (PR to `main`)

| Area   | What                                                                                                                                          | PRD      |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| List   | Registered shoppers who have paid at the store, most visits first: name (first name, last initial), reference, visits, stars here, last visit | ST-09    |
| Filter | The canvas's star ranges (1–4, 5–9, 10–19, 20–49, 50+), kept in the address                                                                   | Q12      |
| Paging | 50 at a time, "Show more"                                                                                                                     | ST-09    |
| Scope  | A manager sees the shoppers of their branches; head office every branch, and alone may export the list (through the API, logged)              | RB-07    |
| Rules  | How stars are earned and lost, and that phone numbers and emails stay with Skipa                                                              | ST-01–03 |

Mocks: `listStoreShoppers` following `transactions/service.ts` (64 shoppers at Lekki and Ikeja,
`starRange`, cursor). Tests: store 208 (shoppers 4), mocks 43; `mocks:validate` 8,373 checks, 0
failures, 113 of 182 operations mocked. Budgets: route chunks 220.1 KB gz (of 250).

### Decisions made (default, tell me if you want otherwise)

- **The list follows the person, not the top bar's branch**: the API has no `branchId` for this
  list, so head office always sees every branch, and the subtitle says so.
- **No phone or consent columns** (see gaps); the footnote says contact details stay with Skipa.

### Not built, for want of contract fields (to raise with the backend agent)

62. **Consent**: the canvas lists only shoppers who agreed to share their details with the store
    (ST-09, NF-15), with the notice version and date. The API lists every registered shopper who
    paid and sends no consent field. Proposal: list consented shoppers only, with
    `consentVersion`, `consentedAt`, and a count of the others.
63. **Phone**: `phoneMasked` is in `ShopperForStore` but the API never fills it.
64. **Figures**: consented shoppers (and this week's change), repeat within 30 days, stars issued
    this month, average visits over 90 days.
65. **Shoppers by stars**: the canvas's bar chart needs a count per star range.
66. **Branch and search**: no `branchId` or name search on `GET /v1/store/shoppers`.

## 2026-12-03 (F5 part 14)

### Done — F5 part 14: Exports (PR to `main`)

| Area     | What                                                                                                                                                    | PRD          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Export   | An Export button on Receipts, Exit check log, Refunds and disputes (refunds or chargebacks), Support inbox and Reconciliation, for the branch in view   | SD-05        |
| Dialog   | What (where a page has two datasets), dates (today, last 7 or 30 days, all; the page's own period first), CSV; one Idempotency-Key per export asked for | SD-05, CS-03 |
| Progress | The dialog follows the export every second until it is ready (rows counted), failed (try again) or expired                                              | SD-05        |
| Download | Through the API client, saved under the API's file name; an expired or missing file is a message in the dialog, not a page of JSON                      | SD-05        |
| Logged   | Every export is asked of the API, which writes it to the audit log (F5 criterion); the dialog says so                                                   | RB-07        |

Mocks: `createExport`, `getExport` and `downloadExport` following `exports/service.ts` (manager
scope, head-office-only datasets, CSV only, filters checked); the CSV has the API's columns and is
built from the same mock data the pages list. Scenario `export-fails`. Tests: store 204 (exports
4), mocks 43; `mocks:validate` 8,135 checks, 0 failures, 112 of 182 operations mocked. Budgets:
route chunks 218.2 KB gz (of 250).

### Decisions made (default, tell me if you want otherwise)

- **CSV only.** The canvas lists "Excel" exports; the API refuses `xlsx` until a spreadsheet
  library is approved. CSV opens in Excel and Google Sheets.
- **No Export on Analytics yet**: the API has no dataset for report figures; every chart there
  already reads as a table.
- **Head office's audit log and shopper exports** come with `/privacy` and `/shoppers`.

### Not built, for want of contract fields (to raise with the backend agent)

61. **No list of a store's exports**: the canvas's Data and privacy › Exports tab (when, who,
    what, rows, format, "Download again") needs `GET /v1/store/exports`. Until then it can only
    come from the audit log's export entries, without the row count or a download link.

## 2026-12-03 (F5 part 13)

### Done — F5 part 13: Analytics and the weekly loss report (PR to `main`)

| Area      | What                                                                                                                                                                                                  | PRD                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Reports   | Traffic, Funnel, Sales, Products, Exit and loss, Payments, Shoppers and stars, Support for the branch in view; today by hour, last 7 or 30 days by day, last 12 weeks by week                         | 13.3, AN-10         |
| Tiles     | Each figure with the API's definition and its change on the period before (green when it is good news, otherwise neutral); red only past a threshold (mismatch rate over 2%, first reply over 15 min) | AN-08               |
| Charts    | Bars with the peak marked, lines with a legend, and row charts (the funnel, top products, payment methods); every bar and line chart reads as a table                                                 | AN-09               |
| Loss      | Pilot stores, on Exit and loss: each branch and category's loss for a week against its baseline plus the margin, which are over, previous and next week; a week not counted can be counted there      | SD-07, D-21         |
| Paid plan | No loss report, no link to it, and no baseline prompt in Catalogue (`StaffMe.plan`)                                                                                                                   | CS-07, F5 criterion |
| Links     | `/analytics` opens Traffic; `/loss-report` and the Monday email's `/analytics/loss?weekStart=` open Exit and loss at that week                                                                        | brief §6.3          |

ui: `Chart` (bar, line, rows; SVG and CSS with the token chart colours). Mocks: `getStoreReport`,
`getLossReport` and `recordLossCount` following `reports/service.ts`; figures come from the
reconciliation days' receipts where they exist; a `paid-plan` scenario puts Adunni Mart on the
paid plan. Tests: store 200 (analytics 9), shopper 188, exit 127, admin 92, ui 679 (Chart 3),
mocks 43. `mocks:validate`: 7,599 checks, 0 failures; 109 of 182 operations mocked. Budgets:
store entry 78.0 KB gz, route chunks 217.8 KB gz (of 250).

### Decisions made (default, tell me if you want otherwise)

- **Charts drawn by hand, not with recharts.** The brief pins recharts 3.11.1, lazily loaded,
  but the store's size check adds up every route chunk: recharts (~100 KB gz) would take it from
  218 to about 318 KB of 250. The SVG and CSS charts cost about 10 KB. Say if you'd rather raise
  the budget and use recharts.
- **Periods:** today, last 7 days (default), last 30 days, last 12 weeks. The search key is
  `span`, because Receipts already uses `period` with other values in the router's types.
- **The tab is `/analytics/exit`** (the API's report is `exit_loss`).
- **Loss counts are entered on the loss table** ("Enter count" on a "Not counted" row; head office
  for any branch, managers for theirs). The canvas has no screen for it; the API has
  `POST /v1/store/loss-counts`.
- **No Export button yet** (comes with the exports work) and **no "What stands out" notes** (the
  API sends no insights, and the dashboard doesn't write its own).

### Not built, for want of contract fields (to raise with the backend agent)

52. **Traffic:** check-ins by QR location (door, trolley bay, aisle).
53. **Funnel:** why carts stopped (abandon reasons) and new against returning shoppers.
54. **Sales:** sales by category.
55. **Products:** products shoppers asked for that weren't found, and not-included scans.
56. **Exit:** mismatches by checker and by reason.
57. **Payments:** why payments failed; refunds and chargebacks over the period.
58. **Shoppers and stars:** star ratings by range and shopper comments.
59. **Support:** tickets by category and first-reply time by branch.
60. **Notes:** the canvas's "What stands out" needs an `insights` list from the API.

### Watch

- The summed route-chunk budget is at 217.8 of 250 KB gz with exports, `/shoppers` and `/privacy`
  still to come. If it gets close, the check could measure each chunk on its own, as the brief
  says ("each < 250 KB gz").

## 2026-12-03 (F5 part 12, follow-ups)

### Done — branding follow-ups (two PRs to `main`)

- **Receipt text on the shopper receipt (BR-02):** the store's `receiptHeader` shows above the
  receipt and `receiptFooter` below it, as in the dashboard's preview. The mocks issue receipts
  with the brand live at the time, so a publish in the dashboard shows on later receipts. Tests:
  shopper 188 (after-pay 1 new).
- **Shopper tests no longer time out on busy CI runners:** Testing Library's `find*`/`waitFor` wait
  up to 5 s in the shopper suite (was 1 s), with a 20 s test timeout. `scan.test` and `tours.test`
  had failed on `main` and on #75 waiting for "Start scanning" and "We can’t find a camera"; the
  suite passed twice run alongside the store, ui and exit suites.

## 2026-12-03 (F5 part 12)

### Done — F5 part 12: Branding (PR to `main`)

| Area     | What                                                                                                                                                                        | PRD          |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Draft    | Display name, square and wide logos, primary and accent colours, welcome message and cover, receipt header and footer; the API's text limits checked as you type            | BR-01, BR-02 |
| Preview  | Check-in, cart, payment and receipt in the store's colours as you edit; the published colours stay in the preview while a colour can't be read                              | BR-06        |
| Contrast | Each colour's ratio against its text, the reason it fails and the nearest readable shade ("Use this shade"); Publish stays off until the saved draft's server report passes | BR-04        |
| Images   | Upload or replace (PNG, JPG, WebP, SVG; the API shrinks to 50 KB logos and a 150 KB cover), cancel an upload, remove an image                                               | BR-05        |
| Publish  | One publish for every branch, with an idempotency key; the status bar says what's live, since when, and what the draft changes                                              | BR-07, BR-08 |
| History  | Every version with what changed from the one before and who published it; restore copies a version into the draft (confirmed when it would replace one)                     | BR-03, BR-09 |
| Roles    | Head office (`branding.publish`) edits; store managers see everything read only                                                                                             | BR-01        |

Mocks: `listBrandingVersions`, `saveBrandingDraft`, `uploadBrandingAsset`, `publishBranding` and
`restoreBrandingVersion`, following `branding/service.ts` (Adunni Mart versions 1 to 3 and a draft
changing the welcome message and cover; Harbour published). Publishing in the dashboard changes
what the shopper mocks return for that organisation's branches (check-in, branch page, search).
`LogoUpload` and `ColourField` take `disabled`; `ColourField` takes an `error`; the upload bar
shows only while uploading; segmented controls no longer wrap their labels.
Tests: store 191 (branding 10), shopper 187, exit 127, admin 92, ui 661, mocks 43.
`mocks:validate`: 6,953 checks, 0 failures; 106 of 182 operations mocked. Budgets: store entry
76.9 KB gz, route chunks 207.6 KB gz (of 250; the branding chunk is 22 KB, most of it the
shopper screens drawn in the preview).

### Decisions made (default, tell me if you want otherwise)

- **An explicit "Save draft".** The canvas has only Publish. The API saves a draft and publishes
  the saved one, and only the server's report on the saved draft can allow a publish (BR-04), so
  the bar has Save draft and Discard changes, and Publish says why it is off ("Save the draft to
  publish it", "Fix the colours that are hard to read before publishing").
- **No SMS in the display name's hint** (AD-03): "Shown in the header, on receipts and in emails".

### Not built, for want of contract fields (to raise with the backend agent)

48. **No author or saved time on a draft**: the canvas's "Draft · edited by Femi, 10 min ago".
    `BrandingVersion` has `publishedBy`/`publishedAt` only. Proposal: `updatedAt`,
    `updatedByName`.
49. **No file name or size for images already uploaded**: after a reload, the canvas's
    "adire-cover.jpg · 142 KB" can only say "In use". Proposal: `logoSquare`/`logoWide`/`cover`
    as `{ assetId, url, fileName, bytes }` on `BrandingVersion`.
50. **One brand per organisation**: the canvas's per-branch receipt header ("Adunni Mart Lekki
    Phase 1") can't be set per branch; the header names the organisation, or the branch's own
    name is printed by the receipt itself.
51. **No social links in the canvas or the editor**: the API takes `socialLinks`; the editor keeps
    whatever is saved and sends it back unchanged until there is a design for them.

## 2026-12-03 (F5 part 11)

### Done — F5 part 11: Reconciliation (PR to `main`)

| Area        | What                                                                                                                                                                                        | PRD          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Daily match | The last 14 days for the branch in view: receipts, Skipa sales, posted to POS, Paystack payout (whole store only), unmatched, status; matched yesterday, days matched, open items, POS sync | PO-07, PO-09 |
| Unmatched   | Each item with Receipt / POS / Paystack ✓ or ✕, the cause, the API's detail and who pays; by day, open or fixed; "Retry now" for POS postings                                               | 12.3, PO-05  |
| Resolve     | Head office marks an item resolved with a reason of 10+ characters (logged); managers see "Head office marks this resolved"                                                                 | 12.4, RB-04  |
| Payout      | One day's report: receipts paid, Paystack fees, Skipa fee (pilot: none), chargebacks, payout to the account, refunds the store paid itself; whether it ties to the bank credit              | PO-08, PY-13 |
| Shift close | The Skipa till's day at one branch: sales, by channel, refunds, items sold; print                                                                                                           | PO-06        |
| POS         | The connection's mode, status, failures and backlog; POS files to download, and "Mark imported" for a sales file                                                                            | PO-09, PO-03 |

Every figure is the API's; the dashboard adds no money up. Mocks: `listReconDays`,
`listReconItems`, `resolveReconItem`, `retryPosting`, `getPayoutReport`, `getShiftClose`,
`getPosHealth`, `listPosFiles`, `downloadPosFile` and `confirmPosFile`, following
`recon/service.ts` and `pos/service.ts` (14 days at both Adunni Mart branches; yesterday's three
items from the canvas, one more last week and one already fixed; payout reports that tie).
Tests: store 181 (reconciliation 5), shopper 187, exit 127, admin 92, mocks 43.
`mocks:validate`: 6,633 checks, 0 failures; 101 of 182 operations mocked. Budgets: store entry
76.8 KB gz, route chunks 183 KB gz.

### Not built, for want of contract fields (to raise with the backend agent)

43. **`getPayoutReport` has no 400 in the contract**: the API answers 400 for a date it can't
    read; the mock answers 404 until the contract lists it.
44. **No match rate or monthly Skipa fees**: the canvas's "Last 30 days 99.7% matched first time"
    and "Skipa fees this month". Proposal: `GET /v1/store/reconciliation/summary`.
45. **No branch or business date on `ReconItem`**: head office can't tell which branch an item is
    from without the reference. Proposal: `branchId`, `businessDate`.
46. **No time of the bank credit on `PayoutReport`**: "Ties exactly to the GTBank credit of 23 Nov,
    10:14". Proposal: `creditedAt`, `bankName`.
47. **No export of the match**: the canvas's Export button; to come with the exports screen if
    `createExport` takes a reconciliation kind.

## 2026-12-03 (F5 part 10)

### Done — F5 part 10: Receipts (PR to `main`)

| Area     | What                                                                                                                                                               | PRD          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| List     | Receipts for the branch in view (head office: every branch, with a Branch column), newest first; paid time, channel, items, amount, flagged at the exit, status    | SD-05, 10.1  |
| Filters  | Search by the start of a receipt number, order number or Paystack reference; period (today, 7 days, 30 days, all time, as WAT days); channel; status; amount range | SD-05        |
| Address  | Every filter is in the address, so a view can be shared; new receipts arrive from the stream; Load more pages by cursor                                            | SD-05        |
| Receipt  | Items as charged with the total; payment (card, Paystack ref and fee, Skipa fee, POS posting, payout); exit check (result, why flagged, checker, weight, notes)    | SD-02, CS-01 |
| Timeline | The order's steps with who and when (the audit trail)                                                                                                              | CS-01        |
| Refunds  | A refund or chargeback on the order shows as a banner; a paid or exited order can be refunded in full from here (the support ticket's dialog)                      | PY-07, PY-09 |

Mocks: `listReceipts` and `getReceiptTrace`, following `transactions/service.ts` (branch scope,
prefix search, exact status and channel, kobo amounts, WAT days, cursor, limit 1–100, no phone
for stores). Seeded sales line up with the exit log (by receipt number), refunds and chargebacks
(by order); a sale's status is worked out from its refund and dispute as they stand, so the
Refunds page and this one agree. `createStoreRefund` now finds these orders too. Tests: store 176
(receipts 8), shopper 187, exit 127, admin 92, mocks 43. `mocks:validate`: 5,737 checks, 0
failures; 91 of 182 operations mocked. Budgets: store entry 76.6 KB gz, route chunks 175.7 KB gz.

### Not built, for want of contract fields (to raise with the backend agent)

38. **No shopper on a receipt**: the canvas's "Shopper" column ("Ngozi A.", "Guest · 803 \*\*\*
    4567") and "registered, consented" on the receipt. `phoneMasked` is always null for stores and
    there is no name. Proposal: `shopperLabel` (first name and initial for consented registered
    shoppers, otherwise "Guest").
39. **No exit result on `ReceiptListItem`**: only `flagged`, so the list can't say Clear, Matched,
    Mismatch or Waiting. Proposal: `exitResult`.
40. **Search by phone or amount in one box**: `q` matches numbers and references only; amounts use
    `minKobo`/`maxKobo`.
41. **No totals for a period**: the canvas's "today · 41 receipts · ₦1,284,600" needs every page.
    Proposal: `totals { count, totalKobo }` on the first page.
42. **No check-in or device in the timeline, no payout account, no POS price time**: the canvas's
    "Checked in · Chrome on Android", "Settles to GTBank ••2041" and "Prices from the POS at 14:35".

## 2026-12-03 (F5 part 9)

### Done — F5 part 9: Settings (PR to `main`)

| Area             | What                                                                                                                                                                         | PRD               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Switch-off       | A card for each branch in view (head office: every branch): on or off, shoppers in store and payments confirming, the Live view's press-and-hold dialog; what switching does | SD-03             |
| Flagging rules   | The five rules with their values (price threshold, items, basket value), random full checks at 1–20%, weight tolerance; head office changes, managers read                   | 6.2, EX-07, EX-11 |
| Limits           | Cart value and items, refunds a manager approves alone, support first reply, exit checker session, time to leave, shopping session, price update window                      | 5.3, PY-08, RB-06 |
| Payment channels | Card, bank transfer and USSD; at least one stays on                                                                                                                          | PY-11             |
| Saving           | Checked first with the API's ranges (`@skipa/domain/settings`); a confirmation lists each change before → after and asks for the reason; only changed values are sent        | CS-06, RB-04      |
| Notifications    | The person's own alerts by dashboard and email; critical ones locked on; the name menu's "Notification settings" opens this tab                                              | NT-04             |
| QR codes         | Each entrance code with scans in 7 days and signs printed; download the A4 sign (PDF); add a location (its code follows the API's prefix rule)                               | SD-08, BR-01      |

Head office viewing all branches picks the branch for the per-branch tabs. Mocks:
`getBranchSettings`, `updateBranchSettings`, `listQrCodes`, `createQrCode`, `qrSignPdf`,
`getNotificationPrefs` and `setNotificationPrefs`, following `tenancy/service.ts` and
`notifications/service.ts` (database defaults, Ikeja at 10% random checks). `mocks:validate` now
accepts a documented non-JSON body (the PDF sign) by its content type. Tests: store 168 (settings
7; the shell test follows the menu's new link), shopper 187, exit 127, admin 92, mocks 43.
`mocks:validate`: 5,417 checks, 0 failures; 89 of 182 operations mocked. Budgets: store entry
76.1 KB gz, route chunks 167.1 KB gz.

### Not built, for want of contract fields (to raise with the backend agent)

Gap 1 (no read of a branch's Skipa status) also limits the switch-off cards: a branch switched off
elsewhere shows as on until it is switched here.

33. **No switch history**: the canvas's "Last switched off 14 Nov, 18:02 by Bisi K. (POS down) ·
    back on 18:40". Proposal: `lastSwitch { offAt, onAt, byName, reason }` per branch.
34. **No random check figures**: "Last 7 days at Lekki: 37 of 729 (5.1%)". Proposal:
    `randomChecks7d { checked, baskets }` on `BranchSettings` or the live snapshot.
35. **No payment channel figures**: each channel's success rate and share of payments. Proposal:
    `GET /v1/store/branches/{branchId}/payment-channels` with `successPct` and `sharePct`.
36. **No SMS on `NotificationPreference`**: the canvas has an SMS column; the contract has
    `inApp` and `email` only.
37. **No sign preview**: the canvas shows the sign on screen; only the PDF exists. Proposal: a PNG
    rendition (`sign.png`), or the sign's text and colours, to draw it here.

## 2026-12-03 (F5 part 8)

### Done — F5 part 8: Catalogue (PR to `main`)

| Area            | What                                                                                                                                                                      | PRD                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Categories      | Each category with a switch for the branch in view (head office: every branch side by side), its check level, a ready bar and what stops the rest; "Fix n" or "Products"  | CT-01, CT-06        |
| Switch on / off | A dialog that asks why (logged); switching on says how many products appear and that an extra-checks category is flagged at the exit; switching off is an alert dialog    | CT-01, CT-09        |
| Pilot baseline  | Pilot stores switching on give the category's sales and loss for the 3 whole months before (in naira, sent in kobo), sent before the switch; or "Add baseline later"      | CT-08, D-21         |
| Products to fix | Filter by status (missing weight first) and category, search; weights typed in the row; a CSV of `barcode,weight_grams` imported; barcode and price problems are POS ones | CT-05, CT-06, CT-07 |
| Product         | Extra checks for one product, sold through Skipa or till-only, weight, category; a reason for every change; name, price, barcode and stock shown as from the POS          | CT-04, CT-07, 5.3   |
| Custom          | Build or edit one: name, products by search or barcode (and POS departments when creating); the level follows CT-03 and shows which products set it; Standard disabled    | CT-02, CT-03        |

Routes: `/catalogue` (tabs in the search: `tab`, `categoryId`, `show`),
`/catalogue/categories/new` and `/catalogue/categories/:id`. Managers and head office both edit
(`catalogue.update`). Mocks: `listCategories`, `createCustomCategory`, `updateCategory`,
`toggleBranchCategory`, `listProducts`, `updateProduct`, `importWeights` and `recordBaseline`,
following `catalogue/service.ts` and `reports/service.ts` (readiness from `@skipa/domain`,
branch scope, floors, reasons, pilot-only baselines). Seeded from the shopper catalogue, each
product set up to explain the status the phone shows, plus products the phone never sees and a
custom "Weekend party pack". Changes on the dashboard don't reach the shopper app's mocked
catalogue, which stays fixed. Tests: store 161 (catalogue 12), shopper 187, exit 127, admin 92,
mocks 43. `mocks:validate`: 4,873 checks, 0 failures; 82 of 182 operations mocked. Budgets:
store entry 76 KB gz, route chunks 158 KB gz.

### Decisions made (default, tell me if you want otherwise)

- A typed weight in Products to fix is sent with the reason "Weight typed in Products to fix",
  since the API needs a reason for every product change and the canvas types weights in the row.
- The builder doesn't switch the category on: after saving, it's switched on per branch from
  Categories, where the reason and the pilot baseline are asked for. The canvas's "Branches"
  checkboxes and "Save and switch on" would need both there too.
- The baseline is asked as two totals (sales and loss in naira), because `Baseline` takes
  `salesKobo` and `lossKobo` for a period, not the canvas's three monthly loss percentages.

### Not built, for want of contract fields (to raise with the backend agent)

28. **No price threshold on `Category`**: the canvas's "Price threshold" column (₦25,000, the
    CT-03 rule that makes expensive products need extra checks). Proposal: `priceThresholdKobo`.
29. **No total or full breakdown on `Category.readiness`**: variable-price, sold-by-weight and
    category-off products aren't counted, so the canvas's product count and "out of n" can't be
    shown. Proposal: `total`, `variablePrice` and `soldByWeight` in `readiness`.
30. **No "all not ready" filter on `listProducts`**: `readiness` takes one value, so the canvas's
    "All missing · 86" chip isn't offered. Proposal: accept a comma-separated list or `not_ready`.
31. **No baseline read**: nothing says whether a category already has a baseline, so the switch-on
    dialog always offers it. Proposal: `GET /v1/store/baselines?branchId=` or `hasBaseline` per
    branch on `Category.branches[]`.
32. **No result for a weights import**: `importWeights` answers 202 with a `PosFile` but there's no
    way to read its outcome (rows applied, bad rows). Proposal: `GET /v1/store/pos-files/{id}`.

## 2026-12-02 (F5 part 7)

### Done — F5 part 7: FAQs (PR to `main`)

| Area   | What                                                                                                                                                                 | PRD     |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| List   | The organisation's answers: question with the start of its answer, where it is suggested (screens, or every screen; and order states), store support offered, on/off | HP-02   |
| Edit   | Question as shoppers ask it, other ways people ask (keywords), answer, screens to suggest it on, order states, offer store support, show in the help chat; delete    | HP-02   |
| Rules  | The API's limits checked first (question 3–300, answer 3–2,000 characters); keywords lower-cased without repeats; an edit sends the whole FAQ (PUT)                  | HP-02   |
| Access | Head office (`faqs.update`) adds, edits and deletes; managers read, with "Head office edits these answers"                                                           | AD §6.3 |

Mocks: `listStoreFaqs`, `createStoreFaq`, `updateStoreFaq` and `deleteStoreFaq`, with the API's
rules. The shopper's help chat mocks now use the same FAQs: suggestions follow the API's
`repo.suggested` (active, this screen or every screen, order states only for such an order), and
matching also counts keyword phrases and the FAQ's `offerSupport`. Seeded: Adunni Mart's six from
the canvas (one off) and two for Harbour. Tests: store 148 (FAQs 6), shopper 186 (the scanner
answer's text changed), mocks 43. `mocks:validate`: 4,169 checks, 0 failures; 74 of 179
operations mocked. Budgets: store entry 74.1 KB gz, route chunks 144.6 KB gz.

### Not built, for want of contract fields (to raise with the backend agent)

24. **No usage figures on `Faq`**: the canvas's "Asked" and "Helped" columns (red under 60%).
    Proposal: `askedCount` and `helpedPct` over the last 30 days.
25. **No list of unmatched questions**: the canvas's "Questions the chatbot couldn’t match this
    week" with counts and "Add answers". Proposal: `GET /v1/store/faqs/unmatched?from=`.
26. **No branch on `Faq`**: the canvas's "Different answer for Ikeja GRA" can't be offered; an
    answer is the same at every branch. Proposal: optional `branchAnswers: { branchId, answer }[]`.
27. **No way to test the help chat from the dashboard**: `matchFaq` takes a device token only, so the
    canvas's "Test the help chat" panel isn't built. Proposal: a store-authenticated
    `POST /v1/store/faqs/match` that returns the match and confidence without logging a chat.

## 2026-12-02 (F5 part 6)

### Done — F5 part 6: Staff and roles (PR to `main`)

| Area          | What                                                                                                                                                                                           | PRD          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Team          | Name and work email, role, branches (head office: "All branches"), what they use (exit mode or dashboard), last active (or when invited), active sessions, status; the person's own row: "You" | RB-01, RB-03 |
| Scope         | A manager sees exit checkers and managers who share one of their branches; head office sees everyone; one branch in view narrows to that branch (and head office)                              | RB-01        |
| Invite        | Role (only the roles this person may give: AD §6.3), full name, work email (everyone by email, AD-04), branches (one for an exit checker, at least one for a manager, none for head office)    | RB-03, NF-28 |
| Invite errors | Checked first in the form; the API's "already invited" / "already has a Skipa account" shown on the email field (from `details.field`/`reason`)                                                | RB-03        |
| Pending       | Resend invite (new link, the old one stops working), Cancel invite                                                                                                                             | RB-03, NF-28 |
| Change        | Edit role and branches with a logged reason (only once something changed); Suspend (reason from a list or written), Restore (reason), Remove (from the edit panel). Each signs them out        | RB-03, RB-04 |

The invite carries an Idempotency-Key that lives as long as its panel. `packages/api-client`:
`ApiError` keeps the envelope's `details` (open in the contract) and reads string fields with
`detail(key)`. Mocks: `listStaff`, `inviteStaff`, `resendInvite`, `cancelInvite`, `updateStaff`
and `removeStaff`, with the API's rules (`canInvite`, branch rules, nobody changes themselves,
reason of 3+ characters, email already used). Seeded: Adunni Mart's team from the canvas (Femi,
Bisi, Musa, Chidi, Tobi, Amaka invited, Yemi suspended). Tests: store 142 (staff 11), mocks 43,
api-client +1. `mocks:validate`: 3,881 checks, 0 failures; 70 of 179 operations mocked. Budgets:
store entry 74 KB gz, route chunks 140.2 KB gz.

### Not built, for want of contract fields (to raise with the backend agent)

20. **No session list or per-session sign-out**: the canvas's "Active sessions" tab and "Sign out"
    on a row (sign one device out without suspending) can't be built; `StaffMember` has only a
    count. Proposal: `GET /v1/store/staff/{userId}/sessions` and
    `DELETE /v1/store/staff/{userId}/sessions/{sessionId}`.
21. **Resend and cancel answer 400 where the contract has none**: the API throws SYS-400
    `no_pending_invite`, but `resendInvite` lists 204/401/403/404/409/429/500 and `cancelInvite`
    has no 400 either. The mocks answer 404. Proposal: add 400 to both (or answer 404 in the API).
22. **`Error.details` is open** (`looseObject`): the invite form relies on `details.field` and
    `details.reason` (`already_invited`, `already_registered`) to put the error on the email
    field. Proposal: type `details` as `{ field?, reason? }` for SYS-400.
23. **Removing someone and cancelling an invite take no reason**, though every other change is
    logged with one (RB-04). Proposal: an optional `reason` body on `removeStaff`.

The canvas invites exit checkers by phone; AD-04 wins (email for everyone, as the brief says).

## 2026-12-02 (F5 part 5)

### Done — F5 part 5: Support inbox and ticket (PR to `main`)

| Area     | What                                                                                                                                                                                       | PRD          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| Inbox    | Tabs New (longest wait first, count on the tab) · In progress · Waiting for shopper · Resolved · All, in the URL; ticket, subject (category), order, branch (head office), waiting, status | HP-10        |
| Late     | No first reply by the target: waiting time in red and "Past target"; the note says late tickets go to head office                                                                          | HP-12        |
| Ticket   | Breadcrumb, category, status, ticket number, branch, opened, first reply due; the conversation (shopper and assistant left, store right, internal notes across)                            | HP-08, HP-11 |
| Composer | Reply to shopper or Internal note; Send, Add note, Send and mark waiting; a client ID and Idempotency-Key for each message                                                                 | HP-11        |
| Attached | The HP-08 snapshot: receipt or order, order state and paid time, amount and items, payment attempts, refund, app version, help chat messages, request IDs. No contact details              | HP-08        |
| Actions  | Refund this order in full (paid orders only; approved within the person's limit, else to head office; "already has a refund" otherwise), Escalate to Skipa, Mark resolved / Reopen         | HP-11, HP-13 |
| Live     | Inbox and ticket refetch from the branch or organisation stream                                                                                                                            | SD-01        |

Mocks: `listInbox` (status list, `late`), `getInboxTicket`, `updateTicket`, `escalateTicket` (once,
with a system note) and `createStoreRefund` (approved by asking within the limit, as the API does;
PAY-020 when the order already has one). Staff read and post on the shared message endpoints, with
internal notes the shopper never sees. Seeded: five tickets (new, past target at Ikeja, in progress
with a note, waiting for the shopper, resolved) with their snapshots; a ticket a shopper opens in
this tab reaches the inbox. Resolving clears the branch's SUPP-004 alert. Tests: store 131
(support 10), mocks 43. `mocks:validate`: 3,369 checks, 0 failures; 64 of 178 operations mocked.
Budgets: store entry 73.8 KB gz, route chunks 130.1 KB gz.

### Not built, for want of contract fields (to raise with the backend agent)

16. **`Ticket.context` is an open object** (`looseObject`). The page reads the HP-08 snapshot the API
    writes (`order.{orderNumber, receiptNumber, status, totalKobo, itemCount, paidAt, payments,
refund}`, `appVersion`, `chatTranscript`, `recentRequestIds`) with a check on every field, and
    leaves out anything unexpected. Proposal: a typed `TicketContext` schema.
17. **No shopper or subject on `Ticket`**: the canvas shows "Guest · 816 \*\*\* 2201", the
    subject and the last message on each row. The category stands in. Proposal: `shopperLabel`
    (masked), `subject` (the first message) and `lastMessagePreview`.
18. **No `firstRepliedAt` or `escalatedAt` on `Ticket`**: "late" is shown while a ticket is still New
    past its due time, "first reply after 22 min" can't be shown, and Escalate stays offered after
    escalating (the API ignores a second one).
19. **Escalate takes no body**: the canvas's "What went wrong" and "Note for Skipa" can't be sent.
    Proposal: `TicketEscalate { reason, note? }`.

## 2026-12-02 (F5 part 4)

### Done — F5 part 4: Exit check log (PR to `main`)

| Area    | What                                                                                                                                                                                                                      | PRD          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Figures | For the period: checks, share flagged (and how many baskets), mismatch rate among flagged checks with a result, median time to check a flagged basket                                                                     | EX-06        |
| Log     | Newest first: time, branch (head office's all branches), receipt, checker, result with its exit colour and word, why flagged (rule names, random check), weight against the expected (+1.0%), notes; mismatch rows tinted | EX-06, SD-05 |
| Signals | "Unusual pattern · Tobi Adewale" with wording for each signal type and "This doesn’t mean wrongdoing; worth a look."; Review checks narrows the log (and figures) to that checker                                         | EX-08        |
| Filters | Period (today, last 7 days, last 30 days, from midnight WAT), result, and search by receipt or checker; period, result and checker are in the URL                                                                         | SD-05        |
| Live    | Refetched from the branch or organisation stream (5 s polling while it is down)                                                                                                                                           | SD-01        |

Mocks: `listExitChecks` (branch scope, `from`/`to`, `result`, `checkerId`) and
`listCheckerSignals`. Seeded: this week at Lekki (Chidi O. and Tobi A., including the canvas's
mismatches and an unfinished check), one at Ikeja, and a "fast flagged checks" signal for Tobi.
Checks the exit phone records in this tab join the log. Tests: store 121 (exit log 6), mocks 42.
`mocks:validate`: 2,985 checks, 0 failures; 59 of 178 operations mocked. Budgets: store entry
73.5 KB gz, route chunks 121.1 KB gz.

### Not built, for want of contract fields (to raise with the backend agent)

13. **The checker comparison panel** (canvas SD-Exit "checker" state: checks, mismatch rate,
    median flagged check and weighed-when-large against the branch, fastest flagged checks):
    `CheckerSignal.metrics` is `looseObject({})`, so the page can't rely on any number in it. The
    banner uses fixed wording for each signal type. Proposal: typed metrics for each signal
    (`checks`, `mismatchRatePct`, `branchMismatchRatePct`, `medianFlaggedMs`, …).
14. **No checker ID on `ExitCheck`**: a "Checker: all" filter can't be offered (`checkerId` exists
    as a query parameter, but the list gives names only). Review checks from a signal uses the
    signal's `userId`. Proposal: `checkerId` on `ExitCheck`.
15. **Median time from payment to exit** (the canvas's fourth figure): no payment time on
    `ExitCheck`. The median flagged check time stands in. Proposal: `paidAt` on `ExitCheck`, or a
    summary endpoint.

CSV export comes with the exports work (every export goes through the API and is logged).

## 2026-12-01 (late night, F5 part 3)

### Done — F5 part 3: Refunds and disputes (PR to `main`)

| Area                      | What                                                                                                                                                                                                                              | PRD          |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Tabs                      | To decide · Waiting for head office · To record · Chargebacks (brief §6.3), in the URL (`?tab=`); counts on the tabs the person can act on; branch in the top bar, or all branches for head office                                | PY-07, PY-08 |
| To decide                 | Oldest first: when, how long it has waited, receipt, amount, reason and the shopper's words, status; Approve / Decline                                                                                                            | PY-07        |
| Approve                   | Canvas Overlay "refund", with AD-07's words: the store pays the shopper back directly and records it here. "Within your limit" or "Head office approval"; optional logged note. No fee line (AD-08)                               | PY-07, AD-07 |
| Decline                   | A reason the shopper sees, at least 5 characters (the API's rule)                                                                                                                                                                 | PY-07, RB-04 |
| Waiting for head office   | A manager sees "Head office decides"; head office approves or declines                                                                                                                                                            | PY-08        |
| **Record refund payment** | New side panel: how the store paid (cash, bank transfer, card reversal at the till, other), date and time (WAT), reference (required for bank transfers, PAY-023), note. Checked with the API's own rule (`paymentRecordProblem`) | PY-10, AD-07 |
| Chargebacks               | Receipt, amount, issuer's reason, evidence sent, decision by (red when due within 2 days), who pays if lost, status. Read only: Skipa answers them                                                                                | PY-09        |
| Live                      | Refetched from the branch or organisation stream (5 s polling while it is down); a decision clears its Needs action alert                                                                                                         | SD-01        |

Every decision and payment record carries an Idempotency-Key that lives as long as its dialog.
Shared helpers taken out of Live view: `useMinute`, `useFlash` (5 s confirmation),
`storeChannel`, and `useLiveUpdates(channel, keys)`. `packages/ui`: `TextField` gets a `datetime`
kind (`datetime-local`).

Mocks: `listRefunds`, `approveRefund`, `declineRefund`, `recordRefundPayment` and
`listStoreDisputes`, following the API's rules (`canDecide`, PAY-021, SYS-409, PAY-023, dates
checked with `paymentRecordProblem`). Seeded: Lekki has two to decide, one waiting for head office
(the pack fixture), one to record (the PAY-022 alert), one paid and one declined; Ikeja has one to
decide; there are three chargebacks. A refund a shopper asks for reaches the store, and the
store's decision and recorded payment show in the shopper's refund status. The mocks' branch limit
is now ₦20,000 (the canvas's), as is the PAY-021 alert's amount (₦24,800, the fixture's). Tests:
store 115 (refunds 9), ui 660, mocks 42. `mocks:validate`: 2,729 checks, 0 failures; 57 of 178
operations mocked. Budgets: store entry 72.5 KB gz, route chunks 115.5 KB gz.

### Canvas copy older than AD-07

SD-Refunds says "Approved refunds go back through Paystack within 24 hours", and the approve
Overlay says "Paid back: To the card ending 4567". Both predate AD-07, so the brief's words are
used instead. The canvas's Decline overlay has a reason list and a separate message to the
shopper; the contract has one text (`RefundDecline.reason`, which the shopper sees), so the
dialog has one field.

### Not built, for want of contract fields (to raise with the backend agent)

8. **`Refund` has no shopper and no "what we found"**: the canvas shows "Halima S." / "Guest · 803
   \*\*\* 0091" and checks such as "2 Paystack charges, 14:12:08 and 14:12:31" or "Exit check
   matched all 9 items". Proposal: `shopperLabel` (masked) and `findings[]` (or `exitCheck` and
   `paymentAttempts` counts) on `Refund`.
9. **No branch on `Refund` or `Dispute`, and `listStoreDisputes` has no `branchId`**: head office's
   All branches can't show a branch column, and chargebacks can't follow the branch chosen in the
   top bar (the page says "Chargebacks for all your branches").
10. **No `approvedAt` on `Refund`**: "To record" can't show how long the store has had to pay
    (PAY-022 fires at 24 h), so it shows the request date.
11. **No raised date on `Dispute`**: the canvas's "Raised" column is left out.
12. **Paid and declined refunds aren't on this page**: the brief's four tabs hold open work only.
    A closed refund is still found from its receipt (Receipts, next).

## 2026-12-01 (night, F5 part 2)

### Decided by the lead

- **Name menu (SD-22)** as built in part 1 is approved.
- **`@radix-ui/react-dropdown-menu` 2.2.1** is approved.

### Done — F5 part 2: Live view, switch off/on, dashboard tour (PR to `main`)

| Area          | What                                                                                                                                                                                  | PRD          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Needs action  | Open alerts from the live snapshot, oldest first, tone and button by code (mismatch Open, late ticket Reply in red, refund Review, signal View), age, link to the record; empty state | SD-01, EX-08 |
| Today         | Sales and receipts, shoppers in store (visits today), payments confirming, exit checks with mismatches and exit phones online; each links to its records with its definition (AN-08)  | SD-01, SD-04 |
| All branches  | Head office sees the organisation's totals and every alert, including head office's own                                                                                               | SD-04        |
| Live          | `branch:<id>` (or `org:<id>`) stream; any change refetches; polling every 5 s while the stream is down                                                                                | SD-01        |
| Switch off/on | Canvas Overlay: reason list (logged; "Other" needs words), 1.5 s hold to switch off, Idempotency-Key; banner says who, when and why; switch back on with a reason                     | SD-03        |
| Tour          | SD-Tour welcome + 6 steps over the real page, once per person; "Take the tour again" in the name menu; `PUT /v1/tours/dashboard`; tour events                                         | SD-21, D-22  |

Mocks: `getLive`, `switchOffBranch`, `switchOnBranch` (scoped by person; a branch switched off in
the dashboard turns the shopper app's check-ins away), receipts and exit checks reach the branch
and organisation channels, `live.counters` every 5 s on dashboard streams. Tests: store 106 (live
8), mocks 41. `mocks:validate`: 2,249 checks, 0 failures; 52 of 178 operations mocked. Budgets:
store entry 72.3 KB gz, route chunks 102.8 KB gz.

### Not built, for want of contract fields (gaps 1–2 above, plus)

5. **Shoppers in store now** (SD-Live table: shopper, time in store, items, cart, state):
   `LiveSnapshot` has counts only.
6. **Live activity feed** (SD-Live right column): event payloads are `Record<string, never>`, so a
   feed line ("Guest paid ₦8,950 by transfer · SKP-LK-04831") can't be written from them.
   Proposal: a `GET /v1/store/activity?branchId&since` list, or typed `data` on the events.
7. **Changes since last week** on the KPI tiles ("12% more than last Saturday"): not in the
   snapshot; the tiles show their own detail line instead.

Until gap 1 closes, the page knows a branch is off only after switching it off in this tab; it
offers "Switch off Skipa" otherwise, which is safe because the API ignores a switch to the state a
branch is already in and answers with the real state.

## 2026-12-01 (night, F5 part 1)

### Done — F5 part 1: dashboard sign-in, invites and frame (PR to `main`, includes #47)

| Area      | What                                                                                                                                                                           | PRD          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| Sign-in   | SD-Signin: indigo panel and form; email → code; wrong code under the code; expired code ("Email me a new code"); resend after the API's time; use a different email            | RB-02, D-17  |
| Invites   | `/invite/:token`: email filled in, welcome by organisation and role; used/expired → AUTH-007; an exit checker's invite points to the store phone                               | RB-03        |
| Sidebar   | Canvas order, words and icons; compact (icons only) under 1200 px                                                                                                              | SD-21        |
| Top bar   | Branch: a store manager's branch as a label; head office gets "All branches" + each branch (Radix menu, remembered per person). Bell counts open alerts and opens Live view    | SD-01, AD-05 |
| Name menu | Notification settings, Sign out (SD-22: built from DashNav + Radix DropdownMenu as the brief allows; **needs the lead's sign-off**). "Take the tour again" comes with the tour | SD-22        |
| Analytics | `dashboard_viewed` on every screen with screen and role                                                                                                                        | AN-01        |
| Mocks     | Real permissions from `@skipa/domain/rbac`; head office Femi Ogunleye (both branches); store alerts (Needs action samples); `inv-store`; samples can sign in for validation    | —            |

New dependency: `@radix-ui/react-dropdown-menu` **2.2.1** (brief §8.4 names DropdownMenu; its
current major is 2, on the same Radix primitives as our Dialog). Tests: store 98 (shell 14), ui 660,
mocks 40. Budgets: store entry 76.9 KB gz, route chunks 86.4 KB gz. `mocks:validate`: 2,057 checks,
0 failures; 49 of 178 operations mocked. Gallery `dashboard` baselines removed for CI to remake.

### Contract gaps (F5; to raise with the backend agent, nothing invented)

1. **No read of a branch's Skipa status for staff.** Switch-off/on return `BranchPublic.skipaStatus`,
   but nothing lets the dashboard read it later (`getBranchPublic` needs a device token). The top bar
   chip and Live view's "Skipa is off at Lekki Phase 1 since 14:58 · switched off by Bisi K. (reason)"
   need it. Proposal: `LiveSnapshot.branches[]` with `skipaStatus`, `switchedOffAt`, `switchedOffBy`,
   `reason`. Until then the top bar shows no status chip.
2. **No per-branch rows in `LiveSnapshot`** for head office's All branches table (status, in store,
   sales today, mismatches, POS sync). Same proposal as 1.
3. **No organisation name on `StaffMe`** ("for Adunni Mart" under the wordmark, tour welcome). The
   sidebar says "for stores".
4. **`Alert` has no branch**, so Needs action can't say which branch and the bell can't follow the
   branch chosen in the top bar (it counts every alert the person may see).

## 2026-12-01 (late)

### Done — F4 follow-up: exit mode uses the fields from SKP-22 (#42) (PR to `main`)

| Gap (F4 list) | Now                                                                                                                                                                  | PRD            |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 1 EXIT-007    | `completeCheck` documents 422; the mock answers EXIT-007 instead of SYS-400                                                                                          | 6.5            |
| 2 Branch name | Bar "Exit · Lekki Phase 1" from `StaffMe.branches`; Wrong branch: "This receipt is for Ikeja GRA, not Lekki Phase 1. Send to a till." (`ExitDecision.branchName`)    | RCPT-005       |
| 3 Exit window | Expired: "Exit time ended 15:05. Send to a till." (`receipt.exitValidUntil`, WAT)                                                                                    | RCPT-003       |
| 4 Prices      | Every line on the result shows its total (`lineTotalKobo`, `formatNaira`), as on the canvas; `ExitResult` takes an optional `total`                                  | EX-02          |
| 5 Tour events | `tour_started` / `tour_skipped` / `tour_completed` sent from the staff session (memory batch only: exit keeps no queue, D-16)                                        | EX-12, AN-01   |
| 6 Reload      | Result, checklist, weigh and mismatch read an open check back with `getExitCheck` after a reload; finished or unknown checks go to the scanner. Ticks are re-entered | EX-06, AD §6.5 |

Each new field is optional in the contract, so the app falls back to the F4 wording without it.
Mocks: fixtures carry the new fields, `getExitCheck`, `StaffMe.branches`. `mocks:validate`: 1,897
checks, 0 failures; 47 of 178 operations mocked. Tests: exit 124 (+ 6 unit), ui 652, mocks 40.
Budgets: exit entry 76.6 KB gz, route chunks 108.4 KB gz. Gallery `exit` baselines removed so CI
makes them again with the line totals (committed from its artifact).

Still not sent: "I looked for flagged-category items not on the receipt" (needs a lead decision
first, backend SKP-22 note).

### Next

- F5 Store dashboard, starting with the shell and sign-in, then the areas the API already serves
  (refunds with Record refund payment, exit checks, support inbox, staff, FAQs, catalogue,
  settings).

## 2026-12-01 (night)

### Done — F4 Exit mode (PR to `main`)

| Area             | What                                                                                                                                                                                 | PRD                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| Sign-in          | Exit-F01 on email (AD-04): work email, 6-digit emailed code, resend after `resendAfter`, wrong/expired code under the code, "Your shift session ended", "Shift handed over", invites | RB-02, RB-03, RB-06      |
| Scanner          | `@skipa/scan` (moved from the shopper app, brief §11.6) reading `qr_code`, torch, "Type receipt number" (contract pattern), "Checking receipt…", last check and shift count strip    | EX-01, NF-21             |
| Results          | Clear, flagged, large basket, random, mismatch, invalid (used / expired / not paid / other branch / not found / refunded); fixed exit colours, no animation, every item listed       | EX-02, EX-03, 6.2, BR-06 |
| Checks           | Checklist with All match locked until every required line is ticked, weigh keypad (56/72 px keys) against ±tolerance, full check after a weight outside it, mismatch form            | EX-04–07, 6.4, 6.5       |
| No connection    | Connectivity controller: heartbeat every 15 s; paused after 2 failed requests, 20 s without an ack or the browser going offline; retries every 5 s; back after one ack               | EX-10, D-16, NF-26       |
| Shift            | Summary (checks, flagged, mismatches, median, results bar), hand over (`POST /v1/auth/hand-over`), end shift, "Take the tour again"                                                  | EX-06, RB-06             |
| Tour             | First-shift tour, 4 steps over the real scanner, once per checker per phone, `PUT /v1/tours/exit_first_shift`                                                                        | EX-12, D-22              |
| Tablet           | Same screens at 834 × 1194: 64 px result words, 420 px scan frame, 72 px keys, 4-column shift stats                                                                                  | Exit-TAB                 |
| `packages/ui`    | ExitResult, ExitScanner, ExitBand, ExitChecklist, Keypad, WeightEntry, WeightCheck (gallery section `exit`)                                                                          | —                        |
| `packages/mocks` | recordWeight, completeCheck, shiftSummary, handOver, getInvite; follow the API's exit rules; receipts paid in the shopper app clear once at the exit; `exit-mismatch` built          | —                        |

Tests: exit 120 (controller timing, every result, the lock, weigh, mismatch, pause and return,
hand over, invites, tour), ui 668, mocks 38. Budgets: exit entry JS 76.9 KB gz (≤ 150), route
chunks 106 KB gz (≤ 250). `mocks:validate`: 1,807 checks, 0 failures; 46 of 177 operations mocked.

### F4 acceptance (6.6 AC)

- **Non-flagged clears in one scan:** one `POST /v1/exit/lookups`, "Clear to exit", no further
  request (`exit.test.tsx`).
- **Cannot clear flagged until all ticked:** All match is disabled until every flagged line (every
  line on a random or full check) is ticked; tapping it sends nothing (`exit.test.tsx`).
- **No connection → paused within 20 s and returns by itself:** controller tests with fake timers
  (paused at 20 s without an ack, at once after 2 failures or `offline`; back after one ack). In
  Chromium with the network cut: paused after 24 ms, back 184 ms after the network returned.

### Defaults chosen (tell me if you want otherwise)

- **"Scan next receipt" on Clear.** The canvas shows no button on the clear result; there has to be a
  way back to the scanner, so it has the same button as invalid results.
- **The name button opens the shift summary,** where hand over, end shift and "Take the tour again"
  are. The canvas mentions a name menu but doesn't draw one; this avoids an undesigned menu.
- **A mismatch needs every flagged line ticked first,** as the API does (6.5): the form says so and
  links back to the checklist.
- **"I looked for flagged-category items not on the receipt"** is shown as on the canvas, but the
  contract has no field for it, so it is not sent.
- **Mismatch reasons:** all five from the contract (the canvas shows three).
- **Manager alert copy** says the manager is alerted after a minute offline (the API's rule), not at
  the moment the phone went offline as the canvas sample says.

### Contract gaps (to raise with the backend agent; nothing invented)

1. **EXIT-007 is HTTP 422, but `completeCheck` documents no 422.** The app never sends an incomplete
   check; the mock answers SYS-400.
2. **No branch name for staff.** `StaffMe` has `branchIds` only and `getBranchPublic` needs a device
   token, so the bar says "Exit mode", not "Exit · Lekki Phase 1", and "Wrong branch" can't name the
   branch (RCPT-005's `{branchName}`). Proposal: `branchName` on `ExitDecision` for `other_branch`,
   and branch names on `StaffMe`.
3. **No exit window end time** in `ExitDecision` for expired receipts (canvas: "Exit time ended
   15:06"); the app says the exit time has ended.
4. **No item prices in `ExitDecision.items`** (the canvas lists line totals); the app lists names
   and quantities.
5. **Tour events from exit can't be sent:** `POST /v1/events` takes only a shopper device token.
   `PUT /v1/tours/…` is sent; `tour_*` events are not.
6. **No GET for an exit check,** so a reload during a check returns to the scanner (the API resumes
   an open check when the receipt is scanned again, AD §6.5).

### Still open

- **Exit sign-in transport** (raised 28 Nov): the app uses the httpOnly cookie. Default applies
  tomorrow, 2 Dec, if unanswered.
- **Gallery baselines** for the `exit` section are made by CI on x64 and committed from its artifact.

### Next

- P6 journey (every exit result) in Playwright with the other journeys in H1; device-lab run with a
  printed receipt QR on the reference Android phone.
- F5 Store dashboard.

## 2026-12-01 (later)

### Done — F3 part 3: Need help, store support, Support tab (PR to `main`). F3 complete.

| Area              | What                                                                                                                                                                                         | PRD                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Need help         | In the header of every store and pay screen and on Skipa home; opens in the store's brand, knowing the screen, branch and order. Store and Skipa questions as chips; typed questions matched | NT-01, HP-01–03     |
| Answers           | `POST /v1/help/match`; payment questions answered from the order's real state ("still being confirmed… don't pay again") with the order chip; not sure → says so and offers the store's team | HP-04–06            |
| Message the store | Form with the order, amount, time, device and this chat attached; guests may leave an **email** (AD-10, never a phone); replies "here and in the Support tab" (no SMS, AD-03); kept offline  | HP-07–09, AD-10     |
| Shortcuts         | Confirming: Need help?, and after 2 min Message store support. Receipt expired/used: Message store support. Refund status: opens the refund's conversation                                   | SH-19, SH-23, SH-32 |
| Support           | Support tab rows open `/support/:ticketId`: messages live by SSE (`ticket:<id>`, polling fallback), reply (kept offline), resolved → "How was the support?" or "Still not sorted? Reply"     | SH-27, HP-11, HP-14 |
| Store tour        | Step 4, "Stuck? Ask for help", spotlights the header's Need help                                                                                                                             | SH-31               |
| Analytics         | `help_opened`, `help_chat_question_asked`, `help_chat_resolved`                                                                                                                              | AN-01               |
| `packages/ui`     | ChatBubble, QuestionChips, FullScreen (gallery section `help`); `data-help` on the headers' Need help                                                                                        | —                   |

Mocks: FAQ matching (store and Skipa FAQs, payment state from the order), tickets with messages and
ratings, guests see the tickets opened on their device, refund requests open their ticket;
`ticket-replied` built. The overlay is loaded the first time it opens (no first-load cost).
Tests: shopper 192, ui 589, mocks 33.

### F3 acceptance

- SH-17–24, SH-32, HP-01–09 built and tested on the mocks.
- 8.5 AC (UI side): never shows success before Paid; a double tap on Pay sends one request with
  one key — both tested in `pay.test.tsx`.

### Next

- F4 Exit mode (`apps/exit`): email sign-in, scanner (same pipeline, QR), results, checklist,
  weigh keypad, no-connection controller, shift summary, tablet layout, tour.
- Switch shopper areas from mocks to staging as the backend's endpoints land.

## 2026-12-01

### Done — F3 part 2: after paying (PR to `main`)

| Area              | What                                                                                                                                                                                          | PRD                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Email the receipt | "Email it to me" (email only, AD-02), filled in for registered shoppers, Idempotency-Key; "Receipt sent by email"; on failure "We couldn't email your receipt. It's still here." (NOTIF-005)  | SH-21               |
| After exit        | When the exit check reaches the phone (SSE on the order, 15 s polling): You're all done, +1 star (registered) or register to claim it (guest), rating 1–5 with a comment, install offer once  | SH-24, ST-01, SH-04 |
| Rating            | `POST …/rating`, `rating_submitted`; with no signal it is kept in IndexedDB and sent later                                                                                                    | SH-24               |
| Refund request    | Whole order, the contract's six reasons, note, optional email for guests (AD-10), clientRequestId + Idempotency-Key (double tap = one request), kept offline and sent later                   | SH-22, PY-07        |
| Refund status     | Requested, waiting for head office, approved, declined (with the store's reason), paid: "Refund paid by the store", how and when, who recorded it. AD-07 copy on every screen, no SMS (AD-03) | SH-32, AD-07, AD-08 |
| `packages/ui`     | StarRating (gallery section `rating`)                                                                                                                                                         | —                   |

Mocks: email, rating and refund request handlers; refund status scenarios now apply to refunds made
in the tab; `receipt-exits` and `email-failed`. Tests: shopper 185, ui 579, mocks 33.

### Defaults chosen (tell me if you want otherwise)

- **"You're all done" shows when the exit is recorded and the receipt asks for a rating**
  (`ratingPrompt`), until the shopper rates or taps View receipt. Opening an exited receipt later
  shows it as used, with the rating still offered.
- **Refund reasons:** all six from the contract (the canvas shows four; "I changed my mind" and
  "I didn't leave with the items" added).
- **"Message store support"** on the refund and receipt screens arrives with Support in part 3.

## 2026-11-30 (evening)

### Done — F3 part 1: pay, confirming, receipt with exit QR (PR to `main`)

| Area          | What                                                                                                                                                                                            | PRD                          |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Pay           | Card / bank transfer / USSD (channels from the session, others shown as not available), order + payment attempt each with an Idempotency-Key, Paystack inline (`resumeTransaction(accessCode)`) | SH-17, PY-01, PY-11          |
| Paystack      | Lazy-loaded on Pay only (21 KB gz). Closed → "You closed Paystack before paying", order kept and paid again with a new attempt. Window can't load (15 s or error) → redirect fallback (Q09)     | SH-17, Q09                   |
| Confirming    | SSE on `order:<id>` + 3 s polling + one verify nudge. "Payment confirmed" only when the API says Paid and the receipt exists. After 2 min (or `pendingTooLong`): wait, don't pay again          | SH-18, SH-19, PY-03, PAY-007 |
| Failed / till | Failed with the order number as reference, Try again pays the same order; PAY-001 → "Please pay at the till"; CART-006 at order time → back to the cart                                         | NF-05, CART-006              |
| Receipt       | Exit QR (`qrcode`, error correction H, ink on white, never branded), valid / under 5 min / expired (counted on the phone) / used (from the API), all items, brightness hint; saved in IndexedDB | SH-20, SH-23, NF-10, BR-06   |
| After paying  | The saved cart is deleted, so Continue no longer offers it                                                                                                                                      | SH-03                        |
| `packages/ui` | PayMethod, PayStatus, ReceiptCard, ExitQr (gallery section `pay`)                                                                                                                               | —                            |

8.5 AC from the UI side, tested in `pay.test.tsx`:

- **Never shows success before Paid:** Paystack's success leads to Confirming with "Please don't
  pay again"; "Payment confirmed" and "Show my receipt" appear only after the mocked API marks the
  order Paid with a receipt.
- **Double tap on Pay sends one request with one key:** two taps → one `POST /v1/orders` and one
  `POST …/payment-attempts`, each with one Idempotency-Key; Paystack opens once.

Checked by hand: the exit QR with the Skipa mark in its centre decodes to the exact payload (zxing).
Budgets: entry 78.3 KB gz, first-load upper bound 311 KB gz, Paystack 21.1 KB gz (only on Pay).
Tests: shopper 177, ui 573, mocks 33.

### Next — F3 part 2 and 3

- Part 2: email receipt (AD-02: email only), rating, stars, After exit / install offer, refund
  request and status (with "Record refund payment" wording, AD-07).
- Part 3: Need help (chat, FAQ match, payment status, message store with optional guest email),
  Support tab threads, store tour step 4.

### Notes

- **CSP (infra):** when the web apps get their CSP (AD §8.8), the shopper needs
  `frame-src https://checkout.paystack.com` and `connect-src https://api.paystack.co` for the
  inline checkout. Nothing loads Paystack's script from their CDN: `@paystack/inline-js` is bundled.
- **Contract:** PAY-001 is HTTP 503 but `createOrder` / `startPayment` document no 503 (raised in
  F0); the app handles it anyway.

## 2026-11-30 (later)

### Done — F2 part 2: timeout, saved cart, first store visit tour (PR to `main`)

| Area                   | What                                                                                                                                                                                        | PRD              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Session timed out      | After `sessionTimeoutMinutes` (60 when the session doesn't say) without a cart change, or on `CART-001`: "Welcome back… Your N items are still saved", Continue / Start a new cart (01.7)   | SH-03, Q07       |
| Saved cart             | Kept in IndexedDB 24 h per branch. A new check-in at that branch (QR, home, resume) carries it over; prices are re-checked by the cart sync. Start a new cart deletes it and ends the visit | SH-03, IR-13     |
| Skipa home             | The "Continue at …" card says "N items saved · 2 hours ago" and resumes the cart (`/q/:qrCode?from=resume` → cart). Read from localStorage, so home doesn't load Dexie                      | SH-25, D-10      |
| First store visit tour | On the scanner, once per phone, in the store's brand: what to scan, the running total, Pay. `PUT /v1/tours/store_first_visit` and tour events                                               | SH-31, D-22      |
| Scan timing in CI      | Playwright (`apps/shopper/e2e`): fake camera showing a drawn EAN-13, built-in detector removed (zxing, the iPhone path), CPU 4×. Locally 176–230 ms per item; the test fails above 1 s      | SH-10, brief §12 |

Budgets: entry JS 77.9 KB gz, first-load upper bound 290.1 KB gz. Tests: shopper 166 + 1 e2e.

### Decision made (default, tell me if you want it otherwise)

- **Tour step 4 (Need help) waits for F3.** The canvas's store tour ends on the Need help button,
  which comes with the help overlay in F3. Spotlighting a button that isn't there would be wrong,
  so the tour has 3 steps now ("Start shopping" on step 3) and step 4 is added with Need help.
- **Rescanning the entrance QR also restores the cart**, not only "Continue": within 24 h at the
  same branch, the shopper's items come back however they re-enter. F3 clears the saved cart once
  the order is paid.

### Next

- F3: pay, receipt with exit QR, refunds, help (Need help completes the store tour), Support tab.
- Device lab: scan → cart on the reference Android Go phone and an iPhone (brief §12).

## 2026-11-30

### Done — F2 part 1: scanner, catalogue on the phone, cart (PR to `main`, awaiting review)

| Area             | What                                                                                                                                                                                   | PRD                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Scanner          | Back camera 1280×720, centre crop, ≤ 15 reads/s, accepted after 2 identical reads in 500 ms, same code ignored 1.5 s; torch when the camera has one; native `BarcodeDetector` or zxing | SH-09, brief §11           |
| Barcodes         | EAN-13, EAN-8, UPC-A, UPC-E (expanded to UPC-A); check digits validated; a code the catalogue lists is accepted as is (in-house codes)                                                 | SH-09                      |
| Catalogue        | Downloaded at check-in (`sinceVersion`, 304 when unchanged) into IndexedDB, read into memory for scanning; the phone's copy is used offline; SCAN-005 screen only with no copy at all  | SH-10, SH-11               |
| Scan results     | Added toast with Undo (5 s), haptic; not sold through Skipa (till only / category off / not ready), price being updated, type the barcode, not on the list — none of them are added    | SH-12, SH-13, SCAN-002–004 |
| Cart             | Steppers, remove with Undo, price-changed rows, paused rows (pay at till), empty cart with the store's sections, limit (₦150,000 / 30 items from the session), switched off mid-visit  | SH-14, SH-15, 5.3, SD-03   |
| Pay step         | Pay re-checks prices with `PUT /v1/sessions/{id}/cart` (locked while it runs), then the "A price changed" sheet; the pay screen itself is F3                                           | SH-16                      |
| Outbox           | Unknown and not-included barcodes queued in IndexedDB, sent as batches when online and on app open                                                                                     | SH-12, SH-13               |
| `packages/ui`    | Scanner, ScanToast, CartBar, ProductRow (gallery section `shopper`, screenshots from CI)                                                                                               | —                          |
| `packages/mocks` | Catalogue with every product status, `syncCart`, `reportUnknownBarcodes`, `endSession`; scenarios `cart-limit` (built), `switched-off-mid-visit`, `session-timed-out`                  | —                          |

Acceptance (5.9 AC from the UI side):

- **Scanning continues with data off:** tested (`scan.test.tsx`: offline, three items added, no
  network request for scans; Pay disabled with the offline note). In Chromium with a fake camera
  showing a printed EAN-13, the third scan ran with the browser offline.
- **Scan → cart < 1 s:** about 180 ms from the barcode appearing in the camera to the "Added" toast,
  in Chromium on a desktop (native detector). Not yet measured on the reference Android Go phone;
  that is the device-lab run.
- **Till-only / category-off never added:** tested for both, plus price-updating and not-ready.

Also fixed on the way:

- `packages/analytics`: product and category UUIDs with long digit runs (`…-8000-000000000010`)
  matched the card-number pattern, so every product event would have been dropped. UUID values are
  now treated as IDs. Test added.
- `packages/api-client`: a `304 Not Modified` was reported to error monitoring as a failure.
- If a phone's built-in barcode detector stops answering (seen in headless Chrome on macOS), the
  read loop would freeze; after one 2 s stall the zxing reader takes over.

Budgets: entry JS 77.7 KB gz (≤ 170); first load upper bound 284.8 KB gz (< 500); Dexie 31.4 KB in
its own chunk, after first paint; zxing JS 14.5 KB. The ~950 KB reader WebAssembly is not
precached (Android phones with a built-in detector never need it): it loads at check-in and the
service worker keeps it, so iPhones can scan offline. Tests: shopper 159, ui 536, mocks 33,
analytics 31, api-client 14.

### Notes for the backend agent

- The pack fixture's three barcodes (`6156000231187`, `5000213003218`, `6154000057038`) and the
  canvas's sample `6151100054321` have invalid GS1 check digits. The app accepts any code the
  catalogue lists, so nothing breaks, but staging seed data and printed test labels should use
  valid codes.
- Realtime: the app subscribes to `session:<id>` (AD §8.2) for `branch.status` and
  `catalogue.updated`, and polls the cart every 10 s while the stream is down.
- `not_ready` products are reported as unknown barcodes with reason `missing_weight` (the closest
  of the contract's reasons; `not_ready` also covers sold-by-weight and variable price).

## 2026-11-29

### Done — F1 part 1: Skipa home and store entry (PR to `main`, awaiting review)

| Area                     | What                                                                                                                                                                                                                             | PRD                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `packages/analytics`     | Tracking plan (client events of AD §9.1), `track()`: batches of 20 or 5 s to `POST /v1/events`, Dexie outbox, retry with backoff, personal data refused                                                                          | AN-01–06, NF-29                   |
| `packages/mocks`         | Store search, receipts, visited stores, stars, Support conversations, FAQs, registration (code → token → register), avatar, tours; code lock after 5 tries; `empty-states` built                                                 | —                                 |
| Skipa home               | Home, Stores (name/area, Near me with distance on the phone, Open now), store page in the store's brand, Support (conversations + FAQs), Profile (registered/guest), avatar picker, receipts across stores, in-app store QR scan | SH-25–30, D-10–D-15               |
| Store entry              | `/q/:qrCode` loading (weak-signal after 4 s), switched off, payments unavailable (pay at till), first-visit intro, returning welcome (registered/guest), store switcher; guest or register; camera permission                    | SH-01, SH-02, SH-04, SH-05, NF-05 |
| Registration and sign-in | Details → SMS code (wrong / expired / locked) → consent (privacy required, "Email my receipts", marketing unticked) → registered; "I've used Skipa before"                                                                       | SH-06–08                          |

Budgets: entry JS 77 KB gz (≤ 170); first load upper bound 263 KB gz (< 500); Lighthouse on `/`:
TTI 0.75 s, accessibility 1.0. Tests: shopper 128, analytics 30, mocks 28. NF-29 test: with Near
me on, no request URL or body contains the position or a location key.

### Done — F1 part 2: tours and install prompt (PR to `main`, after part 1)

- `packages/ui` **Tour** (canvas Tour, D-22): spotlight on the real element, card with arrow,
  counter, dots, Skip on every step but the last, Escape skips; Radix Dialog for focus. **Sheet**
  takes custom art in place of its icon. Both in the gallery with screenshots in three brand modes.
- **Skipa home tour** (SH-F11 home-0…4, SH-31): once per phone, "Not now" or Skip ends it, replay
  from Profile → Help and app tour (starts at step 1). `PUT /v1/tours/skipa_home` and
  `tour_started` / `tour_skipped` / `tour_completed` with the step reached.
- **Install prompt** (SH-F09, SH-04, D-15): Android uses the browser's prompt (the
  `beforeinstallprompt` event is kept from start-up); iPhone Safari shows the two Share-menu steps;
  offered once per phone, only online, never when already installed. `useInstallOffer()` is what
  the receipt calls when the visit completes (F3).

### Next

- The **first-store-visit tour** (SH-F11 store-1…4) spotlights the scanner, running total, Pay and
  Need help, so it ships with the scanner in F2 on the same Tour component.
- Wire the install offer to the receipt's Exited state in F3 (canvas F09: "after a completed
  visit, never during payment").
- F2: scanner, catalogue in Dexie, cart. The intro's and store page's "You can scan" categories
  come with the cached catalogue.

### Blocked / waiting on the lead (defaults apply if unanswered by 3 Dec 2026)

- **Privacy notice URL and version** (data protection). Registration sends `privacyNoticeVersion`
  and links the notice, but neither value is in the contract or the pack. Default:
  `https://skipa.ng/privacy` and version `2026-11`, in one file (`apps/shopper/src/lib/privacy.ts`).
- **Registering from Skipa home** (data protection; open canvas Q18). The canvas consent copy names
  the store ("Adunni Mart keeps your name…", "Send me offers from Adunni Mart"); from Skipa home
  there is no store. Default: "Skipa keeps your name, phone and receipts to run Skipa for you and
  the stores you visit…" and "Send me offers from stores I visit".
- **Marketing consent channel.** The canvas says "By SMS, at most twice a month"; AD-03 allows SMS
  only for sign-in codes. Default: the channel is not named ("Optional. At most twice a month.").

### Contract

- **Turnstile on shopper code requests** (AD §12 threat table: "Turnstile on `/v1/auth/otp` for
  shoppers after 2 requests"). `OtpRequest` has no field or header for the token, so the app
  cannot send one. To raise with the backend agent; nothing sent until the contract has it.
- Unknown entrance QR: `checkIn` documents no 404, so the mocks answer `SYS-400` and the app shows
  "That isn't a Skipa store code" (noted in F0).

## 2026-11-28

### Done — F0 Foundations complete (pending review and merge)

| PR  | Item                                                                                                           | Status                                     |
| --- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| #15 | `packages/tokens`: tokens.css v1.1 → CSS vars, Tailwind 4 `@theme`, `tokens.ts`; self-hosted Inter + Bricolage | CI green, awaiting review                  |
| #16 | `packages/mocks`: MSW handlers, scenarios, fake SSE, `mocks:validate` against the contract                     | CI green, awaiting review                  |
| #17 | `packages/api-client`: generated types, client, idempotency, realtime (SSE + polling)                          | CI green, awaiting review (stacked on #16) |
| #18 | `packages/ui`: core components, gallery, Playwright screenshots in three brand modes, axe, no-raw-colour lint  | CI green, awaiting review (stacked on #15) |
| #19 | App shells (shopper, exit, store, admin) + CI `apps` job (builds, size-limit, Lighthouse)                      | CI running (stacked on #18, merges #17)    |

F0 acceptance criteria:

- Gallery matches canvas components in all three brand modes: screenshot baselines committed (#18).
- No raw hex in `packages/ui`: Stylelint `color-no-hex` + ESLint rule (#18).
- Mocks validate against the contract: `pnpm mocks:validate` in the `contract` CI job (#16).
- Shopper shell < 120 KB gz: **117.7 KB** entry JS; first load 188 KB gz (< 500 KB). Lighthouse
  (mobile, 3G, 4× CPU): TTI 0.75 s, accessibility 1.0.

Shells: routing, sessions (shopper device + guest; staff email + code sign-in, guard with return
path, AUTH-001 ends the session), every catalogue error code mapped with reference, GlitchTip via
the tunnel (SDK loaded after first paint), copy in `i18n/en.ts`, `pnpm dev:mocks` for all four.

### Next

- Merge order: #15 → #18, #16 → #17, then #19.
- F1 (Skipa home and entry): home 4 tabs, store search, check-in states, registration/sign-in,
  consents, tours, install prompt.

### Blocked / waiting on the lead

- Defaults from 26 Nov applied (no answer by 28 Nov): build/test dev dependencies added;
  jsx-a11y loaded through `@eslint/compat`; openapi-typescript on TypeScript 6 (ADR-36); lint and
  CI changes made by PR to the shared files.
- **Exit sign-in transport.** AD §5 says web apps use the httpOnly cookie, but the sessions row
  says "Native/exit devices: `Authorization: Bearer`". The exit shell uses the cookie (it is a web
  app at `exit.skipa.ng`). Default if unanswered by **2 Dec 2026**: keep the cookie.
- Sign-in forms in the staff shells are working placeholders on shared components; they are
  matched to Exit-F01, SD-Signin and SA-Signin in F4/F5/F6.

### Contract

- No change proposed.

## 2026-11-26

### Done

- Read the frontend brief in full; AD §1 (AD-01…AD-15), §4, §5, §8, §9, §10; the canvas decisions log
  (Q01–Q25, D-10–D-24), Engineering notes, Handoff, Design review, C-Rules, F-Type, and the F0 component
  sources (Button, Field, Control, BrandInput, StatusChip, Sheet, Overlay, Icon, Loading, State, Feedback,
  SkipaHeader, StoreHeader, TabBar, DashNav, NavBits, Table, KPI, Wordmark, Mark).
- Checked every pinned frontend version on npm. Posted the F0 plan to the lead (second session: re-posted
  after the backend M0 stack merged to `main`).

### Next (F0, one PR each, branched from `main`)

1. `packages/tokens`: move `tokens.css` v1.1, `tokens:build` → `dist/{tokens.css,tailwind-theme.css,tokens.ts}`, self-hosted font subsets.
2. `packages/mocks`: move fixtures + validator (and the `contract` CI job's path), MSW handlers, scenario switch, fake SSE, `mocks:validate`.
3. `packages/api-client`: generated types, client factory, idempotency helper, SSE helper with polling fallback, error normaliser.
4. `packages/ui`: 17 core components + NavBits, Icon (63 glyphs), Wordmark/Mark, Avatar; gallery; Playwright screenshots in three brand modes; axe; no-raw-colour lint.
5. App shells: shopper (with Opera Mini page, manifest, SW skeleton), exit, store, admin: routing, session, error mapping, `i18n/en.ts`, GlitchTip tunnel.
6. CI: frontend lint preset, `size-limit`, Lighthouse CI, gallery screenshots, `mocks:validate`, api-client drift check.

### Blocked / waiting on the lead

Defaults below apply if unanswered by **28 Nov 2026**.

- **Build/test dev dependencies not in brief §3** (all $0, none ship to users). Default: add them.
- **eslint-plugin-jsx-a11y 6.10.2 declares ESLint ≤ 9; the repo is on ESLint 10.15.0.** Default: load it
  through `@eslint/compat` `fixupPluginRules`; if rules still break, report with output.
- **openapi-typescript 7.13.0 needs the TypeScript 5.x/6.x compiler API; TS 7.0.2 has none.** Default: run
  `api-client:gen` with the root's TypeScript 6.0.3 (same rule as ADR-32), recorded as an ADR.
- **Lint preset and CI jobs live in backend-owned files** (`packages/config`, `.github/workflows/ci.yml`).
  Default: PRs to those files with the backend agent as reviewer. Moving the fixtures changes the
  `contract` job's path in the same PR.

### Resolved since last session

- `packages/contracts/src/errors.ts` is on `main` (77 codes). `errors.tsx` imports it directly; no interim list.
- Still not on `main`: `contracts/events.ts` (backend M1) and `domain/contrast.ts` (backend M6). Neither is
  needed in F0.

### Contract

- No change proposed.

### Conflicts noted (settled by precedence, no action needed)

- Canvas D-24 says refunds reverse the Skipa fee → AD-08 wins: no fee reversal.
- Canvas D-17/Q24 keep phone sign-in for exit checkers → AD-04 wins: email.
- Canvas Eng-Notes list NOTIF-002 "couldn't send the SMS" for receipts → AD-02 wins: NOTIF-005 email copy.
- Canvas Eng-Notes mark `session_started` and `payment_started` as client events → AD §9.1 wins: server.
- Canvas Icon has 63 glyphs; brief says 61 → build all 63 from the canvas source.
- Brief §3 pins `@tanstack/react-router` 1.170.46; `@tanstack/router-plugin` is versioned separately
  (latest 1.169.0) → pin 1.169.0.
