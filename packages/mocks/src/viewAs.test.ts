// "View as store" (SA-03) in the mocks: the admin starts a logged view with a reason; the store
// surface accepts its token as head office, read only, and refuses every write with AUTH-008.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { storeAudit } from './audit.ts';
import { createMockServer } from './node.ts';
import { BRANCHES, HEAD_OFFICE, ORG, STAFF } from './seed.ts';
import { auth, resetState } from './state.ts';

/** MSW answers any origin; nothing is sent anywhere. */
const API = 'https://api.mock.test';
const server = createMockServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterAll(() => {
  server.close();
});
beforeEach(() => {
  resetState();
});

const LEKKI = BRANCHES[0]?.branch.branchId ?? '';
const AS_ADMIN = { 'X-Skipa-Client': 'admin/0.0.0', 'Content-Type': 'application/json' };

async function startViewAs(body: Record<string, unknown>) {
  auth.signIn('admin');
  return fetch(`${API}/v1/admin/view-as`, {
    method: 'POST',
    headers: AS_ADMIN,
    body: JSON.stringify(body),
  });
}

describe('view as store', () => {
  it('lists a store’s branches with the ids the store mocks use', async () => {
    auth.signIn('admin');
    const res = await fetch(`${API}/v1/admin/organisations/${ORG.adunni}/branches`, {
      headers: AS_ADMIN,
    });
    const list = (await res.json()) as { id: string; name: string }[];
    expect(list.map((b) => [b.id, b.name])).toEqual([
      [LEKKI, 'Lekki Phase 1'],
      [BRANCHES[1]?.branch.branchId, 'Ikeja GRA'],
    ]);
  });

  it('starts a logged view and gives a read-only head office session', async () => {
    const res = await startViewAs({
      organisationId: ORG.adunni,
      branchId: LEKKI,
      reason: 'Checking Ikeja sync alert',
    });
    expect(res.status).toBe(201);
    const { token } = (await res.json()) as { token: string };
    const logged = storeAudit.platformList({
      organisationId: ORG.adunni,
      action: 'admin.view_as',
      from: null,
      to: null,
    })[0];
    expect(logged).toMatchObject({
      reason: 'Checking Ikeja sync alert',
      after: { branchId: LEKKI },
    });

    const asStore = { 'X-Skipa-Client': 'store/0.0.0', Authorization: `Bearer ${token}` };
    const me = (await (await fetch(`${API}/v1/auth/session`, { headers: asStore })).json()) as {
      name: string;
      role: string;
      branchIds: string[];
    };
    expect(me).toMatchObject({
      name: STAFF.admin.name,
      role: HEAD_OFFICE.role,
      branchIds: [LEKKI],
    });

    const write = await fetch(`${API}/v1/auth/sign-out`, { method: 'POST', headers: asStore });
    expect(write.status).toBe(403);
    expect(((await write.json()) as { error: { code: string } }).error.code).toBe('AUTH-008');
  });

  it('refuses an unknown store or a branch of another store', async () => {
    const other = BRANCHES[2]?.branch.branchId;
    const res = await startViewAs({
      organisationId: ORG.adunni,
      branchId: other,
      reason: 'Checking Ikeja sync alert',
    });
    expect(res.status).toBe(409);
    expect((await startViewAs({ organisationId: ORG.adunni, reason: 'short' })).status).toBe(400);
  });
});
