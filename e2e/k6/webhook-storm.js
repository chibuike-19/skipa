// Webhook storm (AD §13.6): 1,000 Paystack webhooks in 60 s, ten copies of each event, for 100
// orders. Pass: every webhook answered 200 quickly, each event stored once, and the queue drained
// within 2 minutes (check with `e2e/k6/drain.sh <start time>`, printed at the end).
// The events are signed with the staging Paystack TEST key (fixtures.sh N --paystack). Nobody paid
// these attempts, so the server's re-verify with Paystack finds them unpaid: no order becomes
// Paid. "One Paid per order" with real payments is the sandbox suite's P1/P8 (assisted).
import crypto from 'k6/crypto';
import exec from 'k6/execution';
import http from 'k6/http';
import { check } from 'k6';
import { API, createOrder, enter, fixtures, basket, startPayment } from './lib.js';

const orders = Number(__ENV.ORDERS || 100);
const total = Number(__ENV.WEBHOOKS || 1000);

export const options = {
  setupTimeout: '10m',
  scenarios: {
    storm: {
      executor: 'shared-iterations',
      iterations: total,
      vus: 50,
      maxDuration: '60s',
    },
  },
  thresholds: {
    'http_req_failed{name:webhook}': ['rate==0'],
    'http_req_duration{name:webhook}': ['p(95)<1500'],
  },
  summaryTrendStats: ['med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  tags: { test: 'webhook-storm' },
};

export function setup() {
  if (!fixtures.paystackSecret) throw new Error('run fixtures.sh N --paystack first');
  const attempts = [];
  for (let i = 0; i < orders; i++) {
    const device = fixtures.devices[fixtures.devices.length - 1 - i];
    const store = enter(device, __ENV.QR_CODE || 'QR-LK-ENT-01');
    if (!store) continue;
    const order = createOrder(device, store.sessionId, basket(store.products));
    const attempt = order && startPayment(device, order.id);
    if (attempt)
      attempts.push({
        reference: attempt.reference,
        amount: attempt.amountKobo,
        id: 7_000_000_000 + (Date.now() % 1_000_000) * 1000 + i,
      });
  }
  if (attempts.length === 0) throw new Error('no attempts started');
  return { attempts, start: new Date().toISOString() };
}

export default function (data) {
  const a = data.attempts[exec.scenario.iterationInTest % data.attempts.length];
  const body = JSON.stringify({
    event: 'charge.success',
    data: {
      id: a.id,
      status: 'success',
      reference: a.reference,
      amount: a.amount,
      currency: 'NGN',
      channel: 'card',
    },
  });
  const r = http.post(`${API}/v1/webhooks/paystack`, body, {
    headers: {
      'content-type': 'application/json',
      'x-paystack-signature': crypto.hmac('sha512', fixtures.paystackSecret, body, 'hex'),
    },
    tags: { name: 'webhook' },
  });
  check(r, { 'webhook 200': (x) => x.status === 200 });
}

export function teardown(data) {
  console.log(
    `storm started ${data.start} with ${data.attempts.length} attempts; now run: e2e/k6/drain.sh ${data.start}`,
  );
}
