// Discovery, Shopping, Payments, Receipts, Refunds (shopper PWA).
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import {
  BRANCHES,
  branchById,
  CATALOGUE_CATEGORIES,
  CATALOGUE_PRODUCTS,
  fixtures,
  productById,
} from '../seed.ts';
import { shopperBrand } from '../branding.ts';
import * as db from '../state.ts';

const LK = fixtures.checkIn.branch.branchId;
/** `receipt-exits`: how long after paying the mocked exit check happens. */
export const RECEIPT_EXIT_AFTER_MS = 20_000;
const ORDER_ID = fixtures.orderPending.id;

function catalogueFor(branchId: string) {
  return {
    ...fixtures.catalogue,
    branchId,
    generatedAt: new Date().toISOString(),
    categories: CATALOGUE_CATEGORIES,
    products: CATALOGUE_PRODUCTS,
  };
}

/** Basket limits (5.3, CART-004). `cart-limit` lowers them so the screens are easy to reach. */
export function cartLimits(): { maxValueKobo: number; maxItems: number } {
  return getScenario() === 'cart-limit'
    ? { maxValueKobo: 2_000_000, maxItems: 10 }
    : fixtures.checkIn.limits;
}

/** `price-changed`: the store raised the first line's price by ₦250 since it was scanned. */
const PRICE_RISE_KOBO = 25_000;

interface CartLineInput {
  productId: string;
  quantity: number;
  expectedUnitPriceKobo?: number;
}

function quote(items: CartLineInput[]) {
  const lines = [];
  const priceChanges = [];
  const blocked = [];
  let itemCount = 0;
  let totalKobo = 0;
  for (const [i, item] of items.entries()) {
    const p = productById(item.productId);
    if (p === undefined) continue;
    if (p.status !== 'available') {
      blocked.push({ productId: p.id, reason: p.status });
      continue;
    }
    const unit = p.priceKobo + (getScenario() === 'price-changed' && i === 0 ? PRICE_RISE_KOBO : 0);
    if (item.expectedUnitPriceKobo !== undefined && item.expectedUnitPriceKobo !== unit)
      priceChanges.push({
        productId: p.id,
        oldPriceKobo: item.expectedUnitPriceKobo,
        newPriceKobo: unit,
      });
    lines.push({
      productId: p.id,
      name: p.name,
      quantity: item.quantity,
      unitPriceKobo: unit,
      lineTotalKobo: unit * item.quantity,
    });
    itemCount += item.quantity;
    totalKobo += unit * item.quantity;
  }
  const limits = cartLimits();
  const limitExceeded =
    totalKobo > limits.maxValueKobo ? 'value' : itemCount > limits.maxItems ? 'items' : null;
  return { lines, itemCount, totalKobo, priceChanges, blocked, limitExceeded };
}

const REFUND_STATES = {
  'refund-requested': { status: 'requested', needsHeadOffice: false },
  'refund-awaiting-head-office': { status: 'awaiting_head_office' },
  'refund-approved': { status: 'approved' },
  'refund-declined': {
    status: 'declined',
    declineReason: 'The rice was opened, so we can’t take it back.',
  },
  'refund-paid': {
    status: 'paid',
    paymentMethod: 'bank_transfer',
    paidAt: '2026-11-25T16:40:00Z',
    recordedByName: 'Bisi Kalu',
  },
} as const;

