# packages/mocks

**Owner:** frontend agent. Brief §5. Dev and tests only; never in a production bundle.

MSW 3 handlers that answer like the API in `api/openapi.v1.yaml`, so the apps are built before each
backend milestone lands. **Every handler response, in every scenario, is validated against the
contract** (`pnpm mocks:validate`, run in CI's `contract` job and by `pnpm test`).

| Path                                      | What                                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `fixtures/*.json`, `validate_fixtures.py` | The pack's fixtures, moved unchanged from `docs/architecture-pack/mocks/`                          |
| `src/generated/operations.ts`             | Operation index from the contract (`mocks:gen`; drift fails `mocks:validate`)                      |
| `src/handlers/*.ts`                       | Handlers, each built with `mock(operationId, …)` so method and path come from the contract         |
| `src/seed.ts`                             | Adunni Mart (LK, IK; pilot), Harbour Grocers (VI; paid), staff and shopper from the canvas samples |
| `src/state.ts`                            | In-memory orders/receipts/sign-ins; the realtime bus behind `GET /v1/stream`                       |
| `src/scenarios.ts`                        | Scenario list (`?scenario=` or the dev toolbar), with the milestone that builds each               |
| `src/config.ts`                           | `VITE_USE_MOCKS`, `LIVE_TAGS` and `VITE_MOCK_LIVE_TAGS`: tags served by the real API               |
| `src/browser.ts` / `src/node.ts`          | `startBrowserMocks(import.meta.env)` / `createMockServer()`                                        |

## Rules the handlers enforce

- **No invented data.** An operation with no mock yet answers **501 `MOCK-501`** naming the
  operation. Mocked so far: 46 of 177 (`mocks:validate` prints the count). Each milestone adds its
  area's handlers.
- **Only documented statuses.** A handler cannot return a status the operation doesn't list.
- **Idempotency.** Operations whose contract requires `Idempotency-Key` reject a missing key
  (SYS-400) and replay the first response for a repeated key, so a double tap gives one order.
- **Payment truth.** An order becomes Paid only in the mock "server" (`state.ts`), 4 s after the
  payment attempt; the stream then sends `order.updated` and `receipt.issued`. `Date` drives it,
  so Playwright's clock can fast-forward the 2-minute PAY-007 case.
- **Errors** use the contract envelope with the catalogue's status and user message
  (`@skipa/contracts/errors`), and a short reference matching `X-Request-Id`.
- **SSE** uses MSW's `sse()` against the app's real `EventSource`, in the API's wire format. Event
  data carries IDs only; apps refetch on each event (AD §8.2). Node needs
  `--experimental-eventsource` (set in the package scripts).

## Scenarios

`default`, `payment-success`, `payment-pending-long`, `payment-failed`, `payments-unavailable`,
`branch-switched-off`, `price-changed`, `cart-limit`, `receipt-used`, `receipt-exits`, `email-failed`, `switched-off-mid-visit`, `session-timed-out`,
`offline`, `server-error`, `exit-clear`, `exit-flagged`,
`exit-large-basket`, `exit-random`, `exit-mismatch`, `exit-invalid-used|expired|unpaid|other-branch`,
`exit-no-connection`, `refund-requested|awaiting-head-office|approved|declined|paid`.

`ticket-replied`: the store answers a new support ticket about 5 s after it opens.

Exit (F4): lookups answer by scenario, or from receipts paid in this tab (each has its own exit
code; it clears once, then reads as already used). Weigh, complete, shift summary, hand over and
invites (`inv-exit`, `inv-used`) follow the API's exit rules: random checks and weights outside
tolerance flag every line, and a check completes only with every flagged line ticked.

The catalogue is the pack fixture's three products plus a basket's worth from the canvas cart, one
in each status (`seed.ts`). The fixture's three barcodes have invalid GS1 check digits; the app
accepts any code the catalogue lists, so they still scan when typed.

## Contract gaps found while building (raised with the backend agent)

1. `checkIn` documents no 404, so an unknown or retired QR code has no documented answer. The
   mock returns 400 SYS-400.
2. CART-004 (cart limit) is HTTP 422, but `createOrder` documents no 422.
3. PAY-001 (payments unavailable) is HTTP 503, but `createOrder` and `startPayment` document no 503. The mock shows it through check-in (`status: payments_unavailable`), which is documented.
4. EXIT-007 (flagged items not all ticked) is HTTP 422, but `completeCheck` documents no 422. The
   mock answers 400 SYS-400 with "EXIT-007" in the message; the app never sends an incomplete check.
