// Support inbox and ticket against the MSW mocks (SD-Support, HP-08–13): tickets by status, the
// attached details, replies and internal notes, status changes, escalating to Skipa and refunding
// the order in full; head office sees the late ticket at the other branch.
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
const requests: { method: string; path: string; body: unknown }[] = [];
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

async function openInbox(email: string = STAFF.store.email) {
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
  await router.navigate({ to: '/support' });
  await screen.findByRole('heading', { name: 'Support inbox' });
  return { router };
}

async function openTicket(number: string, tab?: 'all') {
  const { router } = await openInbox();
  if (tab !== undefined) await router.navigate({ to: '/support', search: { tab } });
  fireEvent.click(await screen.findByRole('link', { name: number }));
  await screen.findByRole('list', { name: 'Conversation' });
  return { router };
}

const rows = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((tr) => tr.textContent);
const sent = (method: string, suffix: string) =>
  requests.filter((r) => r.method === method && r.path.endsWith(suffix));
const thread = () => screen.getByRole('list', { name: 'Conversation' });

describe('support inbox (SD-Support)', () => {
  it('starts on New, with the count on the tab; All lists the branch’s tickets', async () => {
    const { router } = await openInbox();
    await screen.findByText('T-LK-1049');
    expect(rows()).toHaveLength(1);
    // The shopper's store label, what they asked, and the latest message (gap 17).
    expect(rows()[0]).toContain('Ngozi A.');
    expect(rows()[0]).toContain('Payment is taking long');
    expect(rows()[0]).toContain('Your payment of ₦31,300 is being confirmed');
    expect(rows()[0]).toContain('SKP-LK-04823');
    expect(rows()[0]).toContain('3 min');
    expect(screen.getByRole('tab', { name: /New/ }).textContent).toBe('New1');
    await router.navigate({ to: '/support', search: { tab: 'all' } });
    await waitFor(() => {
      expect(rows()).toHaveLength(4);
    });
    // Ikeja's ticket is not the manager's.
    expect(screen.queryByText('T-IK-1047')).toBeNull();
    expect(rows().find((r) => r.includes('T-LK-1038'))).toMatch(/Resolved \d\d:\d\d/);
  });

  it('head office sees the late ticket at Ikeja in red, past target, with its branch', async () => {
    await openInbox(HEAD_OFFICE.email);
    await screen.findByText('T-IK-1047');
    const late = screen.getByText('T-IK-1047').closest('tr');
    if (late === null) throw new Error('no row');
    expect(within(late).getByText('Past target')).toBeTruthy();
    expect(late.textContent).toContain('Ikeja GRA');
    expect(screen.getByRole('columnheader', { name: 'Branch' })).toBeTruthy();
    // Oldest first among New.
    expect(rows()[0]).toContain('T-IK-1047');
  });

  it('nothing here says so', async () => {
    setScenario('empty-states');
    await openInbox();
    await screen.findByRole('heading', { name: 'No tickets here' });
  });
});

