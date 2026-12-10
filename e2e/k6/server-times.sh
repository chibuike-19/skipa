#!/usr/bin/env bash
# shellcheck disable=SC2016 # inline JavaScript keeps its $ (single quotes on purpose)
# Server-side request times on staging for a load-test window, from the API's own request log
# (`http.request` lines, duration_ms = Fastify's elapsed time). From Lagos a request to staging
# spends ~350 ms on the network (Cloudflare Amsterdam, then Gravelines), so k6's own numbers
# measure the trip; AD §13.6's p95 < 500 ms is judged here.
#   e2e/k6/server-times.sh 2026-12-10T02:00:00Z [2026-12-10T03:00:00Z]
set -euo pipefail
since="${1:?usage: $0 <since ISO> [until ISO]}"
until="${2:-}"
host="${STAGING_SSH:-skipa-staging}" # ~/.ssh/config entry, infra/ansible/README.md
ssh -o BatchMode=yes "$host" "cd /srv/skipa/compose && docker compose -f staging.yaml \
  --env-file /etc/skipa/compose-staging.env --env-file host.env --env-file release.env \
  logs --no-log-prefix --since $(printf '%q' "$since") ${until:+--until $(printf '%q' "$until")} api" 2>/dev/null |
  node -e '
    const rows = new Map();
    for (const line of require("node:fs").readFileSync(0, "utf8").split("\n")) {
      if (!line.includes("\"http.request\"")) continue;
      let r; try { r = JSON.parse(line); } catch { continue; }
      if (r.route.startsWith("GET /health")) continue;
      const row = rows.get(r.route) ?? { t: [], s: {} };
      row.t.push(r.duration_ms);
      const k = r.status >= 500 ? "5xx" : r.status >= 400 ? `${r.status} ${r.code ?? ""}`.trim() : "ok";
      row.s[k] = (row.s[k] ?? 0) + 1;
      rows.set(r.route, row);
    }
    const q = (t, p) => t[Math.min(t.length - 1, Math.ceil((p / 100) * t.length) - 1)];
    const all = [];
    console.log("route".padEnd(48), "n".padStart(7), "p50".padStart(6), "p95".padStart(6), "p99".padStart(6), "max".padStart(6), " statuses");
    for (const [route, { t, s }] of [...rows].sort((a, b) => b[1].t.length - a[1].t.length)) {
      t.sort((a, b) => a - b); all.push(...t);
      console.log(route.padEnd(48), String(t.length).padStart(7), ...[50, 95, 99].map((p) => String(q(t, p)).padStart(6)), String(t.at(-1)).padStart(6), "", JSON.stringify(s));
    }
    all.sort((a, b) => a - b);
    if (all.length) console.log("all".padEnd(48), String(all.length).padStart(7), ...[50, 95, 99].map((p) => String(q(all, p)).padStart(6)), String(all.at(-1)).padStart(6));
  '
