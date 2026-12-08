// The super admin and shoppers' personal data (RB-05, 11.1), as apps/api identity/admin.ts: shoppers
// are found by phone or a receipt they paid; names and numbers stay masked unless this admin holds
// a 30-minute grant for that shopper, asked for with a reason; suspending needs a reason and signs
// the shopper out (409 when not active).
import { getOrganisation } from './admin.ts';
import { storeSales, type MockSale } from './receipts.ts';
import { allStoreShoppers } from './shoppers.ts';
import { ORG, SHOPPER } from './seed.ts';

const GRANT_MS = 30 * 60_000;

const SURNAME: Record<string, string> = {
  'A.': 'Adeyemi',
  'B.': 'Bello',
  'E.': 'Eze',
  'O.': 'Okafor',
  'M.': 'Musa',
  'S.': 'Salami',
  'K.': 'Kalu',
  'N.': 'Nwosu',
};

export interface AdminShopper {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  status: 'active' | 'suspended' | 'deleted';
  receipts: number;
  stars: number;
  storesVisited: number;
  createdAt: string;
}

/** "+234 803 *** 4471" (the API's maskPhone). */
export const maskPhone = (e164: string): string => `+234 ${e164.slice(4, 7)} *** ${e164.slice(-4)}`;

/** "0803 123 4471", "+2348031234471" → "+2348031234471"; undefined when not Nigerian. */
export function normalisePhone(input: string): string | undefined {
  const match = /^(?:\+234|234|0)([789][01]\d{8})$/.exec(input.replace(/[\s()-]/g, ''));
  return match ? `+234${match[1] ?? ''}` : undefined;
}

function seed(): AdminShopper[] {
  const now = Date.now();
  return allStoreShoppers().map((s, i) => {
    const visits = Object.values(s.visits).reduce((n, v) => n + v, 0);
    const [first = 'Shopper', initial = ''] = s.name.split(' ');
    const ada = s.id === SHOPPER.id;
    return {
      id: s.id,
      name: ada ? SHOPPER.name : `${first} ${SURNAME[initial] ?? 'Okoro'}`,
      phone: ada ? '+2348031234471' : `+234803${String(2_000_000 + i * 7_919).slice(-7)}`,
      email: ada ? SHOPPER.email : i % 3 === 0 ? `${first.toLowerCase()}@mail.example` : null,
      status: 'active',
      receipts: visits,
      stars: s.stars,
      storesVisited: ada ? 2 : 1,
      createdAt: new Date(now - (30 + i) * 86_400_000).toISOString(),
    };
  });
}

let people: AdminShopper[] = seed();
let grants = new Map<string, { adminEmail: string; shopperId: string; expiresAt: number }>();

export function resetPeople(): void {
  people = seed();
  grants = new Map();
}

/**
 * Who paid the nth seeded sale: Ada (SA-Shoppers' shopper) every fourth, at every store; the rest
 * spread over the seeded shoppers.
 */
function ownerOf(n: number): string | undefined {
  const harbour = storeSales.all().findIndex((s) => s.organisationId === ORG.harbour);
  if ((n % 4 === 0 && n > 0) || n === harbour) return SHOPPER.id;
  return people[n % people.length]?.id;
}

/** The shopper who paid this receipt. */
function shopperOfReceipt(receiptNumber: string): string | undefined {
  const sales = storeSales.all();
  const i = sales.findIndex((s) => s.receiptNumber.toLowerCase() === receiptNumber.toLowerCase());
  return i < 0 ? undefined : ownerOf(i);
}

/** listShopperOrders (gap 84): the sales this shopper paid, across stores, newest first. */
export function salesOf(shopperId: string): MockSale[] {
  return storeSales
    .all()
    .filter((_, n) => ownerOf(n) === shopperId)
    .sort((a, b) => Date.parse(b.paidAt) - Date.parse(a.paidAt));
}