describe('a ticket (HP-08–11)', () => {
  it('shows the conversation and the details attached when it was opened', async () => {
    await openTicket('T-LK-1049');
    expect(screen.getByRole('heading', { name: 'Payment is taking long' })).toBeTruthy();
    expect(screen.getByText(/^Ngozi A\. · T-LK-1049 · Lekki Phase 1 · opened /)).toBeTruthy();
    expect(within(thread()).getByText('Payment is taking long')).toBeTruthy();
    expect(within(thread()).getByText(/^Skipa assistant · /)).toBeTruthy();
    const attached = screen.getByRole('region', { name: 'Attached automatically' });
    for (const text of [
      'SKP-LK-04823',
      'Payment confirming',
      '₦31,300 · 12 items',
      '1 attempt',
      '2 messages before the ticket',
      '1.4.0',
    ])
      expect(within(attached).getByText(text)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Escalate to Skipa (platform fault)' })).toBeTruthy();
    // Still confirming: nothing to refund yet.
    expect(screen.queryByRole('button', { name: 'Refund this order in full' })).toBeNull();
  });

  it('replies (moving a new ticket into progress) and keeps internal notes apart', async () => {
    await openTicket('T-LK-1049');
    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'We can see it confirming. Give it a minute, please.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Reply sent.');
    await within(thread()).findByText('We can see it confirming. Give it a minute, please.');
    expect(sent('POST', '/messages')[0]?.body).toMatchObject({
      body: 'We can see it confirming. Give it a minute, please.',
    });
    expect(sent('POST', '/messages')[0]?.body).not.toHaveProperty('internalNote');
    await screen.findByText('In progress');

    fireEvent.click(screen.getByRole('radio', { name: 'Internal note' }));
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'Paystack still says pending.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await screen.findByText('Note added.');
    await within(thread()).findByText(/^Internal note · Bisi Kalu/);
    expect(sent('POST', '/messages')[1]?.body).toMatchObject({ internalNote: true });
    // Each message has its own client ID.
    const ids = sent('POST', '/messages').map(
      (r) => (r.body as { clientMessageId: string }).clientMessageId,
    );
    expect(new Set(ids).size).toBe(2);
  });

  it('an empty message is not sent', async () => {
    await openTicket('T-LK-1049');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Write something first.')).toBeTruthy();
    expect(sent('POST', '/messages')).toHaveLength(0);
  });

  it('sends and marks waiting, resolves, and reopens', async () => {
    await openTicket('T-LK-1049');
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Is it through now?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send and mark waiting' }));
    await screen.findByText('Reply sent. Waiting for the shopper.');
    expect(sent('PATCH', '')[0]?.body).toEqual({ status: 'waiting_for_shopper' });
    fireEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
    await screen.findByText('Ticket resolved.');
    expect(sent('PATCH', '')[1]?.body).toEqual({ status: 'resolved' });
    fireEvent.click(await screen.findByRole('button', { name: 'Reopen' }));
    await screen.findByText('Ticket reopened.');
    expect(sent('PATCH', '')[2]?.body).toEqual({ status: 'in_progress' });
  });

  it('escalates a platform fault to Skipa; the store stays the shopper’s contact', async () => {
    await openTicket('T-LK-1049');
    fireEvent.click(screen.getByRole('button', { name: 'Escalate to Skipa (platform fault)' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Escalate T-LK-1049 to Skipa?' });
    // What went wrong and a note for Skipa (gap 19).
    fireEvent.change(within(dialog).getByLabelText('What went wrong'), {
      target: { value: 'Charged twice' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Note for Skipa/), {
      target: { value: 'Paystack shows two charges at 14:12.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Escalate' }));
    await screen.findByText('Sent to Skipa support. You stay the shopper’s contact.');
    expect(sent('POST', '/escalate').map((r) => r.body)).toEqual([
      { reason: 'Charged twice', note: 'Paystack shows two charges at 14:12.' },
    ]);
    await within(thread()).findByText(
      'Bisi Kalu asked Skipa to look into this. What went wrong: Charged twice. Note: Paystack shows two charges at 14:12.',
    );
    // Escalated once: the page says when instead of offering it again (gap 18).
    await screen.findByText(/^Escalated to Skipa at \d\d:\d\d\. Skipa replies here\.$/);
    expect(screen.queryByRole('button', { name: 'Escalate to Skipa (platform fault)' })).toBeNull();
  });

  it('refunds the order in full from the ticket (HP-11): approved within the limit', async () => {
    await openTicket('T-LK-1043', 'all');
    fireEvent.click(screen.getByRole('button', { name: 'Refund this order in full' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Refund this order in full (₦8,450)?',
    });
    expect(within(dialog).getByLabelText<HTMLSelectElement>('Reason (logged)').value).toBe(
      'wrong_price',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refund in full' }));
    await screen.findByText(
      'Refund approved for LK-04806. Pay the shopper back, then record it under Refunds.',
    );
    expect(sent('POST', '/v1/store/refunds')[0]?.body).toEqual({
      orderId: '0193a1f2-0000-7000-8000-0000000a9004',
      reason: 'wrong_price',
    });
  });

  it('an order that already has a refund says so instead', async () => {
    await openTicket('T-LK-1046', 'all');
    expect(screen.getByText('This order already has a refund. See Refunds.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Refund this order in full' })).toBeNull();
    // The earlier internal note is shown to the store.
    expect(within(thread()).getByText(/^Internal note · Bisi K\./)).toBeTruthy();
  });
});
