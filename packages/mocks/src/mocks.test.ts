import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { readMockConfig } from './config.ts';
import { OPERATIONS } from './generated/operations.ts';
import { OTP } from './handlers/platform.ts';
import { MOCKS } from './index.ts';
import { createMockServer } from './node.ts';
import { scenarioFromLocation, setScenario } from './scenarios.ts';
import { BRANCHES, CATALOGUE_PRODUCTS, fixtures, gs1CheckDigit, SHOPPER, STAFF } from './seed.ts';
import {
  auth,
  PAYMENT_SETTLE_MS,
  PENDING_TOO_LONG_MS,
  reportedUnknownBarcodes,
  resetState,
  settlePayment,
  storeActsOnRefund,
} from './state.ts';

const API = 'http://localhost:4000';
/** Port 9 (discard): nothing answers, so a passed-through request fails. Test-only, never a real host. */
const UNREACHABLE_API = 'https://127.0.0.1:9';
const server = createMockServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterAll(() => {
  server.close();
});
beforeEach(() => {
  resetState();
  setScenario('default');
});
afterEach(() => vi.useRealTimers());

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${API}${path}`, {
    method: 'POST',
    // Every app sends its device (sign-in codes are bound to it).
    headers: { 'Content-Type': 'application/json', 'X-Skipa-Device': 'mock.device', ...headers },
    body: JSON.stringify(body),
  });
const getJson = async <T>(res: Response): Promise<T> => (await res.json()) as T;

type Order = {
  id: string;
  status: string;
  receiptId: string | null;
  pendingTooLong: boolean;
  totalKobo: number;
  orderNumber: string;
};

async function placeOrder(key = crypto.randomUUID()): Promise<Order> {
  const res = await post(
    '/v1/orders',
    {
      sessionId: fixtures.checkIn.sessionId,
      items: [{ productId: fixtures.catalogue.products[0]?.id, quantity: 2 }],
      channel: 'card',
    },
    { 'Idempotency-Key': key },
  );
  expect(res.status).toBe(201);
  return getJson<Order>(res);
}

async function pay(orderId: string): Promise<void> {
  const res = await post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel: 'card' },
    { 'Idempotency-Key': crypto.randomUUID() },
  );
  expect(res.status).toBe(201);
}

const fetchOrder = async (id: string) => getJson<Order>(await fetch(`${API}/v1/orders/${id}`));

describe('handlers', () => {
  it('are built from contract operations, so paths cannot drift', () => {
    for (const m of MOCKS) expect(OPERATIONS[m.operationId]).toBeDefined();
  });
});

describe('payments: only the server marks an order Paid (SH-19, PY-02)', () => {
  it('is pending after Paystack hands back, then paid with a receipt once verified', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const order = await placeOrder();
    expect(order.totalKobo).toBe(80_000);
    await pay(order.id);
    expect((await fetchOrder(order.id)).status).toBe('pending');

    vi.setSystemTime(Date.now() + PAYMENT_SETTLE_MS);
    const paid = await fetchOrder(order.id);
    expect(paid.status).toBe('paid');
    expect(paid.receiptId).not.toBeNull();
    const receipt = await fetch(`${API}/v1/receipts/${paid.receiptId ?? ''}`);
    expect(receipt.status).toBe(200);
    expect(await getJson<{ receiptNumber: string }>(receipt)).toMatchObject({
      receiptNumber: paid.orderNumber.replace('SKP-', ''),
    });
  });

  it('payment-pending-long: stays pending and reports pendingTooLong after 2 minutes (PAY-007)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setScenario('payment-pending-long');
    const order = await placeOrder();
    await pay(order.id);
    vi.setSystemTime(Date.now() + PENDING_TOO_LONG_MS - 1_000);
    expect(await fetchOrder(order.id)).toMatchObject({ status: 'pending', pendingTooLong: false });
    vi.setSystemTime(Date.now() + 1_000);
    expect(await fetchOrder(order.id)).toMatchObject({ status: 'pending', pendingTooLong: true });
  });

  it('settlePayment: a late answer confirms a long-pending order and issues the receipt (P3)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setScenario('payment-pending-long');
    const order = await placeOrder();
    await pay(order.id);
    vi.setSystemTime(Date.now() + PENDING_TOO_LONG_MS);
    expect(await fetchOrder(order.id)).toMatchObject({ status: 'pending', pendingTooLong: true });
    expect(settlePayment(order.id)).toBe(true);
    const paid = await fetchOrder(order.id);
    expect(paid.status).toBe('paid');
    expect(paid.receiptId).not.toBeNull();
    // Only a pending order is settled.
    expect(settlePayment(order.id)).toBe(false);
  });

  it('storeActsOnRefund: the store approves, then records paying back, in order (P4)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const order = await placeOrder();
    await pay(order.id);
    vi.setSystemTime(Date.now() + PAYMENT_SETTLE_MS);
    const { receiptId } = await fetchOrder(order.id);
    const res = await post(
      `/v1/receipts/${receiptId ?? ''}/refund-requests`,
      { reason: 'charged_twice', clientRequestId: crypto.randomUUID() },
      { 'Idempotency-Key': crypto.randomUUID() },
    );
    expect(res.status).toBe(201);
    const { id } = await getJson<{ id: string }>(res);
    const mine = async () =>
      getJson<{ status: string; recordedByName: string | null }>(
        await fetch(`${API}/v1/me/refunds/${id}`),
      );
    expect((await mine()).status).toBe('requested');
    // Nothing to record before it is approved.
    expect(storeActsOnRefund(id, 'pay')).toBe(false);
    expect(storeActsOnRefund(id, 'approve')).toBe(true);
    expect((await mine()).status).toBe('approved');
    expect(storeActsOnRefund(id, 'pay')).toBe(true);
    expect(await mine()).toMatchObject({ status: 'paid', recordedByName: 'Bisi Kalu' });
    expect(storeActsOnRefund('no-such-refund', 'approve')).toBe(false);
  });

  it('payment-failed: the order fails and no receipt exists', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setScenario('payment-failed');
    const order = await placeOrder();
    await pay(order.id);
    vi.setSystemTime(Date.now() + PAYMENT_SETTLE_MS);
    expect(await fetchOrder(order.id)).toMatchObject({ status: 'failed', receiptId: null });
  });

  it('streams order.updated and receipt.issued over SSE in the API wire format', async () => {
    const order = await placeOrder();
    const events: { type: string; data: { type: string; data: { orderId: string } } }[] = [];
    const issued = await fetch(`${API}/v1/stream/tickets`, {
      method: 'POST',
      headers: { 'X-Skipa-Device': 'mock.device' },
    });
    const { ticket } = await getJson<{ ticket: string }>(issued);
    const source = new EventSource(
      `${API}/v1/stream?channels=order:${order.id}&ticket=${encodeURIComponent(ticket)}`,
    );
    const done = new Promise<void>((resolve) => {
      for (const type of ['order.updated', 'receipt.issued']) {
        source.addEventListener(type, (e) => {
          events.push({ type, data: JSON.parse((e as MessageEvent<string>).data) as never });
          if (events.length === 2) resolve();
        });
      }
    });
    await new Promise<void>((resolve) => {
      source.addEventListener(
        'open',
        () => {
          resolve();
        },
        { once: true },
      );
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    await pay(order.id);
    vi.setSystemTime(Date.now() + PAYMENT_SETTLE_MS);
    await post(`/v1/orders/${order.id}/verify`, undefined);
    await done;
    source.close();
    expect(events.map((e) => e.type)).toEqual(['order.updated', 'receipt.issued']);
    expect(events[1]?.data).toMatchObject({ type: 'receipt.issued', data: { orderId: order.id } });
  });
});

describe('Idempotency-Key (CS-03, PY-01)', () => {
  it('replays the first response for the same key: a double tap creates one order', async () => {
    const key = crypto.randomUUID();
    const first = await placeOrder(key);
    const second = await placeOrder(key);
    expect(second.id).toBe(first.id);
  });

  it('rejects a money-moving request without a key (SYS-400)', async () => {
    const res = await post('/v1/orders', {
      sessionId: fixtures.checkIn.sessionId,
      items: [],
      channel: 'card',
    });
    expect(res.status).toBe(400);
    expect(await getJson<{ error: { code: string } }>(res)).toMatchObject({
      error: { code: 'SYS-400' },
    });
  });
});

describe('scenarios', () => {
  it('server-error: SYS-500 with the short reference that matches X-Request-Id (ER-08)', async () => {
    setScenario('server-error');
    const res = await post('/v1/check-ins', { qrCode: 'QR-ADU-LKI-01' });
    const body = await getJson<{ error: { code: string; requestId: string; userMessage: string } }>(
      res,
    );
    expect(res.status).toBe(500);
    expect(body.error.code).toBe('SYS-500');
    const tail = (res.headers.get('X-Request-Id') ?? '').replace(/-/g, '').slice(-8);
    expect(body.error.requestId).toBe(`${tail.slice(0, 4)}-${tail.slice(4)}`);
  });

  it('offline: requests fail at the network level', async () => {
    setScenario('offline');
    await expect(fetch(`${API}/v1/orders/${fixtures.orderPending.id}`)).rejects.toThrow();
  });

  it.each([
    ['default', 'active', 'on'],
    ['branch-switched-off', 'switched_off', 'off'],
    ['payments-unavailable', 'payments_unavailable', 'payments_unavailable'],
  ] as const)('check-in in %s → %s', async (scenario, status, skipaStatus) => {
    setScenario(scenario);
    const res = await post('/v1/check-ins', { qrCode: 'QR-ADU-LKI-01' });
    expect(await getJson<{ status: string; branch: { skipaStatus: string } }>(res)).toMatchObject({
      status,
      branch: { skipaStatus },
    });
  });

  it('stores follow the API: one account per email, reasons for changes, go-live last (11.1)', async () => {
    auth.signIn('admin');
    const asAdmin = { 'X-Skipa-Client': 'admin/0.0.0' };
    const idem = () => ({ ...asAdmin, 'Idempotency-Key': crypto.randomUUID() });
    const store = {
      name: 'Ebeano Foods',
      legalName: 'Ebeano Foods Limited',
      plan: 'paid',
      headOfficeEmail: 'ops@ebeano.example',
    };
    const created = await getJson<{ id: string; status: string; platformFeeBps: number }>(
      await post('/v1/admin/organisations', store, idem()),
    );
    expect(created).toMatchObject({ status: 'onboarding', platformFeeBps: 200 });
    expect((await post('/v1/admin/organisations', store, idem())).status).toBe(409);
    const id = created.id;
    const patch = (body: unknown) =>
      fetch(`${API}/v1/admin/organisations/${id}`, {
        method: 'PATCH',
        headers: { ...asAdmin, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await patch({ status: 'paused', reason: 'ok' })).status).toBe(400);
    expect((await patch({ status: 'paused', reason: 'Head office asked' })).status).toBe(200);
    const step = (key: string) =>
      fetch(`${API}/v1/admin/organisations/${id}/onboarding/${key}`, {
        method: 'PUT',
        headers: { ...asAdmin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'done' }),
      });
    expect((await step('go_live_approved')).status).toBe(409);
    expect((await step('agreement_signed')).status).toBe(200);
    const checklist = await getJson<{ steps: { key: string; status: string }[] }>(
      await fetch(`${API}/v1/admin/organisations/${id}/onboarding`, { headers: asAdmin }),
    );
    expect(checklist.steps.slice(0, 2).map((s) => s.status)).toEqual(['done', 'now']);
  });

  it('the super admin’s emergency switch-off turns every store’s check-ins away (SA-05)', async () => {
    auth.signIn('admin');
    const asAdmin = { 'X-Skipa-Client': 'admin/0.0.0' };
    const switchPlatform = (enabled: boolean, confirmation: string) =>
      post(
        '/v1/admin/platform/switch',
        { enabled, reason: 'Paystack verification failing', confirmation },
        { ...asAdmin, 'Idempotency-Key': crypto.randomUUID() },
      );
    // The whole phrase, typed out.
    expect((await switchPlatform(false, 'SWITCH OFF')).status).toBe(400);
    expect((await switchPlatform(false, 'SWITCH OFF SKIPA')).status).toBe(200);
    for (const qrCode of ['QR-ADU-LKI-01', 'QR-HBR-VIC-01']) {
      const checkIn = await post('/v1/check-ins', { qrCode });
      expect(await getJson(checkIn)).toMatchObject({ status: 'switched_off' });
    }
    // Already off: SYS-409. On again: each branch follows its own switch.
    expect((await switchPlatform(false, 'SWITCH OFF SKIPA')).status).toBe(409);
    expect((await switchPlatform(true, '')).status).toBe(200);
    const checkIn = await post('/v1/check-ins', { qrCode: 'QR-HBR-VIC-01' });
    expect(await getJson(checkIn)).not.toMatchObject({ status: 'switched_off' });
  });

  it('shoppers stay masked unless this admin holds a grant for that shopper (RB-05)', async () => {
    auth.signIn('admin');
    const asAdmin = { 'X-Skipa-Client': 'admin/0.0.0' };
    const read = async (id: string, grant?: string) =>
      getJson<{ name: string; phone: string | null }>(
        await fetch(`${API}/v1/admin/shoppers/${id}`, {
          headers: {
            ...asAdmin,
            ...(grant === undefined ? {} : { 'X-Skipa-Access-Grant': grant }),
          },
        }),
      );
    expect(await read(SHOPPER.id)).toMatchObject({ name: 'A.', phone: null });
    // A reason under 10 characters is refused.
    const short = await post(
      '/v1/admin/personal-data-access',
      { subjectType: 'shopper', subjectId: SHOPPER.id, reason: 'ticket' },
      asAdmin,
    );
    expect(short.status).toBe(400);
    const res = await post(
      '/v1/admin/personal-data-access',
      { subjectType: 'shopper', subjectId: SHOPPER.id, reason: 'Support ticket T-1042' },
      asAdmin,
    );
    expect(res.status).toBe(201);
    const { grantToken } = await getJson<{ grantToken: string }>(res);
    expect(await read(SHOPPER.id, grantToken)).toMatchObject({
      name: SHOPPER.name,
      phone: '+2348031234471',
    });
    // The grant covers that shopper only.
    const others = await getJson<{ data: { id: string }[] }>(
      await fetch(`${API}/v1/admin/shoppers?receiptNumber=LK-04822`, { headers: asAdmin }),
    );
    const other = others.data[0]?.id ?? '';
    expect(other).not.toBe(SHOPPER.id);
    expect(await read(other, grantToken)).toMatchObject({ phone: null });
  });

  it('suspending a shopper needs a reason and happens once', async () => {
    auth.signIn('admin');
    const asAdmin = { 'X-Skipa-Client': 'admin/0.0.0' };
    const suspend = (reason: string) =>
      post(`/v1/admin/shoppers/${SHOPPER.id}/suspend`, { reason }, asAdmin);
    expect((await suspend('abuse')).status).toBe(400);
    expect((await suspend('Repeated chargeback abuse')).status).toBe(204);
    expect((await suspend('Repeated chargeback abuse')).status).toBe(409);
  });

  it('switching Skipa off in the dashboard turns check-ins at that branch away (SD-03)', async () => {
    auth.signIn('store', STAFF.store.email);
    const lekki = fixtures.checkIn.branch.branchId;
    const asStore = { 'X-Skipa-Client': 'store/0.0.0' };
    const off = await post(
      `/v1/store/branches/${lekki}/switch-off`,
      { reason: 'POS is down' },
      { ...asStore, 'Idempotency-Key': crypto.randomUUID() },
    );
    expect(await getJson(off)).toMatchObject({ skipaStatus: 'off' });
    const checkIn = await post('/v1/check-ins', { qrCode: 'QR-ADU-LKI-01' });
    expect(await getJson(checkIn)).toMatchObject({ status: 'switched_off' });
    // Ikeja is not the manager's branch.
    const ikeja = BRANCHES.find((b) => b.code === 'IK')?.branch.branchId ?? '';
    const refused = await post(
      `/v1/store/branches/${ikeja}/switch-off`,
      { reason: 'POS is down' },
      { ...asStore, 'Idempotency-Key': crypto.randomUUID() },
    );
    expect(refused.status).toBe(403);
    await post(
      `/v1/store/branches/${lekki}/switch-on`,
      { reason: 'Fixed' },
      { ...asStore, 'Idempotency-Key': crypto.randomUUID() },
    );
    const back = await post('/v1/check-ins', { qrCode: 'QR-ADU-LKI-01' });
    expect(await getJson(back)).toMatchObject({ status: 'active' });
  });

  it('a refund the shopper asks for reaches the store, and its decision and payment reach the shopper (AD-07)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const order = await placeOrder();
    await pay(order.id);
    vi.setSystemTime(Date.now() + PAYMENT_SETTLE_MS);
    const { receiptId } = await fetchOrder(order.id);
    const asked = await post(
      `/v1/receipts/${receiptId ?? ''}/refund-requests`,
      { reason: 'item_missing', clientRequestId: crypto.randomUUID() },
      { 'Idempotency-Key': crypto.randomUUID() },
    );
    const { id } = await getJson<{ id: string }>(asked);

    auth.signIn('store', STAFF.store.email);
    const asStore = { 'X-Skipa-Client': 'store/0.0.0' };
    const list = await fetch(`${API}/v1/store/refunds?status=requested`, { headers: asStore });
    expect((await getJson<{ data: { id: string }[] }>(list)).data.map((r) => r.id)).toContain(id);

    const act = (path: string, body: unknown) =>
      post(`/v1/store/refunds/${id}/${path}`, body, {
        ...asStore,
        'Idempotency-Key': crypto.randomUUID(),
      });
    // Not approved yet: nothing to record.
    expect(
      (await act('payment', { method: 'cash', paidAt: new Date().toISOString() })).status,
    ).toBe(409);
    expect(await getJson(await act('approve', {}))).toMatchObject({ status: 'approved' });
    const mine = () => fetch(`${API}/v1/me/refunds/${id}`).then((r) => getJson(r));
    expect(await mine()).toMatchObject({ status: 'approved' });
    // A bank transfer needs its reference (PAY-023).
    const noRef = await act('payment', {
      method: 'bank_transfer',
      paidAt: new Date().toISOString(),
    });
    expect(await getJson(noRef)).toMatchObject({ error: { code: 'PAY-023' } });
    await act('payment', {
      method: 'bank_transfer',
      paidAt: new Date().toISOString(),
      reference: 'GTB-889210',
    });
    expect(await mine()).toMatchObject({
      status: 'paid',
      paymentMethod: 'bank_transfer',
      recordedByName: STAFF.store.name,
    });
  });

  it('the store’s internal notes on a ticket never reach the shopper (HP-11)', async () => {
    auth.signIn('store', STAFF.store.email);
    const ticket = '0193a1f2-0000-7000-8000-0000000a7001';
    const asStore = { 'X-Skipa-Client': 'store/0.0.0' };
    const say = (body: string, internalNote: boolean) =>
      post(
        `/v1/support/tickets/${ticket}/messages`,
        { body, clientMessageId: crypto.randomUUID(), internalNote },
        { ...asStore, 'Idempotency-Key': crypto.randomUUID() },
      );
    await say('Paystack still says pending.', true);
    await say('We can see it confirming.', false);
    const bodies = async (headers: Record<string, string>) =>
      (
        await getJson<{ body: string }[]>(
          await fetch(`${API}/v1/support/tickets/${ticket}/messages`, { headers }),
        )
      ).map((m) => m.body);
    expect(await bodies(asStore)).toContain('Paystack still says pending.');
    const shopper = await bodies({ 'X-Skipa-Client': 'shopper/0.0.0' });
    expect(shopper).toContain('We can see it confirming.');
    expect(shopper).not.toContain('Paystack still says pending.');
  });

  it('Harbour Grocers checks in with its own brand', async () => {
    const res = await post('/v1/check-ins', { qrCode: 'QR-HBR-VIC-01' });
    expect(await getJson<{ branch: { brand: { primary: string } } }>(res)).toMatchObject({
      branch: { brand: { primary: '#B3400F' } },
    });
  });

  it.each([
    ['exit-clear', 'clear', null],
    ['exit-flagged', 'flagged', null],
    ['exit-invalid-used', 'invalid', 'already_used'],
    ['exit-invalid-other-branch', 'invalid', 'other_branch'],
  ] as const)('exit lookup in %s → %s', async (scenario, decision, invalidReason) => {
    setScenario(scenario);
    const res = await post(
      '/v1/exit/lookups',
      { receiptNumber: 'LK-04822' },
      { 'Idempotency-Key': crypto.randomUUID() },
    );
    expect(await getJson<{ decision: string; invalidReason: string | null }>(res)).toMatchObject({
      decision,
      invalidReason,
    });
  });

  it('scenario precedence: ?scenario= beats the stored one; unknown names are ignored', () => {
    expect(scenarioFromLocation('?scenario=exit-flagged', 'offline')).toBe('exit-flagged');
    expect(scenarioFromLocation('?scenario=nope', 'offline')).toBe('offline');
    expect(scenarioFromLocation('', null)).toBe('default');
  });
});

describe('sign-in', () => {
  const asExit = { 'X-Skipa-Client': 'exit/0.0.0' };

  it('refuses a sign-in code without the device, as the API does (AUTH-001)', async () => {
    const res = await fetch(`${API}/v1/auth/otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...asExit },
      body: JSON.stringify({
        destination: 'chidi.o@adunnimart.example',
        purpose: 'staff_sign_in',
        surface: 'exit',
      }),
    });
    expect(res.status).toBe(401);
    expect(await getJson<{ error: { code: string; message: string } }>(res)).toMatchObject({
      error: { code: 'AUTH-001', message: 'device token required' },
    });
  });

  it('staff session: 401 until the emailed code is verified (AD-04)', async () => {
    expect((await fetch(`${API}/v1/auth/session`, { headers: asExit })).status).toBe(401);
    const challenge = await getJson<{ challengeId: string; destinationMasked: string }>(
      await post('/v1/auth/otp', {
        destination: 'chidi.o@adunnimart.example',
        purpose: 'staff_sign_in',
        surface: 'exit',
      }),
    );
    expect(challenge.destinationMasked).toBe('c***@adunnimart.example');
    const wrong = await post('/v1/auth/otp/verify', {
      challengeId: challenge.challengeId,
      code: OTP.wrongCode,
    });
    expect(await getJson<{ error: { code: string } }>(wrong)).toMatchObject({
      error: { code: 'AUTH-002' },
    });
    expect(
      (await post('/v1/auth/otp/verify', { challengeId: challenge.challengeId, code: '482913' }))
        .status,
    ).toBe(200);
    const me = await fetch(`${API}/v1/auth/session`, { headers: asExit });
    expect(await getJson<{ name: string; role: string }>(me)).toMatchObject({
      name: 'Chidi O.',
      role: 'exit_checker',
      // The bar says "Exit · Lekki Phase 1".
      branches: [{ name: 'Lekki Phase 1', code: 'LK' }],
    });
  });
});

