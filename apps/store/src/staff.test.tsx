// Staff and roles against the MSW mocks (SD-Staff, RB-01, RB-03, RB-04): the team in view, invites
// by email (exit checkers too, AD-04) with one branch for an exit checker, the API's answer for an
// email already invited, resend and cancel, suspend with a logged reason, restore, edit and remove;
// a manager can't make anyone head office, and nobody changes their own access.
import { HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createQueryClient } from './api.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const requests: { method: string; path: string; body: unknown; key: string | null }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname;
    const key = request.headers.get('Idempotency-Key');
    void request
      .clone()
      .text()
      .then((text) => {
        requests.push({
          method: request.method,
          path,
          key,
          body: text === '' ? undefined : (JSON.parse(text) as unknown),
        });
      });
  });
});
beforeEach(() => {
  requests.length = 0;
  setScenario('default');
  for (const id of [STAFF.store.id, HEAD_OFFICE.id])
    localStorage.setItem(`skipa.tour.dashboard.${id}`, 'completed');
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetState();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

async function openStaff(email: string = STAFF.store.email) {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/'] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Work email'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '482913' } });
  await screen.findByRole('heading', { name: 'Live view' });
  await router.navigate({ to: '/staff' });
  await screen.findByRole('heading', { name: 'Staff and roles' });
  await screen.findByText('Tobi Adewale');
  return { router };
}

const row = (name: string) => {
  const tr = within(screen.getByRole('table')).getByText(name).closest('tr');
  if (tr === null) throw new Error(`no row for ${name}`);
  return tr;
};
const names = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((tr) => tr.querySelector('b')?.textContent);
const sent = (method: string, suffix: string) =>
  requests.filter((r) => r.method === method && r.path.endsWith(suffix));

describe('the team (SD-Staff)', () => {
  it('the manager sees Lekki’s people with role, where they work, sessions and status', async () => {
    await openStaff();
    expect(names()).toEqual(['Amaka Eze', 'Bisi Kalu', 'Chidi Okafor', 'Tobi Adewale']);
    // Ikeja's people are not the manager's, nor is head office.
    expect(screen.queryByText('Musa Ibrahim')).toBeNull();
    expect(screen.queryByText('Femi Ogunleye')).toBeNull();
    const tobi = row('Tobi Adewale');
    for (const text of ['Exit checker', 'Lekki Phase 1', 'Exit mode', 'Active'])
      expect(within(tobi).getByText(text)).toBeTruthy();
    expect(within(row('Amaka Eze')).getByText('Invited')).toBeTruthy();
    // 95 minutes ago: a time today, or the day before just after midnight.
    expect(
      within(row('Amaka Eze')).getByText(/^Invited (\d\d:\d\d|\w{3} \d{1,2} \w{3})$/),
    ).toBeTruthy();
    // Their own row: no actions.
    expect(within(row('Bisi Kalu')).getByText('You')).toBeTruthy();
    expect(within(row('Bisi Kalu')).queryByRole('button')).toBeNull();
  });

  it('head office sees everyone, with "All branches" for head office', async () => {
    await openStaff(HEAD_OFFICE.email);
    expect(names()).toHaveLength(7);
    expect(within(row('Femi Ogunleye')).getByText('All branches')).toBeTruthy();
    expect(within(row('Yemi Lawal')).getByText('Suspended')).toBeTruthy();
    expect(within(row('Yemi Lawal')).getByRole('button', { name: 'Restore' })).toBeTruthy();
    expect(within(row('Musa Ibrahim')).getByText('Dashboard')).toBeTruthy();
  });

  it('nothing here says so', async () => {
    setScenario('empty-states');
    const queryClient = createQueryClient();
    const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/'] }));
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    fireEvent.change(await screen.findByLabelText('Work email'), {
      target: { value: STAFF.store.email },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '482913' } });
    await screen.findByRole('heading', { name: 'Live view' });
    await router.navigate({ to: '/staff' });
    await screen.findByRole('heading', { name: 'No one here yet' });
  });
});

