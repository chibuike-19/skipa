// Africa's Talking bulk SMS API, the primary SMS provider (AD §6.9).
import { z } from 'zod';

import { callProvider, ProviderError, type Fetch } from '../http.ts';
import type { SmsMessage, SmsProvider, SmsResult } from './types.ts';

const responseSchema = z.object({
  SMSMessageData: z.object({
    Recipients: z.array(
      z.object({
        statusCode: z.number(),
        messageId: z.string().optional(),
      }),
    ),
  }),
});

// 100 Processed, 101 Sent, 102 Queued. 401–409 are permanent (risk hold, invalid number, …);
// 500 and up are provider faults.
const ACCEPTED = new Set([100, 101, 102]);

export interface AfricasTalkingOptions {
  username: string;
  apiKey: string;
  senderId?: string | undefined;
  fetch?: Fetch;
}

export class AfricasTalkingSms implements SmsProvider {
  readonly name = 'africastalking';
  private readonly options: AfricasTalkingOptions;

  constructor(options: AfricasTalkingOptions) {
    this.options = options;
  }

  private get url() {
    const host =
      this.options.username === 'sandbox'
        ? 'https://api.sandbox.africastalking.com'
        : 'https://api.africastalking.com';
    return `${host}/version1/messaging`;
  }

  async send(message: SmsMessage): Promise<SmsResult> {
    const form = new URLSearchParams({
      username: this.options.username,
      to: message.to,
      message: message.text,
    });
    if (this.options.senderId !== undefined) form.set('from', this.options.senderId);
    const body = await callProvider(this.name, this.options.fetch ?? fetch, this.url, {
      method: 'POST',
      headers: {
        apiKey: this.options.apiKey,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    const parsed = responseSchema.safeParse(body);
    const recipient = parsed.success ? parsed.data.SMSMessageData.Recipients[0] : undefined;
    if (!recipient) throw new ProviderError(this.name, 'unexpected response', true);
    if (!ACCEPTED.has(recipient.statusCode)) {
      throw new ProviderError(
        this.name,
        `recipient status ${recipient.statusCode}`,
        recipient.statusCode >= 500,
      );
    }
    return { provider: this.name, providerMessageId: recipient.messageId ?? null };
  }
}