describe('unmocked and live operations', () => {
  it('an operation without a mock answers 501 MOCK-501, never invented data', async () => {
    const res = await fetch(`${API}/v1/auth/sessions`);
    expect(res.status).toBe(501);
    expect(await getJson<{ error: { code: string; message: string } }>(res)).toMatchObject({
      error: { code: 'MOCK-501', message: expect.stringContaining('listMySessions') as string },
    });
  });

  it('a tag switched to the live API passes through (here: nothing listens, so it fails)', async () => {
    const live = createMockServer(new Set(['Account']));
    server.close();
    live.listen({ onUnhandledFrame: 'bypass' });
    try {
      await expect(fetch(`${UNREACHABLE_API}/v1/me/stars`)).rejects.toThrow();
    } finally {
      live.close();
      server.listen({ onUnhandledFrame: 'error' });
    }
  });

  it('config: VITE_USE_MOCKS turns mocks on; unknown live tags are rejected', () => {
    expect(readMockConfig({ VITE_USE_MOCKS: 'true' }).enabled).toBe(true);
    expect(readMockConfig({}).enabled).toBe(false);
    expect([...readMockConfig({ VITE_MOCK_LIVE_TAGS: 'Shopping, Payments' }).liveTags]).toEqual([
      'Shopping',
      'Payments',
    ]);
    expect(() => readMockConfig({ VITE_MOCK_LIVE_TAGS: 'Shoping' })).toThrow(
      /unknown tags: Shoping/,
    );
  });
});

