// Super admin · Transactions and Shoppers (11.1, 11.3, RB-05), as apps/api transactions/service.ts
// (adminList, adminTrace) and identity/admin.ts (search, get, requestAccess, suspend).
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import {
  covers,
  grantAccess,
  normalisePhone,
  personById,
  personOut,
  salesOf,
  searchPeople,
  suspendPerson,
} from '../people.ts';
import { storeSales } from '../receipts.ts';
import { fixtures, ORG, SHOPPER, STAFF } from '../seed.ts';
import { adminGate } from './admin.ts';
import { storeRefunds } from '../state.ts';
import { listItem, salesPage, trace } from './receipts.ts';

/** A refund still to pay on this sale (requested or waiting for head office). */
const openRefund = (sale: { branchId: string; receiptNumber: string }): boolean => {
  const refund = storeRefunds
    .list([sale.branchId])
    .find((r) => r.receiptNumber === sale.receiptNumber);
  return refund !== undefined && refund.status !== 'paid' && refund.status !== 'declined';
};

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};
const ME = STAFF.admin.email;
/** The reason gate's minimum (PersonalDataAccessRequest.reason, SuspendShopper.reason). */
const REASON_MIN = 10;

const grantOf = (request: Request): string | null => request.headers.get('X-Skipa-Access-Grant');

const MISSING = '0193a1f2-0000-7000-8000-0000000fffff';

export const adminPeopleMocks: MockDefinition[] = [
  mock(
    'listTransactions',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const organisationId = url.searchParams.get('organisationId')?.trim() || null;
      return salesPage(url, (s) => organisationId === null || s.organisationId === organisationId);
    },
    [
      ADMIN,
      { ...ADMIN, query: { organisationId: ORG.harbour } },
      { ...ADMIN, query: { q: 'skp', status: 'paid', from: '2026-01-01' } },
      { ...ADMIN, query: { from: 'yesterday' } },
    ],
  ),

  mock(
    'getOrderTrace',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const sale = storeSales.all().find((s) => s.orderId === params.orderId);
      return sale === undefined
        ? apiError('SYS-404', 'no receipt for this order')
        : json(trace(sale) as never);
    },
    [
      { ...ADMIN, params: { orderId: fixtures.receipt.orderId } },
      { ...ADMIN, params: { orderId: MISSING } },
    ],
  ),

  mock(
    'searchShoppers',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const phoneText = url.searchParams.get('phone')?.trim() ?? '';
      const phone = phoneText === '' ? null : normalisePhone(phoneText);
      if (phone === undefined)
        return apiError('SYS-400', 'not a Nigerian phone number', {}, { field: 'phone' });
      const receiptNumber = url.searchParams.get('receiptNumber')?.trim() || null;
      const grant = grantOf(request);
      return json({
        data: searchPeople({ phone, receiptNumber }).map((p) =>
          personOut(p, covers(grant, ME, p.id), openRefund),
        ),
        nextCursor: null,
      });
    },
    [
      { ...ADMIN, query: { phone: '0803 123 4471' } },
      { ...ADMIN, query: { receiptNumber: fixtures.receipt.receiptNumber } },
      { ...ADMIN, query: { phone: '12345' } },
    ],
  ),

  mock(
    'getShopper',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const p = personById(params.shopperId ?? '');
      if (p === undefined) return apiError('SYS-404', 'no such shopper');
      return json(personOut(p, covers(grantOf(request), ME, p.id), openRefund));
    },
    [
      { ...ADMIN, params: { shopperId: SHOPPER.id } },
      { ...ADMIN, params: { shopperId: MISSING } },
    ],
  ),

  mock(
    'listShopperOrders',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const p = personById(params.shopperId ?? '');
      if (p === undefined) return apiError('SYS-404', 'no such shopper');
      // Where a shopper shops is personal data: only with a grant for them (RB-05, gap 84).
      if (!covers(grantOf(request), ME, p.id))
        return apiError('AUTH-005', 'open this shopper’s personal data first');
      return json({ data: salesOf(p.id).map(listItem), nextCursor: null });
    },
    [
      { ...ADMIN, params: { shopperId: SHOPPER.id } },
      { ...ADMIN, params: { shopperId: MISSING } },
    ],
  ),

  mock(
    'requestPersonalDataAccess',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ subjectType?: string; subjectId?: string; reason?: string }>(
        request,
      );
      const reason = body?.reason?.trim() ?? '';
      if (reason.length < REASON_MIN)
        return apiError('SYS-400', 'give a reason', {}, { field: 'reason' });
      // This app asks for one shopper at a time; store and order grants answer as the API would.
      if (body?.subjectType !== 'shopper' || body.subjectId === undefined)
        return apiError('SYS-400', 'a shopper grant needs its id', {}, { field: 'subjectId' });
      if (personById(body.subjectId) === undefined) return apiError('SYS-404', 'no such shopper');
      const grant = grantAccess(ME, body.subjectId);
      return json({ grantToken: grant.token, expiresAt: grant.expiresAt }, 201);
    },
    [
      {
        ...ADMIN,
        body: {
          subjectType: 'shopper',
          subjectId: SHOPPER.id,
          reason: 'Support ticket: T-LK-1038 charged twice',
        },
      },
      { ...ADMIN, body: { subjectType: 'shopper', subjectId: SHOPPER.id, reason: 'Ticket 1042' } },
    ],
  ),

  mock(
    'suspendShopper',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ reason?: string }>(request);
      if ((body?.reason?.trim() ?? '').length < REASON_MIN)
        return apiError('SYS-400', 'give a reason', {}, { field: 'reason' });
      const result = suspendPerson(params.shopperId ?? '');
      if (result === 'missing') return apiError('SYS-404', 'no such shopper');
      if (result === 'not-active') return apiError('SYS-409', 'the shopper is already suspended');
      return empty(204);
    },
    [
      {
        ...ADMIN,
        params: { shopperId: SHOPPER.id },
        body: { reason: 'Repeated chargeback abuse across stores' },
      },
      { ...ADMIN, params: { shopperId: MISSING }, body: { reason: 'Repeated chargeback abuse' } },
    ],
  ),
];
