// Need help and support (SH-F08, SH-F10 10.5; HP-01–09, HP-11, HP-14, AD-10, AD-03) on the mocks.
import {
  getTicket,
  lastHelpFeedback,
  setScenario,
  storeReplies,
  ticketMessages,
  ticketsOpened,
} from '@skipa/mocks';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { flushMutations } from '../features/outbox/mutations.ts';
import type { PaystackHandlers, PaystackStart } from '../features/pay/paystack.ts';
import {
  openScanner,
  renderAt,
  scanAndWait,
  sentEvents,
  setOnline,
  setupMockApi,
} from '../test/harness.tsx';

const paystack = vi.hoisted(() => ({
  opened: [] as { start: PaystackStart; handlers: PaystackHandlers }[],
}));
vi.mock('../features/pay/paystack.ts', () => ({
  openPaystack: (start: PaystackStart, handlers: PaystackHandlers) => {
    paystack.opened.push({ start, handlers });
    return Promise.resolve();
  },
}));

setupMockApi();

afterEach(() => {
  paystack.opened.length = 0;
  setOnline(true);
});

const help = () => screen.getByRole('dialog', { name: 'Help' });

async function openHelp() {
  const [header] = await screen.findAllByRole('button', { name: /Need help\?/ });
  if (header === undefined) throw new Error('no Need help');
  fireEvent.click(header);
  return screen.findByRole('dialog', { name: 'Help' });
}

function ask(question: string): void {
  const box = within(help()).getByLabelText('Ask a question');
  fireEvent.change(box, { target: { value: question } });
  fireEvent.click(within(help()).getByRole('button', { name: 'Send question' }));
}

/** Help → not sure → Message store support → the form. */
async function toForm() {
  ask('Can I return the torch tomorrow?');
  await within(help()).findByText(/I’m not sure about that one/);
  fireEvent.click(within(help()).getByRole('button', { name: 'Message store support' }));
  return within(help()).findByRole('heading', { name: 'Message Adunni Mart support' });
}

describe('Need help (HP-01–06)', () => {
  it('answers the store’s common questions on the scanner', async () => {
    await openScanner();
    const dialog = await openHelp();
    expect(within(dialog).getByText('Adunni Mart · on Scanner')).toBeTruthy();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'What can I scan here?' }));
    await within(dialog).findByText(/You can scan drinks, packaged food/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'That helped' }));
    await within(dialog).findByText('Glad that helped.');
    // The store's FAQ list counts it (HP-15).
    await waitFor(() => {
      expect(lastHelpFeedback()).toBe(true);
    });
    const events = await sentEvents();
    expect(events).toContainEqual(
      expect.objectContaining({ name: 'help_opened', properties: { screen: 'scan' } }),
    );
    expect(events.map((e) => e.name)).toEqual(
      expect.arrayContaining(['help_chat_question_asked', 'help_chat_resolved']),
    );
  });

  it('“I still need help” tells the store the answer didn’t help, then opens the form', async () => {
    await openScanner();
    const dialog = await openHelp();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'What can I scan here?' }));
    await within(dialog).findByText(/You can scan drinks, packaged food/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'I still need help' }));
    await within(dialog).findByRole('heading', { name: 'Message Adunni Mart support' });
    await waitFor(() => {
      expect(lastHelpFeedback()).toBe(false);
    });
  });

  it('isn’t sure → messages the store with the chat attached; guests may leave an email', async () => {
    await openScanner();
    await openHelp();
    const heading = await toForm();
    const form = heading.parentElement as HTMLElement;
    expect(within(form).getByText(/will reply here and in the Support tab/)).toBeTruthy();
    expect(within(help()).queryByText(/SMS|text you|Phone number/i)).toBeNull();
    expect(within(help()).getByLabelText(/Email for the reply/)).toBeTruthy();
    expect(within(help()).getByText(/this chat/)).toBeTruthy();
    fireEvent.click(within(help()).getByRole('button', { name: 'Send to store' }));
    await within(help()).findByText('Tell the store what happened.');
    fireEvent.change(within(help()).getByLabelText(/What’s wrong/), {
      target: { value: 'Can I return the torch?' },
    });
    fireEvent.change(within(help()).getByLabelText(/Email for the reply/), {
      target: { value: 'ada.n@mail.example' },
    });
    fireEvent.click(within(help()).getByRole('button', { name: 'Send to store' }));
    await within(help()).findByRole('heading', { name: 'Message sent' });
    const [ticket] = ticketsOpened();
    expect(ticket?.ticketNumber).toMatch(/^T-LK-\d+$/);
    expect(within(help()).getByText(`Ticket ${ticket?.ticketNumber ?? ''}`)).toBeTruthy();
    fireEvent.click(within(help()).getByRole('button', { name: 'See the conversation' }));
    await screen.findByText('Can I return the torch?');
  });

  it('on Confirming: the real payment state, and “Message store support” after 2 minutes', async () => {
    await openScanner('payment-pending-long');
    await scanAndWait('Spaghetti 500 g');
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦950' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₦950 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    paystack.opened[0]?.handlers.onSuccess('ref');
    await screen.findByRole('heading', { name: 'Confirming your payment' });
    // The in-screen "Need help?" under the status (04.3), besides the header's.
    const buttons = screen.getAllByRole('button', { name: 'Need help?' });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1] as HTMLElement);
    await screen.findByRole('dialog', { name: 'Help' });
    ask('My payment is taking long');
    await within(help()).findByText(/still being confirmed by Paystack. Please don’t pay again/);
    await within(help()).findByText(/Order SKP-LK-\d+ · Confirming/);
    fireEvent.click(within(help()).getByRole('button', { name: 'Close help' }));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 125_000);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Message store support' }, { timeout: 10_000 }),
    );
    await screen.findByRole('heading', { name: 'Message Adunni Mart support' });
    expect(within(help()).getByText(/Order SKP-LK-\d+ · Confirming · ₦950/)).toBeTruthy();
    vi.restoreAllMocks();
  }, 20_000);

  it('on Skipa home it answers Skipa questions and never offers a store', async () => {
    renderAt('/');
    await openHelp();
    expect(within(help()).getByText('Skipa · on Skipa home')).toBeTruthy();
    ask('Can I bring my dog?');
    await within(help()).findByText(/open the receipt and tap Need help/);
    expect(within(help()).queryByRole('button', { name: 'Message store support' })).toBeNull();
  });

  it('a message with no signal is kept and sent later', async () => {
    await openScanner();
    await openHelp();
    await toForm();
    fireEvent.change(within(help()).getByLabelText(/What’s wrong/), {
      target: { value: 'Torch question' },
    });
    setScenario('offline');
    fireEvent.click(within(help()).getByRole('button', { name: 'Send to store' }));
    await within(help()).findByText('Saved. We’ll send your message when you’re back online.');
    expect(ticketsOpened()).toHaveLength(0);
    setScenario('default');
    await flushMutations();
    expect(ticketsOpened().map((t) => ticketMessages(t.id)?.[0]?.body)).toEqual(['Torch question']);
  });
});

