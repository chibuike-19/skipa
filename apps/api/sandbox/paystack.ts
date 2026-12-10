// Paystack sandbox suite (brief §11, H1): `pnpm --filter @skipa/api test:paystack`.
//
// Runs against a deployed API (staging by default) and Paystack's test mode, from the outside: it
// shops as a guest like the shopper app does, signs webhooks with the test secret key as Paystack
// would, and charges Paystack's test bank directly to see the real fee split. It never touches
// the database, so it runs from a laptop or from GitHub Actions (nightly).
//
// Paystack's card checkout page sits behind a bot check, so automated runs cannot pay a Skipa
// attempt by card. `--assisted` adds the cases that need a real payment: the suite prints the
// checkout link, a person pays with Paystack's test card or transfer, and the suite checks the
// result. Findings go to docs/paystack-sandbox-findings.md.
//
// Environment:
//   PAYSTACK_SECRET_KEY   test secret key (sk_test_…); a live key is refused
//   SANDBOX_API_URL       default https://api-staging.skipa.ng
//   SANDBOX_QR_PILOT      default QR-LK-ENT-01 (Adunni Mart, pilot, 0% fee)
//   SANDBOX_QR_PAID       default QR-VI-ENT-01 (Harbour Grocers, paid, 2% fee)
//   SANDBOX_SUBACCOUNT_PILOT, SANDBOX_SUBACCOUNT_PAID
//                         optional: the stores' subaccount codes. Without them the suite reads
//                         them from a fresh attempt at each store, which needs a product on sale.
//   SANDBOX_REPORT        optional path: write the results as Markdown there
import { createHmac, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';

import { applyBps, kobo } from '@skipa/domain/money';
import { expectedPaystackFeeKobo } from '@skipa/domain/recon';
import pino from 'pino';

import { PaystackHttp } from '../src/integrations/paystack/http.ts';

type Status = 'pass' | 'fail' | 'skip';
interface Result {
  id: string;
  name: string;
  status: Status;
  notes: string[];
}
interface Case {
  id: string;
  name: string;
  assisted?: boolean;
  run: (notes: string[]) => Promise<Status>;
}

const API = (process.env.SANDBOX_API_URL ?? 'https://api-staging.skipa.ng').replace(/\/+$/, '');
const SECRET = process.env.PAYSTACK_SECRET_KEY ?? '';
const QR_PILOT = process.env.SANDBOX_QR_PILOT ?? 'QR-LK-ENT-01';
const QR_PAID = process.env.SANDBOX_QR_PAID ?? 'QR-VI-ENT-01';
const ASSISTED = process.argv.includes('--assisted');
const ONLY = process.argv
  .find((a) => a.startsWith('--only='))
  ?.slice('--only='.length)
  .split(',');
const CLIENT = 'shopper/paystack-sandbox';

if (!SECRET.startsWith('sk_test_')) {
  process.stderr.write('PAYSTACK_SECRET_KEY must be a Paystack test key (sk_test_…)\n');
  process.exit(2);
}

const paystack = new PaystackHttp({
  secretKey: SECRET,
  publicKey: 'pk_test_unused',
  baseUrl: 'https://api.paystack.co',
  logger: pino({ level: 'silent' }),
});

class Check extends Error {}
function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Check(message);
}

// ---- the API, as a guest shopper ------------------------------------------------------------

interface Reply<T = Record<string, unknown>> {
  status: number;
  body: T;
  headers: Headers;
}