describe('Skipa home and shopper accounts (F1)', () => {
  const asShopper = { 'X-Skipa-Client': 'shopper/0.0.0' };

  async function code(purpose: string, destination = '+2348031234567') {
    const res = await post('/v1/auth/otp', { destination, purpose });
    return (await getJson<{ challengeId: string }>(res)).challengeId;
  }

  it('registers a shopper: code → registration token → register with consent → signed in', async () => {
    const challengeId = await code('shopper_register');
    const verified = await post('/v1/auth/otp/verify', { challengeId, code: '482160' });
    const { token } = await getJson<{ token: string }>(verified);
    expect(token).toMatch(/^reg\./);
    // A registration token is not a sign-in.
    expect((await fetch(`${API}/v1/me`, { headers: asShopper })).status).toBe(401);
    const reg = await post('/v1/auth/register', {
      registrationToken: token,
      name: 'Ngozi Adeyemi',
      email: 'ngozi@mail.example',
      privacyNoticeVersion: '2026-11',
      marketingConsent: false,
      emailReceipts: true,
    });
    expect(reg.status).toBe(201);
    const me = await getJson<{ name: string; phoneMasked: string; marketingConsent: boolean }>(
      await fetch(`${API}/v1/me`, { headers: asShopper }),
    );
    expect(me).toMatchObject({
      name: 'Ngozi Adeyemi',
      phoneMasked: '+234 *** *** 4567',
      marketingConsent: false,
    });
    // The token works once.
    const again = await post('/v1/auth/register', {
      registrationToken: token,
      name: 'Ngozi Adeyemi',
      privacyNoticeVersion: '2026-11',
      marketingConsent: false,
    });
    expect((await getJson<{ error: { code: string } }>(again)).error.code).toBe('AUTH-003');
  });

  it('locks a code after 5 wrong tries (AUTH-004)', async () => {
    const challengeId = await code('shopper_sign_in');
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await post('/v1/auth/otp/verify', { challengeId, code: OTP.wrongCode });
      codes.push((await getJson<{ error: { code: string } }>(res)).error.code);
    }
    expect(codes).toEqual(['AUTH-002', 'AUTH-002', 'AUTH-002', 'AUTH-002', 'AUTH-004', 'AUTH-004']);
  });

  it('searches stores by name or area, never by location', async () => {
    const all = await getJson<{ storeName: string }[]>(await fetch(`${API}/v1/stores`));
    expect(all).toHaveLength(3);
    const lekki = await getJson<{ branchName: string }[]>(await fetch(`${API}/v1/stores?q=lekki`));
    expect(lekki.map((s) => s.branchName)).toEqual(['Lekki Phase 1']);
    expect(await getJson<unknown[]>(await fetch(`${API}/v1/stores?q=Ajah`))).toEqual([]);
  });

  it('shows the seeded account only when signed in, and changes the avatar', async () => {
    const guest = await getJson<{ data: unknown[] }>(await fetch(`${API}/v1/me/receipts`));
    expect(guest.data).toEqual([]);
    const challengeId = await code('shopper_sign_in');
    await post('/v1/auth/otp/verify', { challengeId, code: '123456' });
    const mine = await getJson<{ data: { receiptNumber: string }[] }>(
      await fetch(`${API}/v1/me/receipts?limit=2`),
    );
    expect(mine.data.map((r) => r.receiptNumber)).toEqual(['LK-04822', 'VI-01377']);
    const patched = await fetch(`${API}/v1/me`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatar: 'ata' }),
    });
    expect(await getJson<{ avatar: string }>(patched)).toMatchObject({ avatar: 'ata' });
  });

  it('empty-states empties every list', async () => {
    setScenario('empty-states');
    expect(await getJson<unknown[]>(await fetch(`${API}/v1/stores`))).toEqual([]);
    expect(
      (await getJson<{ data: unknown[] }>(await fetch(`${API}/v1/me/support/tickets`))).data,
    ).toEqual([]);
  });
});

