// Users and roles (SA-Users) and the Audit log (SA-Audit) with its logged export, on the mocks.
import { resetState } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from './api.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  cleanup();
  setScenario('default');
  resetState();
  vi.restoreAllMocks();
});
afterAll(() => {
  server.close();
});

async function signInAt(path: string, heading: string) {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Work email'), {
    target: { value: 'tolu@skipa.example' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '482913' } });
  await screen.findByRole('heading', { level: 1, name: heading });
  return router;
}

const table = async (name: string) => screen.findByRole('table', { name });
const rowTexts = (el: HTMLElement) =>
  within(el)
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.textContent);

describe('Users and roles (SA-Users)', () => {
  it('lists every user with role, sign-in and status; search and role filter', async () => {
    const router = await signInAt('/users', 'Users and roles');
    let rows = rowTexts(await table('Users'));
    expect(rows.find((r) => r.startsWith('Tolu Adebayo'))).toMatch(
      /SkipaSuper adminEmail code.*1Active/,
    );
    expect(rows.find((r) => r.startsWith('Ifeoma Eze'))).toMatch(
      /Harbour GrocersExit checkerPhone codeNot yet0Invited/,
    );
    expect(rows.find((r) => r.startsWith('Grace Okon'))).toMatch(/Suspended$/);

    fireEvent.change(screen.getByLabelText('Search users'), { target: { value: 'harbour' } });
    await waitFor(async () => {
      rows = rowTexts(await table('Users'));
      expect(rows).toHaveLength(3);
    });

    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'exit_checker' } });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ role: 'exit_checker' });
    });
    await waitFor(async () => {
      expect(rowTexts(await table('Users'))).toEqual([expect.stringMatching(/^Ifeoma Eze/)]);
    });
  });
});

