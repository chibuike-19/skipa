// Super admin · Errors and monitoring and Support (Admin-A09: ER-09, ER-11, 11.1, HP-02, HP-13), as
// apps/api monitoring/routes.ts and support/routes.ts answer them. Everyone signed in to the admin
// reads; the API keeps writing platform FAQs to `admin.config` (the mocks have one super admin).
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import { errorSummaries, serviceHealth } from '../ops.ts';
import { getScenario } from '../scenarios.ts';
import { ORG, PLATFORM_FAQS } from '../seed.ts';
import { storeFaqs, storeSupport } from '../state.ts';
import { adminGate } from './admin.ts';
import { toStoreTicket } from './store.ts';

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};

/** support/service.ts DEFAULT_PAGE. */
const PAGE = 25;

const cursorOf = (index: number): string => btoa(String(index)).replace(/=+$/, '');
function indexOf(cursor: string | null): number | null {
  if (cursor === null || cursor === '') return 0;
  try {
    const n = Number(atob(cursor));
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

async function savePlatformFaq(request: Request, id: string | null): Promise<Response> {
  const denied = adminGate(request);
  if (denied !== null) return denied;
  const body = await readJson<{
    question?: string;
    answer?: string;
    keywords?: string[];
    screens?: string[];
    orderStates?: string[];
    offerSupport?: boolean;
    active?: boolean;
  }>(request);
  if (body?.question === undefined || body.answer === undefined)
    return apiError('SYS-400', 'question and answer are required');
  const saved = storeFaqs.save(PLATFORM_FAQS, id, {
    ...body,
    question: body.question,
    answer: body.answer,
  });
  if (saved === 'not-found') return apiError('SYS-404', 'no such FAQ');
  if ('field' in saved)
    return apiError(
      'SYS-400',
      `${saved.field} is too short or too long`,
      {},
      { field: saved.field },
    );
  return json(saved, id === null ? 201 : 200);
}

const FAQ_BODY = {
  question: 'Can I pay with a transfer?',
  answer: 'Not yet. Pay by card or USSD in the app, or at the till.',
  keywords: ['transfer', 'bank transfer'],
};

export const adminOpsMocks: MockDefinition[] = [
  mock(
    'listErrors',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const q = (k: string) => url.searchParams.get(k);
      const rows = errorSummaries(
        {
          from: q('from'),
          module: q('module'),
          organisationId: q('organisationId'),
          release: q('release'),
        },
        { empty: getScenario() === 'empty-states' },
      );
      if ('field' in rows) return apiError('SYS-400', rows.message, {}, { field: rows.field });
      return json(rows);
    },
    [
      ADMIN,
      { ...ADMIN, query: { module: 'pay', from: new Date(Date.now() - 86_400_000).toISOString() } },
      { ...ADMIN, query: { organisationId: ORG.adunni, from: '2026-12-01' } },
      { ...ADMIN, query: { release: 'shopper@1.4.2' } },
      { ...ADMIN, query: { module: 'payments' } },
    ],
  ),

  mock(
    'getServiceHealth',
    ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      return json(serviceHealth());
    },
    [ADMIN],
  ),

  mock(
    'listAllTickets',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const flag = url.searchParams.get('escalated');
      if (flag !== null && flag !== 'true' && flag !== 'false')
        return apiError('SYS-400', 'escalated is true or false', {}, { field: 'escalated' });
      const start = indexOf(url.searchParams.get('cursor'));
      if (start === null) return apiError('SYS-400', 'bad cursor', {}, { field: 'cursor' });
      const all =
        getScenario() === 'empty-states'
          ? []
          : storeSupport.all(flag === null ? null : flag === 'true');
      const page = all.slice(start, start + PAGE);
      return json({
        // The store's label stays in store views; the super admin's lists stay masked (RB-05).
        data: page.map((t) => {
          const ticket: Partial<ReturnType<typeof toStoreTicket>> = toStoreTicket(t);
          delete ticket.shopperLabel;
          return ticket;
        }),
        nextCursor: start + PAGE < all.length ? cursorOf(start + PAGE) : null,
      } as never);
    },
    [ADMIN, { ...ADMIN, query: { escalated: 'true' } }, { ...ADMIN, query: { escalated: 'no' } }],
  ),

  mock(
    'listPlatformFaqs',
    ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      return json(storeFaqs.list(PLATFORM_FAQS));
    },
    [ADMIN],
  ),

  mock('createPlatformFaq', ({ request }) => savePlatformFaq(request, null), [
    { ...ADMIN, body: FAQ_BODY },
    { ...ADMIN, body: { question: 'Hi', answer: 'No' } },
  ]),

  mock('updatePlatformFaq', ({ request, params }) => savePlatformFaq(request, params.faqId ?? ''), [
    {
      ...ADMIN,
      params: { faqId: '0193a1f2-9999-7000-8000-000000000004' },
      body: { ...FAQ_BODY, active: false },
    },
    { ...ADMIN, params: { faqId: '0193a1f2-9999-7000-8000-0000000000ff' }, body: FAQ_BODY },
  ]),
];
