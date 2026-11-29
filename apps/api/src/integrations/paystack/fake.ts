// An in-memory Paystack for local development and tests (no keys there). Transactions stay
// `ongoing` until a test settles them; tests can also make initialise or verify fail.
import { randomBytes, randomInt } from 'node:crypto';

import { ProviderError } from '../http.ts';
import type {
  InitializeRequest,
  InitializeResult,
  PaystackApi,
  TransactionStatus,
  VerifiedTransaction,
} from './types.ts';

export interface FakeTransaction {
  id: number;
  request: InitializeRequest;
  accessCode: string;
  status: TransactionStatus;
  /** What verify reports; tests change these to simulate mismatches. */
  amountKobo: number;
  currency: string;
  subaccountCode: string;
  channel: string | null;
  paidAt: string | null;
}

export class FakePaystack implements PaystackApi {
  readonly publicKey = 'pk_fake_local';
  /** Tests sign webhooks with this (a fresh value per instance). */
  readonly webhookSecret = randomBytes(24).toString('hex');
  readonly transactions = new Map<string, FakeTransaction>();
  /** Every initialise request in order, including the ones that failed. */
  readonly initializeCalls: InitializeRequest[] = [];
  // Random start: test files share one database, and transaction ids are unique there.
  private nextId = 4_000_000_000 + randomInt(0, 1_000_000) * 1_000;
  private failInitialize: ProviderError | undefined;
  private failVerify: ProviderError | undefined;

  async initialize(request: InitializeRequest): Promise<InitializeResult> {
    this.initializeCalls.push(request);
    const fail = this.failInitialize;
    this.failInitialize = undefined;
    if (fail) throw fail;
    if (this.transactions.has(request.reference))
      throw new ProviderError('paystack', 'HTTP 400', false, 400); // Duplicate Transaction Reference
    const accessCode = randomBytes(8).toString('hex');
    this.transactions.set(request.reference, {
      id: this.nextId++,
      request,
      accessCode,
      status: 'ongoing',
      amountKobo: request.amountKobo,
      currency: 'NGN',
      subaccountCode: request.subaccount,
      channel: null,
      paidAt: null,
    });
    return Promise.resolve({
      accessCode,
      authorizationUrl: `https://checkout.paystack.com/${accessCode}`,
      reference: request.reference,
    });
  }

  async verify(reference: string): Promise<VerifiedTransaction | undefined> {
    if (this.failVerify) throw this.failVerify;
    const t = this.transactions.get(reference);
    if (!t) return Promise.resolve(undefined);
    return Promise.resolve({
      id: t.id,
      status: t.status,
      reference,
      amountKobo: t.amountKobo,
      currency: t.currency,
      channel: t.channel,
      feesKobo: t.status === 'success' ? Math.min(200_000, Math.round(t.amountKobo * 0.015)) : null,
      subaccountCode: t.subaccountCode,
      paidAt: t.paidAt,
      gatewayResponse: t.status === 'success' ? 'Approved' : null,
      card: t.channel === 'card' ? { bin: '408408', last4: '4081', brand: 'visa' } : null,
    });
  }

  /** The shopper finished (or gave up on) the Paystack page. */
  settle(
    reference: string,
    status: TransactionStatus,
    overrides: Partial<Pick<FakeTransaction, 'amountKobo' | 'currency' | 'subaccountCode'>> = {},
  ) {
    const t = this.transactions.get(reference);
    if (!t) throw new Error(`no fake transaction ${reference}`);
    Object.assign(t, overrides, {
      status,
      channel: t.request.channels[0] ?? 'card',
      paidAt: status === 'success' ? new Date().toISOString() : null,
    });
  }

  failNextInitialize(error = new ProviderError('paystack', 'timeout', true)) {
    this.failInitialize = error;
  }

  failVerifyWith(error: ProviderError | undefined) {
    this.failVerify = error;
  }

  recover() {
    this.failInitialize = undefined;
    this.failVerify = undefined;
  }
}
