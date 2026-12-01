// FAQs against the MSW mocks (SD-FAQs, HP-02): the organisation's answers with where they are
// suggested; head office adds, edits (the whole FAQ, PUT) and deletes; the form checks the API's
// limits first; managers read only; and a change reaches the shopper's help chat.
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

async function openFaqs(email: string = HEAD_OFFICE.email, wait = true) {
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
  await router.navigate({ to: '/faqs' });
  await screen.findByRole('heading', { name: 'FAQs' });
  if (wait) await screen.findByText('What time do you close?');
}

const row = (question: string) => {
  const tr = within(screen.getByRole('table')).getByText(question).closest('tr');
  if (tr === null) throw new Error(`no row for ${question}`);
  return tr;
};
const sent = (method: string, suffix: string) =>
  requests.filter((r) => r.method === method && r.path.endsWith(suffix));
const suggested = async (screenName: string) => {
  const res = await fetch(
    `${import.meta.env.VITE_API_URL}/v1/help/faqs?screen=${screenName}&branchId=${STAFF.store.branchIds[0]}`,
  );
  return ((await res.json()) as { question: string }[]).map((x) => x.question);
};

describe('the list (SD-FAQs)', () => {
  it('shows each answer with where it is suggested, support and whether it is on', async () => {
    await openFaqs();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(7);
    const scan = row('What can I scan here?');
    expect(within(scan).getByText('Scanner, Cart')).toBeTruthy();
    expect(within(scan).getByText('On')).toBeTruthy();
    expect(within(row('What time do you close?')).getByText('Every screen')).toBeTruthy();
    expect(within(row('What is your returns policy?')).getByText('Offered')).toBeTruthy();
    expect(within(row('Do you deliver?')).getByText('Off')).toBeTruthy();
    // Harbour's answers are not Adunni Mart's.
    expect(screen.queryByText('By the exit.')).toBeNull();
    expect(screen.getByText(/Skipa looks after the platform answers/)).toBeTruthy();
  });

  it('a manager reads them but cannot change them', async () => {
    await openFaqs(STAFF.store.email);
    expect(screen.queryByRole('button', { name: 'Add a question' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
    expect(screen.getByText('Head office edits these answers.')).toBeTruthy();
  });

  it('nothing here says so', async () => {
    setScenario('empty-states');
    await openFaqs(HEAD_OFFICE.email, false);
    await screen.findByRole('heading', { name: 'No answers yet' });
  });
});

describe('changing answers (HP-02)', () => {
  it('adds a question; the shopper’s help chat suggests it on that screen', async () => {
    await openFaqs();
    fireEvent.click(screen.getByRole('button', { name: 'Add a question' }));
    const panel = await screen.findByRole('dialog', { name: 'Add a question' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(
      await within(panel).findByText('Write the question (3 to 300 characters).'),
    ).toBeTruthy();
    expect(within(panel).getByText('Write the answer (3 to 2,000 characters).')).toBeTruthy();
    expect(sent('POST', '/v1/store/faqs')).toHaveLength(0);

    fireEvent.change(within(panel).getByLabelText('Question, as shoppers ask it'), {
      target: { value: 'Is there parking?' },
    });
    fireEvent.change(within(panel).getByLabelText('Other ways people ask'), {
      target: { value: 'Car park, where do I park , car park' },
    });
    fireEvent.change(within(panel).getByLabelText('Answer'), {
      target: { value: 'Yes, free parking at the front of the store.' },
    });
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Scanner' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    await screen.findByText('Question added. The help chat uses it now.');
    expect(sent('POST', '/v1/store/faqs')[0]?.body).toEqual({
      question: 'Is there parking?',
      answer: 'Yes, free parking at the front of the store.',
      keywords: ['car park', 'where do i park'],
      screens: ['scan'],
      orderStates: [],
      offerSupport: false,
      active: true,
    });
    await waitFor(() => {
      expect(within(row('Is there parking?')).getByText('Scanner')).toBeTruthy();
    });
    expect(await suggested('scan')).toContain('Is there parking?');
    expect(await suggested('pay')).not.toContain('Is there parking?');
  });

  it('edits the whole FAQ (PUT) and switches it off', async () => {
    await openFaqs();
    fireEvent.click(screen.getByRole('button', { name: 'Edit “What time do you close?”' }));
    const panel = await screen.findByRole('dialog', { name: 'Edit question' });
    expect(within(panel).getByLabelText<HTMLInputElement>('Other ways people ask').value).toBe(
      'opening hours, are you open sunday, closing time',
    );
    fireEvent.change(within(panel).getByLabelText('Answer'), {
      target: { value: 'Both branches close at 21:00, and at 20:00 on Sunday.' },
    });
    fireEvent.click(
      within(panel).getByRole('switch', { name: 'Show this answer in the help chat' }),
    );
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved. The help chat uses the new answer now.');
    expect(sent('PUT', '/v1/store/faqs/0193a1f2-9999-7000-8000-000000000012')[0]?.body).toEqual({
      question: 'What time do you close?',
      answer: 'Both branches close at 21:00, and at 20:00 on Sunday.',
      keywords: ['opening hours', 'are you open sunday', 'closing time'],
      screens: [],
      orderStates: [],
      offerSupport: false,
      active: false,
    });
    await waitFor(() => {
      expect(within(row('What time do you close?')).getByText('Off')).toBeTruthy();
    });
    expect(await suggested('cart')).not.toContain('What time do you close?');
  });

  it('deletes after a confirmation', async () => {
    await openFaqs();
    fireEvent.click(screen.getByRole('button', { name: 'Edit “Do you deliver?”' }));
    const panel = await screen.findByRole('dialog', { name: 'Edit question' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete “Do you deliver?”?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await screen.findByText('Question deleted.');
    expect(sent('DELETE', '/v1/store/faqs/0193a1f2-9999-7000-8000-000000000016')).toHaveLength(1);
    await waitFor(() => {
      expect(screen.queryByText('Do you deliver?')).toBeNull();
    });
  });
});
