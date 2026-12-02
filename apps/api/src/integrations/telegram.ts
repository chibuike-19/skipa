// Telegram alerts for the Skipa team (AD-05, AD §6.9): one bot posting to one group. The token is
// part of the URL, so it is never logged; only the outcome is.
import type { ConsoleOutbox } from './console-outbox.ts';
import { callProvider, type Fetch } from './http.ts';

export interface TelegramClient {
  readonly name: string;
  send(text: string): Promise<void>;
}

export class TelegramBot implements TelegramClient {
  readonly name = 'telegram';
  private readonly token: string;
  private readonly chatId: string;
  private readonly fetchImpl: Fetch;

  constructor(options: { token: string; chatId: string; fetch?: Fetch }) {
    this.token = options.token;
    this.chatId = options.chatId;
    this.fetchImpl = options.fetch ?? fetch;
  }

  async send(text: string): Promise<void> {
    await callProvider(
      'telegram',
      this.fetchImpl,
      `https://api.telegram.org/bot${this.token}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.chatId,
          text: text.slice(0, 4_000),
          disable_web_page_preview: true,
        }),
      },
      8_000,
    );
  }
}

/** Local and tests: messages land in the console outbox. */
export class ConsoleTelegram implements TelegramClient {
  readonly name = 'console';
  private readonly outbox: ConsoleOutbox;
  /** Tests make the next sends fail. */
  failNext = 0;

  constructor(outbox: ConsoleOutbox) {
    this.outbox = outbox;
  }

  send(text: string): Promise<void> {
    if (this.failNext > 0) {
      this.failNext -= 1;
      return Promise.reject(new Error('telegram: simulated failure'));
    }
    this.outbox.push({ channel: 'telegram', to: 'alerts', text });
    return Promise.resolve();
  }
}
