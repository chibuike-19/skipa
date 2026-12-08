// The catalogue against the MSW mocks (SD-Catalogue, CT-01–09): categories with a switch per
// branch and readiness; switching on or off with a reason, and the pilot loss baseline; products
// to fix with typed and imported weights; product settings; and custom categories whose check
// level follows the rules (CT-03).
import { gs1CheckDigit, HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createQueryClient } from './api.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const requests: { method: string; path: string; body: unknown }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname;
    const json = request.headers.get('Content-Type')?.includes('application/json') === true;
    void request
      .clone()
      .text()
      .then((text) => {
        requests.push({
          method: request.method,
          path,
          body: text === '' || !json ? undefined : (JSON.parse(text) as unknown),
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
  resetState();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

const LEKKI = STAFF.store.branchIds[0];
const ALCOHOL = '0193a1f2-2222-7000-8000-000000000002';
const DRINKS = '0193a1f2-2222-7000-8000-000000000001';
const PARTY = '0193a1f2-2222-7000-8000-000000000008';
const RED_WINE = '0193a1f2-3333-7000-8000-000000000018';
const GUM = '0193a1f2-3333-7000-8000-000000000028';
const PARTY_CUPS = '0193a1f2-3333-7000-8000-000000000047';
/** Barcodes of Rice, local 10 kg and Spaghetti 1 kg (mocks catalogue.ts). */
const ean = (body: string) => body + gs1CheckDigit(body);
const RICE_BARCODE = ean('615000020043');
const SPAGHETTI_BARCODE = ean('615000020044');

async function open(path: string, email: string = STAFF.store.email) {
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
  await router.navigate({ to: path });
  return router;
}

async function openCategories(email?: string) {
  await open('/catalogue', email);
  await screen.findByRole('heading', { name: 'Catalogue' });
  await screen.findByText('Packaged food');
}

const row = (text: string) => {
  const tr = within(screen.getByRole('table')).getByText(text).closest('tr');
  if (tr === null) throw new Error(`no row for ${text}`);
  return tr;
};
const sent = (method: string, suffix: string) =>
  requests.filter((r) => r.method === method && r.path.endsWith(suffix));

describe('categories (CT-01, CT-06)', () => {
  it('shows each category at the manager’s branch with its level and readiness', async () => {
    await openCategories();
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'At Lekki Phase 1' })).toBeTruthy();
    expect(within(table).queryByRole('columnheader', { name: 'At Ikeja GRA' })).toBeNull();
    const alcohol = within(table).getByRole('switch', {
      name: 'Alcoholic drinks at Lekki Phase 1',
    });
    expect(alcohol.getAttribute('aria-checked')).toBe('false');
    expect(within(row('Alcoholic drinks')).getByText('Extra checks')).toBeTruthy();
    const food = row('Packaged food');
    // Out of every product in the category, variable price and sold by weight included (gap 29).
    expect(
      within(food).getByText(
        /^\d+ of (\d+) ready · 2 missing a weight · 1 missing a barcode · 1 variable price/,
      ),
    ).toBeTruthy();
    expect(within(food).getByText(/^\d+ products$/)).toBeTruthy();
    // The branch's price threshold (gap 28).
    expect(within(table).getByRole('columnheader', { name: 'Price threshold' })).toBeTruthy();
    expect(await within(food).findByText('₦25,000')).toBeTruthy();
    expect(within(food).getByRole('link', { name: 'Fix 3 in Packaged food' })).toBeTruthy();
    expect(within(row('Weekend party pack')).getByText('Custom category')).toBeTruthy();
    // Harbour Grocers' Drinks is not Adunni Mart's.
    expect(within(table).getAllByText('Drinks')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: /Products to fix/ }).textContent).toContain('6');
  });

  it('head office sees every branch side by side', async () => {
    await openCategories(HEAD_OFFICE.email);
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'At Lekki Phase 1' })).toBeTruthy();
    expect(
      within(table)
        .getByRole('switch', { name: 'Alcoholic drinks at Ikeja GRA' })
        .getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('switches on with a reason; the pilot baseline can wait', async () => {
    await openCategories();
    fireEvent.click(screen.getByRole('switch', { name: 'Alcoholic drinks at Lekki Phase 1' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Switch on Alcoholic drinks at Lekki Phase 1?',
    });
    expect(within(dialog).getByText(/every basket with it is flagged at the exit/)).toBeTruthy();
    expect(within(dialog).getByText(/Loss baseline · pilot stores only/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add baseline later' }));
    expect(await within(dialog).findByText('Say why (at least 3 characters).')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Why now?'), {
      target: { value: 'Licence renewed' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add baseline later' }));
    await screen.findByText('Alcoholic drinks is on at Lekki Phase 1.');
    expect(sent('POST', '/v1/store/baselines')).toHaveLength(0);
    expect(sent('PUT', `/branches/${LEKKI}/categories/${ALCOHOL}`)[0]?.body).toEqual({
      active: true,
      reason: 'Licence renewed',
    });
    await waitFor(() => {
      expect(
        screen
          .getByRole('switch', { name: 'Alcoholic drinks at Lekki Phase 1' })
          .getAttribute('aria-checked'),
      ).toBe('true');
    });
  });

  it('records the baseline in kobo before switching on', async () => {
    await openCategories();
    fireEvent.click(screen.getByRole('switch', { name: 'Alcoholic drinks at Lekki Phase 1' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Why now?'), {
      target: { value: 'Licence renewed' },
    });
    fireEvent.change(within(dialog).getByLabelText('Sales of this category in those months (₦)'), {
      target: { value: '1,250,000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch on' }));
    expect(
      await within(dialog).findByText('Fill in both amounts, or choose Add baseline later.'),
    ).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Loss in those months (₦)'), {
      target: { value: '₦18,500.50' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch on' }));
    await screen.findByText('Alcoholic drinks is on at Lekki Phase 1.');
    const baseline = sent('POST', '/v1/store/baselines')[0]?.body as Record<string, unknown>;
    expect(baseline).toMatchObject({
      branchId: LEKKI,
      categoryId: ALCOHOL,
      salesKobo: 125_000_000,
      lossKobo: 1_850_050,
    });
    expect(String(baseline.periodStart)).toMatch(/^\d{4}-\d{2}-01$/);
    expect(String(baseline.periodEnd) > String(baseline.periodStart)).toBe(true);
    expect(sent('PUT', `/categories/${ALCOHOL}`)).toHaveLength(1);

    // Off and on again: the baseline is there, so it isn't asked for (gap 31).
    const alcohol = () => screen.getByRole('switch', { name: 'Alcoholic drinks at Lekki Phase 1' });
    await waitFor(() => {
      expect(alcohol().getAttribute('aria-checked')).toBe('true');
    });
    fireEvent.click(alcohol());
    const off = await screen.findByRole('alertdialog');
    fireEvent.change(within(off).getByLabelText('Why?'), { target: { value: 'Stock count' } });
    fireEvent.click(within(off).getByRole('button', { name: 'Switch off' }));
    await screen.findByText('Alcoholic drinks is off at Lekki Phase 1.');
    await waitFor(() => {
      expect(alcohol().getAttribute('aria-checked')).toBe('false');
    });
    fireEvent.click(alcohol());
    const again = await screen.findByRole('dialog', {
      name: 'Switch on Alcoholic drinks at Lekki Phase 1?',
    });
    expect(
      within(again).getByText(/A loss baseline for Alcoholic drinks at Lekki Phase 1 is already/),
    ).toBeTruthy();
    expect(within(again).queryByLabelText('Loss in those months (₦)')).toBeNull();
    expect(within(again).queryByRole('button', { name: 'Add baseline later' })).toBeNull();
  });

  it('switches off after a confirmation with a reason', async () => {
    await openCategories();
    fireEvent.click(screen.getByRole('switch', { name: 'Drinks at Lekki Phase 1' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Switch off Drinks at Lekki Phase 1?',
    });
    fireEvent.change(within(dialog).getByLabelText('Why?'), {
      target: { value: 'Fridges are being repaired' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch off' }));
    await screen.findByText('Drinks is off at Lekki Phase 1.');
    expect(sent('PUT', `/categories/${DRINKS}`)[0]?.body).toEqual({
      active: false,
      reason: 'Fridges are being repaired',
    });
  });
});

describe('products to fix (CT-05, CT-07)', () => {
  async function openProducts(search = '') {
    await open(`/catalogue?tab=products${search}`);
    await screen.findByRole('button', { name: 'Import weights (CSV)' });
  }

  it('lists products missing a weight; a typed weight makes them ready', async () => {
    await openProducts();
    await screen.findByText('Rice, local 10 kg');
    expect(
      screen.getByRole('button', { name: 'Missing weight' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByText(/6 products are missing a weight or barcode/)).toBeTruthy();
    const input = within(row('Rice, local 10 kg')).getByLabelText(
      'Weight of Rice, local 10 kg in grams',
    );
    fireEvent.change(input, { target: { value: 'ten kilos' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save weight for Rice, local 10 kg' }));
    expect(await screen.findByText('Enter grams, 1 to 100,000.')).toBeTruthy();
    fireEvent.change(input, { target: { value: '10,050' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save weight for Rice, local 10 kg' }));
    await screen.findByText('Weight saved for Rice, local 10 kg.');
    expect(
      sent('PATCH', '/v1/store/products/0193a1f2-3333-7000-8000-000000000043')[0]?.body,
    ).toEqual({ weightGrams: 10_050, reason: 'Weight typed in Products to fix' });
    await waitFor(() => {
      expect(screen.queryByText('Rice, local 10 kg')).toBeNull();
    });
  });

  it('filters by status and category; barcodes and variable prices are fixed in the POS', async () => {
    await openProducts();
    await screen.findByText('Rice, local 10 kg');
    fireEvent.click(screen.getByRole('button', { name: 'Missing barcode' }));
    expect(await screen.findByText('Palm oil 1 L')).toBeTruthy();
    expect(within(row('Palm oil 1 L')).getByText('Missing barcode · fix in POS')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Variable price' }));
    expect(await screen.findByText('Smoked fish (per piece)')).toBeTruthy();
    // Everything the product itself lacks, in one list (gap 30).
    fireEvent.click(screen.getByRole('button', { name: 'All not ready' }));
    await waitFor(() => {
      expect(screen.getByText('Rice, local 10 kg')).toBeTruthy();
    });
    expect(screen.getByText('Palm oil 1 L')).toBeTruthy();
    expect(screen.getByText('Smoked fish (per piece)')).toBeTruthy();
    expect(screen.queryByText('Cooking gas regulator')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Missing weight' }));
    await waitFor(() => {
      expect(screen.queryByText('Palm oil 1 L')).toBeNull();
    });
    fireEvent.change(screen.getByLabelText('Category'), {
      target: { value: '0193a1f2-2222-7000-8000-000000000007' },
    });
    expect(await screen.findByText('Phone charger 20 W')).toBeTruthy();
    expect(screen.queryByText('Rice, local 10 kg')).toBeNull();
  });

  it('imports a weights file', async () => {
    await openProducts();
    await screen.findByText('Rice, local 10 kg');
    const file = new File(
      [
        `barcode,weight_grams\n${RICE_BARCODE},10050\n${SPAGHETTI_BARCODE},1010\n6150000000000,500\n${RICE_BARCODE},ten\n`,
      ],
      'weights.csv',
      { type: 'text/csv' },
    );
    fireEvent.change(screen.getByLabelText('Import weights (CSV)', { selector: 'input' }), {
      target: { files: [file] },
    });
    await screen.findByText('File received with 4 rows. Checking it now…');
    expect(sent('POST', '/v1/store/products/weights-import')).toHaveLength(1);
    // Read until checked (gap 32): what was applied, and the rows that weren't.
    const result = await screen.findByText(
      'Weights file checked: 2 rows applied, 2 not applied.',
      {},
      { timeout: 4000 },
    );
    const box = result.closest('[role="alert"], [role="status"]') ?? document.body;
    expect(
      within(box as HTMLElement).getByText('Line 4: no product with barcode 6150000000000'),
    ).toBeTruthy();
    expect(
      within(box as HTMLElement).getByText(
        'Line 5: weight “ten” isn’t whole grams from 1 to 100,000',
      ),
    ).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText('Rice, local 10 kg')).toBeNull();
    });
    expect(screen.queryByText('Spaghetti 1 kg')).toBeNull();
  });

  it('product settings: extra checks and till-only, with a reason', async () => {
    await openProducts('&show=all');
    fireEvent.change(screen.getByLabelText('Search by name or barcode'), {
      target: { value: 'regulator' },
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Settings for Cooking gas regulator' }),
    );
    const panel = await screen.findByRole('dialog', { name: 'Cooking gas regulator' });
    expect(within(panel).getByText('Household · from POS')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Save product' }));
    expect(await within(panel).findByText('Change something first.')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('radio', { name: /Extra checks for this product/ }));
    fireEvent.click(within(panel).getByRole('switch', { name: /Sold through Skipa/ }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Save product' }));
    expect(await within(panel).findByText('Say why (at least 3 characters).')).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText('Reason for the change'), {
      target: { value: 'Goes missing often' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save product' }));
    await screen.findByText('Cooking gas regulator saved.');
    expect(
      sent('PATCH', '/v1/store/products/0193a1f2-3333-7000-8000-000000000049')[0]?.body,
    ).toEqual({ extraChecks: true, soldThroughSkipa: false, reason: 'Goes missing often' });
    await waitFor(() => {
      expect(within(row('Cooking gas regulator')).getByText('Till-only')).toBeTruthy();
    });
  });
});

describe('custom categories (CT-02, CT-03)', () => {
  it('builds one; an alcoholic drink makes it extra checks, and Standard is not allowed', async () => {
    await open('/catalogue/categories/new');
    await screen.findByRole('heading', { name: 'New custom category' });
    fireEvent.click(await screen.findByRole('button', { name: 'Save category' }));
    expect(await screen.findByText('Use 2 to 60 characters.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Category name'), {
      target: { value: 'Weekend drinks' },
    });
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'red wine' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add Red wine 75 cl' }));
    expect(await screen.findByText('Red wine 75 cl (Alcoholic drinks)')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Check level: Extra checks' })).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: 'Standard (not allowed)' }).hasAttribute('disabled'),
    ).toBe(true);

    fireEvent.click(screen.getByRole('radio', { name: 'By barcode' }));
    fireEvent.change(screen.getByLabelText('Barcodes'), {
      target: { value: '042100005264, 0000000000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add these barcodes' }));
    expect(await screen.findByText('No product has the barcode 0000000000000.')).toBeTruthy();
    expect(within(screen.getByRole('table')).getByText('Chewing gum 10 pack')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save category' }));
    await screen.findByText('Weekend drinks saved. Switch it on for each branch from Categories.');
    expect(sent('POST', '/v1/store/categories')[0]?.body).toEqual({
      name: 'Weekend drinks',
      checkLevel: 'extra',
      productIds: [RED_WINE, GUM],
    });
    expect(await screen.findByText('Weekend drinks')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Custom categories', selected: true })).toBeTruthy();
  });

  it('a name already in use is refused by the API', async () => {
    await open('/catalogue/categories/new');
    fireEvent.change(await screen.findByLabelText('Category name'), {
      target: { value: 'drinks' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save category' }));
    expect(await screen.findByText('A category with this name already exists.')).toBeTruthy();
  });

  it('edits one: renames it and removes a product', async () => {
    await open(`/catalogue/categories/${PARTY}`);
    await screen.findByRole('heading', { name: 'Edit Weekend party pack' });
    expect(await screen.findByText('Paper plates, 25 pack')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'By POS department' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Category name'), {
      target: { value: 'Party pack' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Party cups, 50 pack' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save category' }));
    await screen.findByText('Party pack saved.');
    expect(sent('PATCH', `/v1/store/categories/${PARTY}`)[0]?.body).toEqual({
      name: 'Party pack',
      addProductIds: [],
      removeProductIds: [PARTY_CUPS],
    });
  });
});
