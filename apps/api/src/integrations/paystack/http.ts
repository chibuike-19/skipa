// Paystack over HTTPS (AD §6.6). Timeouts: initialise 8 s, verify 5 s. Every call is logged with
// method, path, status, duration and reference (ER-05); bodies never are, because they carry the
// customer email and authorisation codes.
import { z } from 'zod';

import type { Logger } from '../../platform/logger.ts';
import { callProvider, ProviderError, type Fetch } from '../http.ts';
import type {
  InitializeRequest,
  InitializeResult,
  PaystackApi,
  TransactionStatus,
  VerifiedTransaction,
} from './types.ts';

const initializeSchema = z.object({
  status: z.literal(true),
  data: z.object({
    authorization_url: z.string(),
    access_code: z.string(),
    reference: z.string(),
  }),
});

const STATUSES = [
  'success',
  'failed',
  'abandoned',
  'reversed',
  'ongoing',
  'pending',
  'processing',
  'queued',
] as const satisfies readonly TransactionStatus[];

const verifySchema = z.object({
  status: z.literal(true),
  data: z.object({
    id: z.number().int(),
    status: z.string(),
    reference: z.string(),
    amount: z.number().int(),
    currency: z.string(),
    channel: z.string().nullish(),
    fees: z.number().int().nullish(),
    paid_at: z.string().nullish(),
    gateway_response: z.string().nullish(),
    subaccount: z
      .union([z.object({ subaccount_code: z.string().nullish() }).loose(), z.array(z.unknown())])
      .nullish(),
    authorization: z
      .object({
        bin: z.string().nullish(),
        last4: z.string().nullish(),
        brand: z.string().nullish(),
      })
      .loose()
      .nullish(),
  }),
});

export interface PaystackHttpOptions {
  secretKey: string;
  publicKey: string;
  baseUrl: string;
  logger: Logger;
  fetch?: Fetch;
}

export class PaystackHttp implements PaystackApi {
  readonly publicKey: string;
  readonly webhookSecret: string;
  private readonly options: PaystackHttpOptions;

  constructor(options: PaystackHttpOptions) {
    this.options = options;
    this.publicKey = options.publicKey;
    this.webhookSecret = options.secretKey;
  }

  private async call(
    method: 'GET' | 'POST',
    path: string,
    reference: string,
    timeoutMs: number,
    body?: unknown,
  ): Promise<unknown> {
    const started = performance.now();
    let status: number | 'error' = 200;
    try {
      return await callProvider(
        'paystack',
        this.options.fetch ?? fetch,
        `${this.options.baseUrl.replace(/\/$/, '')}${path}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${this.options.secretKey}`,
            Accept: 'application/json',
            ...(body !== undefined && { 'Content-Type': 'application/json' }),
          },
          ...(body !== undefined && { body: JSON.stringify(body) }),
        },
        timeoutMs,
      );
    } catch (error) {
      status = error instanceof ProviderError ? (error.status ?? 'error') : 'error';
      throw error;
    } finally {
      this.options.logger.info(
        {
          event: 'paystack.call',
          method,
          path: path.replace(reference, ':reference'),
          status,
          durationMs: Math.round(performance.now() - started),
          reference,
        },
        'paystack call',
      );
    }
  }

  async initialize(request: InitializeRequest): Promise<InitializeResult> {
    const raw = await this.call('POST', '/transaction/initialize', request.reference, 8_000, {
      email: request.email,
      amount: request.amountKobo,
      currency: 'NGN',
      reference: request.reference,
      subaccount: request.subaccount,
      transaction_charge: request.transactionChargeKobo,
      bearer: 'subaccount',
      channels: request.channels,
      callback_url: request.callbackUrl,
      metadata: request.metadata,
    });
    const parsed = initializeSchema.safeParse(raw);
    if (!parsed.success)
      throw new ProviderError('paystack', 'unexpected initialise response', false);
    return {
      accessCode: parsed.data.data.access_code,
      authorizationUrl: parsed.data.data.authorization_url,
      reference: parsed.data.data.reference,
    };
  }

  async verify(reference: string): Promise<VerifiedTransaction | undefined> {
    let raw: unknown;
    try {
      raw = await this.call(
        'GET',
        `/transaction/verify/${encodeURIComponent(reference)}`,
        encodeURIComponent(reference),
        5_000,
      );
    } catch (error) {
      // "Transaction reference not found": the shopper never reached the payment page.
      if (error instanceof ProviderError && (error.status === 400 || error.status === 404))
        return undefined;
      throw error;
    }
    const parsed = verifySchema.safeParse(raw);
    if (!parsed.success) throw new ProviderError('paystack', 'unexpected verify response', true);
    const d = parsed.data.data;
    const status = (STATUSES as readonly string[]).includes(d.status)
      ? (d.status as TransactionStatus)
      : 'pending';
    const subaccount = Array.isArray(d.subaccount) ? null : (d.subaccount?.subaccount_code ?? null);
    return {
      id: d.id,
      status,
      reference: d.reference,
      amountKobo: d.amount,
      currency: d.currency,
      channel: d.channel ?? null,
      feesKobo: d.fees ?? null,
      subaccountCode: subaccount,
      paidAt: d.paid_at ?? null,
      gatewayResponse: d.gateway_response ?? null,
      card: d.authorization
        ? {
            bin: d.authorization.bin ?? null,
            last4: d.authorization.last4 ?? null,
            brand: d.authorization.brand ?? null,
          }
        : null,
    };
  }
}
