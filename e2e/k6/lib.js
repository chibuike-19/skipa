// Shared by the k6 scenarios (AD §13.6). Plain k6 JavaScript: no build step.
import exec from 'k6/execution';
import http from 'k6/http';
import { check, fail } from 'k6';

export const API = (__ENV.API_URL || 'https://api-staging.skipa.ng').replace(/\/+$/, '');
export const fixtures = JSON.parse(open(__ENV.FIXTURES || './.fixtures.json'));

/** A distinct pre-minted device for each iteration across the whole test. */
export function deviceToken() {
  const i = exec.scenario.iterationInTest;
  if (i >= fixtures.devices.length)
    fail(`ran out of devices at iteration ${i}: run fixtures.sh with a larger count`);
  return fixtures.devices[i];
}

function headers(device, extra) {
  return Object.assign(
    { 'content-type': 'application/json', 'x-skipa-client': 'shopper/k6-load' },
    device ? { 'x-skipa-device': device } : {},
    extra || {},
  );
}

/** One line per failed request, so a run says why (status, error code). */
export function explain(r, label) {
  if (r.status >= 200 && r.status < 300) return;
  let code = '';
  try {
    code = r.json('error.code') || '';
  } catch (_) {
    code = String(r.error || '');
  }
  console.warn(`${label}: ${r.status} ${code}`);
}

export function post(path, body, device, name, extra) {
  return http.post(`${API}${path}`, JSON.stringify(body), {
    headers: headers(device, extra),
    tags: { name },
  });
}

export function put(path, body, device, name) {
  return http.put(`${API}${path}`, JSON.stringify(body), {
    headers: headers(device),
    tags: { name },
  });
}

export function get(path, device, name) {
  return http.get(`${API}${path}`, { headers: headers(device), tags: { name } });
}

/** Check in at `qr` and load the catalogue: the products a shopper may scan. */
export function enter(device, qr) {
  const checkIn = post('/v1/check-ins', { qrCode: qr, entryPoint: 'store_qr' }, device, 'check-in');
  explain(checkIn, 'check-in');
  if (!check(checkIn, { 'check-in 201': (r) => r.status === 201 })) return undefined;
  const session = checkIn.json();
  const catalogue = get(`/v1/branches/${session.branch.branchId}/catalogue`, device, 'catalogue');
  explain(catalogue, 'catalogue');
  if (!check(catalogue, { 'catalogue 200': (r) => r.status === 200 })) return undefined;
  const products = catalogue
    .json('products')
    .filter((p) => p.status === 'available' && p.priceKobo > 0 && p.priceKobo <= 2_000_000);
  if (products.length === 0) fail(`no products on sale at ${qr}`);
  return { sessionId: session.sessionId, branchId: session.branch.branchId, products };
}

/** A basket of 3–12 lines, as a shopper builds one: under the cart limit (₦150,000, 30 items). */
export function basket(products) {
  const lines = 3 + Math.floor(Math.random() * 10);
  const chosen = new Map();
  let total = 0;
  let count = 0;
  for (let i = 0; i < lines; i++) {
    const p = products[Math.floor(Math.random() * products.length)];
    const quantity = 1 + Math.floor(Math.random() * 3);
    if (chosen.has(p.id) || total + p.priceKobo * quantity > 10_000_000 || count + quantity > 25)
      continue;
    total += p.priceKobo * quantity;
    count += quantity;
    chosen.set(p.id, { productId: p.id, quantity, expectedUnitPriceKobo: p.priceKobo });
  }
  if (chosen.size === 0) {
    const p = products.reduce((a, b) => (a.priceKobo <= b.priceKobo ? a : b));
    chosen.set(p.id, { productId: p.id, quantity: 1, expectedUnitPriceKobo: p.priceKobo });
  }
  return [...chosen.values()];
}

export function syncCart(device, sessionId, items) {
  const r = put(
    `/v1/sessions/${sessionId}/cart`,
    { items, clientUpdatedAt: new Date().toISOString() },
    device,
    'cart-sync',
  );
  explain(r, 'cart-sync');
  check(r, { 'cart-sync 2xx': (x) => x.status >= 200 && x.status < 300 });
}

export function createOrder(device, sessionId, items) {
  const r = post('/v1/orders', { sessionId, items, channel: 'card' }, device, 'order-create', {
    'idempotency-key': crypto.randomUUID(),
  });
  explain(r, 'order-create');
  if (!check(r, { 'order-create 201': (x) => x.status === 201 })) return undefined;
  return r.json();
}

/** Starts a Paystack test-mode attempt (Paystack's initialize is called once per attempt). */
export function startPayment(device, orderId) {
  const r = post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel: 'card' },
    device,
    'payment-start',
    { 'idempotency-key': crypto.randomUUID() },
  );
  explain(r, 'payment-start');
  check(r, { 'payment-start 201': (x) => x.status === 201 });
  return r.status === 201 ? r.json() : undefined;
}

export function getOrder(device, orderId) {
  const r = get(`/v1/orders/${orderId}`, device, 'order-get');
  explain(r, 'order-get');
  check(r, { 'order-get 200': (x) => x.status === 200 });
}

/** Counted in a separate metric: a held SSE connection, not a request with a latency. */
export function holdStream(device, channel, seconds) {
  return http.get(`${API}/v1/stream?channels=${channel}`, {
    headers: headers(device, { accept: 'text/event-stream' }),
    timeout: `${seconds}s`,
    tags: { name: 'stream' },
    responseCallback: http.expectedStatuses(0, 200),
  });
}

export function exitLookup(receiptNumber) {
  const r = http.post(`${API}/v1/exit/lookups`, JSON.stringify({ receiptNumber }), {
    headers: {
      'content-type': 'application/json',
      'x-skipa-client': 'exit/k6-load',
      authorization: `Bearer ${fixtures.exitSession}`,
      'idempotency-key': crypto.randomUUID(),
    },
    tags: { name: 'exit-lookup' },
  });
  explain(r, 'exit-lookup');
  check(r, { 'exit-lookup 200': (x) => x.status === 200 });
}