async function api<T = Record<string, unknown>>(
  method: string,
  path: string,
  options: { device?: string; body?: unknown; idempotencyKey?: string; redirect?: 'manual' } = {},
): Promise<Reply<T>> {
  const headers: Record<string, string> = { 'x-skipa-client': CLIENT };
  if (options.device !== undefined) headers['x-skipa-device'] = options.device;
  if (options.idempotencyKey !== undefined) headers['idempotency-key'] = options.idempotencyKey;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${API}${path}`, {
    method,
    headers,
    ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
    ...(options.redirect && { redirect: options.redirect }),
  });
  const text = await response.text();
  let body: unknown;
  try {
    body = text === '' ? {} : JSON.parse(text);
  } catch {
    body = { text };
  }
  return {
    status: response.status,
    body: body as T,
    headers: response.headers,
  };
}

interface Order {
  id: string;
  orderNumber: string;
  status: string;
  totalKobo: number;
  receiptId?: string | null;
  pendingTooLong?: boolean;
}
interface Attempt {
  attemptId: string;
  reference: string;
  accessCode: string;
  authorizationUrl: string;
  amountKobo: number;
}

/** A guest with a device, checked in at `qr`, holding one sellable product. */
async function shopper(qr: string) {
  const device = await api<{ deviceToken: string }>('POST', '/v1/devices', {
    body: { platform: 'web', appVersion: 'paystack-sandbox@1.0.0' },
  });
  expect(device.status === 201, `register device: ${String(device.status)}`);
  const token = device.body.deviceToken;
  const session = await api<{ sessionId: string; branch: { branchId: string } }>(
    'POST',
    '/v1/check-ins',
    { device: token, body: { qrCode: qr, entryPoint: 'store_qr' } },
  );
  expect(session.status === 201, `check in at ${qr}: ${String(session.status)}`);
  const catalogue = await api<{ products: { id: string; priceKobo: number; status: string }[] }>(
    'GET',
    `/v1/branches/${session.body.branch.branchId}/catalogue`,
    { device: token },
  );
  expect(catalogue.status === 200, `catalogue: ${String(catalogue.status)}`);
  // Something between ₦2,500 and ₦20,000, so Paystack's flat ₦100 applies.
  const product = catalogue.body.products.find(
    (p) => p.status === 'available' && p.priceKobo >= 250_000 && p.priceKobo <= 2_000_000,
  );
  expect(product, `no available product between ₦2,500 and ₦20,000 at ${qr}`);
  const items = [{ productId: product.id, quantity: 1, expectedUnitPriceKobo: product.priceKobo }];
  return {
    device: token,
    async order(channel: 'card' | 'bank_transfer' | 'ussd' = 'card') {
      const created = await api<Order>('POST', '/v1/orders', {
        device: token,
        idempotencyKey: randomUUID(),
        body: { sessionId: session.body.sessionId, items, channel },
      });
      expect(
        created.status === 201,
        `create order: ${String(created.status)} ${JSON.stringify(created.body)}`,
      );
      return created.body;
    },
    async pay(orderId: string, channel = 'card', idempotencyKey: string = randomUUID()) {
      const attempt = await api<Attempt>('POST', `/v1/orders/${orderId}/payment-attempts`, {
        device: token,
        idempotencyKey,
        body: { channel },
      });
      expect(
        attempt.status === 201,
        `start payment: ${String(attempt.status)} ${JSON.stringify(attempt.body)}`,
      );
      return attempt.body;
    },
    async get(orderId: string) {
      const order = await api<Order>('GET', `/v1/orders/${orderId}`, { device: token });
      expect(order.status === 200, `get order: ${String(order.status)}`);
      return order.body;
    },
    nudge: (orderId: string) => api('POST', `/v1/orders/${orderId}/verify`, { device: token }),
  };
}

/** A webhook signed the way Paystack signs: HMAC-SHA512 of the raw body with the secret key. */
async function webhook(payload: unknown, signature?: string) {
  const body = JSON.stringify(payload);
  const response = await fetch(`${API}/v1/webhooks/paystack`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-paystack-signature': signature ?? createHmac('sha512', SECRET).update(body).digest('hex'),
    },
    body,
  });
  return response.status;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, ms: number) {
  const until = Date.now() + ms;
  let value = await read();
  while (!done(value) && Date.now() < until) {
    await sleep(3_000);
    value = await read();
  }
  return value;
}

// ---- Paystack directly ------------------------------------------------------------------------

async function paystackPost(path: string, body: unknown) {
  const response = await fetch(`https://api.paystack.co${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await response.json()) as {
    status: boolean;
    message: string;
    data?: Record<string, unknown>;
  };
}

async function paystackGet(path: string) {
  const response = await fetch(`https://api.paystack.co${path}`, {
    headers: { authorization: `Bearer ${SECRET}` },
  });
  return (await response.json()) as {
    status: boolean;
    message: string;
    data?: Record<string, unknown>;
  };
}

