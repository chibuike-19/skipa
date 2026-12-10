# k6 load tests (AD §13.6)

Run from a laptop against staging, with SSH access to the staging host and the SOPS age key
(the fixtures are minted there; see `fixtures.sh`). Results go in `docs/perf-log.md`.

| Command                 | Scenario                                                                        | Fixtures                     |
| ----------------------- | ------------------------------------------------------------------------------- | ---------------------------- |
| `pnpm k6:pilot`         | Pilot day ×10: 4,000 orders across Lekki and Ikeja GRA in 1 h                   | `fixtures.sh 4500`           |
| `pnpm k6:branch-peak`   | 500 shoppers on Ikeja GRA: cart sync every 30 s, an order per 10 min, SSE, exit | `fixtures.sh 3000`           |
| `pnpm k6:webhook-storm` | 1,000 signed webhooks in 60 s, ten of each event; then `drain.sh <start>`       | `fixtures.sh 200 --paystack` |

While a test runs, `e2e/k6/host.sh <minutes>` samples the host's CPU (branch peak passes under 70%).

Every option is an environment variable at the top of each script (`DURATION`, `SHOPPERS`,
`HOLD`, `PAY_FRACTION`, `API_URL`, …). Fixtures expire with the exit session after 6 hours; the
device rows stay, marked `app_version = 'k6-load'`.

The platform-claim scenario (10,000 SSE connections and 50 orders/s) needs the rented VPS-4 box
and is not scripted yet.
