// Skipa home (F1): store search, store pages, the shopper's receipts, visited stores, stars,
// Support tab conversations and Skipa FAQs (SH-F10, D-10–D-14).
import { openingToday } from '@skipa/domain/time';

import { apiError, json, mock, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import {
  BRANCHES,
  fixtures,
  ORG,
  SHOPPER_RECEIPTS,
  SHOPPER_TICKETS,
  type SeedBranch,
} from '../seed.ts';
import { auth, branchSwitchedOff, getOrder, issuedReceipts, ticketsOpened } from '../state.ts';
import { platformFaqs, shopperFaq, storeFaqs } from './support.ts';
import { shopperBrand } from '../branding.ts';

const empty = (): boolean => getScenario() === 'empty-states';

function skipaStatus(seed: SeedBranch): 'on' | 'off' {
  return branchSwitchedOff(seed.branch.branchId) ? 'off' : 'on';
}

function searchResult(seed: SeedBranch) {
  const b = seed.branch;
  const hours = openingToday(b.openingHours, new Date());
  return {
    branchId: b.branchId,
    organisationId: b.organisationId,
    storeName: b.storeName,
    branchName: b.branchName,
    area: b.area,
    latitude: b.latitude,
    longitude: b.longitude,
    openNow: hours.openNow,
    openingHoursToday: hours.today,
    skipaStatus: skipaStatus(seed),
    logoUrl: shopperBrand(seed).logoSquareUrl,
  };
}

const matches = (seed: SeedBranch, q: string): boolean => {
  const b = seed.branch;
  return [b.storeName, b.branchName, b.area, b.address]
    .join(' ')
    .toLowerCase()
    .includes(q.toLowerCase());
};

export const homeMocks: MockDefinition[] = [
  mock(
    'searchStores',
    ({ url }) => {
      if (empty()) return json([]);
      const q = (url.searchParams.get('q') ?? '').trim();
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 50) || 50, 50);
      return json(
        BRANCHES.filter((s) => q === '' || matches(s, q))
          .slice(0, limit)
          .map(searchResult),
      );
    },
    [{}, { query: { q: 'lekki' } }, { query: { q: 'Ajah' } }],
  ),

  mock(
    'listMyReceipts',
    ({ url }) => {
      if (empty()) return json({ data: [], nextCursor: null });
      // Guests see receipts issued on this device in this tab; registered shoppers their account.
      const seeded = auth.isSignedIn('shopper') ? [...SHOPPER_RECEIPTS] : [];
      const all = [...issuedReceipts(), ...seeded].sort((a, b) =>
        b.issuedAt.localeCompare(a.issuedAt),
      );
      const org = url.searchParams.get('organisationId');
      const byOrg = org === null ? all : all.filter((r) => storeOrg(r.storeName) === org);
      const limit = Number(url.searchParams.get('limit') ?? 20) || 20;
      return json({ data: byOrg.slice(0, limit), nextCursor: null });
    },
    [{}, { query: { limit: '2' } }],
  ),

  mock(
    'listVisitedStores',
    () => {
      if (!auth.isSignedIn('shopper')) return apiError('AUTH-001');
      if (empty()) return json([]);
      return json([
        {
          organisationId: ORG.adunni,
          storeName: 'Adunni Mart',
          logoUrl: BRANCHES[0]?.branch.brand.logoSquareUrl ?? null,
          lastVisitAt: SHOPPER_RECEIPTS[0].issuedAt,
          lastBranchId: BRANCHES[0]?.branch.branchId,
        },
        {
          organisationId: ORG.harbour,
          storeName: 'Harbour Grocers',
          logoUrl: BRANCHES[2]?.branch.brand.logoSquareUrl ?? null,
          lastVisitAt: SHOPPER_RECEIPTS[1].issuedAt,
          lastBranchId: BRANCHES[2]?.branch.branchId,
        },
      ]);
    },
    [{}],
  ),

  mock(
    'getStars',
    () => {
      if (!auth.isSignedIn('shopper')) return apiError('AUTH-001');
      const total = auth.shopper().starsTotal;
      const harbour = Math.min(12, total);
      return json({
        total,
        byStore: [
          { organisationId: ORG.adunni, storeName: 'Adunni Mart', stars: total - harbour },
          { organisationId: ORG.harbour, storeName: 'Harbour Grocers', stars: harbour },
        ],
        recent: [
          {
            delta: 1,
            reason: 'Visit',
            storeName: 'Adunni Mart',
            createdAt: SHOPPER_RECEIPTS[0].issuedAt,
          },
        ],
      });
    },
    [{}],
  ),

  mock(
    'listMyTickets',
    () => {
      if (empty()) return json({ data: [], nextCursor: null });
      // Tickets opened on this device (guests too), newest first; the seeded ones when signed in.
      const opened = ticketsOpened().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const seeded = auth.isSignedIn('shopper') ? [...SHOPPER_TICKETS] : [];
      return json({ data: [...opened, ...seeded], nextCursor: null });
    },
    [{}],
  ),

  mock(
    'listSuggestedFaqs',
    ({ url }) => {
      // With a branch: that store's questions first (HP-02), then Skipa's.
      const branchId = url.searchParams.get('branchId');
      const screen = url.searchParams.get('screen');
      const orderId = url.searchParams.get('orderId');
      const orderState = orderId === null ? null : (getOrder(orderId)?.status ?? null);
      return json(
        [
          ...(branchId === null ? [] : storeFaqs(branchId, screen, orderState)),
          ...platformFaqs(screen, orderState),
        ].map((f) => shopperFaq(f, branchId)),
      );
    },
    [
      {},
      { query: { screen: 'support' } },
      { query: { screen: 'scan', branchId: fixtures.checkIn.branch.branchId } },
    ],
  ),
];

function storeOrg(storeName: string): string | undefined {
  return BRANCHES.find((b) => b.branch.storeName === storeName)?.branch.organisationId;
}