export const shoppingMocks: MockDefinition[] = [
  mock(
    'getBranchPublic',
    ({ params }) => {
      const seed = branchById(params.branchId ?? '');
      return seed === undefined
        ? apiError('SYS-404', 'unknown branch')
        : json({ ...seed.branch, brand: shopperBrand(seed) });
    },
    [{ params: { branchId: LK } }],
  ),

  mock(
    'checkIn',
    async ({ request }) => {
      const body = await readJson<{ qrCode?: string }>(request);
      const seed = BRANCHES.find((b) => b.qrCode === body?.qrCode);
      // The contract has no 404 for an unknown QR code (raised with the backend); 400 is the closest documented status.
      if (seed === undefined) return apiError('SYS-400', `unknown QR code ${body?.qrCode ?? ''}`);
      const scenario = getScenario();
      const status =
        scenario === 'branch-switched-off' || db.branchSwitchedOff(seed.branch.branchId)
          ? 'switched_off'
          : scenario === 'payments-unavailable'
            ? 'payments_unavailable'
            : 'active';
      const skipaStatus =
        status === 'switched_off'
          ? 'off'
          : status === 'payments_unavailable'
            ? 'payments_unavailable'
            : 'on';
      const sessionId = crypto.randomUUID();
      db.recordSession(sessionId, seed.branch.branchId);
      return json(
        {
          ...fixtures.checkIn,
          sessionId,
          branch: { ...seed.branch, brand: shopperBrand(seed), skipaStatus },
          status,
          limits: cartLimits(),
        },
        201,
      );
    },
    [
      { body: { qrCode: 'QR-ADU-LKI-01', entryPoint: 'store_qr' } },
      { body: { qrCode: 'QR-HBR-VIC-01' } },
    ],
  ),

  mock(
    'getCatalogue',
    ({ params, url }) => {
      const branchId = params.branchId ?? '';
      if (branchById(branchId) === undefined) return apiError('SYS-404', 'unknown branch');
      if (url.searchParams.get('sinceVersion') === String(fixtures.catalogue.version))
        return empty(304);
      return json(catalogueFor(branchId));
    },
    [
      { params: { branchId: LK } },
      { params: { branchId: LK }, query: { sinceVersion: String(fixtures.catalogue.version) } },
    ],
  ),

  mock(
    'syncCart',
    async ({ request }) => {
      const scenario = getScenario();
      if (scenario === 'switched-off-mid-visit') return apiError('CART-002');
      if (scenario === 'session-timed-out') return apiError('CART-001');
      const body = await readJson<{ items?: CartLineInput[] }>(request);
      if (!Array.isArray(body?.items)) return apiError('SYS-400', 'items are required');
      return json(quote(body.items));
    },
    [
      {
        params: { sessionId: fixtures.checkIn.sessionId },
        body: {
          items: [
            {
              productId: fixtures.catalogue.products[0]?.id ?? '',
              quantity: 2,
              expectedUnitPriceKobo: 40000,
            },
          ],
          clientUpdatedAt: '2026-11-30T10:00:00Z',
        },
      },
    ],
  ),

  mock(
    'reportUnknownBarcodes',
    async ({ request }) => {
      const body = await readJson<{ items?: db.UnknownBarcode[] }>(request);
      if (!Array.isArray(body?.items)) return apiError('SYS-400', 'items are required');
      db.recordUnknownBarcodes(body.items);
      return empty(202);
    },
    [
      {
        params: { sessionId: fixtures.checkIn.sessionId },
        body: {
          items: [
            {
              clientEventId: '0193a1f2-0000-7000-8000-0000000000e1',
              barcode: '6151100054321',
              reason: 'not_found',
              typed: true,
              scannedAt: '2026-11-30T10:00:00Z',
            },
          ],
        },
      },
    ],
  ),

  mock('endSession', () => empty(204), [{ params: { sessionId: fixtures.checkIn.sessionId } }]),

  mock(
    'createOrder',
    async ({ request }) => {
      const body = await readJson<{
        sessionId?: string;
        items?: { productId: string; quantity: number; expectedUnitPriceKobo?: number }[];
      }>(request);
      if (body?.sessionId === undefined || !Array.isArray(body.items) || body.items.length === 0) {
        return apiError('SYS-400', 'sessionId and at least one item are required');
      }
      // `price-changed`: the first line went up ₦250; an order still expecting the old price is
      // refused (CART-006), one that accepted the new price goes through.
      const priceOf = (productId: string, index: number, catalogue: number) =>
        catalogue + (getScenario() === 'price-changed' && index === 0 ? PRICE_RISE_KOBO : 0);
      const changed = body.items.some((line, i) => {
        const p = productById(line.productId);
        return (
          p !== undefined &&
          line.expectedUnitPriceKobo !== undefined &&
          line.expectedUnitPriceKobo !== priceOf(p.id, i, p.priceKobo)
        );
      });
      if (changed) return apiError('CART-006');
      // Orders are placed at the branch the session checked in at (Lekki for unknown sessions).
      const result = db.createOrder(db.sessionBranch(body.sessionId) ?? LK, body.items, priceOf);
      if (!result.ok)
        return apiError('SYS-400', `cart has a ${result.reason.replace('_', ' ')} product`);
      return json(result.order, 201);
    },
    [
      {
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f1' },
        body: {
          sessionId: fixtures.checkIn.sessionId,
          items: [
            {
              productId: fixtures.catalogue.products[0]?.id ?? '',
              quantity: 2,
              expectedUnitPriceKobo: 40000,
            },
          ],
          channel: 'card',
        },
      },
    ],
  ),

  mock(
    'getOrder',
    ({ params }) => {
      const order = db.getOrder(params.orderId ?? '');
      return order === undefined ? apiError('SYS-404', 'unknown order') : json(order);
    },
    [{ params: { orderId: ORDER_ID } }],
  ),

  mock(
    'startPayment',
    ({ params }) => {
      const order = db.getOrder(params.orderId ?? '');
      if (order === undefined) return apiError('SYS-404', 'unknown order');
      if (order.status !== 'created' && order.status !== 'pending' && order.status !== 'failed')
        return apiError('PAY-004');
      db.startPayment(order);
      const ref = `${order.orderNumber}-A1`;
      return json(
        {
          ...fixtures.paymentAttempt,
          attemptId: crypto.randomUUID(),
          reference: ref,
          amountKobo: order.totalKobo,
        },
        201,
      );
    },
    [
      {
        params: { orderId: ORDER_ID },
        body: { channel: 'card' },
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f2' },
      },
    ],
  ),

  mock(
    'nudgeVerify',
    ({ params }) => {
      const order = db.getOrder(params.orderId ?? '');
      return order === undefined ? apiError('SYS-404', 'unknown order') : json(order, 202);
    },
    [{ params: { orderId: ORDER_ID } }],
  ),

  mock(
    'getReceipt',
    ({ params }) => {
      let receipt = db.getReceipt(params.receiptId ?? '');
      if (receipt === undefined) return apiError('SYS-404', 'unknown receipt');
      // `receipt-exits`: the shopper walks through the exit about 20 s after paying.
      if (
        getScenario() === 'receipt-exits' &&
        Date.now() - Date.parse(receipt.issuedAt) > RECEIPT_EXIT_AFTER_MS
      )
        receipt = db.exitReceipt(receipt.id) ?? receipt;
      // `receipt-used`: the exit device has already scanned this code.
      return getScenario() === 'receipt-used'
        ? json({
            ...receipt,
            exit: { ...receipt.exit, status: 'used', usedAt: new Date().toISOString() },
          })
        : json(receipt);
    },
    [{ params: { receiptId: fixtures.receipt.id } }],
  ),

  mock(
    'emailReceipt',
    async ({ params, request }) => {
      if (getScenario() === 'email-failed') return apiError('SYS-500', 'email provider down');
      const body = await readJson<{ email?: string }>(request);
      const to = body?.email ?? db.auth.shopper().email;
      if (typeof to !== 'string' || to === '') return apiError('SYS-400', 'email is required');
      return db.emailReceipt(params.receiptId ?? '', to)
        ? empty(202)
        : apiError('RCPT-001', 'unknown receipt');
    },
    [
      {
        params: { receiptId: fixtures.receipt.id },
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f3' },
        body: { email: 'ada.n@mail.example' },
      },
    ],
  ),

  mock(
    'rateVisit',
    async ({ params, request }) => {
      const body = await readJson<{ score?: number; comment?: string }>(request);
      const score = body?.score;
      if (typeof score !== 'number' || score < 1 || score > 5)
        return apiError('SYS-400', 'score must be 1–5');
      const rating = { score, ...(body?.comment === undefined ? {} : { comment: body.comment }) };
      return db.rateReceipt(params.receiptId ?? '', rating)
        ? empty(204)
        : apiError('RCPT-001', 'unknown receipt');
    },
    [{ params: { receiptId: fixtures.receipt.id }, body: { score: 5, comment: 'Quick exit' } }],
  ),

  mock(
    'requestRefund',
    async ({ params, request }) => {
      const body = await readJson<Partial<db.RefundRequestInput>>(request);
      if (typeof body?.reason !== 'string' || typeof body.clientRequestId !== 'string')
        return apiError('SYS-400', 'reason and clientRequestId are required');
      const refund = db.requestRefund(params.receiptId ?? '', {
        ...body,
        reason: body.reason,
        clientRequestId: body.clientRequestId,
      });
      if (refund === undefined) return apiError('RCPT-001', 'unknown receipt');
      if (refund === 'exists') return apiError('SYS-409', 'a refund was already requested');
      return json(refund, 201);
    },
    [
      {
        params: { receiptId: fixtures.receipt.id },
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f4' },
        body: {
          reason: 'charged_twice',
          note: 'Two debits on my statement',
          clientRequestId: '0193a1f2-0000-7000-8000-0000000000c1',
        },
      },
    ],
  ),

  mock(
    'getMyRefund',
    ({ params }) => {
      const mine = db.getRefund(params.refundId ?? '');
      if (mine !== undefined) {
        const scenario = getScenario();
        const overrides =
          scenario in REFUND_STATES ? REFUND_STATES[scenario as keyof typeof REFUND_STATES] : {};
        return json({ ...mine, ...overrides });
      }
      if (params.refundId !== fixtures.refund.id) return apiError('SYS-404', 'unknown refund');
      const scenario = getScenario();
      const overrides =
        scenario in REFUND_STATES ? REFUND_STATES[scenario as keyof typeof REFUND_STATES] : {};
      return json({ ...fixtures.refund, ...overrides });
    },
    [{ params: { refundId: fixtures.refund.id } }],
  ),
];
