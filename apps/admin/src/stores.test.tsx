// Stores (SA-Stores: list, detail, add a store) and Onboarding (SA-Onboarding) on the mocks.
import { resetState } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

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
});
afterAll(() => {
  server.close();
});

const HARBOUR = '0193a1f2-0000-7000-8000-00000000000b';
const EKO = '0193a1f2-0000-7000-8000-00000000000d';

async function signInAt(path: string, heading?: string | RegExp) {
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
  if (heading !== undefined) await screen.findByRole('heading', { level: 1, name: heading });
  return router;
}

const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((c) => c.textContent);

async function storeRows() {
  const table = await screen.findByRole('table', { name: /Every store with its plan/ });
  return (await within(table).findAllByRole('row')).slice(1);
}

describe('Stores (SA-Stores list)', () => {
  it('lists every store with city, plan and fee, branches live, POS, sync failures, sales, adoption and status', async () => {
    await signInAt('/stores', 'Stores');
    const rows = await storeRows();
    expect(rows.map(cells)).toEqual([
      [
        'Adunni MartLagos · 2 branches',
        'PilotNo fee until 28 Feb 2027',
        '2 live',
        'CSV export · API',
        'Failing5 failures',
        '₦48,126,500',
        '—',
        'Pilot',
      ],
      [
        'Harbour GrocersLagos · 1 branch',
        'Paid2% of sales',
        '1 live',
        'CSV export · file',
        'OK0 failures',
        '₦32,041,200',
        '—',
        'Live',
      ],
      [
        'Bode’s SupermarketLagos · 1 branch',
        'PilotNo fee until 31 Jan 2027',
        '1 live',
        'CSV export · file',
        'OK0 failures',
        '₦19,663,000',
        '—',
        'Pilot',
      ],
      [
        'Eko Fresh MarketLagos · 1 branch',
        'Paid2% of sales',
        '1 onboarding',
        'CSV export · file',
        'Testing0 failures',
        '₦0',
        '—',
        'Onboarding',
      ],
    ]);
    screen.getByText('4 stores');
  });

  it('searches by name, filters by status, plan and POS, and clears', async () => {
    await signInAt('/stores', 'Stores');
    await storeRows();
    fireEvent.change(screen.getByLabelText('Search stores'), { target: { value: 'harbour' } });
    await waitFor(async () => {
      expect((await storeRows()).length).toBe(1);
    });
    fireEvent.change(screen.getByLabelText('Search stores'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Plan'), { target: { value: 'pilot' } });
    await waitFor(async () => {
      expect((await storeRows()).map((r) => cells(r)[0])).toEqual([
        'Adunni MartLagos · 2 branches',
        'Bode’s SupermarketLagos · 1 branch',
      ]);
    });
    fireEvent.change(screen.getByLabelText('POS'), { target: { value: 'failing' } });
    await waitFor(async () => {
      expect((await storeRows()).length).toBe(1);
    });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'onboarding' } });
    await screen.findByText('No stores match');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(async () => {
      expect((await storeRows()).length).toBe(4);
    });
  });

  it('empty: no stores yet', async () => {
    setScenario('empty-states');
    await signInAt('/stores', 'Stores');
    await screen.findByText('No stores yet');
  });

  it('a row opens the store', async () => {
    const router = await signInAt('/stores', 'Stores');
    const rows = await storeRows();
    fireEvent.click(within(rows[1] as HTMLElement).getByText('Harbour Grocers'));
    await screen.findByRole('heading', { level: 1, name: 'Harbour Grocers' });
    expect(router.state.location.pathname).toBe(`/stores/${HARBOUR}`);
  });
});

