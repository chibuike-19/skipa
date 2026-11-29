# Frontend progress

Updated at the end of every working session: done, next, blocked. Times are WAT.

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
