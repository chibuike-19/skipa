// Super admin (F6): the TOTP second step (SA-01, D-23) and the platform alert centre (14.4),
// following identity/service.ts and notifications/service.ts.
//
// Second step: off by default, as the seeded `superadmin_second_step` flag is. The
// `admin-second-step` scenario turns it on with Tolu already enrolled; `admin-second-step-setup`
// turns it on before Tolu has set it up, so the sign-in offers the set-up first.
import { getScenario } from './scenarios.ts';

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
  platformSwitch = { on: true, reason: null, at: null };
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
      linkPath: '/disputes',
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
      linkPath: '/stores',
      occurrences: 5,
      firstSeenAt: minutesAgo(42),
    }),
    alert(4, {
      code: 'SUPP-002',
      severity: 'high',
      status: 'open',
      title: 'Ticket escalated to Skipa · Adunni Mart Lekki Phase 1',
      body: '“Charged twice for one basket” · T-LK-1038',
      linkPath: '/support',
      firstSeenAt: minutesAgo(25),
    }),
    alert(5, {
      code: 'PAY-001',
      severity: 'critical',
      status: 'acknowledged',
      title: 'Payments unavailable · Bode’s Supermarket',
      body: 'Paystack subaccount check failed at 09:14. Shoppers were sent to the tills for 6 minutes.',
      linkPath: '/stores',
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

let platformSwitch: { on: boolean; reason: string | null; at: string | null } = {
  on: true,
  reason: null,
  at: null,
};

/** False while the super admin has switched every store off: check-ins stop everywhere. */
export const platformOn = (): boolean => platformSwitch.on;

/** platformSwitch: SYS-409 when already in that state. */
export function setPlatformSwitch(on: boolean, reason: string): 'ok' | 'same' {
  if (platformSwitch.on === on) return 'same';
  platformSwitch = { on, reason, at: new Date().toISOString() };
  return 'ok';
}

// ---------- organisations (SA-Overview "Stores right now", SA-Stores) ----------

export interface MockOrganisation {
  id: string;
  name: string;
  legalName: string;
  status: 'onboarding' | 'pilot' | 'live' | 'paused' | 'ended';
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
}

/** The canvas's four stores; Adunni Mart and Harbour Grocers are the seeded organisations. */
export function seedOrganisations(ids: { adunni: string; harbour: string }): MockOrganisation[] {
  return [
    {
      id: ids.adunni,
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
    },
    {
      id: ids.harbour,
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
    },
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
    },
    {
      id: '0193a1f2-0000-7000-8000-00000000000d',
      name: 'Eko Fresh Market',
      legalName: 'Eko Fresh Market Limited',
      status: 'onboarding',
      plan: 'paid',
      pilotEndsOn: null,
      platformFeeBps: 200,
      paystackSubaccountCode: null,
      posMode: 'api',
      posConnector: 'generic_csv',
      branches: 1,
      syncHealth: 'testing',
      sales30dKobo: 0,
      adoptionPct: null,
    },
  ];
}
