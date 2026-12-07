// Console transports for local development and tests (refused when deployed: platform/config.ts).
// Messages are kept in memory for tests; locally they are also printed to stderr so a developer
// can read the code or invite link. They never go through the logger, which would redact them.
export interface ConsoleMessage {
  channel: 'sms' | 'email' | 'telegram';
  to: string;
  subject?: string;
  text: string;
  html?: string;
  from?: string;
  headers?: Record<string, string>;
  at: Date;
}

export class ConsoleOutbox {
  readonly messages: ConsoleMessage[] = [];
  private readonly print: boolean;

  constructor(print: boolean) {
    this.print = print;
  }

  push(message: Omit<ConsoleMessage, 'at'>) {
    this.messages.push({ ...message, at: new Date() });
    if (this.messages.length > 200) this.messages.shift();
    if (this.print) {
      const subject = message.subject === undefined ? '' : ` · ${message.subject}`;
      process.stderr.write(
        `\n[console ${message.channel}] to ${message.to}${subject}\n${message.text}\n\n`,
      );
    }
  }

  last(to?: string): ConsoleMessage | undefined {
    return this.messages.findLast((m) => to === undefined || m.to === to);
  }
}