describe('scan and cart (F2)', () => {
  const SESSION = fixtures.checkIn.sessionId;
  const LK = fixtures.checkIn.branch.branchId;
  const byName = (name: string) => {
    const p = CATALOGUE_PRODUCTS.find((x) => x.name === name);
    if (p === undefined) throw new Error(name);
    return p;
  };
  const put = (items: unknown[]) =>
    fetch(`${API}/v1/sessions/${SESSION}/cart`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, clientUpdatedAt: new Date().toISOString() }),
    });
  type Quote = {
    totalKobo: number;
    itemCount: number;
    priceChanges: { productId: string; newPriceKobo: number }[];
    blocked: { productId: string; reason: string }[];
    limitExceeded: string | null;
  };

  it('serves a basket-sized catalogue with every product state, new barcodes check-digit valid', async () => {
    const cat = await getJson<{ products: { barcode: string; status: string }[] }>(
      await fetch(`${API}/v1/branches/${LK}/catalogue`),
    );
    expect(cat.products.length).toBeGreaterThan(20);
    expect(new Set(cat.products.map((p) => p.status))).toEqual(
      new Set(['available', 'till_only', 'category_off', 'price_updating', 'not_ready']),
    );
    for (const p of cat.products.slice(fixtures.catalogue.products.length))
      expect(gs1CheckDigit(p.barcode.slice(0, -1))).toBe(p.barcode.slice(-1));
  });

  it('quotes a cart: server prices, blocked items, limits', async () => {
    const rice = byName('Parboiled rice 5 kg');
    const paste = byName('Groundnut paste 340 g');
    const q = await getJson<Quote>(
      await put([
        { productId: rice.id, quantity: 2, expectedUnitPriceKobo: rice.priceKobo },
        { productId: paste.id, quantity: 1, expectedUnitPriceKobo: paste.priceKobo },
      ]),
    );
    expect(q).toMatchObject({ totalKobo: 1_960_000, itemCount: 2, priceChanges: [] });
    expect(q.blocked).toEqual([{ productId: paste.id, reason: 'price_updating' }]);
    expect(q.limitExceeded).toBeNull();
    const big = byName('Parboiled rice 25 kg');
    const over = await getJson<Quote>(await put([{ productId: big.id, quantity: 4 }]));
    expect(over.limitExceeded).toBe('value');
  });

  it('price-changed: the first line costs ₦250 more than when scanned', async () => {
    setScenario('price-changed');
    const rice = byName('Parboiled rice 5 kg');
    const q = await getJson<Quote>(
      await put([{ productId: rice.id, quantity: 1, expectedUnitPriceKobo: rice.priceKobo }]),
    );
    expect(q.priceChanges).toEqual([
      { productId: rice.id, oldPriceKobo: rice.priceKobo, newPriceKobo: rice.priceKobo + 25_000 },
    ]);
  });

  it('cart-limit lowers the limits at check-in; mid-visit scenarios fail the sync', async () => {
    setScenario('cart-limit');
    const session = await getJson<{ limits: { maxValueKobo: number; maxItems: number } }>(
      await post('/v1/check-ins', { qrCode: 'QR-ADU-LKI-01' }),
    );
    expect(session.limits).toEqual({ maxValueKobo: 2_000_000, maxItems: 10 });
    setScenario('switched-off-mid-visit');
    expect((await getJson<{ error: { code: string } }>(await put([]))).error.code).toBe('CART-002');
    setScenario('session-timed-out');
    expect((await getJson<{ error: { code: string } }>(await put([]))).error.code).toBe('CART-001');
  });

  it('keeps reported unknown barcodes once each, and ends a session', async () => {
    const item = {
      clientEventId: crypto.randomUUID(),
      barcode: '6151100054321',
      reason: 'not_found',
      typed: true,
      scannedAt: new Date().toISOString(),
    };
    for (let i = 0; i < 2; i++) {
      const res = await post(`/v1/sessions/${SESSION}/unknown-barcodes`, { items: [item] });
      expect(res.status).toBe(202);
    }
    expect(reportedUnknownBarcodes()).toEqual([item]);
    expect((await post(`/v1/sessions/${SESSION}/end`, {})).status).toBe(204);
  });
});