describe('support conversations (HP-11, HP-14, SH-27)', () => {
  async function newTicket() {
    await openScanner();
    await openHelp();
    await toForm();
    fireEvent.change(within(help()).getByLabelText(/What’s wrong/), {
      target: { value: 'Is the torch covered by a warranty?' },
    });
    fireEvent.click(within(help()).getByRole('button', { name: 'Send to store' }));
    await within(help()).findByRole('heading', { name: 'Message sent' });
    const [t] = ticketsOpened();
    if (t === undefined) throw new Error('no ticket');
    return t;
  }

  it('Support lists it; the thread shows the store’s reply; resolved → rate, or reply to reopen', async () => {
    const ticket = await newTicket();
    renderAt('/support');
    const link = await screen.findByRole('link', { name: new RegExp(ticket.ticketNumber) });
    expect(link.getAttribute('href')).toBe(`/support/${ticket.id}`);

    storeReplies(ticket.id, 'Yes, 6 months. Keep the receipt.', true);
    renderAt(`/support/${ticket.id}`);
    await screen.findByText('Yes, 6 months. Keep the receipt.');
    expect(screen.getByText(/Marked resolved by Bisi K. at/)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '5 of 5, Excellent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send rating' }));
    await screen.findByText('Thanks. The store sees your rating.');
    expect(getTicket(ticket.id)?.rating).toBe(5);

    fireEvent.click(screen.getByRole('button', { name: 'Still not sorted? Reply' }));
    fireEvent.change(screen.getByLabelText(/Your reply/), { target: { value: 'One more thing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => {
      expect(getTicket(ticket.id)?.status).toBe('in_progress');
    });
    expect(ticketMessages(ticket.id)?.at(-1)?.body).toBe('One more thing');
  }, 20_000);

  it('a refund’s “Message store support” opens its conversation', async () => {
    await openScanner();
    await scanAndWait('Spaghetti 500 g');
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦950' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₦950 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    paystack.opened[0]?.handlers.onSuccess('ref');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show my receipt' }, { timeout: 10_000 }),
    );
    fireEvent.click(await screen.findByRole('link', { name: 'Request a refund' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Wrong price' }));
    fireEvent.change(screen.getByLabelText(/Tell the store more/), {
      target: { value: 'Spaghetti rang up wrong' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByRole('heading', { name: 'Request sent' });
    fireEvent.click(screen.getByRole('button', { name: 'Message store support' }));
    await screen.findByText('Spaghetti rang up wrong');
  }, 20_000);
});