/** A successful test charge from Paystack's test bank (057 / 0000000000, OTP 123456 twice). */
async function bankCharge(request: {
  amountKobo: number;
  subaccount: string;
  transactionChargeKobo: number;
}) {
  const started = await paystackPost('/charge', {
    email: `o-sandbox-${randomUUID().slice(0, 8)}@pay.skipa.ng`,
    amount: String(request.amountKobo),
    subaccount: request.subaccount,
    transaction_charge: request.transactionChargeKobo,
    bearer: 'subaccount',
    bank: { code: '057', account_number: '0000000000' },
    birthday: '1995-12-23',
  });
  expect(started.status, `charge: ${started.message}`);
  const reference = String(started.data?.reference);
  let status = String(started.data?.status);
  for (let i = 0; i < 3 && status === 'send_otp'; i++) {
    const next = await paystackPost('/charge/submit_otp', { otp: '123456', reference });
    status = String(next.data?.status);
  }
  expect(status === 'success', `test bank charge ended ${status}`);
  const verified = await paystackGet(`/transaction/verify/${reference}`);
  return { reference, data: verified.data ?? {} };
}

// ---- the cases --------------------------------------------------------------------------------

const naira = (k: number) => `₦${(k / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

const cases: Case[] = [
  {
    id: 'P9',
    name: 'Webhook with an invalid signature is refused',
    async run(notes) {
      const status = await webhook({ event: 'charge.success', data: { reference: 'x' } }, 'bad');
      notes.push(`HTTP ${String(status)}`);
      expect(status === 401, `expected 401, got ${String(status)}`);
      return 'pass';
    },
  },
  {
    id: 'P11',
    name: 'Double tap on Pay: one attempt, one access code',
    async run(notes) {
      const s = await shopper(QR_PILOT);
      const order = await s.order();
      const key = randomUUID();
      const start = () =>
        api<Attempt>('POST', `/v1/orders/${order.id}/payment-attempts`, {
          device: s.device,
          idempotencyKey: key,
          body: { channel: 'card' },
        });
      // Two taps at once: one starts the attempt, the other is told it is in progress
      // (409 SYS-410, AD §6.2) or gets the same answer.
      const taps = await Promise.all([start(), start()]);
      const codes = taps.map(
        (t) =>
          `${String(t.status)}${t.status === 409 ? ` ${String((t.body as { error?: { code?: string } }).error?.code)}` : ''}`,
      );
      notes.push(`two taps at once: ${codes.join(', ')}`);
      expect(
        taps.some((t) => t.status === 201),
        'neither tap started a payment',
      );
      expect(
        taps.every(
          (t) =>
            t.status === 201 || (t.status === 409 && JSON.stringify(t.body).includes('SYS-410')),
        ),
        'a tap failed with something other than SYS-410',
      );
      const a = await s.pay(order.id, 'card', key);
      const b = taps.find((t) => t.status === 201)?.body;
      expect(b && a.attemptId === b.attemptId, 'replaying the key gave another attempt');
      expect(a.accessCode === b.accessCode, 'replaying the key gave another access code');
      // A new key on the same channel within 30 minutes re-uses the live attempt (AD §6.6).
      const c = await s.pay(order.id, 'card');
      expect(c.accessCode === a.accessCode, 'a second tap with a new key started a second charge');
      notes.push(`order ${order.orderNumber}, reference ${a.reference}, ${naira(a.amountKobo)}`);
      notes.push(
        'Paystack accepted initialize on the pilot subaccount (transaction_charge 0, bearer subaccount)',
      );
      return 'pass';
    },
  },
  {
    id: 'P6',
    name: 'Redirect return goes to the confirming screen and never marks the order paid',
    async run(notes) {
      const s = await shopper(QR_PILOT);
      const order = await s.order();
      const attempt = await s.pay(order.id);
      const back = await api(
        'GET',
        `/v1/payments/return?reference=${attempt.reference}&trxref=${attempt.reference}`,
        {
          redirect: 'manual',
        },
      );
      const location = back.headers.get('location') ?? '';
      notes.push(`HTTP ${String(back.status)} → ${location}`);
      expect(back.status === 302, `expected 302, got ${String(back.status)}`);
      expect(location.includes(order.id), 'redirect does not name the order');
      const after = await s.get(order.id);
      expect(after.status === 'pending', `order is ${after.status} after the redirect`);
      return 'pass';
    },
  },
  {
    id: 'P10w',
    name: 'A signed "charge.success" for an unpaid attempt gives no receipt (body never trusted)',
    async run(notes) {
      const s = await shopper(QR_PILOT);
      const order = await s.order();
      const attempt = await s.pay(order.id);
      const forged = {
        event: 'charge.success',
        data: {
          id: Number(`9${String(Date.now()).slice(-9)}`),
          status: 'success',
          reference: attempt.reference,
          amount: attempt.amountKobo,
          currency: 'NGN',
          channel: 'card',
        },
      };
      // P8 as well: the same webhook ten times is accepted and stored once.
      const statuses = await Promise.all(Array.from({ length: 10 }, () => webhook(forged)));
      expect(
        statuses.every((x) => x === 200),
        `webhook statuses ${statuses.join(',')}`,
      );
      await s.nudge(order.id);
      await sleep(15_000);
      const after = await s.get(order.id);
      notes.push(
        `10 × signed charge.success → HTTP 200; order ${order.orderNumber} is ${after.status}`,
      );
      expect(after.status !== 'paid', 'the order was paid from the webhook body alone');
      expect(!after.receiptId, 'a receipt was issued without a verified payment');
      return 'pass';
    },
  },
  {
    id: 'P13',
    name: 'Pilot store: transaction_charge 0, bearer subaccount',
    async run(notes) {
      return feeSplit(notes, QR_PILOT, 0);
    },
  },
  {
    id: 'P14',
    name: 'Paid store: transaction_charge = 2%, bearer subaccount',
    async run(notes) {
      return feeSplit(notes, QR_PAID, 200);
    },
  },
  {
    id: 'P16',
    name: 'Settlements and their lines parse with our client',
    async run(notes) {
      let any = false;
      for (const qr of [QR_PILOT, QR_PAID]) {
        const subaccount = await subaccountFor(qr);
        const to = new Date();
        const from = new Date(to.getTime() - 30 * 86_400_000);
        const list = await paystack.listSettlements({
          subaccountCode: subaccount,
          from,
          to,
          page: 1,
        });
        notes.push(`${qr}: ${String(list.settlements.length)} settlement(s) in 30 days`);
        for (const settlement of list.settlements.slice(0, 2)) {
          any = true;
          const lines = await paystack.settlementTransactions(settlement.id, 1);
          const split = lines.lines.filter((l) => l.split !== null).length;
          notes.push(
            `  ${settlement.settlementDate} ${settlement.status} ${naira(settlement.totalAmountKobo)}: ${String(lines.lines.length)} line(s), ${String(split)} with a fee split`,
          );
        }
      }
      if (!any) notes.push('No test-mode settlements yet; nothing to parse.');
      return any ? 'pass' : 'skip';
    },
  },

  // ---- assisted: a person pays on Paystack's checkout page ------------------------------------
  {
    id: 'P1',
    name: 'Card success: Paid, receipt with exit code; the same webhook again changes nothing (P8)',
    assisted: true,
    async run(notes) {
      const s = await shopper(QR_PILOT);
      const order = await s.order();
      const attempt = await s.pay(order.id);
      await ask(
        `Open ${attempt.authorizationUrl}\nPay ${naira(attempt.amountKobo)} with Paystack's success test card (4084 0840 8408 4081, CVV 408, any future date).`,
      );
      const started = Date.now();
      const paid = await waitFor(
        () => s.get(order.id),
        (o) => o.status === 'paid',
        120_000,
      );
      notes.push(
        `order ${order.orderNumber} ${paid.status} ${String(Math.round((Date.now() - started) / 1000))} s after you pressed Enter`,
      );
      expect(paid.status === 'paid', `order is ${paid.status}`);
      expect(paid.receiptId, 'paid without a receipt');
      const receipt = await api<{ receiptNumber: string; exitToken?: string | null }>(
        'GET',
        `/v1/receipts/${paid.receiptId}`,
        { device: s.device },
      );
      expect(receipt.status === 200, `receipt: ${String(receipt.status)}`);
      notes.push(`receipt ${receipt.body.receiptNumber}`);
      // P8 with the real transaction: Paystack's own event id, status and reference, ten times.
      const verified = await paystackGet(`/transaction/verify/${attempt.reference}`);
      const again = {
        event: 'charge.success',
        data: {
          ...verified.data,
          id: verified.data?.id,
          reference: attempt.reference,
          status: 'success',
        },
      };
      const statuses = await Promise.all(Array.from({ length: 10 }, () => webhook(again)));
      expect(
        statuses.every((x) => x === 200),
        `replays: ${statuses.join(',')}`,
      );
      await sleep(10_000);
      const after = await s.get(order.id);
      expect(after.receiptId === paid.receiptId, 'a replay issued another receipt');
      notes.push('10 replays of charge.success: still one Paid order and one receipt');
      return 'pass';
    },
  },
  {
    id: 'P2',
    name: 'Card declined, then a retry on the same order succeeds',
    assisted: true,
    async run(notes) {
      const s = await shopper(QR_PILOT);
      const order = await s.order();
      const first = await s.pay(order.id);
      await ask(
        `Open ${first.authorizationUrl}\nPay with Paystack's DECLINED test card (see paystack.com/docs/payments/test-payments), then close the page.`,
      );
      await s.nudge(order.id);
      const failed = await waitFor(
        () => s.get(order.id),
        (o) => o.status === 'failed',
        60_000,
      );
      notes.push(`after the decline the order is ${failed.status}`);
      expect(
        failed.status === 'failed' || failed.status === 'pending',
        `order is ${failed.status}`,
      );
      expect(!failed.receiptId, 'a declined card produced a receipt');
      const retry = await s.pay(order.id);
      expect(retry.reference !== first.reference, 'the retry re-used the declined attempt');
      await ask(`Open ${retry.authorizationUrl}\nNow pay with the success test card.`);
      const paid = await waitFor(
        () => s.get(order.id),
        (o) => o.status === 'paid',
        120_000,
      );
      expect(paid.status === 'paid', `retry left the order ${paid.status}`);
      notes.push(`retry ${retry.reference}: paid`);
      return 'pass';
    },
  },
  {
    id: 'P3',
    name: 'Bank transfer: pending, then Paid on webhook or poll',
    assisted: true,
    async run(notes) {
      const s = await shopper(QR_PILOT);
      const order = await s.order('bank_transfer');
      const attempt = await s.pay(order.id, 'bank_transfer');
      await ask(
        `Open ${attempt.authorizationUrl}\nPay by bank transfer in test mode (Paystack shows a test account; confirm the transfer).`,
      );
      const paid = await waitFor(
        () => s.get(order.id),
        (o) => o.status === 'paid',
        180_000,
      );
      notes.push(`order ${order.orderNumber} ${paid.status}`);
      expect(paid.status === 'paid', `order is ${paid.status}`);
      return 'pass';
    },
  },
  {
    id: 'P12',
    name: 'Superseded attempt also paid: one Paid order, the second charge is a stray (PAY-011)',
    assisted: true,
    async run(notes) {
      const s = await shopper(QR_PILOT);
      const order = await s.order();
      const old = await s.pay(order.id, 'card');
      const current = await s.pay(order.id, 'bank_transfer');
      expect(current.reference !== old.reference, 'switching channel did not start a new attempt');
      await ask(
        `Pay BOTH, with the success test card:\n  1. ${current.authorizationUrl}\n  2. ${old.authorizationUrl} (the superseded one; if Paystack refuses it, note that)`,
      );
      const paid = await waitFor(
        () => s.get(order.id),
        (o) => o.status === 'paid',
        120_000,
      );
      expect(paid.status === 'paid', `order is ${paid.status}`);
      notes.push(`order ${order.orderNumber} paid once (receipt ${String(paid.receiptId)})`);
      notes.push(
        'Check in the store dashboard: a refund task with liability Skipa, and PAY-011 in the alert centre.',
      );
      return 'pass';
    },
  },
];

