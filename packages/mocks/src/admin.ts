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
