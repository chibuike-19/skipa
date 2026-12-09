// Super admin (F6): the TOTP second step (SA-01, D-23) and the platform alert centre (14.4),
// following identity/service.ts and notifications/service.ts.
//
// Second step: off by default, as the seeded `superadmin_second_step` flag is. The
// `admin-second-step` scenario turns it on with Tolu already enrolled; `admin-second-step-setup`
// turns it on before Tolu has set it up, so the sign-in offers the set-up first.
import {
  checklist,
  isOnboardingStep,
  readyToGoLive,
  type ChecklistStep,
  type ManualStatus,
} from '@skipa/domain/onboarding';

import { getScenario } from './scenarios.ts';
import { BRANCHES, ORG, STAFF } from './seed.ts';

/** Any other six digits pass, as with the emailed codes (OTP in handlers/platform.ts). */
export const TOTP = { wrongCode: '000000' } as const;

/** Wrong authenticator codes before the 15-minute lock (OTP_POLICY.wrongCodesBeforeLock). */
const WRONG_BEFORE_LOCK = 5;

interface SecondStep {
  /** Signed in with the emailed code, authenticator code not yet given (secondStepPending). */
  pending: boolean;
  /** Set-up finished (`enrolledAt` set): a code has once been accepted. */
  enrolled: boolean;
  /** A secret has been issued by enrol and not yet confirmed. */
  secretIssued: boolean;
  wrong: number;
}

const secondStep: SecondStep = { pending: false, enrolled: false, secretIssued: false, wrong: 0 };

export function resetAdmin(): void {
  secondStep.pending = false;
  secondStep.enrolled = false;
  secondStep.secretIssued = false;
  secondStep.wrong = 0;
  alerts = seedPlatformAlerts();
  platformSwitch = { on: true, reason: null, at: null, by: null };
  resetOrganisations();
}

/** The `superadmin_second_step` flag. */
export const secondStepOn = (): boolean =>
  getScenario() === 'admin-second-step' || getScenario() === 'admin-second-step-setup';

const isEnrolled = (): boolean => secondStep.enrolled || getScenario() === 'admin-second-step';

export const adminSecondStep = {
  /** After the emailed code: true when the authenticator code is still to come. */
  begin(): boolean {
    secondStep.pending = secondStepOn();
    return secondStep.pending;
  },
  isPending: () => secondStep.pending,
  end(): void {
    secondStep.pending = false;
  },
  /** enrolSecondStep: AUTH-009 when the flag is off, or when enrolled and not yet passed. */
  enrol(): 'off' | 'enrolled' | 'issued' {
    if (!secondStepOn()) return 'off';
    if (isEnrolled() && secondStep.pending) return 'enrolled';
    secondStep.secretIssued = true;
    return 'issued';
  },
  /** verifySecondStep. */
  verify(code: string): 'ok' | 'wrong' | 'locked' | 'not-enrolled' {
    if (secondStep.wrong >= WRONG_BEFORE_LOCK) return 'locked';
    if (!isEnrolled() && !secondStep.secretIssued) return 'not-enrolled';
    if (code === TOTP.wrongCode) {
      secondStep.wrong += 1;
      return secondStep.wrong >= WRONG_BEFORE_LOCK ? 'locked' : 'wrong';
    }
    secondStep.wrong = 0;
    secondStep.enrolled = true;
    secondStep.pending = false;
    return 'ok';
  },
};

// ---------- platform alerts (14.4) ----------

