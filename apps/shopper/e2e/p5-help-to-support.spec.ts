// Journey P5: help chat to store support (canvas Proto-P5, brief §6.1 overlay and §7 F3, HP-01–09,
// HP-11, HP-14, AD-03, AD-10). A guest on the scanner opens Need help: a suggested question is
// answered from the store's FAQs; a question the bot can't answer goes to the store's team, with
// an optional email (never a phone number). A manager replies (the mocks' dev hook stands in for
// the dashboard; P7 drives that side), the reply shows in the conversation (no SMS: AD-03), the
// store marks it resolved and the shopper rates the support. axe runs on every screen.
import { expect, test, type Page } from '@playwright/test';

import { fakeCamera } from './fake-camera.ts';
import { checkA11y, expectEvents, recordEvents, startAsGuest } from './journey.ts';

/** A manager's answer at the store dashboard, optionally marking the conversation resolved. */
async function storeReplies(page: Page, ticketId: string, body: string, resolve = false) {
  await page.evaluate(
    ([id, text, done]) => {
      (
        window as Window & {
          __skipaMocks?: { storeReplies: (t: string, b: string, r: boolean) => void };
        }
      ).__skipaMocks?.storeReplies(id, text, done);
    },
    [ticketId, body, resolve] as const,
  );
}

test('P5: help chat answers, then the store’s team replies and resolves', async ({ page }) => {
  test.setTimeout(90_000);
  const events = recordEvents(page);
  await page.addInitScript(fakeCamera);
  await startAsGuest(page);

  // 1. Need help, from the scanner: suggested questions for this store.
  await page
    .getByRole('button', { name: /Need help\?/ })
    .first()
    .click();
  const help = page.getByRole('dialog', { name: 'Help' });
  await expect(help.getByText('Adunni Mart · on Scanner')).toBeVisible();
  const suggested = help.getByRole('button', { name: 'What can I scan here?' });
  await suggested.waitFor();
  await checkA11y(page, '08.1 need help');

  // 2. The bot answers from the store's FAQs.
  await suggested.click();
  await help.getByText(/You can scan drinks, packaged food/).waitFor();
  await checkA11y(page, '08.2 answer');
  await help.getByRole('button', { name: 'That helped' }).click();
  await help.getByText('Glad that helped.').waitFor();

  // 3. A question it can't answer: it says so rather than guess.
  await help.getByLabel('Ask a question').fill('Can I return the torch tomorrow?');
  await help.getByRole('button', { name: 'Send question' }).click();
  await help.getByText(/I’m not sure about that one/).waitFor();
  await checkA11y(page, '08.3 not sure');
  await help.getByRole('button', { name: 'Message store support' }).click();

  // 4. Message the store: a guest may leave an email (AD-10), never a phone; the chat is attached.
  await help.getByRole('heading', { name: 'Message Adunni Mart support' }).waitFor();
  await expect(help.getByLabel(/Email for the reply/)).toBeVisible();
  await expect(help.getByText(/SMS|text you|Phone number/i)).toHaveCount(0);
  await expect(help.getByText(/this chat/)).toBeVisible();
  await help.getByLabel(/What’s wrong/).fill('Can I return the torch tomorrow if it doesn’t work?');
  await checkA11y(page, '08.4 message the store');
  await help.getByRole('button', { name: 'Send to store' }).click();

  // 5. Sent: a ticket for the store's inbox.
  await help.getByRole('heading', { name: 'Message sent' }).waitFor();
  await expect(help.getByText(/^Ticket T-LK-\d+$/)).toBeVisible();
  await checkA11y(page, '08.5 sent');
  // A guest's stream needs a ticket: the conversation asks for one before it listens.
  const ticketed = page.waitForResponse((r) => r.url().endsWith('/v1/stream/tickets') && r.ok());
  await help.getByRole('button', { name: 'See the conversation' }).click();
  await page.waitForURL(/\/support\/[^/]+$/);
  const ticketId = new URL(page.url()).pathname.split('/').pop() ?? '';
  await page.getByText('Can I return the torch tomorrow if it doesn’t work?').waitFor();

  await ticketed;

  // 6. The store replies; it appears in the conversation, never by SMS (AD-03). Live: well before
  // the conversation's own 15 s refresh.
  await storeReplies(page, ticketId, 'Yes, within 7 days with the receipt. Bring it to the desk.');
  await page
    .getByText('Yes, within 7 days with the receipt. Bring it to the desk.')
    .waitFor({ timeout: 8_000 });
  await checkA11y(page, '08.6 store replied');

  // 7. Resolved, and the shopper rates the support.
  await storeReplies(page, ticketId, 'Marking this as sorted. Thanks!', true);
  await page.getByText(/Marked resolved by Bisi K\. at/).waitFor({ timeout: 20_000 });
  await checkA11y(page, '08.7 resolved');
  await page.getByRole('radio', { name: '5 of 5, Excellent' }).check();
  await page.getByRole('button', { name: 'Send rating' }).click();
  await page.getByText('Thanks. The store sees your rating.').waitFor();
  await checkA11y(page, '08.8 rated');

  // Help events on the client (support_ticket_* are the server's), with nothing personal.
  await expectEvents(events, ['help_opened', 'help_chat_question_asked', 'help_chat_resolved']);
});
