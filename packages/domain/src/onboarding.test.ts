import { describe, expect, it } from 'vitest';

import { checklist, readyToGoLive, type OnboardingFacts } from './onboarding.ts';

const none: OnboardingFacts = {
  plan: 'pilot',
  agreementSigned: false,
  subaccountActive: false,
  posLive: false,
  catalogueImported: false,
  weightsComplete: false,
  staffInvited: false,
  qrPrinted: false,
  baselinesCollected: false,
};

describe('onboarding checklist (11.1)', () => {
  it('derives what Skipa can see, marks the first open step "now", and keeps notes', () => {
    const steps = checklist({ ...none, agreementSigned: true, subaccountActive: true }, [
      { stepKey: 'pos_connected', status: 'todo', note: 'waiting on vendor', completedAt: null },
    ]);
    expect(steps.map((s) => [s.key, s.status])).toEqual([
      ['agreement_signed', 'done'],
      ['paystack_subaccount', 'done'],
      ['pos_connected', 'now'],
      ['catalogue_imported', 'todo'],
      ['weights_complete', 'todo'],
      ['baselines_collected', 'todo'],
      ['staff_invited', 'todo'],
      ['qr_printed', 'todo'],
      ['go_live_approved', 'todo'],
    ]);
    expect(steps[2]?.note).toBe('waiting on vendor');
  });

  it('baselines do not apply to paid stores; go-live waits for every other step', () => {
    const all = {
      ...none,
      plan: 'paid',
      agreementSigned: true,
      subaccountActive: true,
      posLive: true,
      catalogueImported: true,
      weightsComplete: true,
      staffInvited: true,
      qrPrinted: true,
    };
    const steps = checklist(all, []);
    expect(steps.find((s) => s.key === 'baselines_collected')?.status).toBe('not_applicable');
    expect(steps.find((s) => s.key === 'go_live_approved')?.status).toBe('now');
    expect(readyToGoLive(steps)).toBe(true);
    expect(readyToGoLive(checklist({ ...all, qrPrinted: false }, []))).toBe(false);
    // A manual tick counts.
    expect(
      readyToGoLive(
        checklist({ ...all, qrPrinted: false }, [
          { stepKey: 'qr_printed', status: 'done', note: null, completedAt: new Date() },
        ]),
      ),
    ).toBe(true);
  });
});
