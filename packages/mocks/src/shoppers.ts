// Registered shoppers who have paid at Adunni Mart (ST-09), as apps/api transactions storeShoppers:
// visits counted at the branches in scope, stars held at the store, named by first name and last
// initial. 64 shoppers at Lekki and Ikeja, so head office's list runs to a second page.
import { BRANCHES, SHOPPER } from './seed.ts';

export interface MockStoreShopper {
  id: string;
  name: string;
  /** Paid visits per branch. */
  visits: Record<string, number>;
  stars: number;
  lastVisitAt: string;
  /** First paid visit at the store. */
  firstVisitAt: string;
  /** Stars earned since the 1st of this month. */
  starsThisMonth: number;
}

const LK = BRANCHES[0]?.branch.branchId ?? '';
const IK = BRANCHES[1]?.branch.branchId ?? '';

const FIRST = [
  'Ngozi',
  'Tunde',
  'Halima',
  'Kemi',
  'Ibrahim',
  'Chioma',
  'Sola',
  'Bisi',
  'Emeka',
  'Funmi',
  'Yusuf',
  'Amaka',
  'Dayo',
  'Zainab',
  'Femi',
  'Ifeoma',
  'Musa',
  'Tolu',
  'Obinna',
  'Aisha',
  'Segun',
  'Nneka',
  'Kunle',
  'Hauwa',
  'Chidi',
  'Lola',
  'Bayo',
  'Uche',
  'Rukky',
  'Gbenga',
  'Ebere',
  'Sani',
];
const LAST = ['A.', 'B.', 'E.', 'O.', 'M.', 'S.', 'K.', 'N.'];

function seed(): MockStoreShopper[] {
  const now = Date.now();
  const out: MockStoreShopper[] = [
    {
      // The seeded shopper (Ada Nwosu): the one the shopper app signs in as.
      id: SHOPPER.id,
      name: 'Ada N.',
      visits: { [LK]: 9, [IK]: 2 },
      stars: 10,
      lastVisitAt: new Date(now - 26 * 3_600_000).toISOString(),
      firstVisitAt: new Date(now - 70 * 86_400_000).toISOString(),
      starsThisMonth: 3,
    },
  ];
  for (let i = 0; i < 63; i++) {
    const lk = i % 3 === 2 ? 0 : 1 + ((i * 7) % 40);
    const ik = i % 3 === 0 ? 0 : 1 + ((i * 5) % 12);
    const visits = lk + ik;
    out.push({
      id: `0193a1f2-0000-7000-8000-0000000d${String(1000 + i).padStart(4, '0')}`,
      name: `${FIRST[i % FIRST.length] ?? 'Shopper'} ${LAST[i % LAST.length] ?? ''}`.trim(),
      visits: { ...(lk > 0 ? { [LK]: lk } : {}), ...(ik > 0 ? { [IK]: ik } : {}) },
      // One star per paid and exited visit, a day at most; a few visits refunded or not exited.
      stars: Math.max(0, visits - (i % 4)),
      lastVisitAt: new Date(now - ((i * 9) % 300) * 3_600_000).toISOString(),
      // Every fifth shopper is new this week; the rest started over the last three months.
      firstVisitAt: new Date(
        now - (i % 5 === 0 ? 1 + (i % 6) : 10 + ((i * 11) % 80)) * 86_400_000,
      ).toISOString(),
      starsThisMonth: Math.min(Math.max(0, visits - (i % 4)), 1 + (i % 6)),
    });
  }
  return out;
}

let shoppers = seed();

export function resetStoreShoppers(): void {
  shoppers = seed();
}

export const PAGE = 50;

/** Visits at these branches, most visits first (the API's order), stars within the range. */
export function listStoreShoppers(
  branchIds: readonly string[],
  range: { min: number | null; max: number | null },
): { shopper: MockStoreShopper; visits: number }[] {
  return shoppers
    .map((shopper) => ({
      shopper,
      visits: branchIds.reduce((n, b) => n + (shopper.visits[b] ?? 0), 0),
    }))
    .filter(
      ({ shopper, visits }) =>
        visits > 0 &&
        (range.min === null || shopper.stars >= range.min) &&
        (range.max === null || shopper.stars <= range.max),
    )
    .sort(
      (a, b) =>
        b.visits - a.visits ||
        Date.parse(b.shopper.lastVisitAt) - Date.parse(a.shopper.lastVisitAt) ||
        a.shopper.id.localeCompare(b.shopper.id),
    );
}

/** Every seeded store shopper (the super admin's search reads them all). */
export const allStoreShoppers = (): readonly MockStoreShopper[] => shoppers;

/** transactions storeShoppers' star ranges for the summary; each passes back as `starRange`. */
export const STAR_BANDS = [
  { range: '0-4', min: 0, max: 4 },
  { range: '5-9', min: 5, max: 9 },
  { range: '10-19', min: 10, max: 19 },
  { range: '20+', min: 20, max: null },
] as const;

/** The first page's figures, for every shopper at these branches (any star range). */
export function storeShopperSummary(branchIds: readonly string[], now = Date.now()) {
  const rows = listStoreShoppers(branchIds, { min: null, max: null });
  const week = now - 7 * 86_400_000;
  const month = now - 30 * 86_400_000;
  const recent = rows.filter(({ shopper }) => Date.parse(shopper.lastVisitAt) >= month);
  const repeat = recent.filter(({ visits }) => visits >= 2).length;
  const visits = rows.reduce((n, r) => n + r.visits, 0);
  return {
    shoppers: rows.length,
    newThisWeek: rows.filter(({ shopper }) => Date.parse(shopper.firstVisitAt) >= week).length,
    repeat30dPct: recent.length === 0 ? null : Math.round((repeat / recent.length) * 100),
    starsIssuedThisMonth: rows.reduce((n, r) => n + r.shopper.starsThisMonth, 0),
    avgVisits90d: rows.length === 0 ? null : Math.round((visits / rows.length) * 10) / 10,
    byStars: STAR_BANDS.map((b) => ({
      range: b.range,
      shoppers: rows.filter(
        ({ shopper }) => shopper.stars >= b.min && (b.max === null || shopper.stars <= b.max),
      ).length,
    })),
  };
}
