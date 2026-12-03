// Exports against the MSW mocks (SD-05; F5: every export goes through the API and is logged): the
// Export button on a list page asks the API for a CSV of the page's data for the branch in view and
// the dates picked, follows it while it is built and offers the download.
import { HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from './api.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const requests: { method: string; path: string; body: unknown; headers: Headers }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname;
    void request
      .clone()
      .text()
      .then((text) => {
        requests.push({
          method: request.method,
          path,
          headers: request.headers,
          body: text === '' ? text : (JSON.parse(text) as unknown),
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

async function open(path: string, heading: string, email: string = STAFF.store.email) {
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
  await screen.findByRole('heading', { name: heading, level: 1 });
  return router;
}

const created = () => requests.filter((r) => r.method === 'POST' && r.path === '/v1/store/exports');

describe('exports (SD-05)', () => {
  it('exports the receipts in view as CSV and offers the download', async () => {
    await open('/receipts', 'Receipts');
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export receipts' });
    // The page's period is the default.
    expect(within(dialog).getByLabelText<HTMLSelectElement>('Dates').value).toBe('today');
    fireEvent.change(within(dialog).getByLabelText('Dates'), { target: { value: 'month' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create export' }));

    const download = await within(dialog).findByRole(
      'button',
      { name: 'Download CSV' },
      { timeout: 5_000 },
    );
    expect(within(dialog).getByText(/^Ready: [\d,]+ rows?\.$/)).toBeTruthy();
    const [post] = created();
    expect(post?.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(post?.body).toMatchObject({ dataset: 'receipts', format: 'csv' });
    const filters = (post?.body as { filters: Record<string, string> }).filters;
    expect(filters.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(filters.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // happy-dom would follow the object URL as a navigation; record what would be saved instead.
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    fireEvent.click(download);
    expect(
      await within(dialog).findByText(/^Saved as skipa-receipts-\d{4}-\d{2}-\d{2}\.csv\.$/),
    ).toBeTruthy();
    expect(saved).toEqual([expect.stringMatching(/^skipa-receipts-/)]);
    click.mockRestore();
    const got = requests.find((r) => r.method === 'GET' && r.path.endsWith('/download'));
    expect(got?.path).toMatch(/^\/v1\/exports\/[0-9a-f-]{36}\/download$/);
    const href = `https://api.test.skipa.example${got?.path ?? ''}`;
    const file = await fetch(href);
    expect(file.headers.get('content-type')).toContain('text/csv');
    const [header] = (await file.text()).split('\r\n');
    expect(header).toBe(
      'receipt_number,store,branch,issued_at_wat,status,items,total_naira,channel,payment_reference,exit_flagged',
    );
  });

  it('head office picks chargebacks or refunds, for every branch', async () => {
    await open('/refunds?tab=chargebacks', 'Refunds and disputes', HEAD_OFFICE.email);
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export chargebacks' });
    fireEvent.change(within(dialog).getByLabelText('What to export'), {
      target: { value: 'refunds' },
    });
    expect(screen.getByRole('dialog', { name: 'Export refunds' })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Dates'), { target: { value: 'all' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create export' }));
    await within(dialog).findByRole('button', { name: 'Download CSV' }, { timeout: 5_000 });
    expect(created()[0]?.body).toEqual({ dataset: 'refunds', format: 'csv', filters: {} });
  });

  it('says when the file could not be built, and starts again', async () => {
    setScenario('export-fails');
    await open('/support', 'Support inbox');
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export support tickets' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create export' }));
    expect(
      await within(dialog).findByText(/^We couldn’t build this file/, {}, { timeout: 5_000 }),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(within(dialog).getByRole('button', { name: 'Create export' })).toBeTruthy();
  });

  it('is on exit checks and reconciliation too', async () => {
    const router = await open('/exit-checks', 'Exit check log');
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(await screen.findByRole('dialog', { name: 'Export exit checks' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await router.navigate({ to: '/reconciliation' });
    await screen.findByRole('heading', { name: 'Reconciliation', level: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(await screen.findByRole('dialog', { name: 'Export reconciliation items' })).toBeTruthy();
  });
});
