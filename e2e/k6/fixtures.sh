#!/usr/bin/env bash
# shellcheck disable=SC2016 # inline JavaScript keeps its $ (single quotes on purpose)
# Load-test fixtures on staging (AD §13.6): N shopper devices and one exit checker session,
# written to e2e/k6/.fixtures.json (git-ignored) for the k6 scripts.
#
# Why not through the API: a device registration is limited to 30 an hour per IP (AD §6.2), and
# staff sign in with emailed codes. So this mints them the way the API would: device rows inserted
# over SSH, tokens signed with the staging DEVICE_TOKEN_SECRET, and a session row for the seeded
# Ikeja GRA exit checker. Needs the lead's SSH access to staging and the SOPS age key. Staging only.
#
#   e2e/k6/fixtures.sh 5000            # 5,000 devices
#   e2e/k6/fixtures.sh 5000 --paystack # also the Paystack test key, for the webhook storm
set -euo pipefail

count="${1:-1000}"
host="${STAGING_SSH:-skipa-staging}" # ~/.ssh/config entry, infra/ansible/README.md
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
out="$here/.fixtures.json"
checker_email="${K6_CHECKER_EMAIL:-checker.ik@adunni.test}"

[[ "$count" =~ ^[0-9]+$ ]] || { echo "usage: $0 <device count> [--paystack]" >&2; exit 2; }

secrets="$(SOPS_AGE_KEY_FILE="${SOPS_AGE_KEY_FILE:-$HOME/.config/sops/age/keys.txt}" \
  sops -d --input-type dotenv --output-type dotenv "$root/infra/secrets/staging.sops.env")"
device_secret="$(grep '^DEVICE_TOKEN_SECRET=' <<<"$secrets" | cut -d= -f2-)"
paystack_secret=""
if [[ "${2:-}" == "--paystack" ]]; then
  paystack_secret="$(grep '^PAYSTACK_SECRET_KEY=' <<<"$secrets" | cut -d= -f2-)"
  [[ "$paystack_secret" == sk_test_* ]] || { echo "staging Paystack key is not a test key" >&2; exit 1; }
fi

psql() {
  ssh -o BatchMode=yes "$host" "cd /srv/skipa/compose && docker compose -f staging.yaml \
    --env-file /etc/skipa/compose-staging.env --env-file host.env --env-file release.env \
    exec -T postgres psql -U postgres -d skipa -v ON_ERROR_STOP=1 -qtA -c $(printf '%q' "$1")"
}

ids="$(psql "INSERT INTO devices (platform, app_version, browser)
  SELECT 'web', 'k6-load', 'k6' FROM generate_series(1, $count) RETURNING id")"

# 32 random bytes; the database keeps only the SHA-256 (AD §6.3). Expires in 6 hours.
session_token="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
session_hash="$(printf '%s' "$session_token" | openssl dgst -sha256 -hex | awk '{print $NF}')"
psql "INSERT INTO sessions (token_hash, subject_type, subject_id, surface, branch_id, exit_device_id,
    second_step_passed, idle_timeout_seconds, absolute_expires_at, user_agent)
  SELECT decode('$session_hash', 'hex'), 'user', u.id, 'exit', ub.branch_id,
    (SELECT id FROM exit_devices WHERE branch_id = ub.branch_id ORDER BY created_at LIMIT 1),
    true, 43200, now() + interval '6 hours', 'k6-load'
  FROM users u JOIN user_branches ub ON ub.user_id = u.id
  WHERE u.email = '$checker_email' AND u.role = 'exit_checker' AND u.status = 'active'
  LIMIT 1 RETURNING id" >/dev/null

DEVICE_SECRET="$device_secret" PAYSTACK_SECRET="$paystack_secret" SESSION_TOKEN="$session_token" \
  node -e '
    const { createHmac } = require("node:crypto");
    const secret = Buffer.from(process.env.DEVICE_SECRET, "base64");
    const ids = require("node:fs").readFileSync(0, "utf8").split("\n").filter((l) => /^[0-9a-f-]{36}$/.test(l));
    const devices = ids.map((id) => `${id}.${createHmac("sha256", secret).update(`device:${id}`).digest("base64url")}`);
    const fixtures = { createdAt: new Date().toISOString(), devices, exitSession: process.env.SESSION_TOKEN };
    if (process.env.PAYSTACK_SECRET) fixtures.paystackSecret = process.env.PAYSTACK_SECRET;
    process.stdout.write(JSON.stringify(fixtures));
  ' <<<"$ids" >"$out"
chmod 600 "$out"
echo "wrote $out: $count devices, an exit session for $checker_email (6 h)"
