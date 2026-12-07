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

/**
 * The From header for a message: the design's display name and local part on the configured
 * sender's domain ("Adunni Mart via Skipa <receipts@skipa.ng>"). Resend's shared test domain only
 * sends from the exact configured address, so there only the name changes.
 */
export function fromHeader(configured: string, sender: EmailMessage['sender']): string {
  if (!sender) return configured;
  const address =
    /<([^<>@\s]+@([^<>@\s]+))>\s*$/.exec(configured) ??
    /^\s*([^<>@\s]+@([^<>@\s]+))\s*$/.exec(configured);
  if (!address?.[1] || !address[2]) return configured;
  const domain = address[2].toLowerCase();
  const local = /^[a-z0-9._-]{1,64}$/i.test(sender.local) ? sender.local : null;
  const email = domain === 'resend.dev' || local === null ? address[1] : `${local}@${domain}`;
  // A display name never carries quotes, angle brackets or line breaks into the header.
  const name = sender.name
    .replace(/["<>\\\r\n]/g, '')
    .trim()
    .slice(0, 80);
  return name === '' ? email : `"${name}" <${email}>`;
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
          from: fromHeader(this.options.from, message.sender),
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(typeof message.html === 'string' && { html: message.html }),
          ...(message.headers && { headers: message.headers }),
        }),
      },
    );
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) throw new ProviderError(this.name, 'unexpected response', true);
    return { provider: this.name, providerMessageId: parsed.data.id };
  }
}