/** The shopper's figures any admin sees, and the stores only a grant shows (gap 84). */
function figures(p: AdminShopper, openRefunds: (sale: MockSale) => boolean) {
  const sales = salesOf(p.id);
  const byStore = new Map<string, MockSale[]>();
  for (const sale of sales)
    byStore.set(sale.organisationId, [...(byStore.get(sale.organisationId) ?? []), sale]);
  const spent = sales.reduce((n, s) => n + s.totalKobo, 0);
  // Stars split by what was spent at each store; the remainder to the store spent at most.
  const stores = [...byStore].map(([organisationId, list], i) => ({
    organisationId,
    name: getOrganisation(organisationId)?.name ?? 'Store',
    visits: list.length,
    spentKobo: list.reduce((n, s) => n + s.totalKobo, 0),
    lastPaidAt: list[0]?.paidAt ?? p.createdAt,
    stars:
      spent === 0 ? 0 : Math.floor((p.stars * list.reduce((n, s) => n + s.totalKobo, 0)) / spent),
    sharesProfile: i % 2 === 0,
  }));
  stores.sort((a, b) => b.spentKobo - a.spentKobo);
  const first = stores[0];
  if (first !== undefined) first.stars += p.stars - stores.reduce((n, x) => n + x.stars, 0);
  return {
    lastVisitAt: sales[0]?.paidAt ?? null,
    totalSpentKobo: spent,
    openRefunds: sales.filter(openRefunds).length,
    devices: p.id.endsWith('1') ? 2 : 1,
    privacyNoticeVersion: 'v1.2',
    stores,
  };
}

/** repo.adminShoppers: phone and receipt are exact; newest first by id. */
export function searchPeople(filter: { phone: string | null; receiptNumber: string | null }) {
  const byReceipt =
    filter.receiptNumber === null ? undefined : shopperOfReceipt(filter.receiptNumber);
  return people
    .filter((p) => filter.phone === null || p.phone === filter.phone)
    .filter((p) => filter.receiptNumber === null || p.id === byReceipt)
    .sort((a, b) => b.id.localeCompare(a.id));
}

export const personById = (id: string): AdminShopper | undefined => people.find((p) => p.id === id);

export function grantAccess(
  adminEmail: string,
  shopperId: string,
): { token: string; expiresAt: string } {
  const token = `grant.${crypto.randomUUID()}`;
  const expiresAt = Date.now() + GRANT_MS;
  grants.set(token, { adminEmail, shopperId, expiresAt });
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}

/** Whether this admin's grant token covers this shopper now. */
export function covers(token: string | null, adminEmail: string, shopperId: string): boolean {
  if (token === null) return false;
  const g = grants.get(token);
  return (
    g !== undefined &&
    g.adminEmail === adminEmail &&
    g.shopperId === shopperId &&
    g.expiresAt > Date.now()
  );
}

/** ShopperAdmin: the first name's initial and no number unless covered. */
export function personOut(
  p: AdminShopper,
  unmasked: boolean,
  openRefunds: (sale: MockSale) => boolean = () => false,
) {
  const f = figures(p, openRefunds);
  return {
    lastVisitAt: f.lastVisitAt,
    totalSpentKobo: f.totalSpentKobo,
    openRefunds: f.openRefunds,
    devices: f.devices,
    privacyNoticeVersion: f.privacyNoticeVersion,
    // Which stores, and what they know, is personal data: only with a grant (RB-05).
    stores: unmasked ? f.stores : null,
    id: p.id,
    name: unmasked ? p.name : `${p.name.slice(0, 1)}.`,
    phone: unmasked ? p.phone : null,
    phoneMasked: maskPhone(p.phone),
    email: unmasked ? p.email : null,
    status: p.status,
    receipts: p.receipts,
    stars: p.stars,
    storesVisited: p.storesVisited,
    createdAt: p.createdAt,
  };
}

export function suspendPerson(id: string): 'ok' | 'missing' | 'not-active' {
  const p = personById(id);
  if (p === undefined) return 'missing';
  if (p.status !== 'active') return 'not-active';
  p.status = 'suspended';
  return 'ok';
}
