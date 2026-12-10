# docs/runbooks

**Owner:** backend agent.

One runbook per critical alert (AD §10.5: acknowledge within 15 minutes, 08:00–22:00 WAT, and
critical alerts notify after hours too). The alert's link in the admin alert centre is
`/errors/<code>`; the runbook is `docs/runbooks/<code>.md`.

| Alert                           | What                                                                    | Raised by                                                  |
| ------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| [PAY-001](PAY-001.md)           | Payments unavailable: breaker open                                      | worker tick (30 s)                                         |
| [PAY-010](PAY-010.md)           | A payment did not match its order                                       | payment confirmation                                       |
| [PAY-012](PAY-012.md)           | Dispute evidence late, or < 8 h to the deadline; chargeback reserve low | `disputes.deadline_watch` (15 min)                         |
| [PAY-013](PAY-013.md)           | Payment success below 80% over 10 minutes                               | `monitoring.critical_watch` (1 min)                        |
| [PAY-014](PAY-014.md)           | A receipt without a successful payment                                  | `monitoring.critical_watch` (1 min)                        |
| [SYS-001](SYS-001.md)           | Database unreachable                                                    | API and worker logs, `/health/ready`                       |
| [SYS-004](SYS-004.md)           | WAL archive behind                                                      | `monitoring.backup_watch` (5 min)                          |
| [SYS-006](SYS-006.md)           | API 5xx above 5% for 5 minutes                                          | `monitoring.critical_watch` (1 min)                        |
| [SYS-007](SYS-007.md)           | Disk over 90%                                                           | `monitoring.critical_watch`, from `skipa-disk-check.timer` |
| [health-ready](health-ready.md) | `/health/ready` failing for 2 minutes                                   | Uptime Kuma, outside the server                            |
| [restore](restore.md)           | Restoring the database; the drill log                                   | —                                                          |

High-severity alerts with runbooks: [SYS-005](SYS-005.md) (backup or drill overdue).

## Every runbook assumes

```bash
ssh deploy@<server>
cd /srv/skipa/compose
dc() { docker compose -f staging.yaml --env-file /etc/skipa/compose-staging.env \
  --env-file host.env --env-file release.env "$@"; }
psql_() { dc exec -T postgres psql -U postgres -d skipa "$@"; }
```

Logs: Grafana (SSH tunnel to port 3000, AD §12.2) → Explore → Loki,
`{container=~".*api.*"} | json | code="PAY-010"`. Errors: GlitchTip, filtered by `code:`.

After an incident: acknowledge in the alert centre, write a line in the incident log of the
weekly ops note, and fix the runbook if it was wrong.
