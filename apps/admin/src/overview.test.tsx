// Overview (SA-Overview: SA-02, SA-05, SA-06) on the mocks: needs action, the platform's figures,
// the stores, and the emergency switch-off.
import { ORG, resetState } from '@skipa/mocks';
import { setScenario } from '@skipa/mocks/scenarios';
import { createMockServer } from '@skipa/mocks/node';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createQueryClient } from './api.ts';
import { platformState } from './features/overview/emergency.tsx';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  cleanup();
  setScenario('default');
  resetState();
  platformState.clear();
});
afterAll(() => {
  server.close();
});

function renderAt(path: string) {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

async function signIn() {
  fireEvent.change(await screen.findByLabelText('Work email'), {
    target: { value: 'tolu@skipa.example' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '482913' } });
  await screen.findByRole('heading', { name: 'Overview' });
}

const needsAction = () => screen.findByRole('region', { name: /Needs action/ });

describe('Overview (SA-Overview)', () => {
  it('says it is every store, today, in WAT, updating live', async () => {
    renderAt('/');
    await signIn();
    screen.getByText(/^All stores · \w+day \d{1,2} \w{3} · \d{2}:\d{2} WAT · updates live$/);
  });

  it('lists critical and high alerts first, each with its next step', async () => {
    const { router } = renderAt('/');
    await signIn();
    const section = await needsAction();
    const rows = await within(section).findAllByRole('listitem');
    // Three critical-or-high open alerts in the mocks; critical ones first, newest first.
    expect(rows.map((r) => within(r).getByText(/·/, { selector: 'b' }).textContent)).toEqual([
      'Error spike · PAY-007 at Harbour Grocers',
      'Chargeback response failed · Harbour Grocers',
      'Ticket escalated to Skipa · Adunni Mart Lekki Phase 1',
      'POS sync failing · Adunni Mart Ikeja GRA',
    ]);
    within(section).getByText('4');
    fireEvent.click(within(rows[1] as HTMLElement).getByRole('button', { name: 'Respond now' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/disputes');
    });
  });

  it('opens a POS or reconciliation alert on the store’s page, not "can’t find"', async () => {
    const { router } = renderAt('/');
    await signIn();
    const section = await needsAction();
    const row = (
      await within(section).findByText('POS sync failing · Adunni Mart Ikeja GRA')
    ).closest('li') as HTMLElement;
    fireEvent.click(within(row).getByRole('button'));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/stores/0193a1f2-0000-7000-8000-00000000000a');
    });
    expect(screen.queryByRole('heading', { name: 'This aisle is empty' })).toBeNull();
  });

  it('shows the platform’s figures, each linked to its records', async () => {
    renderAt('/');
    await signIn();
    const tile = async (label: string) => {
      const el = (await screen.findByText(label, { selector: 'span' })).closest('a');
      if (el === null) throw new Error(`no tile ${label}`);
      return el;
    };
    const stores = await tile('Live stores');
    await within(stores).findByText('3');
    within(stores).getByText('4 branches · 1 onboarding');
    expect(stores.getAttribute('href')).toBe('/stores');

    const shoppers = await tile('Shoppers in store now');
    within(shoppers).getByText('50');
    within(shoppers).getByText('147 checked in today');

    const sales = await tile('Sales today');
    within(sales).getByText('₦3,299,450');
    within(sales).getByText('97 receipts since midnight WAT');
    expect(sales.getAttribute('href')).toBe('/transactions');

    within(await tile('Payments confirming')).getByText('5');

    // Gap 74: errors per 100 check-ins, against the API's alert line.
    const errors = await tile('Error rate');
    within(errors).getByText('1.2%');
    within(errors).getByText('Of check-ins today · alert above 2%');
    expect(errors.getAttribute('href')).toBe('/errors');

    const pos = await tile('POS sync');
    within(pos).getByText('2 of 3 healthy');
    within(pos).getByText('Failing: Adunni Mart');
  });

  it('lists every store with its plan and live figures, POS sync and status', async () => {
    const { router } = renderAt('/');
    await signIn();
    const table = await screen.findByRole('table', { name: /Every store/ });
    const rows = (await within(table).findAllByRole('row')).slice(1);
    expect(
      rows.map((r) =>
        within(r)
          .getAllByRole('cell')
          .map((c) => c.textContent),
      ),
    ).toEqual([
      ['Adunni Mart', 'Pilot', '2 of 2', '32', '₦1,896,900', '1.4%', 'Failing', 'Pilot · no fee'],
      ['Harbour Grocers', 'Paid · 2%', '1 of 1', '18', '₦1,402,550', '0.8%', 'OK', 'Live'],
      ['Bode’s Supermarket', 'Pilot', '1 of 1', '0', '₦0', '2.6%', 'OK', 'Pilot · no fee'],
      ['Eko Fresh Market', 'Paid · 2%', '0 of 1', '0', '₦0', '—', 'Testing', 'Onboarding'],
    ]);
    fireEvent.click(within(rows[1] as HTMLElement).getByText('Harbour Grocers'));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/stores/0193a1f2-0000-7000-8000-00000000000b');
    });
  });

  it('empty: nothing needs action and no stores yet', async () => {
    setScenario('empty-states');
    renderAt('/');
    await signIn();
    await screen.findByText('Nothing needs action');
    await screen.findByText('No stores yet');
  });

  it('a server fault shows the error with its reference and Try again', async () => {
    renderAt('/billing');
    fireEvent.change(await screen.findByLabelText('Work email'), {
      target: { value: 'tolu@skipa.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '482913' } });
    await screen.findByRole('heading', { name: 'Billing' });
    setScenario('server-error');
    const overview = screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/');
    if (overview === undefined) throw new Error('no Overview link');
    fireEvent.click(overview);
    // Server faults are retried twice first (api.ts), so this takes a few seconds.
    await screen.findByText('Something went wrong on our side', {}, { timeout: 8_000 });
    screen.getByText(/Reference/);
    setScenario('default');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('region', { name: /Needs action/ });
  }, 15_000);
});

describe('emergency switch-off (SA-05)', () => {
  async function openDialog() {
    fireEvent.click(await screen.findByRole('button', { name: 'Emergency switch-off' }));
    return screen.findByRole('alertdialog', { name: 'Emergency switch-off' });
  }

  it('needs a reason and SWITCH OFF SKIPA typed out in full', async () => {
    renderAt('/');
    await signIn();
    const dialog = await openDialog();
    await within(dialog).findByText('The whole platform: all 3 live stores, 50 shoppers in store');
    const confirm = within(dialog).getByRole('button', { name: 'Switch off the platform' });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Paystack verification failing platform-wide' },
    });
    const typed = within(dialog).getByLabelText(/Type SWITCH OFF SKIPA to confirm/);
    // The canvas's "SWITCH OFF" is not enough: the API wants the whole phrase.
    fireEvent.change(typed, { target: { value: 'SWITCH OFF' } });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.change(typed, { target: { value: 'SWITCH OFF SKIPA' } });
    expect(confirm.hasAttribute('disabled')).toBe(false);
  });

  it('“Other” needs at least 10 characters of its own', async () => {
    renderAt('/');
    await signIn();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: 'Other' } });
    fireEvent.change(within(dialog).getByLabelText(/Type SWITCH OFF SKIPA/), {
      target: { value: 'SWITCH OFF SKIPA' },
    });
    const other = within(dialog).getByLabelText(/Say what happened/);
    const confirm = within(dialog).getByRole('button', { name: 'Switch off the platform' });
    fireEvent.change(other, { target: { value: 'DNS down' } });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.change(other, { target: { value: 'DNS down at the API host' } });
    expect(confirm.hasAttribute('disabled')).toBe(false);
  });

  it('switches every store off, says so, and switches back on with a reason', async () => {
    renderAt('/');
    await signIn();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Paystack verification failing platform-wide' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Type SWITCH OFF SKIPA/), {
      target: { value: 'SWITCH OFF SKIPA' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch off the platform' }));

    await screen.findByText('Skipa is off for every store.');
    await screen.findByText(
      /^Skipa is off for every store since \d{2}:\d{2} · Paystack verification failing platform-wide · by Tolu Adebayo$/,
    );
    expect(screen.queryByRole('button', { name: 'Emergency switch-off' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Switch Skipa back on' }));
    const on = await screen.findByRole('alertdialog', {
      name: 'Switch Skipa back on for every store',
    });
    fireEvent.click(within(on).getByRole('button', { name: 'Switch back on' }));
    await screen.findByText('Skipa is back on. Branches follow their own switches.');
    await screen.findByRole('button', { name: 'Emergency switch-off' });
  });

  it('off elsewhere: the overview says so, with who and why (gap 76)', async () => {
    renderAt('/');
    await signIn();
    const switchOff = async () => {
      const dialog = await openDialog();
      fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
        target: { value: 'Security incident under investigation' },
      });
      fireEvent.change(within(dialog).getByLabelText(/Type SWITCH OFF SKIPA/), {
        target: { value: 'SWITCH OFF SKIPA' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Switch off the platform' }));
      return dialog;
    };
    await switchOff();
    await screen.findByText('Skipa is off for every store.');
    // Another tab or person: this tab forgets, the overview still has it off.
    platformState.clear();
    await screen.findByText(
      /^Skipa is off for every store since \d{2}:\d{2} · Security incident under investigation · by Tolu Adebayo$/,
    );
    expect(screen.queryByRole('button', { name: 'Emergency switch-off' })).toBeNull();
  });

  it('switches one branch off (gap 77), and the store page switches it back on', async () => {
    const { router } = renderAt('/');
    await signIn();
    // The stores to choose from come with the store list.
    await screen.findByText('Bode’s Supermarket');
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('radio', { name: /One branch/ }));
    fireEvent.change(within(dialog).getByLabelText(/^Store/), {
      target: { value: ORG.adunni },
    });
    const branch = within(dialog).getByLabelText(/^Branch/);
    await waitFor(() => {
      expect(within(branch).getAllByRole('option')).toHaveLength(3);
    });
    fireEvent.change(branch, {
      target: {
        value: within(branch).getByRole('option', { name: 'Ikeja GRA' }).getAttribute('value'),
      },
    });
    within(dialog).getByText(
      'Ikeja GRA at Adunni Mart. Switch it back on from the store’s page under Stores.',
    );
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Paystack verification failing platform-wide' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Type SWITCH OFF SKIPA/), {
      target: { value: 'SWITCH OFF SKIPA' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch off the branch' }));
    await screen.findByText('Skipa is off at Ikeja GRA.');
    // The rest of the platform carries on: no banner, and Adunni Mart has 1 of 2 branches live.
    expect(screen.queryByText(/^Skipa is off for every store/)).toBeNull();
    const table = screen.getByRole('table', { name: /Every store/ });
    await within(table).findByText('1 of 2');

    await router.navigate({
      to: '/stores/$organisationId',
      params: { organisationId: ORG.adunni },
    });
    const branches = await screen.findByRole('table', { name: /branches and Skipa’s switch/ });
    const ikeja = within(branches).getByText('Ikeja GRA').closest('tr') as HTMLElement;
    within(ikeja).getByText(/^Off since /);
    within(ikeja).getByText('Paystack verification failing platform-wide');
    fireEvent.click(within(ikeja).getByRole('button', { name: 'Switch on' }));
    const on = await screen.findByRole('dialog', { name: 'Switch Skipa back on at Ikeja GRA' });
    fireEvent.click(within(on).getByRole('button', { name: 'Switch on' }));
    await screen.findByText('Skipa is back on at Ikeja GRA.');
    await within(ikeja).findByText('On');
  });
});
