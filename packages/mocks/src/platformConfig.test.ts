// Platform configuration as apps/api keeps it (SA-04, CS-06, 7.2, NT-03).
import { afterEach, describe, expect, it } from 'vitest';

import { platformConfig, resetConfig } from './platformConfig.ts';

afterEach(() => {
  resetConfig();
});

describe('platformConfig', () => {
  it('changes a flag only with a reason and a valid rollout', () => {
    expect(platformConfig.updateFlag('referrals', { enabled: true, reason: 'Try' })).toMatchObject({
      field: 'reason',
    });
    expect(
      platformConfig.updateFlag('referrals', { rollout: { percent: 120 }, reason: 'Half of them' }),
    ).toMatchObject({ field: 'rollout.percent' });
    expect(platformConfig.updateFlag('nope', { reason: 'Turning it on' })).toBe('not-found');
    expect(
      platformConfig.updateFlag('referrals', { enabled: true, reason: 'Phase 2 starts' }),
    ).toMatchObject({ key: 'referrals', enabled: true, rollout: {} });
  });

  it('changes only the settings sent', () => {
    expect(platformConfig.updateSettings({})).toMatchObject({ field: 'settings' });
    expect(platformConfig.updateSettings({ emailDailyReserve: 400 })).toMatchObject({
      field: 'emailDailyReserve',
    });
    const next = platformConfig.updateSettings({ emailDailyReserve: 50 });
    expect(next).toMatchObject({ emailDailyReserve: 50, timeouts: { adminIdleMinutes: 30 } });
  });

  it('saves a template as a new version, the only one in use when asked', () => {
    expect(
      platformConfig.saveTemplate('exit_offline', 'email', {
        subject: 'Offline',
        body: '{{storeName}} is offline',
      }),
    ).toMatchObject({ field: 'body', message: 'unknown placeholders: storeName' });
    const saved = platformConfig.saveTemplate('shopper_code', 'sms', {
      body: 'Code {{code}}.',
      activate: true,
    });
    expect(saved).toMatchObject({ version: 3, active: true });
    const versions = platformConfig.templates().filter((t) => t.key === 'shopper_code');
    expect(versions.map((t) => [t.version, t.active])).toEqual([
      [3, true],
      [2, false],
      [1, false],
    ]);
  });

  it('refuses a standard category key that is taken or malformed', () => {
    const base = { name: 'Snacks', defaultCheckLevel: 'standard' };
    expect(platformConfig.createCategory({ ...base, key: 'snacks' })).toBe('exists');
    expect(platformConfig.createCategory({ ...base, key: 'Big Toys!' })).toMatchObject({
      field: 'key',
    });
  });
});