describe('Users and roles: tabs, invites and sessions (gap 100)', () => {
  it('counts each tab and lists the Skipa team or who is signed in now', async () => {
    const router = await signInAt('/users', 'Users and roles');
    expect(await screen.findByRole('tab', { name: /All users/ })).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Skipa team/ }).textContent).toBe('Skipa team2');
    });
    expect(
      await screen.findByText(/^\d+ invited, not yet signed in · \d+ suspended$/),
    ).toBeTruthy();

    fireEvent.mouseDown(screen.getByRole('tab', { name: /Skipa team/ }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ tab: 'skipa_team' });
    });
    await waitFor(async () => {
      expect(rowTexts(await table('Users')).map((r) => r.split('@')[0])).toEqual([
        expect.stringMatching(/^Ngozi Bello/),
        expect.stringMatching(/^Tolu Adebayo/),
      ]);
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Signed in now/ }));
    await waitFor(async () => {
      const rows = rowTexts(await table('Users'));
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.some((r) => r.startsWith('Kemi Adeyemi'))).toBe(false);
    });
  });

  it('invites a support agent, and refuses an email someone has', async () => {
    await signInAt('/users', 'Users and roles');
    fireEvent.click(await screen.findByRole('button', { name: 'Invite to the Skipa team' }));
    const panel = await screen.findByRole('dialog', { name: 'Invite to the Skipa team' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Send invite' }));
    expect(within(panel).getByText('Give a name of 2 to 80 characters.')).toBeTruthy();
    expect(within(panel).getByText('Give a work email address.')).toBeTruthy();

    fireEvent.change(within(panel).getByLabelText('Name'), { target: { value: 'Ngozi B' } });
    fireEvent.change(within(panel).getByLabelText('Work email'), {
      target: { value: 'ngozi@skipa.example' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Send invite' }));
    expect(
      await within(panel).findByText('Someone already has this email. Find them in the list.'),
    ).toBeTruthy();

    fireEvent.change(within(panel).getByLabelText('Name'), { target: { value: 'Dayo Bankole' } });
    fireEvent.change(within(panel).getByLabelText('Work email'), {
      target: { value: 'dayo@skipa.example' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Send invite' }));
    expect(
      await screen.findByText('Invite sent to Dayo Bankole at dayo@skipa.example.'),
    ).toBeTruthy();
    await waitFor(async () => {
      expect(rowTexts(await table('Users'))[0]).toMatch(
        /^Dayo Bankoledayo@skipa\.exampleSkipaSkipa supportEmail codeNot yet0Invited$/,
      );
    });
  });

  it('ends someone’s sessions with a reason; not on your own account', async () => {
    await signInAt('/users', 'Users and roles');
    await table('Users');
    expect(screen.queryByRole('button', { name: 'End Tolu Adebayo’s sessions' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'End Sola Martins’s sessions' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'End Sola Martins’s sessions?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'End sessions' }));
    expect(within(dialog).getByText('Say why, in at least 10 characters.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Lost phone, reported by Harbour' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'End sessions' }));
    expect(await screen.findByText('Sola Martins is signed out everywhere.')).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'End Sola Martins’s sessions' })).toBeNull();
    });
  });
});

describe('Audit log (SA-Audit)', () => {
  it('shows who did what, and filters by store and kind of action in the URL', async () => {
    const router = await signInAt('/audit', 'Audit log');
    const rows = rowTexts(await table('Audit log'));
    expect(rows.find((r) => r.includes('Changed a feature flag'))).toMatch(
      /Tolu AdebayoSuper adminIP 102\.89\.•\.•SkipaChanged a feature flagfirst_time_tours.*Enabled: Off → Enabled: On · Percent: 50A\/B test before rollout/,
    );
    expect(rows.find((r) => r.includes('Switched off Skipa'))).toMatch(
      /Bisi KaluStore managerIP 197\.210\.•\.•Adunni MartSwitched off SkipaOn → OffPOS down at the tills/,
    );

    expect(rows.find((r) => r.includes('Changed platform settings'))).toMatch(
      /Email daily reserve: 30 → Email daily reserve: 40/,
    );
    expect(rows.find((r) => r.includes('Viewed as store'))).toMatch(/Expires at: /);

    fireEvent.change(screen.getByLabelText('Store'), {
      target: { value: '0193a1f2-0000-7000-8000-00000000000b' },
    });
    await waitFor(async () => {
      const harbour = rowTexts(await table('Audit log'));
      expect(harbour).toHaveLength(2);
      expect(harbour[0]).toMatch(
        /Kemi AdeyemiHead office adminIP 105\.112\.•\.•Harbour GrocersRequested a refund/,
      );
    });
    fireEvent.change(screen.getByLabelText('Store'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'flags' } });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ kind: 'flags' });
    });
    await waitFor(async () => {
      expect(rowTexts(await table('Audit log'))).toHaveLength(1);
    });
  });

  it('searches the log as free text (gap 100)', async () => {
    await signInAt('/audit?period=all', 'Audit log');
    await table('Audit log');
    fireEvent.change(screen.getByLabelText('Search the log'), {
      target: { value: 'test before' },
    });
    await waitFor(async () => {
      const rows = rowTexts(await table('Audit log'));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatch(/Changed a feature flag.*A\/B test before rollout$/);
    });
    fireEvent.change(screen.getByLabelText('Search the log'), {
      target: { value: 'nothing like this' },
    });
    expect(await screen.findByText('Nothing matches these filters')).toBeTruthy();
  });

  it('exports the log through the API, and the export is itself in the log', async () => {
    // jsdom can't follow a download link; the click is what saves the file.
    const saved = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    await signInAt('/audit?kind=exports', 'Audit log');
    expect(await screen.findByText('Nothing matches these filters')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export (logged)' }));
    expect(
      await screen.findByText(
        /^Exported \d+ entries as CSV\. The export is in the log\.$/,
        {},
        {
          timeout: 5_000,
        },
      ),
    ).toBeTruthy();
    expect(saved).toHaveBeenCalledTimes(1);
    await waitFor(async () => {
      expect(rowTexts(await table('Audit log'))[0]).toMatch(
        /Tolu AdebayoSuper adminIP 102\.89\.•\.•.*Exported dataAudit log/,
      );
    });
  });
});