export interface PlatformAlert {
  id: string;
  code: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  status: 'open' | 'acknowledged' | 'resolved';
  title: string;
  body: string;
  linkPath: string | null;
  occurrences: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

const minutesAgo = (m: number): string => new Date(Date.now() - m * 60_000).toISOString();

/** SA-Overview's "Needs action", as platform alerts. */
function seedPlatformAlerts(): PlatformAlert[] {
  const alert = (
    n: number,
    a: Omit<PlatformAlert, 'id' | 'occurrences' | 'lastSeenAt'> & { occurrences?: number },
  ): PlatformAlert => ({
    id: `0193a1f2-0000-7000-8000-0000000a2e${String(n).padStart(2, '0')}`,
    occurrences: 1,
    lastSeenAt: a.firstSeenAt,
    ...a,
  });
  return [
    alert(1, {
      code: 'PAY-012',
      severity: 'critical',
      status: 'open',
      title: 'Chargeback response failed · Harbour Grocers',
      body: 'Paystack rejected the evidence upload for SKP-HG-00912 (₦46,200). Deadline in 6 h; Skipa pays if missed.',
      // The API's own paths (as on staging); the admin app maps them to its screens.
      linkPath: '/disputes/0193a1f2-0000-7000-8000-0000000d1500',
      firstSeenAt: minutesAgo(12),
    }),
    alert(2, {
      code: 'PAY-010',
      severity: 'critical',
      status: 'open',
      title: 'Error spike · PAY-007 at Harbour Grocers',
      body: 'Payment verification timed out on 4.1% of sessions in the last 10 min. Paystack status: degraded.',
      linkPath: '/errors',
      occurrences: 14,
      firstSeenAt: minutesAgo(9),
    }),
    alert(3, {
      code: 'POS-003',
      severity: 'high',
      status: 'open',
      title: 'POS sync failing · Adunni Mart Ikeja GRA',
      body: '17 sales queued since 19:02. Retrying every 10 min; head office alerted.',
      linkPath: `/organisations/${ORG.adunni}`,
      occurrences: 5,
      firstSeenAt: minutesAgo(42),
    }),
    alert(4, {
      code: 'SUPP-002',
      severity: 'high',
      status: 'open',
      title: 'Ticket escalated to Skipa · Adunni Mart Lekki Phase 1',
      body: '“Charged twice for one basket” · T-LK-1046',
      linkPath: '/support/0193a1f2-0000-7000-8000-0000000c1046',
      firstSeenAt: minutesAgo(25),
    }),
    alert(5, {
      code: 'PAY-001',
      severity: 'critical',
      status: 'acknowledged',
      title: 'Payments unavailable · Bode’s Supermarket',
      body: 'Paystack subaccount check failed at 09:14. Shoppers were sent to the tills for 6 minutes.',
      linkPath: '/organisations/0193a1f2-0000-7000-8000-00000000000c',
      firstSeenAt: minutesAgo(5 * 60),
    }),
  ];
}

let alerts: PlatformAlert[] = seedPlatformAlerts();

/** listPlatformAlerts' `status`: active (open and acknowledged, the default), or one, or all. */
export function platformAlerts(status: string | null): PlatformAlert[] | undefined {
  const filters: Record<string, readonly string[]> = {
    active: ['open', 'acknowledged'],
    open: ['open'],
    acknowledged: ['acknowledged'],
    resolved: ['resolved'],
    all: ['open', 'acknowledged', 'resolved'],
  };
  const wanted = filters[status ?? 'active'];
  if (wanted === undefined) return undefined;
  return alerts
    .filter((a) => wanted.includes(a.status))
    .sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt));
}

export function acknowledgePlatformAlert(id: string): boolean {
  const alert = alerts.find((a) => a.id === id);
  if (alert === undefined) return false;
  if (alert.status === 'open') alert.status = 'acknowledged';
  return true;
}

/** Needs action on Overview (analytics repo.needsAction): open critical and high, worst first. */
export function platformNeedsAction(): PlatformAlert[] {
  const rank = { critical: 0, high: 1, medium: 3, low: 4 } as const;
  return alerts
    .filter((a) => a.status === 'open' && (a.severity === 'critical' || a.severity === 'high'))
    .sort(
      (a, b) => rank[a.severity] - rank[b.severity] || b.lastSeenAt.localeCompare(a.lastSeenAt),
    );
}

// ---------- the whole-platform switch (SA-05) ----------

/** The confirmation the API wants, typed out in full (tenancy/admin.ts SWITCH_OFF). */
export const SWITCH_OFF_CONFIRMATION = 'SWITCH OFF SKIPA';

let platformSwitch: {
  on: boolean;
  reason: string | null;
  at: string | null;
  by: string | null;
} = { on: true, reason: null, at: null, by: null };

/** False while the super admin has switched every store off: check-ins stop everywhere. */
export const platformOn = (): boolean => platformSwitch.on;

/** The overview's `platform` (PlatformSwitchState): the last switch, who and why. */
export const platformState = () => ({
  on: platformSwitch.on,
  since: platformSwitch.at,
  reason: platformSwitch.reason,
  by: platformSwitch.by,
});

