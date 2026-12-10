// Pilot day ×10 (AD §13.6): 4,000 orders a day across the two pilot branches, compressed into
// one hour. Pass: p95 < 500 ms and no errors.
//   pnpm k6:pilot                       (after e2e/k6/fixtures.sh 4500)
//   DURATION=10m pnpm k6:pilot          a shorter run at the same rate
// PAY_FRACTION (default 0.1) of the orders also start a Paystack test-mode attempt; every
// attempt calls Paystack's initialize, so the default keeps 4,000 orders from sending 4,000
// requests to Paystack's sandbox in an hour.
import { sleep } from 'k6';
import {
  createOrder,
  deviceToken,
  enter,
  getOrder,
  basket,
  startPayment,
  syncCart,
} from './lib.js';

const duration = __ENV.DURATION || '60m';
const minutes = Number(duration.replace(/m$/, ''));
const ordersPerHour = Number(__ENV.ORDERS_PER_HOUR || 4000);
const payFraction = Number(__ENV.PAY_FRACTION || 0.1);
const branches = (__ENV.QR_CODES || 'QR-LK-ENT-01,QR-IK-ENT-01').split(',');

export const options = {
  scenarios: {
    shoppers: {
      executor: 'constant-arrival-rate',
      rate: Math.round(ordersPerHour / 60),
      timeUnit: '1m',
      duration,
      preAllocatedVUs: 100,
      maxVUs: 400,
    },
  },
  // Measured from the client, so these include the network (~350 ms from Lagos through
  // Cloudflare to Gravelines). AD §13.6's p95 < 500 ms is judged on the server: server-times.sh.
  thresholds: {
    http_req_failed: ['rate==0'],
    'http_req_duration{name:check-in}': ['p(95)<1500'],
    'http_req_duration{name:catalogue}': ['p(95)<1500'],
    'http_req_duration{name:cart-sync}': ['p(95)<1500'],
    'http_req_duration{name:order-create}': ['p(95)<1500'],
    'http_req_duration{name:order-get}': ['p(95)<1500'],
    // Includes Paystack's initialize: reported, not part of the pass mark.
    'http_req_duration{name:payment-start}': ['p(95)<5000'],
    checks: ['rate==1'],
  },
  summaryTrendStats: ['med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  tags: { test: 'pilot', minutes: String(minutes) },
};

export default function () {
  const device = deviceToken();
  const store = enter(device, branches[Math.floor(Math.random() * branches.length)]);
  if (!store) return;
  const items = basket(store.products);
  // The shopper scans for a while: the app syncs the cart as it changes.
  for (let n = 1; n <= 3; n++) {
    sleep(3 + Math.random() * 7);
    syncCart(device, store.sessionId, items.slice(0, Math.ceil((items.length * n) / 3)));
  }
  const order = createOrder(device, store.sessionId, items);
  if (!order) return;
  getOrder(device, order.id);
  if (Math.random() < payFraction) {
    startPayment(device, order.id);
    sleep(2);
    getOrder(device, order.id);
  }
}
