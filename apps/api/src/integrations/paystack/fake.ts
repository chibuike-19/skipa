// An in-memory Paystack for local development and tests (no keys there). Transactions stay
// `ongoing` until a test settles them; tests can also make initialise or verify fail.
import { randomBytes, randomInt } from 'node:crypto';

import { ProviderError } from '../http.ts';
import type {
  DisputeEvidence,
  InitializeRequest,
  InitializeResult,
  PaystackApi,
  PaystackDispute,
  PaystackSettlement,
  PaystackSettlementLine,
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

export interface FakeDispute extends PaystackDispute {
  uploads: { fileName: string; bytes: number; contentType: string }[];
  evidence: DisputeEvidence[];
  resolutions: Parameters<PaystackApi['resolveDispute']>[1][];
}

export interface FakeSettlement extends PaystackSettlement {
  subaccountCode: string;
  lines: PaystackSettlementLine[];
}

export class FakePaystack implements PaystackApi {
  readonly settlements = new Map<number, FakeSettlement>();
  private nextSettlementId = 7_000_000 + randomInt(0, 1_000_000) * 10;
  private failSettlements: ProviderError | undefined;
  readonly disputes = new Map<number, FakeDispute>();
  private nextDisputeId = 9_000_000 + randomInt(0, 1_000_000);
  private failDisputes: ProviderError | undefined;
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

  // ---- disputes ---------------------------------------------------------------------------------

  /** A shopper's bank disputes a charge: what Paystack would then send in charge.dispute.create. */
  openDispute(reference: string, overrides: Partial<PaystackDispute> = {}): FakeDispute {
    const t = this.transactions.get(reference);
    const dispute: FakeDispute = {
      id: this.nextDisputeId++,
      status: 'awaiting-merchant-feedback',
      resolution: null,
      category: 'chargeback',
      amountKobo: t?.amountKobo ?? 0,
      currency: 'NGN',
      transactionReference: reference,
      dueAt: new Date(Date.now() + 16 * 3_600_000).toISOString(),
      ...overrides,
      uploads: [],
      evidence: [],
      resolutions: [],
    };
    this.disputes.set(dispute.id, dispute);
    return dispute;
  }

  /** The bank decided (or the deadline passed). */
  settleDispute(id: number, status: string, resolution: string | null) {
    const d = this.disputes.get(id);
    if (!d) throw new Error(`no fake dispute ${id}`);
    Object.assign(d, { status, resolution });
  }

  failDisputesWith(error: ProviderError | undefined) {
    this.failDisputes = error;
  }

  private dispute(id: number) {
    if (this.failDisputes) throw this.failDisputes;
    const d = this.disputes.get(id);
    if (!d) throw new ProviderError('paystack', 'HTTP 404', false, 404);
    return d;
  }

  async fetchDispute(id: number): Promise<PaystackDispute | undefined> {
    if (this.failDisputes) throw this.failDisputes;
    const d = this.disputes.get(id);
    if (!d) return Promise.resolve(undefined);
    return Promise.resolve({
      id: d.id,
      status: d.status,
      resolution: d.resolution,
      category: d.category,
      amountKobo: d.amountKobo,
      currency: d.currency,
      transactionReference: d.transactionReference,
      dueAt: d.dueAt,
    });
  }

  async disputeUploadUrl(id: number, filename: string) {
    this.dispute(id);
    return Promise.resolve({
      signedUrl: `https://uploads.fake-paystack.test/${id}/${filename}?token=${randomBytes(4).toString('hex')}`,
      fileName: `${id}-${filename}`,
    });
  }

  async uploadDisputeFile(signedUrl: string, body: Buffer, contentType: string) {
    const id = Number(new URL(signedUrl).pathname.split('/')[1]);
    const name = new URL(signedUrl).pathname.split('/')[2] ?? 'file';
    this.dispute(id).uploads.push({ fileName: `${id}-${name}`, bytes: body.length, contentType });
    return Promise.resolve();
  }

  async addDisputeEvidence(id: number, evidence: DisputeEvidence) {
    const d = this.dispute(id);
    d.evidence.push(evidence);
    return Promise.resolve({ evidenceId: 70_000 + d.evidence.length });
  }

  async resolveDispute(id: number, request: Parameters<PaystackApi['resolveDispute']>[1]) {
    const d = this.dispute(id);
    if (!d.uploads.some((u) => u.fileName === request.uploadedFilename))
      throw new ProviderError('paystack', 'HTTP 400', false, 400);
    d.resolutions.push(request);
    d.status = 'awaiting-bank-feedback';
    return Promise.resolve();
  }

  // ---- settlements ------------------------------------------------------------------------------

  /**
   * Paystack pays a subaccount out: these transactions (by reference), each with its fee and
   * split. By default the store bears the fee and Skipa's share is the transaction_charge sent at
   * initialise.
   */
  payOut(input: {
    subaccountCode: string;
    settlementDate: string;
    lines: (Partial<PaystackSettlementLine> & { reference: string })[];
    status?: string;
  }): FakeSettlement {
    const lines = input.lines.map((l) => {
      const tx = this.transactions.get(l.reference);
      const amountKobo = l.amountKobo ?? tx?.amountKobo ?? 0;
      const feesKobo = l.feesKobo ?? 0;
      const skipa = tx?.request.transactionChargeKobo ?? 0;
      return {
        reference: l.reference,
        amountKobo,
        feesKobo,
        split:
          l.split === undefined
            ? { skipaShareKobo: skipa, subaccountShareKobo: amountKobo - feesKobo - skipa }
            : l.split,
      };
    });
    const settlement: FakeSettlement = {
      id: this.nextSettlementId++,
      status: input.status ?? 'success',
      settlementDate: input.settlementDate,
      totalAmountKobo: lines.reduce(
        (n, l) => n + (l.split?.subaccountShareKobo ?? l.amountKobo),
        0,
      ),
      totalFeesKobo: lines.reduce((n, l) => n + l.feesKobo, 0),
      totalProcessedKobo: lines.reduce((n, l) => n + l.amountKobo, 0),
      raw: { fake: true },
      subaccountCode: input.subaccountCode,
      lines,
    };
    this.settlements.set(settlement.id, settlement);
    return settlement;
  }

  /** The next settlements call fails (RECON-001). */
  failNextSettlements(error = new ProviderError('paystack', 'HTTP 503', true, 503)) {
    this.failSettlements = error;
  }

  listSettlements(request: { subaccountCode: string; from: Date; to: Date; page: number }) {
    const fail = this.failSettlements;
    this.failSettlements = undefined;
    if (fail) return Promise.reject(fail);
    const from = request.from.toISOString().slice(0, 10);
    const to = request.to.toISOString().slice(0, 10);
    const all = [...this.settlements.values()].filter(
      (s) =>
        s.subaccountCode === request.subaccountCode &&
        s.settlementDate >= from &&
        s.settlementDate <= to,
    );
    const pageCount = Math.max(1, Math.ceil(all.length / 50));
    return Promise.resolve({
      settlements: all.slice((request.page - 1) * 50, request.page * 50),
      pageCount,
    });
  }

  settlementTransactions(settlementId: number, page: number) {
    const lines = this.settlements.get(settlementId)?.lines ?? [];
    return Promise.resolve({
      lines: lines.slice((page - 1) * 50, page * 50),
      pageCount: Math.max(1, Math.ceil(lines.length / 50)),
    });
  }

  // ---- subaccounts ------------------------------------------------------------------------------

  readonly subaccounts: { code: string; businessName: string; bankCode: string; last4: string }[] =
    [];

  createSubaccount(request: {
    businessName: string;
    bankCode: string;
    accountNumber: string;
    percentageCharge: number;
  }) {
    if (request.bankCode === '000')
      return Promise.reject(new ProviderError('paystack', 'HTTP 400', false, 400));
    const code = `ACCT_fake${randomBytes(5).toString('hex')}`;
    this.subaccounts.push({
      code,
      businessName: request.businessName,
      bankCode: request.bankCode,
      last4: request.accountNumber.slice(-4),
    });
    return Promise.resolve({ subaccountCode: code, bankName: 'Test Bank' });
  }

  /** Counts calls, so tests can see the list is cached. */
  bankListCalls = 0;

  listBanks() {
    this.bankListCalls += 1;
    return Promise.resolve([
      { code: '058', name: 'Guaranty Trust Bank' },
      { code: '044', name: 'Access Bank' },
    ]);
  }
}
