// Refunds and disputes against the MSW mocks (SD-Refunds, AD-07, PY-07–10): the four tabs, a
// manager approving and declining within the limit, head office deciding above it, recording the
// payment the store made (method, date, reference for transfers) and the chargebacks.
import { HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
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
  resetState();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

async function openRefunds(email: string = STAFF.store.email) {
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
  await router.navigate({ to: '/refunds' });
  await screen.findByRole('heading', { name: 'Refunds and disputes' });
  return { router };
}

const tab = (name: RegExp) => screen.getByRole('tab', { name });
/** Radix tabs switch on mouse down. */
const choose = (name: RegExp) => {
  fireEvent.mouseDown(tab(name), { button: 0 });
};
const rows = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((tr) => tr.textContent);
const posted = (suffix: string) =>
  requests.filter((r) => r.method === 'POST' && r.path.endsWith(suffix));

describe('refunds to decide (SD-Refunds)', () => {
  it('lists the branch’s requests oldest first, with counts on the tabs', async () => {
    await openRefunds();
    await screen.findByText('LK-04809');
    // Lekki only: Ikeja's IK-01902 is not the manager's.
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain('LK-04809');
    expect(rows()[0]).toContain('₦18,700');
    expect(rows()[0]).toContain('Something else');
    expect(rows()[0]).toContain('The bread was damaged.');
    expect(rows()[0]).toContain('Waiting 2 h 31 min');
    expect(rows()[1]).toContain('LK-04818');
    expect(screen.queryByText('IK-01902')).toBeNull();
    expect(tab(/To decide/).textContent).toBe('To decide2');
    expect(tab(/To record/).textContent).toBe('To record1');
    // Head office's tab has no count for a manager: it isn't theirs to act on.
    expect(tab(/Waiting for head office/).textContent).toBe('Waiting for head office');
  });

  it('approves within the limit: who pays back and how, one key, then it waits to be recorded', async () => {
    await openRefunds();
    await screen.findByText('LK-04818');
    const row = screen.getByText('LK-04818').closest('tr');
    if (row === null) throw new Error('no row');
    fireEvent.click(within(row).getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Approve a full refund of ₦12,450?',
    });
    expect(within(dialog).getByText('Within your limit')).toBeTruthy();
    expect(within(dialog).getByText(/pays the shopper back directly/)).toBeTruthy();
    // No fee-reversal line anywhere (AD-08).
    expect(dialog.textContent).not.toMatch(/fee/i);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve ₦12,450 refund' }));
    await screen.findByText(
      'Refund approved for LK-04818. Pay the shopper back, then record it under To record.',
    );
    const sent = posted('/approve');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({});
    expect(sent[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => {
      expect(tab(/To record/).textContent).toBe('To record2');
    });
    expect(rows()).toHaveLength(1);
  });

  it('declines with a reason the shopper sees (at least 5 characters)', async () => {
    await openRefunds();
    await screen.findByText('LK-04809');
    const row = screen.getByText('LK-04809').closest('tr');
    if (row === null) throw new Error('no row');
    fireEvent.click(within(row).getByRole('button', { name: 'Decline' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Decline the refund for LK-04809?',
    });
    expect(
      within(dialog).getByText(
        'The shopper asked for ₦18,700 back: Something else (“The bread was damaged.”).',
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline refund' }));
    expect(await within(dialog).findByText('Write at least 5 characters.')).toBeTruthy();
    expect(posted('/decline')).toHaveLength(0);
    fireEvent.change(
      within(dialog).getByLabelText('Reason, sent to the shopper (required, logged)'),
      { target: { value: 'Our exit check matched all 9 items when you left.' } },
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline refund' }));
    await screen.findByText('Refund declined for LK-04809. The shopper has been told.');
    expect(posted('/decline')[0]?.body).toEqual({
      reason: 'Our exit check matched all 9 items when you left.',
    });
  });
});

describe('waiting for head office (PY-08)', () => {
  it('a manager sees it waits for head office, with nothing to press', async () => {
    const { router } = await openRefunds();
    await router.navigate({ to: '/refunds', search: { tab: 'head-office' } });
    await screen.findByText('LK-04790');
    expect(screen.getByText('Head office decides')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('head office approves above the limit, for all branches', async () => {
    await openRefunds(HEAD_OFFICE.email);
    // Both branches' requests to decide.
    await screen.findByText('IK-01902');
    expect(rows()).toHaveLength(3);
    choose(/Waiting for head office/);
    await screen.findByText('LK-04790');
    expect(tab(/Waiting for head office/).textContent).toBe('Waiting for head office1');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Approve a full refund of ₦24,800?',
    });
    expect(within(dialog).getByText('Head office approval')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Note/), {
      target: { value: 'Shelf label was wrong all week' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve ₦24,800 refund' }));
    await screen.findByText(/^Refund approved for LK-04790/);
    expect(posted('/approve')[0]?.body).toEqual({ note: 'Shelf label was wrong all week' });
    await screen.findByRole('heading', { name: 'Nothing waiting for head office' });
  });
});

describe('recording the refund payment (AD-07, PY-10)', () => {
  async function openRecord() {
    const { router } = await openRefunds();
    await router.navigate({ to: '/refunds', search: { tab: 'record' } });
    await screen.findByText('LK-04815');
    expect(rows()[0]).toContain('Approved · to pay back');
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
    return screen.findByRole('dialog', { name: 'Record refund payment' });
  }

  it('a bank transfer needs its reference; then the shopper sees it paid by the store', async () => {
    const panel = await openRecord();
    expect(within(panel).getByText(/Record how the store paid ₦9,300 back/)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('radio', { name: 'Bank transfer' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Record payment' }));
    expect(await within(panel).findByText('Add the transfer reference.')).toBeTruthy();
    expect(posted('/payment')).toHaveLength(0);

    fireEvent.change(within(panel).getByLabelText(/Transfer reference/), {
      target: { value: 'GTB-889210' },
    });
    fireEvent.change(within(panel).getByLabelText(/Note/), {
      target: { value: 'Sent from the store account' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Record payment' }));
    await screen.findByText('Refund payment recorded for LK-04815.');
    const body = posted('/payment')[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      method: 'bank_transfer',
      reference: 'GTB-889210',
      note: 'Sent from the store account',
    });
    expect(Math.abs(Date.parse(body.paidAt as string) - Date.now())).toBeLessThan(2 * 60_000);
    await screen.findByRole('heading', { name: 'Nothing to record' });
  });

  it('cash needs no reference, but the date can’t be in the future', async () => {
    const panel = await openRecord();
    expect(within(panel).getByRole('radio', { name: 'Cash' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.change(within(panel).getByLabelText('Date and time paid (WAT)'), {
      target: { value: '2099-01-01T10:00' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Record payment' }));
    expect(await within(panel).findByText('The payment can’t be later than now.')).toBeTruthy();
    expect(posted('/payment')).toHaveLength(0);
  });
});

describe('chargebacks (PY-09)', () => {
  it('lists the branch’s chargebacks: deadline, evidence and who pays if lost', async () => {
    await openRefunds();
    choose(/Chargebacks/);
    await screen.findByText('SKP-LK-04760');
    expect(screen.getByText(/Skipa answers every chargeback/)).toBeTruthy();
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain('₦31,300');
    expect(rows()[0]).toContain('Goods not received');
    expect(rows()[0]).toContain('Evidence sent');
    expect(rows()[0]).toContain('Store');
    expect(rows()[1]).toContain('Chargeback won');
    expect(screen.queryByText('SKP-IK-01877')).toBeNull();
  });
});

describe('who asked, what we found, which branch (batch 2)', () => {
  it('shows the shopper and what Skipa found; To record counts from approval, red past 24 h', async () => {
    await openRefunds();
    await screen.findByText('LK-04809');
    expect(rows()[0]).toContain('Kemi O.');
    expect(rows()[0]).toContain('Exit check matched every item');
    expect(rows()[1]).toContain('Halima S.');
    expect(rows()[1]).toContain('2 Paystack charges');
    choose(/To record/);
    await screen.findByText('LK-04815');
    expect(rows()[0]).toContain('Ibrahim M.');
    expect(rows()[0]).toContain('Left without an exit check');
    const approved = screen.getByText(/^Approved 25 h ago/);
    expect(approved.className).toContain('text-status-error-text');
    expect(approved.textContent).toContain('Past the 24 hours to pay');
  });

  it('names the branch for head office, and gives chargebacks their raised date', async () => {
    await openRefunds(HEAD_OFFICE.email);
    await screen.findByText('IK-01902');
    // The branch follows the shopper under the receipt.
    expect(rows().find((r) => r.includes('IK-01902'))).toContain('Guest · Ikeja GRA');
    choose(/Chargebacks/);
    await screen.findByText('SKP-IK-01877');
    expect(screen.getByRole('columnheader', { name: 'Raised' })).toBeTruthy();
    expect(rows()).toHaveLength(3);
    expect(rows().find((r) => r.includes('SKP-IK-01877'))).toContain('Ikeja GRA');
  });
});

describe('nothing to do', () => {
  it('says so on each tab', async () => {
    setScenario('empty-states');
    await openRefunds();
    await screen.findByRole('heading', { name: 'No refunds to decide' });
    choose(/To record/);
    await screen.findByRole('heading', { name: 'Nothing to record' });
  });
});
