// Termii, the SMS failover provider (AD §6.9). Codes go on the "dnd" route so they reach numbers
// on Do-Not-Disturb, which the generic route skips.
import { z } from 'zod';

import { callProvider, ProviderError, type Fetch } from '../http.ts';
import type { SmsMessage, SmsProvider, SmsResult } from './types.ts';

const responseSchema = z.object({ message_id: z.union([z.string(), z.number()]) });

export interface TermiiOptions {
  apiKey: string;
  senderId?: string | undefined;
  baseUrl?: string;
  fetch?: Fetch;
}

export class TermiiSms implements SmsProvider {
  readonly name = 'termii';
  private readonly options: TermiiOptions;

  constructor(options: TermiiOptions) {
    this.options = options;
  }

  async send(message: SmsMessage): Promise<SmsResult> {
    const base = this.options.baseUrl ?? 'https://api.ng.termii.com';
    const body = await callProvider(
      this.name,
      this.options.fetch ?? fetch,
      `${base}/api/sms/send`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          api_key: this.options.apiKey,
          to: message.to.replace(/^\+/, ''),
          from: this.options.senderId ?? 'Skipa',
          sms: message.text,
          type: 'plain',
          channel: 'dnd',
        }),
      },
    );
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) throw new ProviderError(this.name, 'unexpected response', true);
    return { provider: this.name, providerMessageId: String(parsed.data.message_id) };
  }
}
