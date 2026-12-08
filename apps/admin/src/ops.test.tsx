// Errors and monitoring (SA-Errors), the alert centre and Support (SA-Support) on the mocks.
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

async function signInAt(path: string, heading: string | RegExp) {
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

const table = async (name: string | RegExp) => screen.findByRole('table', { name });
const rowTexts = (el: HTMLElement) =>
  within(el)
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.textContent);

describe('Errors and monitoring (SA-Errors)', () => {
  it('lists the last 24 hours by code and store, with service health and open alerts', async () => {
    await signInAt('/errors', 'Errors and monitoring');
    const errors = await table('Errors by code and store');
    const rows = rowTexts(errors);
    expect(rows[0]).toMatch(/^PAY-007.*Critical.*Harbour Grocers212/);
    expect(rows.some((r) => r.startsWith('POS-010') && r.includes('Adunni Mart'))).toBe(true);
    // Older than a day: not in this period.
    expect(rows.some((r) => r.includes('EXIT-004'))).toBe(true);
    expect(rows.some((r) => r.includes('SYS-500'))).toBe(false);
    const health = screen.getByRole('heading', { name: 'Service health' }).closest('section');
    expect(within(health as HTMLElement).getByText('Store POS connections')).toBeTruthy();
    expect(within(health as HTMLElement).getByText('Failing')).toBeTruthy();
    const alerts = screen.getByRole('heading', { name: 'Open alerts' }).closest('section');
    expect(
      within(alerts as HTMLElement).getByText(/^Critical · Error spike · PAY-007/),
    ).toBeTruthy();
  });

  it('filters by area and period, in the URL', async () => {
    const router = await signInAt('/errors', 'Errors and monitoring');
    await table('Errors by code and store');
    fireEvent.change(screen.getByLabelText('Area'), { target: { value: 'SCAN' } });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ module: 'SCAN' });
    });
    await waitFor(async () => {
      expect(rowTexts(await table('Errors by code and store'))).toHaveLength(1);
    });
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: 'week' } });
    await waitFor(async () => {
      const rows = rowTexts(await table('Errors by code and store'));
      expect(rows).toHaveLength(2);
      expect(rows[1]).toMatch(/^SCAN-002.*Adunni Mart12/);
    });
    expect(router.state.location.search).toEqual({ module: 'SCAN', period: 'week' });
  });

  it('opens a code: where it happened, what people saw, and the error tool', async () => {
    const router = await signInAt('/errors', 'Errors and monitoring');
    fireEvent.click(await screen.findByRole('link', { name: 'Open PAY-007' }));
    await screen.findByRole('heading', {
      level: 1,
      name: 'PAY-007 · Verification timed out (> 2 min pending)',
    });
    expect(router.state.location.pathname).toBe('/errors/PAY-007');
    expect(
      await screen.findByText(
        /“We couldn't confirm your payment yet\. Don't pay again; we're still checking\.”/,
      ),
    ).toBeTruthy();
    const tool = screen.getByRole('link', { name: 'Open in error tool' });
    expect(tool.getAttribute('href')).toMatch(/^https:\/\/.*code%3APAY-007$/);
    expect(tool.getAttribute('target')).toBe('_blank');
    expect(rowTexts(await table('PAY-007 by store'))[0]).toMatch(/^Harbour Grocers212/);
  });

  it('shows the error rate, the newest release against the one before, and uptime (gap 96)', async () => {
    await signInAt('/errors', 'Errors and monitoring');
    expect(await screen.findByText(/^Of [\d,]+ sessions · alert above 2%$/)).toBeTruthy();
    expect(await screen.findByText('Since shopper@1.4.2')).toBeTruthy();
    expect(screen.getByText('+0.5 pts')).toBeTruthy();
    expect(screen.getByText(/^Against shopper@1\.4\.1 · out /)).toBeTruthy();
    expect(screen.getByText('Not measured yet: the uptime monitor isn’t set up')).toBeTruthy();
    const browsers = screen.getByRole('heading', { name: 'Errors by browser' }).closest('section');
    await waitFor(() => {
      expect(within(browsers as HTMLElement).getByText('Chrome 119')).toBeTruthy();
    });
  });

  it('filters by browser in the URL, and says when a resolved code is back', async () => {
    const router = await signInAt('/errors', 'Errors and monitoring');
    const rows = rowTexts(await table('Errors by code and store'));
    expect(rows.find((r) => r.includes('Bode'))).toMatch(/^SCAN-002Back after shopper@1\.4\.1/);
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Chrome 119' })).toBeTruthy();
    });
    fireEvent.change(screen.getByLabelText('Browser'), { target: { value: 'Chrome 119' } });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ browser: 'Chrome 119' });
    });
    await waitFor(async () => {
      expect(
        rowTexts(await table('Errors by code and store')).map((r) => /^[A-Z]+-\d{3}/.exec(r)?.[0]),
      ).toEqual(['PAY-007', 'SCAN-002']);
    });
  });

  it('shows a code’s newest event and its logs, and marks it resolved (gap 97)', async () => {
    await signInAt('/errors/PAY-007', 'PAY-007 · Verification timed out (> 2 min pending)');
    const event = (await screen.findByRole('heading', { name: 'Newest event' })).closest(
      'section',
    ) as HTMLElement;
    await waitFor(() => {
      expect(within(event).getByText('Harbour Grocers · Victoria Island')).toBeTruthy();
    });
    expect(within(event).getByText('req-pay-007-91c044ad')).toBeTruthy();
    expect(within(event).getByText('Shopper web app · shopper@1.4.2 · production')).toBeTruthy();
    expect(within(event).getByText('Shopper')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'API logs: Open' }).getAttribute('href')).toMatch(
      /^https:\/\/grafana\..*req-pay-007-91c044ad/,
    );
    expect(screen.getByRole('link', { name: 'Paystack calls: Open' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy request ID' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mark PAY-007 resolved' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark resolved' }));
    expect(within(dialog).getByText('Say which release has the fix.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Release with the fix/), {
      target: { value: 'shopper@1.4.3' },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Note/), {
      target: { value: 'Verify polls Paystack again before giving up.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark resolved' }));
    expect(await screen.findByText('PAY-007 marked resolved in shopper@1.4.3.')).toBeTruthy();
    expect(
      await screen.findByText(/^Resolved in shopper@1\.4\.3 on .* by Tolu Adebayo\.$/),
    ).toBeTruthy();
    expect(screen.getByText('Verify polls Paystack again before giving up.')).toBeTruthy();
  });

  it('says so when a code has no errors in the period', async () => {
    await signInAt('/errors/RCPT-002', 'RCPT-002 · Already used for exit');
    expect(await screen.findByText('No RCPT-002 errors')).toBeTruthy();
  });
});

