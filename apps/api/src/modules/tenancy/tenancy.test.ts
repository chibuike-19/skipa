import { describe, expect, it } from 'vitest';

import { flagApplies, qrCodePrefix } from './service.ts';
import { renderQrSign } from './sign.ts';

describe('feature flag rollout (SA-04)', () => {
  const org = '01934f2a-0000-7000-8000-00000000000a';
  it('is off when disabled, whatever the targets', () => {
    expect(flagApplies(false, {}, 'k', { organisationId: org })).toBe(false);
  });

  it('applies everywhere when enabled with no targets', () => {
    expect(flagApplies(true, {}, 'k', {})).toBe(true);
    expect(flagApplies(true, { organisationIds: [], branchIds: [], percent: 0 }, 'k', {})).toBe(
      true,
    );
  });

  it('applies only to listed organisations or branches', () => {
    const rollout = { organisationIds: [org], branchIds: ['b1'] };
    expect(flagApplies(true, rollout, 'k', { organisationId: org })).toBe(true);
    expect(flagApplies(true, rollout, 'k', { branchId: 'b1' })).toBe(true);
    expect(flagApplies(true, rollout, 'k', { organisationId: 'other', branchId: 'b2' })).toBe(
      false,
    );
  });

  it('gives a stable share of subjects for a percentage', () => {
    const subjects = Array.from({ length: 2_000 }, (_, i) => `device-${i}`);
    const on = subjects.filter((s) =>
      flagApplies(true, { percent: 25 }, 'new_flow', { subjectId: s }),
    );
    expect(on.length / subjects.length).toBeGreaterThan(0.2);
    expect(on.length / subjects.length).toBeLessThan(0.3);
    // Same answer every time for the same subject.
    expect(on.every((s) => flagApplies(true, { percent: 25 }, 'new_flow', { subjectId: s }))).toBe(
      true,
    );
    expect(flagApplies(true, { percent: 25 }, 'new_flow', {})).toBe(false);
  });
});

describe('QR codes', () => {
  it('names codes QR-<branch>-<3 letters>-', () => {
    expect(qrCodePrefix('LK', 'Main entrance')).toBe('QR-LK-ENT-');
    expect(qrCodePrefix('VI', 'Car park')).toBe('QR-VI-PAR-');
    expect(qrCodePrefix('IK', 'Door 2')).toBe('QR-IK-DOO-');
    expect(qrCodePrefix('IK', '2')).toBe('QR-IK-XXX-');
    expect(/^QR-[A-Z]{2,4}-[A-Z]{3}-$/.test(qrCodePrefix('LKA', 'Side entrance'))).toBe(true);
  });

  it('renders a one-page A4 PDF sign', async () => {
    const pdf = await renderQrSign({
      url: 'https://shop.skipa.ng/q/QR-LK-ENT-01',
      code: 'QR-LK-ENT-01',
      storeName: 'Adunni Mart',
      branchName: 'Lekki Phase 1',
      locationLabel: 'Main entrance',
      primary: '#7A1F4A',
      onPrimary: '#FFFFFF',
    });
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(pdf.length).toBeLessThan(200_000);
  });
});
