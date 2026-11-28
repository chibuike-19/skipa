import { describe, expect, it, vi } from 'vitest';

import { ResendEmail } from './email/resend.ts';
import { ProviderError, type Fetch } from './http.ts';
import { AfricasTalkingSms } from './sms/africastalking.ts';
import { TermiiSms } from './sms/termii.ts';

function fakeFetch(status: number, body: unknown) {
  return vi.fn<Fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

const sms = { to: '+2348031234567', text: 'Your Skipa code is 123456.' };

describe("Africa's Talking", () => {
  it('posts a form with the API key header and returns the message id', async () => {
    const fetch = fakeFetch(201, {
      SMSMessageData: { Recipients: [{ statusCode: 101, messageId: 'ATXid_1' }] },
    });
    const provider = new AfricasTalkingSms({
      username: 'skipa',
      apiKey: 'k',
      senderId: 'Skipa',
      fetch,
    });
    await expect(provider.send(sms)).resolves.toEqual({
      provider: 'africastalking',
      providerMessageId: 'ATXid_1',
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://api.africastalking.com/version1/messaging');
    expect(new Headers(init?.headers).get('apiKey')).toBe('k');
    const form = new URLSearchParams(init?.body as string);
    expect(Object.fromEntries(form)).toEqual({
      username: 'skipa',
      to: '+2348031234567',
      message: sms.text,
      from: 'Skipa',
    });
  });

  it('uses the sandbox host for the sandbox user', async () => {
    const fetch = fakeFetch(201, { SMSMessageData: { Recipients: [{ statusCode: 100 }] } });
    await new AfricasTalkingSms({ username: 'sandbox', apiKey: 'k', fetch }).send(sms);
    expect(fetch.mock.calls[0]?.[0]).toBe(
      'https://api.sandbox.africastalking.com/version1/messaging',
    );
  });

  it('treats an invalid number as permanent and a provider fault as retryable', async () => {
    const invalid = new AfricasTalkingSms({
      username: 'skipa',
      apiKey: 'k',
      fetch: fakeFetch(201, { SMSMessageData: { Recipients: [{ statusCode: 403 }] } }),
    });
    await expect(invalid.send(sms)).rejects.toMatchObject({ retryable: false });
    const down = new AfricasTalkingSms({
      username: 'skipa',
      apiKey: 'k',
      fetch: fakeFetch(503, {}),
    });
    await expect(down.send(sms)).rejects.toMatchObject({ retryable: true, status: 503 });
  });

  it('reports a network failure as retryable', async () => {
    const provider = new AfricasTalkingSms({
      username: 'skipa',
      apiKey: 'k',
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    const error = await provider.send(sms).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ retryable: true, message: 'africastalking: network' });
  });
});

describe('Termii', () => {
  it('sends on the dnd route without the plus sign', async () => {
    const fetch = fakeFetch(200, { message_id: 9001, message: 'Successfully Sent' });
    const provider = new TermiiSms({ apiKey: 'tk', fetch });
    await expect(provider.send(sms)).resolves.toEqual({
      provider: 'termii',
      providerMessageId: '9001',
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://api.ng.termii.com/api/sms/send');
    expect(JSON.parse(init?.body as string)).toMatchObject({
      api_key: 'tk',
      to: '2348031234567',
      channel: 'dnd',
      type: 'plain',
    });
  });

  it('rejects a 400 as permanent', async () => {
    const provider = new TermiiSms({ apiKey: 'tk', fetch: fakeFetch(400, {}) });
    await expect(provider.send(sms)).rejects.toMatchObject({ retryable: false, status: 400 });
  });
});

describe('Resend', () => {
  it('sends with bearer auth and the notification id as idempotency key', async () => {
    const fetch = fakeFetch(200, { id: 'em_1' });
    const provider = new ResendEmail({ apiKey: 're_x', from: 'Skipa <no-reply@skipa.ng>', fetch });
    await expect(
      provider.send({ to: 'a@b.ng', subject: 'Hi', text: 'Body', idempotencyKey: 'n-1' }),
    ).resolves.toEqual({ provider: 'resend', providerMessageId: 'em_1' });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://api.resend.com/emails');
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe('Bearer re_x');
    expect(headers.get('idempotency-key')).toBe('n-1');
    expect(JSON.parse(init?.body as string)).toEqual({
      from: 'Skipa <no-reply@skipa.ng>',
      to: ['a@b.ng'],
      subject: 'Hi',
      text: 'Body',
    });
  });

  it('retries on 429 but not on 422', async () => {
    const message = { to: 'a@b.ng', subject: 'Hi', text: 'Body', idempotencyKey: 'n-1' };
    await expect(
      new ResendEmail({ apiKey: 'k', from: 'x', fetch: fakeFetch(429, {}) }).send(message),
    ).rejects.toMatchObject({ retryable: true });
    await expect(
      new ResendEmail({ apiKey: 'k', from: 'x', fetch: fakeFetch(422, {}) }).send(message),
    ).rejects.toMatchObject({ retryable: false });
  });
});