describe('Alert centre', () => {
  it('acknowledges an open alert, which then sits under Acknowledged', async () => {
    const router = await signInAt('/alerts', 'Alerts');
    const list = await table('Alerts · Needs action');
    expect(rowTexts(list)).toHaveLength(5);
    fireEvent.click(
      within(list).getByRole('button', {
        name: 'Acknowledge: Chargeback response failed · Harbour Grocers',
      }),
    );
    expect(
      await screen.findByText('Acknowledged: Chargeback response failed · Harbour Grocers'),
    ).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Acknowledged' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ status: 'acknowledged' });
    });
    const acked = await table('Alerts · Acknowledged');
    await waitFor(() => {
      expect(rowTexts(acked).some((r) => r.includes('Chargeback response failed'))).toBe(true);
    });
    expect(within(acked).queryByRole('button', { name: /^Acknowledge:/ })).toBeNull();
  });

  it('opens the page an alert points to', async () => {
    const router = await signInAt('/alerts?status=open', 'Alerts');
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Open the page for: Error spike · PAY-007 at Harbour Grocers',
      }),
    );
    await screen.findByRole('heading', { level: 1, name: 'Errors and monitoring' });
    expect(router.state.location.pathname).toBe('/errors');
  });
});

describe('Support (SA-Support)', () => {
  it('lists every store’s tickets and marks the one escalated to Skipa', async () => {
    await signInAt('/support', 'Support');
    const list = await table('Tickets · Tickets, all stores');
    const rows = rowTexts(list);
    expect(rows.find((r) => r.startsWith('T-LK-1046'))).toMatch(/Platform fault · Skipa/);
    expect(rows.find((r) => r.startsWith('T-LK-1049'))).toMatch(/Store only/);
    expect(rows.find((r) => r.startsWith('T-IK-1047'))).toMatch(/Adunni Mart Ikeja GRA/);
    fireEvent.mouseDown(screen.getByRole('tab', { name: /^Escalated to Skipa/ }));
    const escalated = await table('Tickets · Escalated to Skipa');
    await waitFor(() => {
      expect(rowTexts(escalated)).toHaveLength(1);
    });
    expect(rowTexts(escalated)[0]).toMatch(/^T-LK-1046/);
  });

  it('shows support’s own figures and a ticket’s whole thread (gap 98)', async () => {
    await signInAt('/support', 'Support');
    expect(await screen.findByText('Across every store')).toBeTruthy();
    expect(await screen.findByText('6 min')).toBeTruthy();
    expect(screen.getByText('Stores · target 15 min')).toBeTruthy();
    expect(screen.getByText(/^Of [\d,]+ questions, 30 days$/)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /^Escalated to Skipa/ }).textContent).toBe(
        'Escalated to Skipa1',
      );
    });

    const list = await table('Tickets · Tickets, all stores');
    expect(rowTexts(list).find((r) => r.startsWith('T-LK-1046'))).toMatch(
      /I was charged twice at 14:12\.Refund/,
    );
    fireEvent.click(within(list).getByRole('button', { name: 'Open ticket T-LK-1046' }));
    const panel = await screen.findByRole('dialog', { name: 'I was charged twice at 14:12.' });
    const thread = await within(panel).findByRole('list', { name: 'Ticket T-LK-1046' });
    const messages = within(thread)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(messages[0]).toMatch(/^Shopper.*I was charged twice/);
    expect(messages[2]).toMatch(
      /^Bisi K\. · Store note · shopper can’t see.*Approve the refund\.$/,
    );
    expect(within(panel).getByText(/^Escalated to Skipa /)).toBeTruthy();
    expect(
      within(panel)
        .getByRole('link', { name: 'Trace the order for T-LK-1046' })
        .getAttribute('href'),
    ).toBe('/transactions/0193a1f2-0000-7000-8000-00000000e001');
  });

  it('adds a platform FAQ and hides another', async () => {
    const router = await signInAt('/support?tab=faqs', 'Support');
    const faqs = await table('Platform FAQs');
    expect(rowTexts(faqs)).toHaveLength(5);

    fireEvent.click(screen.getByRole('button', { name: 'Add platform FAQ' }));
    const panel = await screen.findByRole('dialog', { name: 'Add platform FAQ' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(within(panel).getByText('Write the question in 3 to 300 characters.')).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText('Question, as shoppers ask it'), {
      target: { value: 'Can I pay with a transfer?' },
    });
    fireEvent.change(within(panel).getByLabelText(/^Other ways people ask/), {
      target: { value: 'Transfer, bank transfer' },
    });
    fireEvent.change(within(panel).getByLabelText(/^Answer/), {
      target: { value: 'Not yet. Pay by card or USSD in the app, or at the till.' },
    });
    fireEvent.change(within(panel).getByLabelText(/^Topic/), { target: { value: 'payment' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('FAQ added. The help chat uses it now.')).toBeTruthy();
    await waitFor(async () => {
      const rows = rowTexts(await table('Platform FAQs'));
      expect(rows).toHaveLength(6);
      // Gap 98: its topic, and no use yet.
      expect(rows.find((r) => r.startsWith('Can I pay with a transfer?'))).toMatch(
        /Payments0—0Shown/,
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit “What are stars?”' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit platform FAQ' });
    fireEvent.click(within(edit).getByRole('switch', { name: 'Show this answer' }));
    fireEvent.click(within(edit).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('FAQ saved.')).toBeTruthy();
    await waitFor(async () => {
      expect(
        rowTexts(await table('Platform FAQs')).find((r) => r.startsWith('What are stars?')),
      ).toMatch(/Hidden/);
    });
    expect(router.state.location.search).toEqual({ tab: 'faqs' });
  });
});
