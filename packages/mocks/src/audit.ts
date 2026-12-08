// The store's privacy records (RB-04, RB-05, RB-07, NF-16), as apps/api audit and privacy keep them:
// the audit log (newest first, filtered by action prefix), Skipa staff access to the store's data
// (personal-data grants and "view as" sessions) and shopper data requests from shoppers who visited.
// Seeded relative to now so "Today" and due dates read sensibly; exports add their own entries.
import { BRANCHES, HEAD_OFFICE, ORG, STAFF } from './seed.ts';

/** A platform audit entry: the store's own, or the Skipa team's (no store, or another store). */
export type PlatformAuditEntry = Omit<MockAuditEntry, 'organisationId'> & {
  organisationId: string | null;
};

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
  /** The shopper (name if they share with the store, else masked number), an order, or null. */
  subjectLabel: string | null;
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
  completedAt: string | null;
  /** By the store label rule: the name if shared with this store, else the masked number. */
  shopperLabel: string;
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

/** The Skipa team's actions and other stores' (SA-Audit): flags, settings, view as, offboarding. */
function seedPlatform(): PlatformAuditEntry[] {
  const tolu = STAFF.admin;
  const p = (
    n: number,
    at: number,
    who: { name: string; role: string },
    organisationId: string | null,
    action: string,
    targetType: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
    reason: string | null,
  ): PlatformAuditEntry => ({
    id: id(0x400 + n),
    organisationId,
    occurredAt: ago(at),
    actorName: who.name,
    actorRole: who.role,
    action,
    targetType,
    targetId: null,
    branchId: null,
    before,
    after,
    reason,
  });
  const kemi = { name: 'Kemi Adeyemi', role: 'head_office_admin' };
  return [
    p(
      1,
      2 * HOUR + 14 * 60_000,
      tolu,
      ORG.adunni,
      'admin.view_as',
      'organisation',
      null,
      { branchId: null, expiresAt: ago(2 * HOUR + 14 * 60_000 - 30 * 60_000) },
      'Checking Ikeja sync alert',
    ),
    p(
      2,
      6 * HOUR,
      tolu,
      null,
      'feature_flag.update',
      'feature_flag',
      { key: 'first_time_tours', enabled: false },
      { key: 'first_time_tours', enabled: true, percent: 50 },
      'A/B test before rollout',
    ),
    p(
      3,
      DAY + 2 * HOUR,
      kemi,
      ORG.harbour,
      'refund.create',
      'refund',
      null,
      { status: 'requested', amountKobo: 845_000 },
      'Customer returned spoilt milk',
    ),
    p(
      4,
      2 * DAY + HOUR,
      tolu,
      null,
      'platform_settings.update',
      'platform_settings',
      { emailDailyReserve: 30 },
      { emailDailyReserve: 40 },
      null,
    ),
    p(
      5,
      4 * DAY,
      tolu,
      ORG.harbour,
      'organisation.plan_change',
      'organisation',
      { plan: 'pilot' },
      { plan: 'standard' },
      'Pilot ended 1 Dec',
    ),
    p(
      6,
      9 * DAY,
      tolu,
      null,
      'notifications.template_save',
      'notification_template',
      { key: 'shopper_code', channel: 'sms', version: 1 },
      { key: 'shopper_code', channel: 'sms', version: 2, active: true },
      null,
    ),
    ...seedBrandingAudit(),
  ];
}

const BODES = '0193a1f2-0000-7000-8000-00000000000c';

/** Branding publishes (mocks/branding.ts seeds the versions), as the API's audit log has them (`branding.publish`, SA-Branding). */
function seedBrandingAudit(): PlatformAuditEntry[] {
  const head = { name: HEAD_OFFICE.name, role: 'head_office_admin' };
  const p = (
    n: number,
    organisationId: string,
    at: string,
    who: { name: string; role: string },
    before: number | null,
    after: number,
    changed: string[],
  ) => ({
    id: `0193a1f2-7777-7000-8000-0000000b${n.toString(16).padStart(4, '0')}`,
    organisationId,
    occurredAt: at,
    actorName: who.name,
    actorRole: who.role,
    action: 'branding.publish',
    targetType: 'branding_version',
    targetId: null,
    branchId: null,
    before: before === null ? null : { version: before },
    after: { version: after, changed },
    reason: null,
  });
  const tolu = { name: 'Tolu Adebayo', role: 'super_admin' };
  return [
    p(
      1,
      BODES,
      '2026-11-20T15:02:00.000Z',
      { name: 'Bode Akinola', role: 'head_office_admin' },
      null,
      1,
      ['displayName', 'primaryColor', 'accentColor', 'welcomeMessage'],
    ),
    p(2, ORG.adunni, '2026-11-09T15:40:00.000Z', head, 2, 3, ['primaryColor', 'accentColor']),
    p(3, ORG.harbour, '2026-11-02T11:20:00.000Z', tolu, null, 1, [
      'displayName',
      'primaryColor',
      'accentColor',
      'logoSquare',
      'logoWide',
      'cover',
      'welcomeMessage',
    ]),
    p(4, ORG.adunni, '2026-10-28T09:12:00.000Z', head, 1, 2, ['logoWide', 'receiptFooter']),
    p(5, ORG.adunni, '2026-10-20T08:03:00.000Z', tolu, null, 1, [
      'displayName',
      'logoSquare',
      'logoWide',
      'cover',
      'welcomeMessage',
    ]),
  ];
}

