// TEMPORARY, staging only: "Add a test product" against the mocks, with a camera the test drives.
// Delete with features/staging.
import { gs1CheckDigit, HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from './api.ts';
import { parsePrice, toBarcode } from './features/staging/testProducts.ts';
import { NAV } from './nav.ts';
import { createAppRouter } from './router.tsx';

const scanner = vi.hoisted(() => {
  // Before the imports: the sidebar reads it when it loads.
  vi.stubEnv('VITE_STAGING_TOOLS', 'true');
  const read: (code: string, format: string) => void = () => {};
  return { read, paused: false };
});
vi.mock('@skipa/scan/use-scanner', () => ({
  useScanner: (o: {
    paused: boolean;
    onCode: (code: string, format: string, readAt: number) => void;
  }) => {
    scanner.paused = o.paused;
    scanner.read = (code, format) => {
      if (!o.paused) o.onCode(code, format, performance.now());
    };
    return { video: { current: null }, camera: 'ready', torch: undefined, reading: false };
  },
}));

const server = createMockServer();
const posts: { body: unknown; client: string | null }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    if (!request.url.endsWith('/v1/staging/products')) return;
    void request
      .clone()
      .json()
      .then((body: unknown) =>
        posts.push({
          body,
          client: request.headers.get('X-Skipa-Client'),
        }),
      );
  });
});
beforeEach(() => {
  posts.length = 0;
  setScenario('default');
  localStorage.setItem(`skipa.tour.dashboard.${HEAD_OFFICE.id}`, 'completed');
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetState();
  localStorage.clear();
  vi.restoreAllMocks();
});
afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});

const ean = (body: string) => body + gs1CheckDigit(body);
const MILK = ean('871620000001');
const RICE = ean('871620000002');
/** In the store's seeded catalogue: Rice, local 10 kg. */
const SOLD = ean('615000020043');
const FOOD = '0193a1f2-2222-7000-8000-000000000003';