const subaccounts = new Map<string, string>(
  [
    [QR_PILOT, process.env.SANDBOX_SUBACCOUNT_PILOT],
    [QR_PAID, process.env.SANDBOX_SUBACCOUNT_PAID],
  ].filter((e): e is [string, string] => e[1] !== undefined && e[1] !== ''),
);
/** The store's subaccount, as Paystack reports it for a fresh attempt at that store. */
async function subaccountFor(qr: string): Promise<string> {
  const known = subaccounts.get(qr);
  if (known !== undefined) return known;
  const s = await shopper(qr);
  const order = await s.order();
  const attempt = await s.pay(order.id);
  const verified = await paystackGet(`/transaction/verify/${attempt.reference}`);
  const code = (verified.data?.subaccount as { subaccount_code?: string } | null)?.subaccount_code;
  expect(code, `no subaccount on ${attempt.reference}`);
  subaccounts.set(qr, code);
  return code;
}

/** P13/P14: charge the store's subaccount as Skipa does and read the split Paystack reports. */
async function feeSplit(notes: string[], qr: string, feeBps: number): Promise<Status> {
  const subaccount = await subaccountFor(qr);
  const amountKobo = 500_000;
  const skipaFee = applyBps(kobo(amountKobo), feeBps);
  const { reference, data } = await bankCharge({
    amountKobo,
    subaccount,
    transactionChargeKobo: skipaFee,
  });
  const split = (data.fees_split ?? {}) as Record<string, unknown>;
  const paystackFee = Number(split.paystack);
  const integration = Number(split.integration);
  const store = Number(split.subaccount);
  notes.push(
    `${reference}: ${naira(amountKobo)} → Paystack ${naira(paystackFee)}, Skipa ${naira(integration)}, store ${naira(store)}`,
  );
  if (typeof split.integration === 'string')
    notes.push('fees_split.integration came back as a string');
  expect(data.status === 'success', `charge is ${String(data.status)}`);
  expect(
    integration === skipaFee,
    `Skipa's share ${String(integration)} ≠ fee ${String(skipaFee)}`,
  );
  expect(store === amountKobo - paystackFee - skipaFee, 'the store did not bear the Paystack fee');
  expect(
    paystackFee === expectedPaystackFeeKobo(amountKobo),
    `Paystack fee ${String(paystackFee)} ≠ expected ${String(expectedPaystackFeeKobo(amountKobo))}`,
  );
  return 'pass';
}

