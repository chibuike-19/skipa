import type { ConsoleOutbox } from '../console-outbox.ts';
import type { SmsMessage, SmsProvider, SmsResult } from './types.ts';

export class ConsoleSms implements SmsProvider {
  readonly name = 'console';
  private readonly outbox: ConsoleOutbox;

  constructor(outbox: ConsoleOutbox) {
    this.outbox = outbox;
  }

  send(message: SmsMessage): Promise<SmsResult> {
    this.outbox.push({ channel: 'sms', to: message.to, text: message.text });
    return Promise.resolve({ provider: this.name, providerMessageId: null });
  }
}