describe('add a store (SA-Stores create)', () => {
  async function openPanel() {
    await signInAt('/stores', 'Stores');
    fireEvent.click(await screen.findByRole('button', { name: 'Add a store' }));
    return screen.findByRole('dialog', { name: 'Add a store' });
  }

  const fill = (panel: HTMLElement, label: string | RegExp, value: string) => {
    fireEvent.change(within(panel).getByLabelText(label), { target: { value } });
  };

  it('says what is missing next to each field', async () => {
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole('button', { name: 'Create and start onboarding' }));
    await within(panel).findByText('Enter a work email, like ops@store.example.');
    expect(within(panel).getAllByText('Use 2 to 80 characters.').length).toBe(1);
    within(panel).getByText('Use 2 to 160 characters.');
    // A pilot needs its end date.
    fireEvent.click(within(panel).getByLabelText('Pilot · fixed term under a pilot agreement'));
    within(panel).getByText('Choose when the pilot ends.');
  });

  it('an email that already has an account is said under the email', async () => {
    const panel = await openPanel();
    fill(panel, 'Store name (shown to shoppers)', 'Ebeano Foods');
    fill(panel, 'Legal name', 'Ebeano Foods Limited');
    fill(panel, /Head office admin’s work email/, 'bisi.kalu@adunnimart.example');
    fireEvent.click(within(panel).getByRole('button', { name: 'Create and start onboarding' }));
    await within(panel).findByText(
      'That email already has a Skipa account. Use another one for this store.',
    );
  });

  it('creates the store and opens its onboarding checklist', async () => {
    const panel = await openPanel();
    fill(panel, 'Store name (shown to shoppers)', 'Ebeano Foods');
    fill(panel, 'Legal name', 'Ebeano Foods Limited');
    fill(panel, 'Platform fee (%)', '1.5');
    fill(panel, /Head office admin’s work email/, 'ops@ebeano.example');
    fireEvent.click(within(panel).getByRole('button', { name: 'Create and start onboarding' }));
    await screen.findByText('Ebeano Foods added. The head office invite is on its way.');
    const checklist = await screen.findByRole('region', { name: 'Ebeano Foods' });
    within(checklist).getByText(/Paid · 0 of 8 done/);
    // Nothing is done yet: the first step is next.
    const steps = within(checklist).getAllByRole('listitem');
    expect(steps[0]?.getAttribute('aria-current')).toBe('step');
    // It joins the queue of stores onboarding.
    within(screen.getByRole('navigation', { name: 'Stores onboarding' })).getByText('Ebeano Foods');
  });
});

