// Paystack over HTTPS (AD §6.6). Timeouts: initialise 8 s, verify 5 s. Every call is logged with
// method, path, status, duration and reference (ER-05); bodies never are, because they carry the
// customer email and authorisation codes.
import { z } from 'zod';

import type { Logger } from '../../platform/logger.ts';
import { callProvider, ProviderError, type Fetch } from '../http.ts';
import type {
  DisputeEvidence,
  InitializeRequest,
  InitializeResult,
  PaystackApi,
  PaystackDispute,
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

const disputeSchema = z.object({
  status: z.literal(true),
  data: z
    .object({
      id: z.number().int(),
      status: z.string(),
      resolution: z.string().nullish(),
      category: z.string().nullish(),
      refund_amount: z.number().int().nullish(),
      currency: z.string().nullish(),
      transaction_reference: z.string().nullish(),
      dueAt: z.string().nullish(),
      due_at: z.string().nullish(),
      transaction: z
        .object({ reference: z.string().nullish(), amount: z.number().int().nullish() })
        .loose()
        .nullish(),
    })
    .loose(),
});

const uploadUrlSchema = z.object({
  status: z.literal(true),
  data: z.object({ signedUrl: z.string(), fileName: z.string() }).loose(),
});

const evidenceSchema = z.object({
  status: z.literal(true),
  data: z.object({ id: z.number().int() }).loose(),
});

const okSchema = z.object({ status: z.literal(true) });

const subaccountSchema = z.object({
  status: z.literal(true),
  data: z.object({ subaccount_code: z.string(), settlement_bank: z.string().nullish() }).loose(),
});

const banksSchema = z.object({
  status: z.literal(true),
  data: z.array(
    z.object({ code: z.string(), name: z.string(), active: z.boolean().nullish() }).loose(),
  ),
});

/**
 * An amount in kobo. Paystack sends some as strings: in the sandbox (10 Dec 2026)
 * `fees_split.integration` was the number 0 with no Skipa fee but the string "10000" with a
 * ₦100 `transaction_charge`. Numeric strings are read as numbers.
 */
const kobo = z.union([
  z.number().int(),
  z
    .string()
    .regex(/^-?\d+$/)
    .transform(Number),
]);

const pageMeta = z.object({ pageCount: z.number().int().nullish() }).loose().nullish();

const settlementsSchema = z.object({
  status: z.literal(true),
  data: z.array(
    z
      .object({
        id: z.number().int(),
        status: z.string(),
        settlement_date: z.string(),
        total_amount: kobo.nullish(),
        total_fees: kobo.nullish(),
        total_processed: kobo.nullish(),
      })
      .loose(),
  ),
  meta: pageMeta,
});

const settlementLinesSchema = z.object({
  status: z.literal(true),
  data: z.array(
    z
      .object({
        reference: z.string(),
        amount: kobo,
        fees: kobo.nullish(),
        fees_split: z
          .object({
            integration: kobo.nullish(),
            subaccount: kobo.nullish(),
          })
          .loose()
          .nullish(),
      })
      .loose(),
  ),
  meta: pageMeta,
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
    method: 'GET' | 'POST' | 'PUT',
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

  // ---- subaccounts (PY-12) ------------------------------------------------------------------------

  async createSubaccount(request: {
    businessName: string;
    bankCode: string;
    accountNumber: string;
    percentageCharge: number;
  }) {
    const raw = await this.call('POST', '/subaccount', request.bankCode, 15_000, {
      business_name: request.businessName,
      settlement_bank: request.bankCode,
      account_number: request.accountNumber,
      percentage_charge: request.percentageCharge,
    });
    const parsed = subaccountSchema.safeParse(raw);
    if (!parsed.success)
      throw new ProviderError('paystack', 'unexpected subaccount response', false);
    return {
      subaccountCode: parsed.data.data.subaccount_code,
      bankName: parsed.data.data.settlement_bank ?? null,
    };
  }

  async listBanks() {
    const raw = await this.call(
      'GET',
      '/bank?country=nigeria&currency=NGN&perPage=100',
      'banks',
      10_000,
    );
    const parsed = banksSchema.safeParse(raw);
    if (!parsed.success) throw new ProviderError('paystack', 'unexpected bank list', false);
    return parsed.data.data
      .filter((b) => b.active !== false)
      .map((b) => ({ code: b.code, name: b.name }));
  }

  // ---- settlements (AD §6.6, §6.8): payouts to the store's subaccount --------------------------

  async listSettlements(request: { subaccountCode: string; from: Date; to: Date; page: number }) {
    const query = new URLSearchParams({
      subaccount: request.subaccountCode,
      from: request.from.toISOString(),
      to: request.to.toISOString(),
      perPage: '50',
      page: String(request.page),
    });
    const raw = await this.call(
      'GET',
      `/settlement?${query.toString()}`,
      request.subaccountCode,
      15_000,
    );
    const parsed = settlementsSchema.safeParse(raw);
    if (!parsed.success)
      throw new ProviderError('paystack', 'unexpected settlements response', true);
    return {
      settlements: parsed.data.data.map((s) => ({
        id: s.id,
        status: s.status,
        settlementDate: s.settlement_date.slice(0, 10),
        totalAmountKobo: s.total_amount ?? 0,
        totalFeesKobo: s.total_fees ?? 0,
        totalProcessedKobo: s.total_processed ?? 0,
        raw: s,
      })),
      pageCount: parsed.data.meta?.pageCount ?? 1,
    };
  }

  async settlementTransactions(settlementId: number, page: number) {
    const raw = await this.call(
      'GET',
      `/settlement/${String(settlementId)}/transactions?perPage=50&page=${String(page)}`,
      String(settlementId),
      15_000,
    );
    const parsed = settlementLinesSchema.safeParse(raw);
    if (!parsed.success)
      throw new ProviderError('paystack', 'unexpected settlement transactions response', true);
    return {
      lines: parsed.data.data.map((t) => {
        const split = t.fees_split;
        return {
          reference: t.reference,
          amountKobo: t.amount,
          feesKobo: t.fees ?? 0,
          split:
            split && typeof split.integration === 'number' && typeof split.subaccount === 'number'
              ? { skipaShareKobo: split.integration, subaccountShareKobo: split.subaccount }
              : null,
        };
      }),
      pageCount: parsed.data.meta?.pageCount ?? 1,
    };
  }

  // ---- disputes (PY-09): evidence within Paystack's 16-hour window -----------------------------

  async fetchDispute(id: number): Promise<PaystackDispute | undefined> {
    let raw: unknown;
    try {
      raw = await this.call('GET', `/dispute/${id}`, String(id), 8_000);
    } catch (error) {
      if (error instanceof ProviderError && error.status === 404) return undefined;
      throw error;
    }
    const parsed = disputeSchema.safeParse(raw);
    if (!parsed.success) throw new ProviderError('paystack', 'unexpected dispute response', true);
    const d = parsed.data.data;
    return {
      id: d.id,
      status: d.status,
      resolution: d.resolution ?? null,
      category: d.category ?? null,
      amountKobo: d.refund_amount ?? d.transaction?.amount ?? 0,
      currency: d.currency ?? 'NGN',
      transactionReference: d.transaction_reference ?? d.transaction?.reference ?? null,
      dueAt: d.dueAt ?? d.due_at ?? null,
    };
  }

  async disputeUploadUrl(id: number, filename: string) {
    const raw = await this.call(
      'GET',
      `/dispute/${id}/upload_url?upload_filename=${encodeURIComponent(filename)}`,
      String(id),
      8_000,
    );
    const parsed = uploadUrlSchema.safeParse(raw);
    if (!parsed.success)
      throw new ProviderError('paystack', 'unexpected upload_url response', true);
    return { signedUrl: parsed.data.data.signedUrl, fileName: parsed.data.data.fileName };
  }

  async uploadDisputeFile(signedUrl: string, body: Buffer, contentType: string): Promise<void> {
    const started = performance.now();
    let status: number | 'error' = 'error';
    try {
      const response = await (this.options.fetch ?? fetch)(signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: new Uint8Array(body),
        signal: AbortSignal.timeout(20_000),
      });
      status = response.status;
      await response.body?.cancel();
      if (!response.ok)
        throw new ProviderError(
          'paystack',
          `evidence upload HTTP ${response.status}`,
          response.status === 429 || response.status >= 500,
          response.status,
        );
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError('paystack', 'evidence upload failed', true);
    } finally {
      // The signed URL carries a token: log only that an upload happened.
      this.options.logger.info(
        {
          event: 'paystack.call',
          method: 'PUT',
          path: 'dispute evidence upload',
          status,
          durationMs: Math.round(performance.now() - started),
        },
        'paystack call',
      );
    }
  }

  async addDisputeEvidence(id: number, evidence: DisputeEvidence) {
    const raw = await this.call('POST', `/dispute/${id}/evidence`, String(id), 8_000, {
      customer_email: evidence.customerEmail,
      customer_name: evidence.customerName,
      customer_phone: evidence.customerPhone,
      service_details: evidence.serviceDetails,
      ...(evidence.deliveryAddress !== undefined && { delivery_address: evidence.deliveryAddress }),
      ...(evidence.deliveryDate !== undefined && { delivery_date: evidence.deliveryDate }),
    });
    const parsed = evidenceSchema.safeParse(raw);
    if (!parsed.success) throw new ProviderError('paystack', 'unexpected evidence response', true);
    return { evidenceId: parsed.data.data.id };
  }

  async resolveDispute(
    id: number,
    request: {
      resolution: 'declined';
      message: string;
      refundAmountKobo: number;
      uploadedFilename: string;
      evidenceId: number;
    },
  ): Promise<void> {
    const raw = await this.call('PUT', `/dispute/${id}/resolve`, String(id), 8_000, {
      resolution: request.resolution,
      message: request.message,
      refund_amount: request.refundAmountKobo,
      uploaded_filename: request.uploadedFilename,
      evidence: request.evidenceId,
    });
    if (!okSchema.safeParse(raw).success)
      throw new ProviderError('paystack', 'unexpected resolve response', true);
  }
}
