// Branding (SA-Branding) and Loyalty (SA-Loyalty), on the mocks.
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

const card = (store: string) => {
  const name = screen.getAllByText(store).find((el) => el.tagName === 'B');
  const section = name?.closest('section');
  if (!section) throw new Error(`no card for ${store}`);
  return section;
};

const rowTexts = async (name: string) =>
  within(await screen.findByRole('table', { name }))
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.textContent);

describe('Branding (SA-Branding)', () => {
  it('shows every store’s look and the newest changes across stores', async () => {
    await signInAt('/branding', 'Branding');
    await screen.findByRole('button', { name: 'History for Adunni Mart' });

    expect(card('Adunni Mart').textContent).toMatch(/Version 3 · published 9 Nov/);
    expect(card('Adunni Mart').textContent).toMatch(/Contrast checked · \d+\.\d : 1/);
    expect(within(card('Adunni Mart')).getByRole('img', { name: 'Adunni Mart logo' })).toBeTruthy();
    expect(card('Bode’s Supermarket').textContent).toMatch(
      /Version 1 · published 20 Nov.*no logo yet/,
    );
    // Nothing published: the default look, and nothing to reset (BR-07).
    expect(card('Eko Fresh Market').textContent).toMatch(/Default look.*Nothing published yet/);
    expect(within(card('Eko Fresh Market')).getByRole('img', { name: 'Skipa' })).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Reset Eko Fresh Market to the default look' }),
    ).toBeNull();

    const rows = await rowTexts('Recent branding changes');
    expect(rows[0]).toMatch(
      /^20 Nov, 16:02Bode’s SupermarketBode A\. · head officeFirst branding: name, brand colour, accent colour, welcomev1$/,
    );
    expect(rows[1]).toMatch(/Adunni MartFemi O\. · head officeBrand colour, accent colourv3$/);
  });

  it('shows one store’s history', async () => {
    await signInAt('/branding', 'Branding');
    fireEvent.click(await screen.findByRole('button', { name: 'History for Adunni Mart' }));
    const panel = await screen.findByRole('dialog', { name: 'Branding history · Adunni Mart' });
    await waitFor(() => {
      expect(
        within(panel)
          .getAllByRole('listitem')
          .map((li) => li.textContent.slice(0, 2)),
      ).toEqual(['v3', 'v2', 'v1']);
    });
    expect(panel.textContent).toMatch(/Wide logo, receipt footer/);
  });

  it('resets a store to the default look with a logged reason', async () => {
    await signInAt('/branding', 'Branding');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Reset Harbour Grocers to the default look' }),
    );
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Reset Harbour Grocers to the default look?',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset to default' }));
    expect(await within(dialog).findByText('Give a reason of at least 3 characters.')).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText(/Reason \(logged/), {
      target: { value: 'Head office asked after a wrong publish' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset to default' }));
    await screen.findByText('Harbour Grocers now has the default look.');
    await waitFor(() => {
      expect(card('Harbour Grocers').textContent).toMatch(/Default look/);
    });
    await waitFor(async () => {
      expect((await rowTexts('Recent branding changes'))[0]).toMatch(
        /Harbour GrocersTolu A\. · SkipaReset to the default look: “Head office asked after a wrong publish”v1 → default/,
      );
    });
  });
});

describe('Loyalty (SA-Loyalty)', () => {
  it('shows the rules in force, with bonuses and tiers off in the MVP', async () => {
    await signInAt('/loyalty', 'Loyalty');
    expect(
      await screen.findByRole('heading', { name: 'Star rules · version 3 (live since 16 Nov)' }),
    ).toBeTruthy();
    const rules = screen
      .getByRole('heading', { name: /Star rules · version 3/ })
      .closest('section');
    expect(rules?.textContent).toMatch(/Stars per completed visit.*1 star/);
    expect(rules?.textContent).toMatch(/Cap per store per day.*1 a day/);
    expect(rules?.textContent).toMatch(/OffBonus for a bigger basketNot in the MVP/);
    expect(rules?.textContent).toMatch(/Guest claim window.*30 days/);
    expect(screen.getByText('Off in the MVP')).toBeTruthy();
  });

  it('saves a new rules version after checking the numbers', async () => {
    await signInAt('/loyalty', 'Loyalty');
    fireEvent.click(await screen.findByRole('button', { name: 'Save as new rule version…' }));
    const panel = await screen.findByRole('dialog', { name: 'Save star rules as version 4?' });
    const save = within(panel).getByRole('button', { name: 'Save version' });

    fireEvent.click(save);
    expect(
      await within(panel).findByText('Change a rule first: these are the rules in force.'),
    ).toBeTruthy();

    fireEvent.change(within(panel).getByLabelText('Stars per completed visit'), {
      target: { value: '0' },
    });
    fireEvent.click(save);
    expect(await within(panel).findByText('Give a whole number from 1 to 10.')).toBeTruthy();

    fireEvent.change(within(panel).getByLabelText('Stars per completed visit'), {
      target: { value: '2' },
    });
    fireEvent.click(save);
    await screen.findByText('Star rules version 4 is live.');
    const heading = await screen.findByRole('heading', { name: /Star rules · version 4/ });
    expect(heading.closest('section')?.textContent).toMatch(/2 stars/);
  });
});
