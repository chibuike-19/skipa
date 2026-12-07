import type { ConsoleOutbox } from '../console-outbox.ts';
import type { EmailMessage, EmailProvider, EmailResult } from './types.ts';

export class ConsoleEmail implements EmailProvider {
  readonly name = 'console';
  private readonly outbox: ConsoleOutbox;

  constructor(outbox: ConsoleOutbox) {
    this.outbox = outbox;
  }

  send(message: EmailMessage): Promise<EmailResult> {
    this.outbox.push({
      channel: 'email',
      to: message.to,
      subject: message.subject,
      text: message.text,
      ...(typeof message.html === 'string' && { html: message.html }),
      ...(message.sender && { from: `${message.sender.name} <${message.sender.local}@…>` }),
      ...(message.headers && { headers: message.headers }),
    });
    return Promise.resolve({ provider: this.name, providerMessageId: null });
  }
}
