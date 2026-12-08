// Configuration (SA-Config): feature flags, defaults and timeouts, standard categories and message
// templates, on the mocks.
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

async function signInAt(path: string) {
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
  await screen.findByRole('heading', { level: 1, name: 'Configuration' });
  return router;
}

const table = async (name: string) => screen.findByRole('table', { name });
const rowTexts = (el: HTMLElement) =>
  within(el)
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.textContent);
const row = async (caption: string, start: string) =>
  (await waitFor(async () => {
    const found = rowTexts(await table(caption)).find((r) => r.startsWith(start));
    expect(found).toBeDefined();
    return found;
  })) ?? '';

describe('Feature flags', () => {
  it('lists flags with who gets them, and changes one with a reason', async () => {
    await signInAt('/config');
    expect(await row('Feature flags', 'First-time tours')).toMatch(
      /On50% of shoppers at Adunni Mart/,
    );
    expect(await row('Feature flags', 'Referrals')).toMatch(/OffNobody/);
    // Gap 99: who changed it.
    expect(await row('Feature flags', 'First-time tours')).toMatch(/by Tolu AdebayoEdit$/);

    fireEvent.click(screen.getByRole('button', { name: 'Edit flag: First-time tours' }));
    const panel = await screen.findByRole('dialog', { name: 'Change: First-time tours' });
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Harbour Grocers' }));
    fireEvent.change(within(panel).getByLabelText(/^Share of shoppers/), {
      target: { value: '100' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(within(panel).getByText('Say why, in at least 5 characters.')).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText(/^Reason/), {
      target: { value: 'Tours tested well at Adunni' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('First-time tours changed. It applies from the next request.'),
    ).toBeTruthy();
    await waitFor(async () => {
      expect(await row('Feature flags', 'First-time tours')).toMatch(
        /OnAdunni Mart, Harbour Grocers/,
      );
    });
  });
});

describe('Defaults', () => {
  it('shows the defaults and saves a timeout; the API’s limit is checked first', async () => {
    const router = await signInAt('/config?tab=defaults');
    const defaults = (
      await screen.findByRole('heading', { name: 'Defaults for new stores' })
    ).closest('section') as HTMLElement;
    expect(within(defaults).getByText('₦150,000')).toBeTruthy();
    expect(within(defaults).getByText('2%')).toBeTruthy();
    expect(router.state.location.search).toEqual({ tab: 'defaults' });

    fireEvent.click(screen.getByRole('button', { name: 'Change: Timeouts' }));
    const panel = await screen.findByRole('dialog', { name: 'Change: Timeouts' });
    fireEvent.change(within(panel).getByLabelText(/^Super admin, idle/), {
      target: { value: '20' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText("Timeouts saved. It's in the audit log.")).toBeTruthy();
    const timeouts = screen.getByRole('heading', { name: 'Timeouts' }).closest('section');
    await waitFor(() => {
      expect(within(timeouts as HTMLElement).getByText('20 min')).toBeTruthy();
    });
    // The other timeouts are kept.
    expect(within(timeouts as HTMLElement).getByText('90 days')).toBeTruthy();

    // Gap 99: what a new branch's exit checks start with.
    expect(within(defaults).getByText('Random checks').nextSibling?.textContent).toBe('10%');
    expect(within(defaults).getByText('Weight tolerance').nextSibling?.textContent).toBe('5%');
    expect(within(defaults).getByText('Check items priced over').nextSibling?.textContent).toBe(
      '₦25,000',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Change: Defaults for new stores' }));
    const d = await screen.findByRole('dialog', { name: 'Change: Defaults for new stores' });
    fireEvent.change(within(d).getByLabelText(/^Random checks/), { target: { value: '150' } });
    fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
    expect(within(d).getAllByText(/^Give a number/).length).toBeGreaterThan(0);
    fireEvent.change(within(d).getByLabelText(/^Random checks/), { target: { value: '15' } });
    fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText("Defaults for new stores saved. It's in the audit log."),
    ).toBeTruthy();
    await waitFor(() => {
      expect(within(defaults).getByText('Random checks').nextSibling?.textContent).toBe('15%');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Change: Budgets and reserves' }));
    const reserves = await screen.findByRole('dialog', { name: 'Change: Budgets and reserves' });
    fireEvent.change(within(reserves).getByLabelText(/^Emails kept for codes/), {
      target: { value: '400' },
    });
    fireEvent.click(within(reserves).getByRole('button', { name: 'Save' }));
    expect(within(reserves).getByText('Give a whole number from 0 to 100.')).toBeTruthy();
  });
});

describe('Standard categories', () => {
  it('adds a category, and says so when the key is taken', async () => {
    await signInAt('/config?tab=categories');
    const list = await table('Standard categories');
    expect(rowTexts(list)).toHaveLength(10);
    expect(screen.getByText('10 categories · 4 with extra checks')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add standard category' }));
    let panel = await screen.findByRole('dialog', { name: 'Add standard category' });
    fireEvent.change(within(panel).getByLabelText('Name'), { target: { value: 'Snacks' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Add category' }));
    expect(
      await within(panel).findByText(
        'There is already a category with the key snacks. Use another.',
      ),
    ).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Add standard category' }));
    panel = await screen.findByRole('dialog', { name: 'Add standard category' });
    fireEvent.change(within(panel).getByLabelText('Name'), {
      target: { value: 'Pharmacy and health' },
    });
    expect(within(panel).getByLabelText<HTMLInputElement>(/^Key/).value).toBe(
      'pharmacy_and_health',
    );
    fireEvent.click(within(panel).getByRole('switch', { name: /^Extra checks at the exit/ }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Add category' }));
    expect(
      await screen.findByText('Pharmacy and health added. Stores can choose it now.'),
    ).toBeTruthy();
    expect(await row('Standard categories', 'Pharmacy and health')).toMatch(
      /pharmacy_and_healthExtra checksOffered/,
    );
  });

  it('changes a category’s checks and retires one; the key never changes (gap 99)', async () => {
    await signInAt('/config?tab=categories');
    expect(await row('Standard categories', 'Beauty')).toMatch(/beautyExtra checksOffered/);

    fireEvent.click(screen.getByRole('button', { name: 'Edit category: Beauty' }));
    let panel = await screen.findByRole('dialog', { name: 'Change: Beauty' });
    expect(within(panel).getByLabelText<HTMLInputElement>(/^Key/).readOnly).toBe(true);
    fireEvent.click(within(panel).getByRole('switch', { name: /^Extra checks at the exit/ }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Beauty saved. It’s in the audit log.')).toBeTruthy();
    await waitFor(async () => {
      expect(await row('Standard categories', 'Beauty')).toMatch(/beautyStandardOffered/);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit category: Electronics' }));
    panel = await screen.findByRole('dialog', { name: 'Change: Electronics' });
    fireEvent.click(within(panel).getByRole('switch', { name: /^Offer to stores/ }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Electronics retired. Stores no longer see it for new products.'),
    ).toBeTruthy();
    await waitFor(async () => {
      expect(await row('Standard categories', 'Electronics')).toMatch(/Not offered/);
    });
  });
});

describe('Templates', () => {
  it('saves a new version and refuses a placeholder the code doesn’t fill', async () => {
    await signInAt('/config?tab=templates');
    expect(await row('Message templates', 'Shopper sign-in code')).toMatch(
      /SMSv2 in useSaved \d{1,2} [A-Z][a-z]{2} \d{4} by Tolu Adebayo2Edit$/,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Edit template: Exit phone offline (Email)' }),
    );
    const panel = await screen.findByRole('dialog', { name: 'Exit phone offline · Email' });
    const body = within(panel).getByLabelText(/^Message/);
    fireEvent.change(body, { target: { value: '{{deviceLabel}} is offline at {{storeName}}.' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save version 2' }));
    expect(within(panel).getByText("Can't save: unknown placeholders: storeName.")).toBeTruthy();
    fireEvent.change(body, {
      target: { value: '{{deviceLabel}} at {{branchName}} is offline since {{since}}.' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save version 2' }));
    expect(
      await screen.findByText('Exit phone offline: version 2 is sent from now on.'),
    ).toBeTruthy();
    await waitFor(async () => {
      expect(await row('Message templates', 'Exit phone offline')).toMatch(
        /v2 in useSaved \d{1,2} [A-Z][a-z]{2} \d{4} by Tolu Adebayo2Edit$/,
      );
    });
  });
});
