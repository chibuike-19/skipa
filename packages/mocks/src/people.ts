// The super admin and shoppers' personal data (RB-05, 11.1), as apps/api identity/admin.ts: shoppers
// are found by phone or a receipt they paid; names and numbers stay masked unless this admin holds
// a 30-minute grant for that shopper, asked for with a reason; suspending needs a reason and signs
// the shopper out (409 when not active).
import { storeSales } from './receipts.ts';
import { allStoreShoppers } from './shoppers.ts';
import { SHOPPER } from './seed.ts';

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

/** The shopper who paid this receipt: the seeded sales are spread over the seeded shoppers. */
function shopperOfReceipt(receiptNumber: string): string | undefined {
  const sales = storeSales.all();
  const i = sales.findIndex((s) => s.receiptNumber.toLowerCase() === receiptNumber.toLowerCase());
  if (i < 0) return undefined;
  return people[i % people.length]?.id;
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
export function personOut(p: AdminShopper, unmasked: boolean) {
  return {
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