/** platformSwitch: SYS-409 when already in that state. */
export function setPlatformSwitch(on: boolean, reason: string, by: string): 'ok' | 'same' {
  if (platformSwitch.on === on) return 'same';
  platformSwitch = { on, reason, at: new Date().toISOString(), by };
  return 'ok';
}

// ---------- organisations (SA-Overview "Stores right now", SA-Stores, SA-Onboarding) ----------
//
// Following tenancy/admin.ts: adding a store invites its first head office admin (409 when the
// email already has an account); edits, plan changes and step ticks need a reason or follow the
// checklist's rules; a new branch starts onboarding and switched off.

export type OrgStatus = 'onboarding' | 'pilot' | 'live' | 'paused' | 'ended';

export interface MockOrganisation {
  id: string;
  name: string;
  legalName: string;
  status: OrgStatus;
  plan: 'pilot' | 'paid';
  pilotEndsOn: string | null;
  platformFeeBps: number;
  paystackSubaccountCode: string | null;
  posMode: 'api' | 'file' | null;
  posConnector: string | null;
  branches: number;
  /** pos_connections.status: testing, live or failing; absent without a connection. */
  syncHealth?: 'testing' | 'live' | 'failing';
  sales30dKobo: number;
  adoptionPct: null;
  /** Where most of its branches are (gap 78). */
  city: string | null;
  /** Failed POS sync runs and postings in the last 24 hours (gap 78). */
  syncFailures24h: number;
}

/** OnboardingChecklist.stagingTest (gap 79): the last catalogue sync and the first sale posted. */
export interface StagingTest {
  status: 'not_run' | 'running' | 'failed' | 'catalogue_only' | 'passed';
  lastSyncAt: string | null;
  productsSeen: number | null;
  errorCode: string | null;
  firstSalePostedAt: string | null;
}

/** The store's people for onboarding (gap 79). */
interface OrgContacts {
  headOfficeName: string | null;
  it: { name: string; email: string | null; phone: string | null } | null;
  leadUserId: string | null;
}

/** What the checklist derives from (repo.onboardingFacts), less what MockOrganisation says. */
interface OrgFacts {
  agreementSigned: boolean;
  catalogueImported: boolean;
  weightsComplete: boolean;
  staffInvited: boolean;
  qrPrinted: boolean;
  baselinesCollected: boolean;
}

interface OrgState {
  org: MockOrganisation;
  facts: OrgFacts;
  headOfficeEmail: string;
  branchCodes: string[];
  contacts: OrgContacts;
  targetGoLiveOn: string | null;
  staging: StagingTest;
  bankName: string | null;
  steps: Map<string, { status: ManualStatus; note: string | null; completedAt: Date | null }>;
}

const ALL_DONE: OrgFacts = {
  agreementSigned: true,
  catalogueImported: true,
  weightsComplete: true,
  staffInvited: true,
  qrPrinted: true,
  baselinesCollected: true,
};

const daysAgo = (d: number): Date => new Date(Date.now() - d * 86_400_000);
const daysFromNow = (d: number): string =>
  new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