describe('exit checks (F4)', () => {
  const asExit = { 'X-Skipa-Client': 'exit/0.0.0' };
  type Decision = {
    checkId: string;
    decision: string;
    invalidReason: string | null;
    branchName?: string | null;
    receipt: { exitValidUntil?: string } | null;
    items: { orderItemId: string; flagged: boolean }[];
  };
  const lookup = async (body: Record<string, string>) => {
    const res = await post('/v1/exit/lookups', body, { 'Idempotency-Key': crypto.randomUUID() });
    return {
      status: res.status,
      body: await getJson<Decision & { error?: { code: string } }>(res),
    };
  };
  const complete = (checkId: string, body: unknown) =>
    post(`/v1/exit/checks/${checkId}/complete`, body, { 'Idempotency-Key': crypto.randomUUID() });

  it('a code that is not a Skipa receipt is EXIT-002', async () => {
    const { status, body } = await lookup({ qrPayload: 'QR-ADN-LKK-01' });
    expect(status).toBe(400);
    expect(body.error?.code).toBe('EXIT-002');
  });

  it('a flagged check completes only with every flagged line ticked (6.5)', async () => {
    setScenario('exit-flagged');
    const { body } = await lookup({ receiptNumber: 'LK-04812' });
    const flaggedIds = body.items.filter((i) => i.flagged).map((i) => i.orderItemId);
    expect(flaggedIds.length).toBeGreaterThan(0);
    expect((await complete(body.checkId, { result: 'match', tickedOrderItemIds: [] })).status).toBe(
      422,
    );
    const done = await complete(body.checkId, { result: 'match', tickedOrderItemIds: flaggedIds });
    expect(await getJson<{ result: string }>(done)).toMatchObject({ result: 'match' });
    // Closed: a second completion finds no open check.
    expect(
      (await complete(body.checkId, { result: 'match', tickedOrderItemIds: flaggedIds })).status,
    ).toBe(404);
  });

  it('an open check reads back as the lookup answered it, until it is completed', async () => {
    setScenario('exit-flagged');
    auth.signIn('exit');
    const { body } = await lookup({ receiptNumber: 'LK-04812' });
    const read = await fetch(`${API}/v1/exit/checks/${body.checkId}`, { headers: asExit });
    expect(await getJson(read)).toEqual(body);
    expect(body.receipt?.exitValidUntil).toBe('2026-11-25T14:32:10Z');
    expect(body.items[1]).toMatchObject({
      quantity: 2,
      unitPriceKobo: 980000,
      lineTotalKobo: 1960000,
    });
    const flaggedIds = body.items.filter((i) => i.flagged).map((i) => i.orderItemId);
    await complete(body.checkId, { result: 'match', tickedOrderItemIds: flaggedIds });
    const gone = await fetch(`${API}/v1/exit/checks/${body.checkId}`, { headers: asExit });
    expect(gone.status).toBe(404);
    expect((await getJson<{ error: { code: string } }>(gone)).error.code).toBe('EXIT-003');
  });

  it('a receipt for another branch names that branch (RCPT-005)', async () => {
    const { body } = await lookup({ receiptNumber: 'IK-01377' });
    expect(body).toMatchObject({
      decision: 'invalid',
      invalidReason: 'other_branch',
      branchName: 'Ikeja GRA',
    });
    setScenario('exit-invalid-other-branch');
    expect((await lookup({ receiptNumber: 'LK-04822' })).body.branchName).toBe('Ikeja GRA');
  });

  it('a weight outside tolerance makes every line a must-tick (EX-04)', async () => {
    setScenario('exit-large-basket');
    const { body } = await lookup({ receiptNumber: 'LK-04812' });
    const weigh = await post(`/v1/exit/checks/${body.checkId}/weight`, { actualWeightGrams: 8620 });
    expect(await getJson(weigh)).toMatchObject({ withinTolerance: false, requiresFullCheck: true });
    expect((await complete(body.checkId, { result: 'match', tickedOrderItemIds: [] })).status).toBe(
      422,
    );
    const all = body.items.map((i) => i.orderItemId);
    expect(
      (await complete(body.checkId, { result: 'match', tickedOrderItemIds: all })).status,
    ).toBe(200);
  });

  it('a mismatch needs a reason; the shift summary counts every check', async () => {
    const challenge = await getJson<{ challengeId: string }>(
      await post(
        '/v1/auth/otp',
        { destination: 'chidi.o@adunnimart.example', purpose: 'staff_sign_in', surface: 'exit' },
        { 'X-Skipa-Client': 'exit/0.0.0' },
      ),
    );
    await post('/v1/auth/otp/verify', { challengeId: challenge.challengeId, code: '482913' });
    await lookup({ receiptNumber: 'LK-04822' }); // clear
    await lookup({ receiptNumber: 'IK-01234' }); // other branch
    setScenario('exit-flagged');
    const { body } = await lookup({ receiptNumber: 'LK-04812' });
    const ids = body.items.map((i) => i.orderItemId);
    expect(
      (await complete(body.checkId, { result: 'mismatch', tickedOrderItemIds: ids })).status,
    ).toBe(400);
    const mm = await complete(body.checkId, {
      result: 'mismatch',
      tickedOrderItemIds: ids,
      mismatchReasons: ['extra_item'],
      notes: 'Second bottle in the bag',
    });
    expect(mm.status).toBe(200);
    const summary = await getJson(
      await fetch(`${API}/v1/exit/shift-summary`, { headers: { 'X-Skipa-Client': 'exit/0.0.0' } }),
    );
    expect(summary).toMatchObject({ checks: 3, clear: 1, invalid: 1, flagged: 1, mismatches: 1 });
  });

  it('a receipt paid in the shopper app clears once, then reads as already used', async () => {
    const order = await placeOrder();
    await post(
      `/v1/orders/${order.id}/payment-attempts`,
      { channel: 'card' },
      {
        'Idempotency-Key': crypto.randomUUID(),
      },
    );
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + PAYMENT_SETTLE_MS + 1);
    const paid = await getJson<Order>(await fetch(`${API}/v1/orders/${order.id}`));
    vi.useRealTimers();
    expect(paid.receiptId).not.toBeNull();
    const receipt = await getJson<{ exit: { qrPayload: string } }>(
      await fetch(`${API}/v1/receipts/${paid.receiptId ?? ''}`),
    );
    expect((await lookup({ qrPayload: receipt.exit.qrPayload })).body.decision).toBe('clear');
    expect((await lookup({ qrPayload: receipt.exit.qrPayload })).body).toMatchObject({
      decision: 'invalid',
      invalidReason: 'already_used',
    });
  });
});