/** Asked for before signing in: the guard brings them back here. */
async function openPage(email: string = HEAD_OFFICE.email) {
  const queryClient = createQueryClient();
  const router = createAppRouter(
    queryClient,
    createMemoryHistory({ initialEntries: ['/test-products'] }),
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Work email'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '482913' } });
  await screen.findByRole('heading', { name: 'Add a test product' });
  return router;
}

const scan = (code: string, format = 'ean_13') => {
  act(() => {
    scanner.read(code, format);
  });
};
const fill = (label: RegExp, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const value = (label: RegExp) =>
  screen.getByLabelText<HTMLInputElement | HTMLSelectElement>(label).value;
const save = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Save and scan the next one' }));
};

async function fillMilk() {
  await screen.findByRole('option', { name: 'Packaged food' });
  fill(/^Name/, 'Peak milk 160 g');
  fill(/^Price/, '1,250.50');
  fill(/^Category/, FOOD);
}

describe('numbers and prices', () => {
  it('sends one form per product: UPC-E expanded, UPC-A as EAN-13', () => {
    expect(toBarcode('4006381333931', 'ean_13')).toBe('4006381333931');
    expect(toBarcode('96385074', 'ean_8')).toBe('96385074');
    expect(toBarcode('036000291452', 'upc_a')).toBe('0036000291452');
    expect(toBarcode('04252614', 'upc_e')).toBe('0042100005264');
    expect(toBarcode('4006 3813 3393 1')).toBe('4006381333931');
    expect(toBarcode('4006381333932')).toBeNull();
    expect(toBarcode('')).toBeNull();
  });

  it('reads naira as kobo, above zero and up to a million', () => {
    expect(parsePrice('650')).toBe(65_000);
    expect(parsePrice('1,250.50')).toBe(125_050);
    expect(parsePrice('1000000')).toBe(100_000_000);
    for (const bad of ['', '0', '-5', '1000000.01', '6.505', 'abc'])
      expect(parsePrice(bad)).toBeNull();
  });
});

describe('adding products', () => {
  it('is in the sidebar, and comes back here after signing in', async () => {
    expect(NAV.at(-1)).toMatchObject({ href: '/test-products', label: 'Add a test product' });
    const router = await openPage();
    expect(router.state.location.pathname).toBe('/test-products');
    expect(screen.getByText('Staging only')).toBeTruthy();
  });

  it('scan, fill, save; then the next scan keeps the category only', async () => {
    await openPage();
    scan(MILK);
    expect(scanner.paused).toBe(true);
    expect(value(/^Barcode number/)).toBe(MILK);
    await fillMilk();
    const request = vi.spyOn(globalThis, 'fetch');
    save();
    await screen.findByText('Saved: Peak milk 160 g · ₦1,250.50');
    expect(screen.getByText('Shoppers can scan it, usually within a minute.')).toBeTruthy();
    expect(posts).toEqual([
      {
        body: { barcode: MILK, name: 'Peak milk 160 g', priceKobo: 125_050, categoryId: FOOD },
        client: expect.stringMatching(/^store\//) as string,
      },
    ]);
    // The session is a cookie on the API's origin.
    expect(request).toHaveBeenCalledWith(
      expect.stringMatching(/\/v1\/staging\/products$/),
      expect.objectContaining({ credentials: 'include' }),
    );
    // Straight back to the camera.
    expect(scanner.paused).toBe(false);
    scan(RICE);
    expect(value(/^Barcode number/)).toBe(RICE);
    expect(value(/^Name/)).toBe('');
    expect(value(/^Price/)).toBe('');
    await waitFor(() => {
      expect(value(/^Category/)).toBe(FOOD);
    });
  });

  it('the product still in front of the camera does not reopen the form', async () => {
    await openPage();
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValue(10_000);
    scan(MILK);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    scan(MILK);
    expect(screen.queryByRole('form')).toBeNull();
    now.mockReturnValue(13_000);
    scan(MILK);
    expect(screen.getByRole('form', { name: 'New product' })).toBeTruthy();
  });

  it('tapping one that was added corrects it: same barcode, sent again', async () => {
    await openPage();
    scan(MILK);
    await fillMilk();
    fill(/^Weight in grams/, '180');
    save();
    const list = await screen.findByRole('region', { name: 'Added just now (1)' });
    fireEvent.click(within(list).getByRole('button', { name: /Peak milk 160 g/ }));
    expect(screen.getByRole('form', { name: 'Correct this product' })).toBeTruthy();
    expect(screen.getByLabelText(/^Barcode number/)).toHaveProperty('disabled', true);
    expect(value(/^Price/)).toBe('1,250.50');
    expect(value(/^Weight in grams/)).toBe('180');
    fill(/^Price/, '900');
    save();
    await screen.findByText('Saved: Peak milk 160 g · ₦900');
    expect(posts.at(-1)?.body).toEqual({
      barcode: MILK,
      name: 'Peak milk 160 g',
      priceKobo: 90_000,
      categoryId: FOOD,
      weightGrams: 180,
    });
    expect(screen.getByRole('region', { name: 'Added just now (1)' })).toBeTruthy();
  });

  it('typing: nothing is sent until every field is right', async () => {
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: 'Type the barcode' }));
    fill(/^Barcode number/, '4006381333932');
    fill(/^Weight in grams/, 'heavy');
    save();
    expect(
      screen.getByText('That number doesn’t look right. Check each digit and try again.'),
    ).toBeTruthy();
    expect(screen.getByText('Enter a name of 2 to 200 characters.')).toBeTruthy();
    expect(screen.getByText(/Enter a price from/)).toBeTruthy();
    expect(screen.getByText('Choose a category.')).toBeTruthy();
    expect(screen.getByText(/Enter whole grams/)).toBeTruthy();
    expect(posts).toHaveLength(0);
  });
});

describe('what the API says', () => {
  it('a barcode the store already sells names the product', async () => {
    await openPage();
    scan(SOLD);
    await fillMilk();
    save();
    await screen.findByText('The store already sells this barcode, as “Rice, local 10 kg”.');
  });

  it('a category switched off at the branch says so', async () => {
    await openPage(STAFF.store.email);
    scan(MILK);
    await fillMilk();
    server.use(
      http.post('*/v1/staging/products', () =>
        HttpResponse.json({
          id: '0193a1f2-3333-7000-8000-0000000000aa',
          name: 'Peak milk 160 g',
          readiness: 'category_off',
        }),
      ),
    );
    save();
    await screen.findByText(/Its category is switched off/);
  });

  it('no permission shows the plain message and keeps what was typed (AUTH-005)', async () => {
    await openPage();
    scan(MILK);
    await fillMilk();
    server.use(
      http.post('*/v1/staging/products', () =>
        HttpResponse.json(
          {
            error: {
              code: 'AUTH-005',
              message: 'no catalogue.update',
              userMessage: 'You don’t have access to this branch.',
              requestId: '91c0-44ad',
            },
          },
          { status: 403 },
        ),
      ),
    );
    save();
    await screen.findByText('You don’t have access to this branch.');
    expect(value(/^Name/)).toBe('Peak milk 160 g');
  });
});