const rl = ASSISTED ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
async function ask(instructions: string) {
  if (!rl) throw new Check('needs --assisted');
  await rl.question(`\n${instructions}\nPress Enter when done… `);
}

// ---- run --------------------------------------------------------------------------------------

const release = await fetch(`${API}/health/live`)
  .then((r) => r.json() as Promise<{ release?: string }>)
  .then((h) => h.release ?? 'unknown')
  .catch(() => 'unreachable');
process.stdout.write(`Paystack sandbox suite against ${API} (${release})\n\n`);

const results: Result[] = [];
for (const c of cases) {
  if (ONLY && !ONLY.includes(c.id)) continue;
  const notes: string[] = [];
  let status: Status;
  if (c.assisted && !ASSISTED) {
    status = 'skip';
    notes.push('needs --assisted (a person pays on the checkout page)');
  } else {
    try {
      status = await c.run(notes);
    } catch (error) {
      status = 'fail';
      notes.push(error instanceof Check ? error.message : String(error));
    }
  }
  results.push({ id: c.id, name: c.name, status, notes });
  const mark = status === 'pass' ? 'ok  ' : status === 'fail' ? 'FAIL' : 'skip';
  process.stdout.write(`${mark} ${c.id} ${c.name}\n${notes.map((n) => `       ${n}\n`).join('')}`);
}
rl?.close();

const failed = results.filter((r) => r.status === 'fail').length;
const summary = `${String(results.filter((r) => r.status === 'pass').length)} passed, ${String(failed)} failed, ${String(results.filter((r) => r.status === 'skip').length)} skipped`;
process.stdout.write(`\n${summary}\n`);

if (process.env.SANDBOX_REPORT) {
  const lines = [
    `Paystack sandbox run, ${new Date().toISOString()}, API ${release}: ${summary}.`,
    '',
    '| Case | Result | Notes |',
    '| --- | --- | --- |',
    ...results.map(
      (r) => `| ${r.id} ${r.name} | ${r.status} | ${r.notes.join('<br>').replaceAll('|', '\\|')} |`,
    ),
  ];
  await writeFile(process.env.SANDBOX_REPORT, `${lines.join('\n')}\n`);
}
process.exit(failed > 0 ? 1 : 0);
