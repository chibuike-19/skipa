// Resend (Free plan; the daily budget guard lives in modules/notifications) — AD-14, AD §6.9.
import { z } from 'zod';

import { callProvider, ProviderError, type Fetch } from '../http.ts';
import type { EmailMessage, EmailProvider, EmailResult } from './types.ts';

const responseSchema = z.object({ id: z.string() });

export interface ResendOptions {
  apiKey: string;
  from: string;
  fetch?: Fetch;
}

export class ResendEmail implements EmailProvider {
  readonly name = 'resend';
  private readonly options: ResendOptions;

  constructor(options: ResendOptions) {
    this.options = options;
  }

  async send(message: EmailMessage): Promise<EmailResult> {
    const body = await callProvider(
      this.name,
      this.options.fetch ?? fetch,
      'https://api.resend.com/emails',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': message.idempotencyKey,
        },
        body: JSON.stringify({
          from: this.options.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
        }),
      },
    );
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) throw new ProviderError(this.name, 'unexpected response', true);
    return { provider: this.name, providerMessageId: parsed.data.id };
  }
}
