// Store onboarding checklist (PRD 11.1, SA-Onboarding). Pure: no I/O.
//
// Steps Skipa can see for itself are derived (a subaccount exists, the POS is live, products are
// imported, …); the super admin ticks the rest, adds notes, or marks a step not applicable. The
// first step not done is "now". Go-live can only be approved once every other step is done.

export const ONBOARDING_STEPS = [
  { key: 'agreement_signed', label: 'Agreement signed' },
  { key: 'paystack_subaccount', label: 'Paystack subaccount created' },
  { key: 'pos_connected', label: 'POS connected and live' },
  { key: 'catalogue_imported', label: 'Catalogue imported' },
  { key: 'weights_complete', label: 'Weights complete' },
  { key: 'baselines_collected', label: 'Loss baselines collected (pilot)' },
  { key: 'staff_invited', label: 'Store staff invited' },
  { key: 'qr_printed', label: 'QR signs printed' },
  { key: 'go_live_approved', label: 'Go-live approved' },
] as const;

export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]['key'];
export type ManualStatus = 'done' | 'todo' | 'not_applicable';
export type StepStatus = 'done' | 'now' | 'todo' | 'not_applicable';

export function isOnboardingStep(key: string): key is OnboardingStepKey {
  return ONBOARDING_STEPS.some((s) => s.key === key);
}

export interface OnboardingFacts {
  plan: string;
  agreementSigned: boolean;
  subaccountActive: boolean;
  posLive: boolean;
  catalogueImported: boolean;
  weightsComplete: boolean;
  staffInvited: boolean;
  qrPrinted: boolean;
  baselinesCollected: boolean;
}

/** What the facts alone say about a step (true: done; 'na': not applicable; false: not yet). */
function derived(key: OnboardingStepKey, f: OnboardingFacts): boolean | 'na' {
  switch (key) {
    case 'agreement_signed':
      return f.agreementSigned;
    case 'paystack_subaccount':
      return f.subaccountActive;
    case 'pos_connected':
      return f.posLive;
    case 'catalogue_imported':
      return f.catalogueImported;
    case 'weights_complete':
      return f.weightsComplete;
    case 'baselines_collected':
      return f.plan === 'pilot' ? f.baselinesCollected : 'na';
    case 'staff_invited':
      return f.staffInvited;
    case 'qr_printed':
      return f.qrPrinted;
    case 'go_live_approved':
      return false;
  }
}

export interface ChecklistStep {
  key: OnboardingStepKey;
  label: string;
  status: StepStatus;
  completedAt: string | null;
  note: string | null;
}

export function checklist(
  facts: OnboardingFacts,
  manual: readonly {
    stepKey: string;
    status: string;
    note: string | null;
    completedAt: Date | null;
  }[],
) {
  const steps = ONBOARDING_STEPS.map((s): ChecklistStep => {
    const m = manual.find((r) => r.stepKey === s.key);
    const d = derived(s.key, facts);
    let status: Exclude<StepStatus, 'now'>;
    if (m?.status === 'not_applicable' || d === 'na') status = 'not_applicable';
    else if (d || m?.status === 'done') status = 'done';
    else status = 'todo';
    return {
      key: s.key,
      label: s.label,
      status,
      completedAt: status === 'done' ? (m?.completedAt?.toISOString() ?? null) : null,
      note: m?.note ?? null,
    };
  });
  const next = steps.find((s) => s.status === 'todo');
  if (next) next.status = 'now';
  return steps;
}

/** Go-live may be approved only when every other step is done or not applicable. */
export function readyToGoLive(steps: readonly ChecklistStep[]): boolean {
  return steps
    .filter((s) => s.key !== 'go_live_approved')
    .every((s) => s.status === 'done' || s.status === 'not_applicable');
}