function seedOrganisations(): OrgState[] {
  const live = (
    org: MockOrganisation,
    email: string,
    codes: string[],
    headOfficeName: string,
  ): OrgState => ({
    org,
    facts: ALL_DONE,
    headOfficeEmail: email,
    branchCodes: codes,
    contacts: { headOfficeName, it: null, leadUserId: STAFF.admin.id },
    targetGoLiveOn: null,
    staging: {
      status: 'passed',
      lastSyncAt: daysAgo(41).toISOString(),
      productsSeen: 4_210,
      errorCode: null,
      firstSalePostedAt: daysAgo(40).toISOString(),
    },
    bankName: 'Guaranty Trust Bank',
    steps: new Map([
      ['go_live_approved', { status: 'done', note: null, completedAt: daysAgo(40) }],
    ]),
  });
  return [
    live(
      {
        id: ORG.adunni,
        name: 'Adunni Mart',
        legalName: 'Adunni Mart Limited',
        status: 'pilot',
        plan: 'pilot',
        pilotEndsOn: '2027-02-28',
        platformFeeBps: 0,
        paystackSubaccountCode: 'ACCT_adunni01',
        posMode: 'api',
        posConnector: 'generic_csv',
        branches: 2,
        syncHealth: 'failing',
        sales30dKobo: 4_812_650_000,
        adoptionPct: null,
        city: 'Lagos',
        syncFailures24h: 5,
      },
      'ho@adunnimart.example',
      ['LK', 'IK'],
      'Femi Ogunleye',
    ),
    live(
      {
        id: ORG.harbour,
        name: 'Harbour Grocers',
        legalName: 'Harbour Grocers Nigeria Limited',
        status: 'live',
        plan: 'paid',
        pilotEndsOn: null,
        platformFeeBps: 200,
        paystackSubaccountCode: 'ACCT_harbour01',
        posMode: 'file',
        posConnector: 'generic_csv',
        branches: 1,
        syncHealth: 'live',
        sales30dKobo: 3_204_120_000,
        adoptionPct: null,
        city: 'Lagos',
        syncFailures24h: 0,
      },
      'ops@harbourgrocers.example',
      ['VI'],
      'Kemi Adeyemi',
    ),
    live(
      {
        id: '0193a1f2-0000-7000-8000-00000000000c',
        name: 'Bode’s Supermarket',
        legalName: 'Bode Stores Limited',
        status: 'pilot',
        plan: 'pilot',
        pilotEndsOn: '2027-01-31',
        platformFeeBps: 0,
        paystackSubaccountCode: 'ACCT_bodes001',
        posMode: 'file',
        posConnector: 'generic_csv',
        branches: 1,
        syncHealth: 'live',
        sales30dKobo: 1_966_300_000,
        adoptionPct: null,
        city: 'Lagos',
        syncFailures24h: 0,
      },
      'admin@bodes.example',
      ['SU'],
      'Bode Akins',
    ),
    {
      // SA-Onboarding's store: agreement signed, catalogue and weights in, staff invited; the
      // Paystack subaccount, the POS going live and the QR signs are still to come.
      org: {
        id: '0193a1f2-0000-7000-8000-00000000000d',
        name: 'Eko Fresh Market',
        legalName: 'Eko Fresh Market Limited',
        status: 'onboarding',
        plan: 'paid',
        pilotEndsOn: null,
        platformFeeBps: 200,
        paystackSubaccountCode: null,
        posMode: 'file',
        posConnector: 'generic_csv',
        branches: 1,
        syncHealth: 'testing',
        sales30dKobo: 0,
        adoptionPct: null,
        city: 'Lagos',
        syncFailures24h: 0,
      },
      facts: { ...ALL_DONE, qrPrinted: false, baselinesCollected: false },
      headOfficeEmail: 'ops@ekofresh.example',
      branchCodes: ['YB'],
      contacts: {
        headOfficeName: 'Ifeoma Nwankwo',
        it: { name: 'Musa Danjuma', email: null, phone: '+2348091234567' },
        leadUserId: STAFF.admin.id,
      },
      targetGoLiveOn: daysFromNow(4),
      // A file-mode store passes its staging test on the catalogue sync alone.
      staging: {
        status: 'passed',
        lastSyncAt: daysAgo(2).toISOString(),
        productsSeen: 3_920,
        errorCode: null,
        firstSalePostedAt: null,
      },
      bankName: null,
      steps: new Map([
        [
          'agreement_signed',
          { status: 'done', note: 'Paid plan, 2% fee', completedAt: daysAgo(16) },
        ],
      ]),
    },
  ];
}

let organisations: OrgState[] = seedOrganisations();

/** Branches added in this tab (createBranch): name and area by `orgId:code`. */
const addedBranches = new Map<string, { name: string; area: string }>();

/** Seeded branches the store mocks don't have (Bode's, Eko Fresh Market). */
const OTHER_BRANCHES: Record<string, { name: string; area: string }> = {
  SU: { name: 'Surulere', area: 'Surulere' },
  YB: { name: 'Yaba', area: 'Yaba' },
};

/** A stable id for a branch the seed has no id for: the store's and the code's. */
function branchIdOf(organisationId: string, code: string): string {
  const seeded = BRANCHES.find(
    (b) => b.code === code && b.branch.organisationId === organisationId,
  );
  if (seeded !== undefined) return seeded.branch.branchId;
  const hex = code
    .split('')
    .map((c) => c.charCodeAt(0).toString(16))
    .join('');
  return `0193a1f2-0000-7000-8bb0-${(organisationId.slice(-4) + hex).padEnd(12, '0')}`;
}

