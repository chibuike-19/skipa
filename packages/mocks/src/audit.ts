// The store's privacy records (RB-04, RB-05, RB-07, NF-16), as apps/api audit and privacy keep them:
// the audit log (newest first, filtered by action prefix), Skipa staff access to the store's data
// (personal-data grants and "view as" sessions) and shopper data requests from shoppers who visited.
// Seeded relative to now so "Today" and due dates read sensibly; exports add their own entries.
import { BRANCHES, HEAD_OFFICE, ORG, STAFF } from './seed.ts';

const LEKKI = BRANCHES[0]?.branch.branchId ?? null;
const IKEJA = BRANCHES[1]?.branch.branchId ?? null;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

export interface MockAuditEntry {
  id: string;
  organisationId: string;
  occurredAt: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  branchId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

export interface MockAccessEntry {
  id: string;
  organisationId: string;
  adminName: string;
  subjectType: string;
  reason: string;
  grantedAt: string;
}

export interface MockDataRequest {
  id: string;
  organisationIds: string[];
  type: 'export' | 'delete';
  status: 'received' | 'in_progress' | 'completed' | 'rejected';
  createdAt: string;
  dueAt: string;
}

const id = (n: number) => `0193a1f2-0000-7000-8000-0000000a${n.toString(16).padStart(4, '0')}`;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function seedAudit(): MockAuditEntry[] {
  const e = (
    n: number,
    at: number,
    who: { name: string; role: string },
    action: string,
    targetType: string,
    branchId: string | null,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
    reason: string | null,
  ): MockAuditEntry => ({
    id: id(n),
    organisationId: ORG.adunni,
    occurredAt: ago(at),
    actorName: who.name,
    actorRole: who.role,
    action,
    targetType,
    targetId: id(n + 0x100),
    branchId,
    before,
    after,
    reason,
  });
  const bisi = STAFF.store;
  const femi = HEAD_OFFICE;
  return [
    e(
      1,
      2 * HOUR,
      bisi,
      'branch.switch_off',
      'branch',
      LEKKI,
      { live: true },
      { live: false },
      'POS down at the tills',
    ),
    e(
      2,
      2 * HOUR + 6 * 60_000,
      bisi,
      'refund.approve',
      'refund',
      LEKKI,
      { status: 'requested' },
      { status: 'approved', amountKobo: 1_245_000 },
      'Duplicate charge confirmed in Paystack',
    ),
    e(
      3,
      DAY + 3 * HOUR,
      femi,
      'settings.update',
      'settings',
      LEKKI,
      { priceThresholdKobo: 2_000_000 },
      { priceThresholdKobo: 2_500_000 },
      'Match Ikeja GRA',
    ),
    e(
      4,
      2 * DAY,
      femi,
      'category.switch_on',
      'category',
      LEKKI,
      { enabled: false },
      { enabled: true },
      'Baseline added: 1.4%',
    ),
    e(
      5,
      2 * DAY + 5 * HOUR,
      femi,
      'staff.invite',
      'user',
      IKEJA,
      null,
      { role: 'exit_checker' },
      'New starter',
    ),
    ...Array.from({ length: 55 }, (_, i) =>
      e(
        0x20 + i,
        3 * DAY + i * 7 * HOUR,
        femi,
        'catalogue.update',
        'product',
        LEKKI,
        { priceKobo: 150_000 + i * 500 },
        { priceKobo: 155_000 + i * 500 },
        null,
      ),
    ),
  ];
}

function seedAccess(): MockAccessEntry[] {
  return [
    {
      id: id(0x200),
      organisationId: ORG.adunni,
      adminName: STAFF.admin.name,
      subjectType: 'shopper',
      reason:
        'Ticket #1042: shopper reported a double charge; checked their receipts against Paystack.',
      grantedAt: ago(DAY + 4 * HOUR),
    },
    {
      id: id(0x201),
      organisationId: ORG.adunni,
      adminName: 'Kunle Bello',
      subjectType: 'receipt',
      reason: 'Chargeback evidence for SKP-LK-04402.',
      grantedAt: ago(10 * DAY),
    },
    {
      id: id(0x202),
      organisationId: ORG.adunni,
      adminName: STAFF.admin.name,
      subjectType: 'view_as',
      reason: 'Helping head office set up exit check limits.',
      grantedAt: ago(14 * DAY),
    },
  ];
}

function seedRequests(): MockDataRequest[] {
  const r = (
    n: number,
    type: MockDataRequest['type'],
    status: MockDataRequest['status'],
    receivedDaysAgo: number,
  ): MockDataRequest => {
    const created = Date.now() - receivedDaysAgo * DAY;
    return {
      id: id(0x300 + n),
      organisationIds: [ORG.adunni],
      type,
      status,
      createdAt: new Date(created).toISOString(),
      dueAt: new Date(created + 30 * DAY).toISOString(),
    };
  };
  return [
    r(1, 'export', 'in_progress', 1),
    r(2, 'delete', 'received', 3),
    r(3, 'export', 'received', 27),
    r(4, 'export', 'completed', 44),
    r(5, 'delete', 'completed', 60),
  ];
}

let audit = seedAudit();
let access = seedAccess();
let requests = seedRequests();

export function resetAudit(): void {
  audit = seedAudit();
  access = seedAccess();
  requests = seedRequests();
}

export const storeAudit = {
  record(entry: Omit<MockAuditEntry, 'id' | 'occurredAt'>): void {
    audit.unshift({ ...entry, id: crypto.randomUUID(), occurredAt: new Date().toISOString() });
  },
  /** Newest first; `action` is a prefix, as the API's LIKE 'prefix%'. */
  list(
    organisationId: string,
    filter: { action: string | null; from: string | null; to: string | null },
  ) {
    return audit
      .filter(
        (a) =>
          a.organisationId === organisationId &&
          (filter.action === null || a.action.startsWith(filter.action)) &&
          (filter.from === null || a.occurredAt >= filter.from) &&
          (filter.to === null || a.occurredAt < filter.to),
      )
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  },
  access(organisationId: string) {
    return access
      .filter((a) => a.organisationId === organisationId)
      .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt));
  },
  requests(organisationId: string) {
    return requests
      .filter((r) => r.organisationIds.includes(organisationId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
};
