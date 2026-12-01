# apps/exit

**Owner:** frontend agent. Exit mode at `exit.skipa.ng` (brief §6.2): phone and tablet, online only
(D-16).

```bash
pnpm --filter @skipa/exit dev:mocks   # http://localhost:5174 against MSW
```

On mocks, sign in as `chidi.o@adunnimart.example` with any 6-digit code (`000000` = wrong code,
`111111` = expired). Type receipt numbers such as `LK-04822` (or scan a receipt QR from the shopper
app in the same browser: it clears once, then reads as already used); `IK-…` numbers are for another
branch. The dev toolbar's `exit-*` scenarios show every result. Invites: `/invite/inv-exit`
(pending) and `/invite/inv-used`.

| Route                        | Screens                                                                 | Design               |
| ---------------------------- | ----------------------------------------------------------------------- | -------------------- |
| `/sign-in`, `/invite/:token` | Start your shift (email + code), wrong code, session ended, handed over | Exit-F01             |
| `/`                          | Ready to scan, checking, type receipt number, last check strip, tour    | Exit-F02, Exit-TOUR  |
| `/result/:checkId`           | Clear, flagged, large basket, random, mismatch, invalid (6 reasons)     | Exit-F02, ExitResult |
| `/check/:checkId/items`      | Checklist (flagged lines, or every line on a full check)                | Exit-F03, ExitTools  |
| `/check/:checkId/weigh`      | Keypad, within / outside tolerance                                      | Exit-F03, ExitTools  |
| `/check/:checkId/mismatch`   | Reasons and notes                                                       | Exit-F03             |
| `/shift`                     | Shift summary, hand over, end shift, take the tour again                | Exit-F01             |
| (state over every page)      | No connection · checks paused, reconnecting                             | Exit-F04             |

- **Connectivity** (`features/connection/controller.ts`, EX-10): heartbeat every 15 s; paused after
  two failed requests in a row, 20 s without an acknowledgement, or the browser going offline;
  retries every 5 s and returns by itself after one acknowledged heartbeat. No queue: the page under
  the no-connection screen stays mounted, so ticks and typed weights are kept, but nothing is sent.
- **Checks** (`features/check/store.ts`) live in memory for the shift only. Each result is recorded
  by the API call that made it; the contract has no "get check", so a reload returns to the scanner.
- Results use the fixed `--color-exit-*` tokens and never animate (BR-06, NF-30). Tablet sizes
  (834 × 1194) come from the `md:` breakpoint: 64 px result words, 420 px scan frame, 72 px keys.
