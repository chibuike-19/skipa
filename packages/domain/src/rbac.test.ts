import { describe, expect, it } from 'vitest';

import {
  canInvite,
  hasPermission,
  isPlatformRole,
  PERMISSIONS,
  permissionsFor,
  ROLES,
  surfaceForRole,
} from './rbac.ts';

describe('role permissions (AD §6.3)', () => {
  it('gives exit checkers only exit.check', () => {
    expect(permissionsFor('exit_checker')).toEqual(['exit.check']);
  });

  it('keeps head-office refund approval and settings away from store managers', () => {
    for (const p of [
      'refunds.approve_head_office',
      'settings.flagging.update',
      'catalogue.update',
    ] as const) {
      expect(hasPermission('store_manager', p)).toBe(false);
      expect(hasPermission('head_office_admin', p)).toBe(true);
    }
  });

  it('gives head office everything a manager has', () => {
    for (const p of permissionsFor('store_manager'))
      expect(hasPermission('head_office_admin', p)).toBe(true);
  });

  it('never lets Skipa decide or pay refunds or check exits (AD-07)', () => {
    for (const p of [
      'refunds.approve',
      'refunds.decline',
      'refunds.record_payment',
      'exit.check',
    ] as const)
      expect(hasPermission('super_admin', p)).toBe(false);
    expect(hasPermission('super_admin', 'admin.view_as')).toBe(true);
  });

  it('keeps support agents read-only', () => {
    const writes = permissionsFor('support_agent').filter((p) => !/\.read$/.test(p));
    expect(writes).toEqual([]);
  });

  it('uses only known permission strings', () => {
    for (const role of ROLES)
      for (const p of permissionsFor(role)) expect(PERMISSIONS).toContain(p);
  });
});

describe('invites', () => {
  it('lets managers invite checkers and managers, head office any store role', () => {
    expect(canInvite('store_manager', 'exit_checker')).toBe(true);
    expect(canInvite('store_manager', 'head_office_admin')).toBe(false);
    expect(canInvite('head_office_admin', 'head_office_admin')).toBe(true);
    expect(canInvite('head_office_admin', 'super_admin')).toBe(false);
    expect(canInvite('super_admin', 'support_agent')).toBe(true);
    expect(canInvite('exit_checker', 'exit_checker')).toBe(false);
    expect(canInvite('support_agent', 'exit_checker')).toBe(false);
  });
});

describe('surfaces', () => {
  it('maps roles to apps', () => {
    expect(surfaceForRole('exit_checker')).toBe('exit');
    expect(surfaceForRole('store_manager')).toBe('store');
    expect(surfaceForRole('head_office_admin')).toBe('store');
    expect(surfaceForRole('super_admin')).toBe('admin');
    expect(surfaceForRole('support_agent')).toBe('admin');
    expect(isPlatformRole('store_manager')).toBe(false);
  });
});
