import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { createLogger } from '../../platform/logger.ts';
import { ProviderError } from '../http.ts';
import { PaystackHttp } from './http.ts';

const key = randomBytes(8).toString('hex');
const logs: Record<string, unknown>[] = [];
const logger = createLogger({ LOG_LEVEL: 'info', RELEASE: 'test', APP_ENV: 'test' }, 'api', {
  write(line: string) {
    logs.push(JSON.parse(line) as Record<string, unknown>);
    return true;
  },
});

function client(respond: (url: string, init: RequestInit) => Response) {
  const seen: { url: string; init: RequestInit }[] = [];
  const paystack = new PaystackHttp({
    secretKey: key,
    publicKey: 'public-for-test',
    baseUrl: 'https://paystack.test/',
    logger,
    fetch: (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      seen.push({ url, init: init ?? {} });
      return Promise.resolve(respond(url, init ?? {}));
    },
  });
  return { paystack, seen };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('PaystackHttp', () => {
  it('initialises with the subaccount split and the store bearing the fee', async () => {
    const { paystack, seen } = client(() =>
      json({
        status: true,
        data: {
          authorization_url: 'https://checkout.paystack.com/abc',
          access_code: 'abc',
          reference: 'SKP-LK-00001-A1-0A1B2C',
        },
      }),
    );
    const result = await paystack.initialize({
      email: 'o-1@pay.skipa.test',
      amountKobo: 80_000,
      reference: 'SKP-LK-00001-A1-0A1B2C',
      subaccount: 'ACCT_x',
      transactionChargeKobo: 1_600,
      channels: ['card'],
      callbackUrl: 'https://api.skipa.test/v1/payments/return',
      metadata: { order_id: 'o1' },
    });
    expect(result).toEqual({
      accessCode: 'abc',
      authorizationUrl: 'https://checkout.paystack.com/abc',
      reference: 'SKP-LK-00001-A1-0A1B2C',
    });
    expect(seen[0]?.url).toBe('https://paystack.test/transaction/initialize');
    expect(JSON.parse(seen[0]?.init.body as string)).toMatchObject({
      amount: 80_000,
      currency: 'NGN',
      subaccount: 'ACCT_x',
      transaction_charge: 1_600,
      bearer: 'subaccount',
      channels: ['card'],
    });
    expect((seen[0]?.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${key}`);
    const line = logs.find((l) => l.event === 'paystack.call');
    expect(line).toMatchObject({ method: 'POST', path: '/transaction/initialize', status: 200 });
    expect(JSON.stringify(line)).not.toContain('o-1@pay.skipa.test');
  });

  it('reads a verified transaction: amount, currency, subaccount, fees and card', async () => {
    const { paystack, seen } = client(() =>
      json({
        status: true,
        data: {
          id: 4099260516,
          status: 'success',
          reference: 'R1',
          amount: 80_000,
          currency: 'NGN',
          channel: 'card',
          fees: 1_200,
          paid_at: '2026-11-25T13:35:40.000Z',
          gateway_response: 'Approved',
          subaccount: { subaccount_code: 'ACCT_x', percentage_charge: 0 },
          authorization: { bin: '408408', last4: '4081', brand: 'visa', authorization_code: 'X' },
          customer: { email: 'o-1@pay.skipa.test' },
        },
      }),
    );
    expect(await paystack.verify('R1')).toEqual({
      id: 4099260516,
      status: 'success',
      reference: 'R1',
      amountKobo: 80_000,
      currency: 'NGN',
      channel: 'card',
      feesKobo: 1_200,
      subaccountCode: 'ACCT_x',
      paidAt: '2026-11-25T13:35:40.000Z',
      gatewayResponse: 'Approved',
      card: { bin: '408408', last4: '4081', brand: 'visa' },
    });
    expect(seen[0]?.url).toBe('https://paystack.test/transaction/verify/R1');
  });

  it('treats an unknown status as still pending and no subaccount as null', async () => {
    const { paystack } = client(() =>
      json({
        status: true,
        data: {
          id: 1,
          status: 'something_new',
          reference: 'R2',
          amount: 100,
          currency: 'NGN',
          subaccount: [],
          authorization: null,
        },
      }),
    );
    expect(await paystack.verify('R2')).toMatchObject({
      status: 'pending',
      subaccountCode: null,
      card: null,
    });
  });

  it('returns undefined for a reference Paystack does not know', async () => {
    const { paystack } = client(() =>
      json({ status: false, message: 'Transaction reference not found' }, 400),
    );
    expect(await paystack.verify('nope')).toBeUndefined();
  });

  it('says a 5xx can be retried and a malformed initialise cannot', async () => {
    const down = client(() => json({}, 503)).paystack;
    await expect(down.verify('R3')).rejects.toMatchObject({ retryable: true, status: 503 });
    const odd = client(() => json({ status: true, data: {} })).paystack;
    const error = await odd
      .initialize({
        email: 'o@x.test',
        amountKobo: 1,
        reference: 'R4',
        subaccount: 'A',
        transactionChargeKobo: 0,
        channels: ['card'],
        callbackUrl: 'https://x.test',
        metadata: {},
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).retryable).toBe(false);
  });

  it("lists a subaccount's settlements and their transactions with the fee split", async () => {
    const { paystack, seen } = client((url) =>
      url.includes('/transactions')
        ? json({
            status: true,
            data: [
              {
                reference: 'SKP-LK-00001-A1',
                amount: 500_000,
                fees: 8_500,
                fees_split: { paystack: 8_500, integration: 10_000, subaccount: 481_500 },
              },
              { reference: 'other', amount: 10_000, fees: 390, fees_split: null },
            ],
            meta: { pageCount: 1 },
          })
        : json({
            status: true,
            data: [
              {
                id: 3090024,
                status: 'success',
                total_amount: 995,
                total_fees: 5,
                total_processed: 1000,
                settlement_date: '2026-12-02T00:00:00.000Z',
              },
            ],
            meta: { total: 1, pageCount: 2 },
          }),
    );
    const list = await paystack.listSettlements({
      subaccountCode: 'ACCT_x',
      from: new Date('2026-11-25T00:00:00Z'),
      to: new Date('2026-12-02T00:00:00Z'),
      page: 1,
    });
    expect(list).toMatchObject({
      pageCount: 2,
      settlements: [
        {
          id: 3090024,
          status: 'success',
          settlementDate: '2026-12-02',
          totalAmountKobo: 995,
          totalFeesKobo: 5,
          totalProcessedKobo: 1000,
        },
      ],
    });
    expect(seen[0]?.url).toContain('/settlement?subaccount=ACCT_x&from=2026-11-25T00');
    const lines = await paystack.settlementTransactions(3090024, 1);
    expect(lines.lines).toEqual([
      {
        reference: 'SKP-LK-00001-A1',
        amountKobo: 500_000,
        feesKobo: 8_500,
        split: { skipaShareKobo: 10_000, subaccountShareKobo: 481_500 },
      },
      { reference: 'other', amountKobo: 10_000, feesKobo: 390, split: null },
    ]);
  });

  it('reads amounts Paystack sends as strings (sandbox P14: fees_split.integration "10000")', async () => {
    const { paystack } = client(() =>
      json({
        status: true,
        data: [
          {
            reference: 'SKP-VI-00001-A1',
            amount: 500_000,
            fees: 17_500,
            fees_split: { paystack: 17_500, integration: '10000', subaccount: 472_500 },
          },
        ],
        meta: { pageCount: 1 },
      }),
    );
    const lines = await paystack.settlementTransactions(1, 1);
    expect(lines.lines).toEqual([
      {
        reference: 'SKP-VI-00001-A1',
        amountKobo: 500_000,
        feesKobo: 17_500,
        split: { skipaShareKobo: 10_000, subaccountShareKobo: 472_500 },
      },
    ]);
  });
});