describe('inviting (RB-03, AD-04)', () => {
  const openInvite = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add team member' }));
    return screen.findByRole('dialog', { name: 'Add a team member' });
  };

  it('invites an exit checker by email to the branch in view, with an Idempotency-Key', async () => {
    await openStaff();
    const panel = await openInvite();
    // A manager can't make anyone head office.
    expect(within(panel).queryByRole('radio', { name: /Head office admin/ })).toBeNull();
    expect(
      within(panel)
        .getByRole('radio', { name: /Exit checker/ })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      within(panel).getByText('We’ll email an invite. They sign in to exit mode with this email.'),
    ).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText('Full name'), {
      target: { value: 'Ngozi Bello' },
    });
    fireEvent.change(within(panel).getByLabelText('Work email'), {
      target: { value: 'Ngozi.B@adunnimart.example ' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Send invite' }));
    await screen.findByText('Invite sent to ngozi.b@adunnimart.example. It lasts 7 days.');
    const invite = sent('POST', '/v1/store/staff/invites')[0];
    expect(invite?.body).toEqual({
      name: 'Ngozi Bello',
      email: 'ngozi.b@adunnimart.example',
      role: 'exit_checker',
      branchIds: [STAFF.store.branchIds[0]],
    });
    expect(invite?.key).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => {
      expect(within(row('Ngozi Bello')).getByText('Invited')).toBeTruthy();
    });
  });

  it('checks the form first, and shows the API’s answer for an email already invited', async () => {
    await openStaff();
    const panel = await openInvite();
    fireEvent.click(within(panel).getByRole('button', { name: 'Send invite' }));
    expect(
      await within(panel).findByText('Enter their full name (2 to 80 characters).'),
    ).toBeTruthy();
    expect(within(panel).getByText('Enter a work email, like name@yourstore.com.')).toBeTruthy();
    expect(sent('POST', '/invites')).toHaveLength(0);

    fireEvent.change(within(panel).getByLabelText('Full name'), {
      target: { value: 'Amaka Eze' },
    });
    fireEvent.change(within(panel).getByLabelText('Work email'), {
      target: { value: 'amaka.e@adunnimart.example' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Send invite' }));
    expect(
      await within(panel).findByText(
        'This email already has an invite waiting. Resend it from the list.',
      ),
    ).toBeTruthy();
  });

  it('head office invites a manager to both branches, or head office with no branches', async () => {
    await openStaff(HEAD_OFFICE.email);
    const panel = await openInvite();
    fireEvent.click(within(panel).getByRole('radio', { name: /Store manager/ }));
    fireEvent.change(within(panel).getByLabelText('Full name'), {
      target: { value: 'Kemi Ade' },
    });
    fireEvent.change(within(panel).getByLabelText('Work email'), {
      target: { value: 'kemi.a@adunnimart.example' },
    });
    // In "All branches", nothing is chosen yet: at least one is needed.
    fireEvent.click(within(panel).getByRole('button', { name: 'Send invite' }));
    expect(await within(panel).findByText('Choose at least one branch.')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Lekki Phase 1' }));
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Ikeja GRA' }));
    fireEvent.click(within(panel).getByRole('radio', { name: /Head office admin/ }));
    expect(within(panel).getByText('Head office admins cover every branch.')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Send invite' }));
    await screen.findByText('Invite sent to kemi.a@adunnimart.example. It lasts 7 days.');
    expect(sent('POST', '/invites')[0]?.body).toMatchObject({
      role: 'head_office_admin',
      branchIds: [],
    });
  });

  it('resends and cancels a pending invite', async () => {
    await openStaff();
    fireEvent.click(within(row('Amaka Eze')).getByRole('button', { name: 'Resend invite' }));
    await screen.findByText('New invite sent to Amaka Eze. The old link no longer works.');
    expect(sent('POST', '/invite/resend')).toHaveLength(1);
    fireEvent.click(within(row('Amaka Eze')).getByRole('button', { name: 'Cancel invite' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel Amaka Eze’s invite?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel invite' }));
    await screen.findByText('Amaka Eze’s invite was cancelled.');
    // No reason given: no body (the reason is optional, gap 23).
    expect(sent('DELETE', '/invite').map((r) => r.body)).toEqual([undefined]);
    await waitFor(() => {
      expect(screen.queryByText('Amaka Eze')).toBeNull();
    });
  });
});

describe('an invite dealt with elsewhere (gap 21)', () => {
  it('says the invite was already accepted (SYS-400 no_pending_invite), not a generic error', async () => {
    await openStaff();
    // Amaka accepted her invite after this page loaded: the API answers the contract's 400.
    server.use(
      http.post('*/v1/store/staff/:userId/invite/resend', () =>
        HttpResponse.json(
          {
            error: {
              code: 'SYS-400',
              message: 'no pending invite to resend',
              userMessage: 'Something in the request isn’t right.',
              details: { field: 'userId', reason: 'no_pending_invite' },
              requestId: 'req_test',
            },
          },
          { status: 400 },
        ),
      ),
    );
    fireEvent.click(within(row('Amaka Eze')).getByRole('button', { name: 'Resend invite' }));
    await screen.findByText('That invite was already accepted. The list is up to date now.');
  });
});

describe('changing access (RB-03, RB-04)', () => {
  it('suspends with a logged reason; the person is signed out', async () => {
    await openStaff();
    fireEvent.click(within(row('Tobi Adewale')).getByRole('button', { name: 'Suspend' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Suspend Tobi Adewale?' });
    expect(within(dialog).getByText(/is signed in on 1 device/)).toBeTruthy();
    // "Another reason" needs words.
    fireEvent.change(within(dialog).getByLabelText('Reason (logged, required)'), {
      target: { value: 'other' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend now' }));
    expect(await within(dialog).findByText('Give a reason (at least 3 characters).')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Reason (logged, required)'), {
      target: { value: 'review' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend now' }));
    await screen.findByText('Tobi Adewale was suspended and signed out.');
    expect(sent('PATCH', '')[0]?.body).toEqual({
      status: 'suspended',
      reason: 'Under review: unusual exit pattern',
    });
    await waitFor(() => {
      expect(within(row('Tobi Adewale')).getByText('Suspended')).toBeTruthy();
    });
    expect(within(row('Tobi Adewale')).getAllByRole('cell')[5]?.textContent).toBe('0');
  });

  it('restores someone suspended, with a reason', async () => {
    await openStaff(HEAD_OFFICE.email);
    fireEvent.click(within(row('Yemi Lawal')).getByRole('button', { name: 'Restore' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Restore Yemi Lawal?' });
    fireEvent.change(within(dialog).getByLabelText('Reason (logged)'), {
      target: { value: 'Review closed' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore access' }));
    await screen.findByText('Yemi Lawal can sign in again.');
    expect(sent('PATCH', '')[0]?.body).toEqual({ status: 'active', reason: 'Review closed' });
  });

  it('edits role and branches with a reason, only once something changed', async () => {
    await openStaff(HEAD_OFFICE.email);
    fireEvent.click(within(row('Chidi Okafor')).getByRole('button', { name: 'Edit' }));
    const panel = await screen.findByRole('dialog', { name: 'Edit Chidi Okafor' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' }));
    expect(await within(panel).findByText('Change their role or branches first.')).toBeTruthy();
    expect(sent('PATCH', '')).toHaveLength(0);

    fireEvent.click(within(panel).getByRole('radio', { name: /Store manager/ }));
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Ikeja GRA' }));
    fireEvent.change(within(panel).getByLabelText('Reason for the change (logged)'), {
      target: { value: 'Promoted to manager' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Chidi Okafor’s access was updated and they were signed out.');
    const patch = sent('PATCH', '')[0]?.body as { branchIds: string[] };
    expect(patch).toMatchObject({ role: 'store_manager', reason: 'Promoted to manager' });
    expect([...patch.branchIds].sort()).toEqual([...HEAD_OFFICE.branchIds].sort());
    await waitFor(() => {
      expect(within(row('Chidi Okafor')).getByText('Store manager')).toBeTruthy();
    });
  });

  it('removes someone from the edit panel', async () => {
    await openStaff();
    fireEvent.click(within(row('Chidi Okafor')).getByRole('button', { name: 'Edit' }));
    const panel = await screen.findByRole('dialog', { name: 'Edit Chidi Okafor' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Remove from team' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove Chidi Okafor?' });
    // The reason is optional and goes to the audit log (gap 23).
    fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), {
      target: { value: 'Moved to the Ikeja warehouse' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await screen.findByText('Chidi Okafor was removed from the team.');
    expect(sent('DELETE', `/v1/store/staff/${STAFF.exit.id}`).map((r) => r.body)).toEqual([
      { reason: 'Moved to the Ikeja warehouse' },
    ]);
    await waitFor(() => {
      expect(screen.queryByText('Chidi Okafor')).toBeNull();
    });
  });
});

describe('where someone is signed in (gap 20)', () => {
  it('lists a person’s devices and signs one out with a reason, without suspending them', async () => {
    await openStaff(HEAD_OFFICE.email);
    // Your own count is plain: nobody changes their own access.
    expect(within(row('Femi Ogunleye')).queryByRole('button', { name: /devices?:/ })).toBeNull();
    fireEvent.click(
      within(row('Bisi Kalu')).getByRole('button', {
        name: '2 devices: see where Bisi Kalu is signed in',
      }),
    );
    const panel = await screen.findByRole('dialog', { name: 'Where Bisi Kalu is signed in' });
    const devices = await within(panel).findAllByRole('listitem');
    expect(devices.map((d) => d.querySelector('b')?.textContent)).toEqual([
      'Chrome on Windows · Dashboard',
      'Safari on iPhone · Dashboard',
    ]);
    expect(devices[0]?.textContent).toMatch(/Signed in .+, last seen /);

    fireEvent.change(within(panel).getByLabelText('Reason (optional)'), {
      target: { value: 'Phone lost' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Sign out Safari on iPhone' }));
    await screen.findByText('Bisi Kalu was signed out of that device.');
    const ended = sent('DELETE', '/sessions/0193a1f2-0000-7000-8000-0000c0020001');
    expect(ended.map((r) => [r.path.split('/')[4], r.body])).toEqual([
      [STAFF.store.id, { reason: 'Phone lost' }],
    ]);
    await waitFor(() => {
      expect(within(panel).getAllByRole('listitem')).toHaveLength(1);
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Close panel' }));
    // Still active, with one device left.
    expect(within(row('Bisi Kalu')).getByText('Active')).toBeTruthy();
    expect(
      await within(row('Bisi Kalu')).findByRole('button', {
        name: '1 device: see where Bisi Kalu is signed in',
      }),
    ).toBeTruthy();
  });
});