/** listAdminBranches: the store's branches, the seeded ones with their store-mock ids and names. */
export function adminBranches(organisationId: string) {
  const o = find(organisationId);
  if (o === undefined) return undefined;
  return o.branchCodes.map((code) => {
    const seeded = BRANCHES.find(
      (b) => b.code === code && b.branch.organisationId === organisationId,
    );
    const added = addedBranches.get(`${organisationId}:${code}`);
    const named = seeded
      ? { name: seeded.branch.branchName, area: seeded.branch.area }
      : (added ?? OTHER_BRANCHES[code] ?? { name: code, area: code });
    return {
      id: branchIdOf(organisationId, code),
      code,
      name: named.name,
      area: named.area,
      city: 'Lagos',
      // A branch added in this tab is onboarding until the store goes live there.
      status:
        o.org.status === 'onboarding' || added !== undefined
          ? ('onboarding' as const)
          : ('live' as const),
    };
  });
}

export function resetOrganisations(): void {
  organisations = seedOrganisations();
  addedBranches.clear();
}

const find = (id: string): OrgState | undefined => organisations.find((o) => o.org.id === id);

/** listOrganisations: name or legal name, and status; newest first, as the API orders by id. */
export function listOrganisations(q: string, status: string | null): MockOrganisation[] {
  const needle = q.trim().toLowerCase();
  return organisations
    .map((o) => o.org)
    .filter(
      (o) =>
        (needle === '' ||
          o.name.toLowerCase().includes(needle) ||
          o.legalName.toLowerCase().includes(needle)) &&
        (status === null || o.status === status),
    );
}

export const getOrganisation = (id: string): MockOrganisation | undefined => find(id)?.org;

export type OrgResult<T> =
  T | { error: 'not-found' | 'conflict' | 'bad'; field?: string; message: string };

const bad = (field: string, message: string) => ({ error: 'bad' as const, field, message });

const reasonOf = (reason: unknown): string | null => {
  const text = typeof reason === 'string' ? reason.trim() : '';
  return text.length < 5 ? null : text.slice(0, 500);
};

const feeBad = (fee: unknown): boolean =>
  fee !== undefined &&
  (typeof fee !== 'number' || !Number.isInteger(fee) || fee < 0 || fee > 2_000);

/** Emails that already have an account: seeded staff and every head office. */
export function createOrganisation(
  input: {
    name?: unknown;
    legalName?: unknown;
    plan?: unknown;
    pilotEndsOn?: unknown;
    platformFeeBps?: unknown;
    headOfficeEmail?: unknown;
  },
  takenEmails: readonly string[],
): OrgResult<MockOrganisation> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const legalName = typeof input.legalName === 'string' ? input.legalName.trim() : '';
  if (name.length < 2 || name.length > 80) return bad('name', 'name is 2–80 characters');
  if (legalName.length < 2 || legalName.length > 160)
    return bad('legalName', 'legal name is 2–160 characters');
  if (input.plan !== 'pilot' && input.plan !== 'paid') return bad('plan', 'plan is pilot or paid');
  if (input.plan === 'pilot' && (typeof input.pilotEndsOn !== 'string' || input.pilotEndsOn === ''))
    return bad('pilotEndsOn', 'a pilot needs an end date');
  if (feeBad(input.platformFeeBps)) return bad('platformFeeBps', 'the fee is 0–2000 basis points');
  const email =
    typeof input.headOfficeEmail === 'string' ? input.headOfficeEmail.trim().toLowerCase() : '';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return bad('headOfficeEmail', 'a work email for the head office admin');
  if (takenEmails.includes(email) || organisations.some((o) => o.headOfficeEmail === email))
    return { error: 'conflict', message: 'that email already has a Skipa account' };
  const org: MockOrganisation = {
    id: crypto.randomUUID(),
    name,
    legalName,
    status: 'onboarding',
    plan: input.plan,
    pilotEndsOn: input.plan === 'pilot' ? (input.pilotEndsOn as string) : null,
    platformFeeBps: typeof input.platformFeeBps === 'number' ? input.platformFeeBps : 200,
    paystackSubaccountCode: null,
    posMode: null,
    posConnector: null,
    branches: 0,
    sales30dKobo: 0,
    adoptionPct: null,
    city: null,
    syncFailures24h: 0,
  };
  organisations.unshift({
    org,
    facts: {
      agreementSigned: false,
      catalogueImported: false,
      weightsComplete: false,
      staffInvited: false,
      qrPrinted: false,
      baselinesCollected: false,
    },
    headOfficeEmail: email,
    branchCodes: [],
    contacts: { headOfficeName: null, it: null, leadUserId: null },
    targetGoLiveOn: null,
    staging: {
      status: 'not_run',
      lastSyncAt: null,
      productsSeen: null,
      errorCode: null,
      firstSalePostedAt: null,
    },
    bankName: null,
    steps: new Map(),
  });
  return org;
}

