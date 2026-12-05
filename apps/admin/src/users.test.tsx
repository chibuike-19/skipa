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

describe('Audit log (SA-Audit)', () => {
  it('shows who did what, and filters by store and kind of action in the URL', async () => {
    const router = await signInAt('/audit', 'Audit log');
    const rows = rowTexts(await table('Audit log'));
    expect(rows.find((r) => r.includes('Changed a feature flag'))).toMatch(
      /Tolu AdebayoSuper adminChanged a feature flagfirst_time_tours.*Enabled: Off → Enabled: On · Percent: 50A\/B test before rollout/,
    );
    expect(rows.find((r) => r.includes('Switched off Skipa'))).toMatch(
      /Bisi KaluStore managerSwitched off SkipaOn → OffPOS down at the tills/,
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
      expect(harbour[0]).toMatch(/Kemi AdeyemiHead office adminRequested a refund/);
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
        /Tolu AdebayoSuper adminExported dataAudit log/,
      );
    });
  });
});
