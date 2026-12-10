// Branch peak (AD §13.6): 500 shoppers at once on one branch. Each checks in, syncs the cart
// every 30 s, orders once every 10 minutes and keeps an SSE stream open; the exit looks up
// receipts at the rate orders come out. Pass: p95 < 500 ms, exit lookup p95 < 2 s, host CPU
// < 70% (watch it with e2e/k6/host.sh). Decides VPS-3 or VPS-4 for production (AD-16).
//   pnpm k6:branch-peak                 (after e2e/k6/fixtures.sh 2500)
//   SHOPPERS=100 HOLD=5m pnpm k6:branch-peak
// Exit lookups use receipt numbers that do not exist: a paid receipt needs a card payment on
// Paystack's checkout page, which cannot be automated. The lookup still runs its full path
// (scope, branch, the check row written as "invalid").
import exec from 'k6/execution';
import { sleep } from 'k6';
import {
  createOrder,
  deviceToken,
  enter,
  exitLookup,
  fixtures,
  basket,
  holdStream,
  syncCart,
} from './lib.js';

const shoppers = Number(__ENV.SHOPPERS || 500);
const hold = __ENV.HOLD || '20m';
const ramp = __ENV.RAMP || '5m';
const qr = __ENV.QR_CODE || 'QR-IK-ENT-01';
const tripMinutes = Number(__ENV.TRIP_MINUTES || 10);

export const options = {
  scenarios: {
    shoppers: {
      executor: 'ramping-vus',
      stages: [
        { duration: ramp, target: shoppers },
        { duration: hold, target: shoppers },
        { duration: '1m', target: 0 },
      ],
      gracefulRampDown: '30s',
      exec: 'shop',
    },
    streams: {
      executor: 'ramping-vus',
      stages: [
        { duration: ramp, target: shoppers },
        { duration: hold, target: shoppers },
        { duration: '1m', target: 0 },
      ],
      gracefulRampDown: '70s',
      exec: 'stream',
    },
    exit: {
      executor: 'constant-arrival-rate',
      startTime: ramp,
      duration: hold,
      rate: Math.max(1, Math.round(shoppers / tripMinutes)),
      timeUnit: '1m',
      preAllocatedVUs: 5,
      maxVUs: 20,
      exec: 'exit',
    },
  },
  // Client-side, network included (see pilot.js); the server-side p95 comes from server-times.sh.
  thresholds: {
    'http_req_failed{scenario:shoppers}': ['rate<0.001'],
    'http_req_failed{scenario:exit}': ['rate<0.001'],
    'http_req_duration{scenario:shoppers}': ['p(95)<1500'],
    'http_req_duration{name:exit-lookup}': ['p(95)<2000'],
    'checks{scenario:shoppers}': ['rate>0.999'],
  },
  summaryTrendStats: ['med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  tags: { test: 'branch-peak' },
};

/** One shopping trip: about TRIP_MINUTES long, a cart sync every 30 s, then the order. */
export function shop() {
  const device = deviceToken();
  const store = enter(device, qr);
  if (!store) return;
  const items = basket(store.products);
  const syncs = tripMinutes * 2;
  sleep(Math.random() * 30); // spread the syncs of shoppers who arrived together
  for (let n = 1; n <= syncs; n++) {
    syncCart(
      device,
      store.sessionId,
      items.slice(0, Math.max(1, Math.ceil((items.length * n) / syncs))),
    );
    sleep(30);
  }
  createOrder(device, store.sessionId, items);
}

/** The shopper's open SSE connection, held a minute at a time (the app reconnects). */
export function stream() {
  const device = fixtures.devices[fixtures.devices.length - exec.vu.idInTest];
  holdStream(device, `device:${device.split('.')[0]}`, 60);
}

export function exit() {
  exitLookup(`IK-${String(90000 + Math.floor(Math.random() * 9999)).padStart(5, '0')}`);
}