const STATUSES: readonly OrgStatus[] = ['onboarding', 'pilot', 'live', 'paused', 'ended'];

/** OrganisationPatch.itContact: undefined (unchanged), null (clear), a contact, or 'bad'. */
function itContactOf(
  value: unknown,
): { name: string; email: string | null; phone: string | null } | null | undefined | 'bad' {
  if (value === undefined || value === null) return value;
  if (typeof value !== 'object') return 'bad';
  const v = value as { name?: unknown; email?: unknown; phone?: unknown };
  const name = typeof v.name === 'string' ? v.name.trim() : '';
  if (name.length < 2 || name.length > 120) return 'bad';
  const email = typeof v.email === 'string' && v.email.trim() !== '' ? v.email.trim() : null;
  if (email !== null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'bad';
  const phone = typeof v.phone === 'string' && v.phone.trim() !== '' ? v.phone.trim() : null;
  return { name, email, phone };
}

/** updateOrganisation (RB-04): name, status or fee, with a reason; an ended store stays ended. */
export function updateOrganisation(
  id: string,
  patch: {
    name?: unknown;
    status?: unknown;
    platformFeeBps?: unknown;
    reason?: unknown;
    targetGoLiveOn?: unknown;
    itContact?: unknown;
    skipaLeadUserId?: unknown;
  },
  /** Active super admins and support agents: who can lead an onboarding. */
  leads: readonly string[] = [],
): OrgResult<MockOrganisation> {
  if (reasonOf(patch.reason) === null)
    return bad('reason', 'give a reason (at least 5 characters)');
  if (feeBad(patch.platformFeeBps)) return bad('platformFeeBps', 'the fee is 0–2000 basis points');
  const name = typeof patch.name === 'string' ? patch.name.trim() : undefined;
  if (name !== undefined && (name.length < 2 || name.length > 80))
    return bad('name', 'name is 2–80 characters');
  if (patch.status !== undefined && !STATUSES.includes(patch.status as OrgStatus))
    return bad('status', 'not a store status');
  const target = patch.targetGoLiveOn;
  if (
    target !== undefined &&
    target !== null &&
    (typeof target !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(target))
  )
    return bad('targetGoLiveOn', 'a date, or null to clear it');
  const it = itContactOf(patch.itContact);
  if (it === 'bad') return bad('itContact', 'the IT contact needs a name, and a valid email');
  const lead = patch.skipaLeadUserId;
  if (lead !== undefined && lead !== null && (typeof lead !== 'string' || !leads.includes(lead)))
    return bad('skipaLeadUserId', 'the lead must be an active super admin or support agent');
  const o = find(id);
  if (o === undefined) return { error: 'not-found', message: 'no such store' };
  if (o.org.status === 'ended')
    return { error: 'conflict', message: 'this store has ended; nothing more changes' };
  if (
    name === undefined &&
    patch.status === undefined &&
    patch.platformFeeBps === undefined &&
    target === undefined &&
    it === undefined &&
    lead === undefined
  )
    return bad('status', 'nothing to change');
  if (target !== undefined) o.targetGoLiveOn = target;
  if (it !== undefined) o.contacts.it = it;
  if (lead !== undefined) o.contacts.leadUserId = lead;
  if (name !== undefined) o.org.name = name;
  if (patch.status !== undefined) o.org.status = patch.status as OrgStatus;
  if (typeof patch.platformFeeBps === 'number') o.org.platformFeeBps = patch.platformFeeBps;
  return o.org;
}

/** changePlan (SA-09): pilot ↔ paid with a reason; the same plan, end date and fee is a 409. */
export function changePlan(
  id: string,
  input: { plan?: unknown; pilotEndsOn?: unknown; platformFeeBps?: unknown; reason?: unknown },
): OrgResult<MockOrganisation> {
  if (reasonOf(input.reason) === null)
    return bad('reason', 'give a reason (at least 5 characters)');
  if (input.plan !== 'pilot' && input.plan !== 'paid') return bad('plan', 'plan is pilot or paid');
  const endsOn =
    typeof input.pilotEndsOn === 'string' && input.pilotEndsOn !== ''
      ? input.pilotEndsOn
      : undefined;
  if (input.plan === 'pilot' && endsOn === undefined)
    return bad('pilotEndsOn', 'a pilot needs an end date');
  if (feeBad(input.platformFeeBps)) return bad('platformFeeBps', 'the fee is 0–2000 basis points');
  const o = find(id);
  if (o === undefined) return { error: 'not-found', message: 'no such store' };
  const fee = typeof input.platformFeeBps === 'number' ? input.platformFeeBps : undefined;
  if (
    o.org.plan === input.plan &&
    (endsOn ?? o.org.pilotEndsOn) === o.org.pilotEndsOn &&
    (fee ?? o.org.platformFeeBps) === o.org.platformFeeBps
  )
    return { error: 'conflict', message: `the store is already on ${input.plan}` };
  o.org.plan = input.plan;
  if (input.plan === 'pilot') o.org.pilotEndsOn = endsOn ?? null;
  if (fee !== undefined) o.org.platformFeeBps = fee;
  return o.org;
}

/** createSubaccount (PY-12): once per store. */
export function createSubaccount(
  id: string,
  input: { bankCode?: unknown; accountNumber?: unknown },
): OrgResult<MockOrganisation> {
  if (typeof input.bankCode !== 'string' || input.bankCode.trim() === '')
    return bad('bankCode', 'choose the bank');
  if (typeof input.accountNumber !== 'string' || !/^[0-9]{10}$/.test(input.accountNumber))
    return bad('accountNumber', 'a 10-digit NUBAN account number');
  const o = find(id);
  if (o === undefined) return { error: 'not-found', message: 'no such store' };
  if (o.org.paystackSubaccountCode !== null)
    return { error: 'conflict', message: 'this store already has a Paystack subaccount' };
  // Paystack refuses this test account (ProviderError, not retryable).
  if (input.accountNumber === '0000000000')
    return bad('accountNumber', 'Paystack refused the bank details; check the bank and account');
  o.org.paystackSubaccountCode = `ACCT_${input.accountNumber.slice(-4)}${String(Date.now()).slice(-4)}`;
  o.bankName = PAYSTACK_BANKS.find((b) => b.code === input.bankCode)?.name ?? null;
  return o.org;
}

/** createBranch: a new code for this store; the branch starts onboarding and switched off. */
export function createBranch(
  id: string,
  input: { code?: unknown; name?: unknown; addressLine?: unknown; area?: unknown },
): OrgResult<{
  org: MockOrganisation;
  branchId: string;
  name: string;
  area: string;
  address: string;
}> {
  if (typeof input.code !== 'string' || !/^[A-Z]{2,4}$/.test(input.code))
    return bad('code', 'two to four capital letters');
  for (const field of ['name', 'addressLine', 'area'] as const) {
    const value = input[field];
    if (typeof value !== 'string' || value.trim().length < 2 || value.length > 160)
      return bad(field, `${field} is 2–160 characters`);
  }
  const o = find(id);
  if (o === undefined) return { error: 'not-found', message: 'no such store' };
  if (o.branchCodes.includes(input.code))
    return { error: 'conflict', message: `this store already has a branch ${input.code}` };
  o.branchCodes.push(input.code);
  o.org.branches += 1;
  addedBranches.set(`${id}:${input.code}`, {
    name: (input.name as string).trim(),
    area: (input.area as string).trim(),
  });
  return {
    org: o.org,
    branchId: branchIdOf(id, input.code),
    name: (input.name as string).trim(),
    area: (input.area as string).trim(),
    address: (input.addressLine as string).trim(),
  };
}

/** getOnboarding: the domain's checklist over this store's facts and ticks. */
export function onboardingChecklist(id: string): ChecklistStep[] | undefined {
  const o = find(id);
  if (o === undefined) return undefined;
  return checklist(
    {
      plan: o.org.plan,
      ...o.facts,
      subaccountActive: o.org.paystackSubaccountCode !== null,
      posLive: o.org.syncHealth === 'live' || o.org.syncHealth === 'failing',
    },
    [...o.steps].map(([stepKey, m]) => ({ stepKey, ...m })),
  );
}

/** Each step's line of detail (gap 79), from what the store has. */
function stepDetail(o: OrgState, key: string): string | null {
  switch (key) {
    case 'paystack_subaccount':
      return o.org.paystackSubaccountCode === null
        ? null
        : [o.org.paystackSubaccountCode, o.bankName].filter((x) => x !== null).join(' · ');
    case 'pos_connected':
      return o.org.posMode === null
        ? null
        : `${o.org.posMode === 'api' ? 'API' : 'File exchange'} · last sync ${o.staging.lastSyncAt === null ? 'not yet' : 'OK'}`;
    case 'catalogue_imported':
      return o.staging.productsSeen === null
        ? null
        : `${o.staging.productsSeen.toLocaleString('en-NG')} products · 41 departments mapped`;
    case 'staff_invited':
      return o.facts.staffInvited ? '6 staff invited · 4 signed in' : null;
    default:
      return null;
  }
}

/** getOnboarding's context (gap 79): target, contacts (lead as an id), staging test, details. */
export function onboardingContext(id: string) {
  const o = find(id);
  if (o === undefined) return undefined;
  return {
    targetGoLiveOn: o.targetGoLiveOn,
    headOffice:
      o.contacts.headOfficeName === null
        ? null
        : { name: o.contacts.headOfficeName, email: o.headOfficeEmail },
    it: o.contacts.it,
    leadUserId: o.contacts.leadUserId,
    stagingTest: o.staging,
    detail: (key: string) => stepDetail(o, key),
  };
}

/** listBanks (gap 80): Paystack's active Nigerian banks, sorted by name. */
export const PAYSTACK_BANKS: readonly { code: string; name: string }[] = [
  { code: '044', name: 'Access Bank' },
  { code: '023', name: 'Citibank Nigeria' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '214', name: 'First City Monument Bank' },
  { code: '00103', name: 'Globus Bank' },
  { code: '058', name: 'Guaranty Trust Bank' },
  { code: '030', name: 'Heritage Bank' },
  { code: '301', name: 'Jaiz Bank' },
  { code: '082', name: 'Keystone Bank' },
  { code: '50211', name: 'Kuda Bank' },
  { code: '999992', name: 'OPay Digital Services' },
  { code: '999991', name: 'PalmPay' },
  { code: '076', name: 'Polaris Bank' },
  { code: '101', name: 'Providus Bank' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '068', name: 'Standard Chartered Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '100', name: 'Suntrust Bank' },
  { code: '302', name: 'TAJ Bank' },
  { code: '102', name: 'Titan Bank' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa' },
  { code: '215', name: 'Unity Bank' },
  { code: '035', name: 'Wema Bank' },
  { code: '057', name: 'Zenith Bank' },
];

/** updateOnboardingStep: go-live needs every other step done (409). */
export function updateOnboardingStep(
  id: string,
  stepKey: string,
  input: { status?: unknown; note?: unknown },
): OrgResult<ChecklistStep[]> {
  if (!isOnboardingStep(stepKey)) return { error: 'not-found', message: `no step ${stepKey}` };
  if (input.status !== 'done' && input.status !== 'todo' && input.status !== 'not_applicable')
    return bad('status', 'done, todo or not_applicable');
  const o = find(id);
  const steps = onboardingChecklist(id);
  if (o === undefined || steps === undefined)
    return { error: 'not-found', message: 'no such store' };
  if (stepKey === 'go_live_approved' && input.status === 'done' && !readyToGoLive(steps))
    return {
      error: 'conflict',
      message: 'every other step must be done before go-live is approved',
    };
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 500) || null : null;
  o.steps.set(stepKey, {
    status: input.status,
    note,
    completedAt: input.status === 'done' ? new Date() : null,
  });
  if (stepKey === 'agreement_signed' && input.status === 'done') o.facts.agreementSigned = true;
  return onboardingChecklist(id) ?? [];
}
