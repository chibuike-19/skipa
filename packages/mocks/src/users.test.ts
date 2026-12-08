// The super admin's user list and platform audit log, as apps/api answers them (11.1, RB-04, SA-07).
import { afterEach, describe, expect, it } from 'vitest';

import { storeAudit } from './audit.ts';
import { ORG } from './seed.ts';
import { resetState } from './state.ts';
import { listUsers } from './users.ts';

afterEach(() => {
  resetState();
});

describe('listUsers', () => {
  it('matches name or email and one role, newest id first', () => {
    const all = listUsers({ q: null, role: null, cursor: null });
    if ('field' in all) throw new Error(all.message);
    expect(all.data.map((u) => u.id)).toEqual([...all.data.map((u) => u.id)].sort().reverse());
    const harbour = listUsers({ q: 'HARBOUR', role: null, cursor: null });
    expect('data' in harbour && harbour.data.map((u) => u.name).sort()).toEqual([
      'Ifeoma Eze',
      'Kemi Adeyemi',
      'Sola Martins',
    ]);
    const exit = listUsers({ q: null, role: 'exit_checker', cursor: null });
    expect('data' in exit && exit.data.every((u) => u.role === 'exit_checker')).toBe(true);
    expect(listUsers({ q: null, role: null, cursor: '!!' })).toMatchObject({ field: 'cursor' });
  });
});

describe('platform audit log', () => {
  it('holds every store’s entries and the Skipa team’s, filtered by store and action', () => {
    const none = { organisationId: null, action: null, from: null, to: null };
    // A refund, a plan change and the branding publish.
    expect(storeAudit.platformList({ ...none, organisationId: ORG.harbour })).toHaveLength(3);
    const storeExportsBefore = storeAudit.list(ORG.adunni, {
      action: 'export.',
      from: null,
      to: null,
    });
    storeAudit.recordPlatform({
      organisationId: null,
      actorName: 'Tolu Adebayo',
      actorRole: 'super_admin',
      action: 'export.create',
      targetType: 'export',
      targetId: null,
      branchId: null,
      before: null,
      after: { dataset: 'audit_log' },
      reason: null,
    });
    const exports = storeAudit.platformList({ ...none, action: 'export.' });
    expect(exports[0]).toMatchObject({ action: 'export.create', organisationId: null });
    // The store's own log doesn't show the Skipa team's export.
    expect(storeAudit.list(ORG.adunni, { action: 'export.', from: null, to: null })).toEqual(
      storeExportsBefore,
    );
  });
});