describe('a store (SA-Stores detail)', () => {
  it('shows its figures, plan and POS connection', async () => {
    await signInAt(`/stores/${HARBOUR}`, 'Harbour Grocers');
    screen.getByText('Harbour Grocers Nigeria Limited · Paid');
    screen.getByText('₦32,041,200');
    const plan = screen.getByRole('region', { name: 'Plan and agreement' });
    within(plan).getByText('2% of settled sales');
    within(plan).getByText('ACCT_harbour01');
    const pos = screen.getByRole('region', { name: 'POS connection' });
    within(pos).getByText('File exchange');
    within(pos).getByText('OK');
    screen.getByRole('navigation', { name: 'Breadcrumb' });
  });

  it('an unknown store says so', async () => {
    await signInAt('/stores/0193a1f2-0000-7000-8000-0000000fffff');
    await screen.findByText('We can’t find that store');
  });

  it('edits the status with a reason', async () => {
    await signInAt(`/stores/${HARBOUR}`, 'Harbour Grocers');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const panel = await screen.findByRole('dialog', { name: 'Edit store' });
    fireEvent.change(within(panel).getByLabelText('Status'), { target: { value: 'paused' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' }));
    await within(panel).findByText('Give a reason of at least 5 characters.');
    fireEvent.change(within(panel).getByLabelText(/^Reason/), {
      target: { value: 'Head office asked to pause for stock-take' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Store updated.');
    await screen.findByText('Paused');
  });

  it('changes the plan with a reason', async () => {
    await signInAt('/stores/0193a1f2-0000-7000-8000-00000000000c', 'Bode’s Supermarket');
    fireEvent.click(screen.getByRole('button', { name: 'Change plan' }));
    const panel = await screen.findByRole('dialog', { name: 'Change plan' });
    fireEvent.change(within(panel).getByLabelText(/^Reason/), {
      target: { value: 'Pilot ended; paid agreement signed' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Change plan' }));
    await screen.findByText('Plan changed.');
    const plan = screen.getByRole('region', { name: 'Plan and agreement' });
    await within(plan).findByText('2% of settled sales');
  });

  it('sets up Paystack; a refused account is said under the account number', async () => {
    await signInAt(`/stores/${EKO}`, 'Eko Fresh Market');
    fireEvent.click(screen.getByRole('button', { name: 'Set up Paystack' }));
    const panel = await screen.findByRole('dialog', { name: 'Set up Paystack' });
    // Paystack's banks come from the API (gap 80), beyond the 15 the page used to carry.
    await within(panel).findByRole('option', { name: 'Kuda Bank' });
    fireEvent.change(within(panel).getByLabelText('Bank'), { target: { value: '058' } });
    fireEvent.change(within(panel).getByLabelText('Account number'), {
      target: { value: '0000000000' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Create subaccount' }));
    await within(panel).findByText(
      'Paystack refused these bank details. Check the bank and the account number.',
    );
    fireEvent.change(within(panel).getByLabelText('Account number'), {
      target: { value: '0123456789' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Create subaccount' }));
    await screen.findByText('Paystack subaccount created.');
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Set up Paystack' })).toBeNull();
    });
    screen.getByText(/^ACCT_6789/);
  });

  it('adds a branch; a code the store already uses is refused', async () => {
    await signInAt(`/stores/${HARBOUR}`, 'Harbour Grocers');
    fireEvent.click(screen.getByRole('button', { name: 'Add a branch' }));
    const panel = await screen.findByRole('dialog', { name: 'Add a branch' });
    const fill = (label: string | RegExp, value: string) => {
      fireEvent.change(within(panel).getByLabelText(label), { target: { value } });
    };
    fill(/^Branch code/, 'vi');
    fill('Branch name', 'Victoria Island 2');
    fill('Street address', '3 Ozumba Mbadiwe Avenue');
    fill('Area', 'Victoria Island');
    fireEvent.click(within(panel).getByRole('button', { name: 'Add branch' }));
    await within(panel).findByText('This store already has a branch with that code.');
    fill(/^Branch code/, 'IKY');
    fill('Branch name', 'Ikoyi');
    fill('Street address', '12 Awolowo Road');
    fill('Area', 'Ikoyi');
    fireEvent.click(within(panel).getByRole('button', { name: 'Add branch' }));
    await screen.findByText('Ikoyi added. It starts switched off, in onboarding.');
    // The new branch joins the list, onboarding and switched off.
    const branches = screen.getByRole('table', { name: /branches and Skipa’s switch/ });
    const ikoyi = (await within(branches).findByText('Ikoyi')).closest('tr') as HTMLElement;
    within(ikoyi).getByText('Onboarding');
  });
});

describe('Onboarding (SA-Onboarding)', () => {
  it('shows the store’s checklist: done, not needed, next, and who does each', async () => {
    await signInAt('/onboarding', 'Onboarding');
    const checklist = await screen.findByRole('region', { name: 'Eko Fresh Market' });
    within(checklist).getByText(/Paid · 4 of 8 done/);
    const steps = within(checklist).getAllByRole('listitem');
    expect(steps.map((s) => within(s).getByText(/./, { selector: 'b' }).textContent)).toEqual([
      'Agreement signed',
      'Paystack subaccount created',
      'POS connected and live',
      'Catalogue imported',
      'Weights complete',
      'Loss baselines collected (pilot)',
      'Store staff invited',
      'QR signs printed',
      'Go-live approved',
    ]);
    within(steps[0] as HTMLElement).getByText(/Done \d{1,2} \w{3} \d{4} · Paid plan, 2% fee/);
    // Each step's line of detail from the API (gap 79).
    within(steps[3] as HTMLElement).getByText(/3,920 products · 41 departments mapped$/);
    within(steps[5] as HTMLElement).getByText('Not needed');
    expect(steps[1]?.getAttribute('aria-current')).toBe('step');
    within(steps[1] as HTMLElement).getByText('Skipa');
    expect(
      within(steps[8] as HTMLElement)
        .getByRole('button', { name: 'Approve go-live' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('marks steps done, then approves go-live', async () => {
    await signInAt('/onboarding', 'Onboarding');
    const checklist = await screen.findByRole('region', { name: 'Eko Fresh Market' });
    for (const label of [
      'Paystack subaccount created',
      'POS connected and live',
      'QR signs printed',
    ]) {
      fireEvent.click(within(checklist).getByRole('button', { name: `Mark done: ${label}` }));
      const dialog = await screen.findByRole('dialog', { name: label });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: label })).toBeNull();
      });
    }
    // Every step but go-live itself.
    await within(checklist).findByText(/Paid · 7 of 8 done/);
    within(screen.getByRole('navigation', { name: 'Stores onboarding' })).getByText(
      'Ready to approve',
    );
    const approve = within(checklist).getByRole('button', { name: 'Approve go-live' });
    expect(approve.hasAttribute('disabled')).toBe(false);
    fireEvent.click(approve);
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Approve go-live for Eko Fresh Market?',
    });
    // The staging test, from the last catalogue sync (file exchange: the sync is the test).
    within(dialog).getByText(/^Staging test passed · /);
    within(dialog).getByText(
      '3,920 products synced · file exchange: the catalogue sync is the test',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve go-live' }));
    await screen.findByText(
      'Go-live approved for Eko Fresh Market. Set its status to Pilot or Live on its page.',
    );
    expect(within(checklist).queryByRole('button', { name: 'Approve go-live' })).toBeNull();
  });

  it('a step can be marked not needed, with a note', async () => {
    await signInAt('/onboarding', 'Onboarding');
    const checklist = await screen.findByRole('region', { name: 'Eko Fresh Market' });
    fireEvent.click(within(checklist).getByRole('button', { name: 'Mark done: QR signs printed' }));
    const dialog = await screen.findByRole('dialog', { name: 'QR signs printed' });
    fireEvent.click(within(dialog).getByLabelText('Not needed for this store'));
    fireEvent.change(within(dialog).getByLabelText(/Note/), {
      target: { value: 'Signs come with the shelf refit' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await within(checklist).findByText('Signs come with the shelf refit');
  });

  it('shows the store’s contacts and target go-live, and changes them with a reason', async () => {
    await signInAt('/onboarding', 'Onboarding');
    const card = await screen.findByRole('region', { name: 'Store contacts' });
    const rows = () =>
      within(card)
        .getAllByRole('definition')
        .map((d) => d.textContent);
    expect(rows()).toEqual([
      'Ifeoma Nwankwo · ops@ekofresh.example',
      'Musa Danjuma · +234 809 123 4567',
      'Tolu Adebayo',
      expect.stringMatching(/^\d{1,2} \w{3} \d{4}$/),
    ]);
    fireEvent.click(within(card).getByRole('button', { name: 'Edit' }));
    const panel = await screen.findByRole('dialog', { name: 'Contacts for Eko Fresh Market' });
    fireEvent.change(within(panel).getByLabelText(/IT contact email/), {
      target: { value: 'musa@ekofresh' },
    });
    const lead = within(panel).getByLabelText('Skipa lead');
    await within(lead).findByRole('option', { name: 'Ngozi Bello · Skipa support' });
    fireEvent.change(lead, {
      target: { value: lead.querySelectorAll('option')[2]?.getAttribute('value') },
    });
    // The field shows NG +234 itself: the number is edited without it.
    expect(within(panel).getByLabelText<HTMLInputElement>(/IT contact phone/).value).toBe(
      '08091234567',
    );
    fireEvent.change(within(panel).getByLabelText(/Target go-live/), {
      target: { value: '2026-12-14' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save contacts' }));
    // Our own checks first: a reason, and a valid email.
    within(panel).getByText('Give the IT contact a name, and a valid email if you add one.');
    within(panel).getByText('Give a reason of at least 5 characters.');
    fireEvent.change(within(panel).getByLabelText(/IT contact email/), {
      target: { value: 'musa@ekofresh.example' },
    });
    fireEvent.change(within(panel).getByLabelText(/^Reason/), {
      target: { value: 'Agreed on the kick-off call' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save contacts' }));
    await screen.findByText('Store contacts saved.');
    await waitFor(() => {
      expect(rows()).toEqual([
        'Ifeoma Nwankwo · ops@ekofresh.example',
        'Musa Danjuma · +234 809 123 4567 · musa@ekofresh.example',
        'Ngozi Bello',
        '14 Dec 2026',
      ]);
    });
  });

  it('empty: no stores onboarding', async () => {
    setScenario('empty-states');
    await signInAt('/onboarding', 'Onboarding');
    await screen.findByText('No stores onboarding');
  });
});