function seedAccess(): MockAccessEntry[] {
  return [
    {
      id: id(0x200),
      organisationId: ORG.adunni,
      adminName: STAFF.admin.name,
      subjectType: 'shopper',
      subjectLabel: 'Ngozi Adeyemi',
      reason:
        'Ticket #1042: shopper reported a double charge; checked their receipts against Paystack.',
      grantedAt: ago(DAY + 4 * HOUR),
    },
    {
      id: id(0x201),
      organisationId: ORG.adunni,
      adminName: 'Kunle Bello',
      subjectType: 'receipt',
      subjectLabel: 'SKP-LK-04402',
      reason: 'Chargeback evidence for SKP-LK-04402.',
      grantedAt: ago(10 * DAY),
    },
    {
      id: id(0x202),
      organisationId: ORG.adunni,
      adminName: STAFF.admin.name,
      subjectType: 'view_as',
      subjectLabel: null,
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
    shopperLabel: string,
    doneDaysAgo: number | null = null,
  ): MockDataRequest => {
    const created = Date.now() - receivedDaysAgo * DAY;
    return {
      id: id(0x300 + n),
      organisationIds: [ORG.adunni],
      type,
      status,
      createdAt: new Date(created).toISOString(),
      dueAt: new Date(created + 30 * DAY).toISOString(),
      completedAt: doneDaysAgo === null ? null : ago(doneDaysAgo * DAY),
      shopperLabel,
    };
  };
  return [
    r(1, 'export', 'in_progress', 1, 'Ngozi Adeyemi'),
    r(2, 'delete', 'received', 3, '+234 803 *** 4521'),
    r(3, 'export', 'received', 27, 'Tunde Bakare'),
    r(4, 'export', 'completed', 44, 'Amaka Eze', 41),
    r(5, 'delete', 'completed', 60, 'Former shopper', 52),
  ];
}

let audit = seedAudit();
let platform = seedPlatform();
let access = seedAccess();
let requests = seedRequests();

export function resetAudit(): void {
  audit = seedAudit();
  platform = seedPlatform();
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
  /** A Skipa team action (no store, or any store): in the platform log only. */
  recordPlatform(entry: Omit<PlatformAuditEntry, 'id' | 'occurredAt'>): void {
    platform.unshift({ ...entry, id: crypto.randomUUID(), occurredAt: new Date().toISOString() });
  },
  /**
   * getAuditLog: every store's entries and the Skipa team's, newest first. `q` is free text over
   * the action, reason, who, the store and the target type, or a target id exactly (`storeName`
   * gives the store's name, as the API joins it).
   */
  platformList(filter: {
    organisationId: string | null;
    action: string | null;
    from: string | null;
    to: string | null;
    q?: string | null;
    storeName?: (organisationId: string | null) => string | null;
  }): PlatformAuditEntry[] {
    const q = filter.q?.trim().toLowerCase() ?? '';
    const matches = (a: PlatformAuditEntry) =>
      q === '' ||
      a.targetId === filter.q?.trim() ||
      [a.action, a.reason, a.actorName, a.targetType, filter.storeName?.(a.organisationId)].some(
        (v) => typeof v === 'string' && v.toLowerCase().includes(q),
      );
    return [...audit, ...platform]
      .filter(
        (a) =>
          (filter.organisationId === null || a.organisationId === filter.organisationId) &&
          (filter.action === null || a.action.startsWith(filter.action)) &&
          (filter.from === null || a.occurredAt >= filter.from) &&
          (filter.to === null || a.occurredAt < filter.to) &&
          matches(a),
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
