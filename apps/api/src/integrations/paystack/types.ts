// What Skipa needs from Paystack (AD §6.6): initialise a transaction on the store's subaccount and
// verify it. No refund call exists anywhere in the codebase (AD-07).

export type PaystackChannel = 'card' | 'bank_transfer' | 'ussd';

export interface InitializeRequest {
  /** Pseudonymous per-order address, never the shopper's (AD §6.6). */
  email: string;
  amountKobo: number;
  reference: string;
  subaccount: string;
  /** Skipa's fee for this order; the store bears Paystack's fee (bearer: subaccount). */
  transactionChargeKobo: number;
  channels: PaystackChannel[];
  callbackUrl: string;
  metadata: Record<string, string>;
}

export interface InitializeResult {
  accessCode: string;
  authorizationUrl: string;
  reference: string;
}

/** Paystack transaction statuses; only `success` ever leads to a receipt (PY-02). */
export type TransactionStatus =
  'success' | 'failed' | 'abandoned' | 'reversed' | 'ongoing' | 'pending' | 'processing' | 'queued';

export interface VerifiedTransaction {
  id: number;
  status: TransactionStatus;
  reference: string;
  amountKobo: number;
  currency: string;
  channel: string | null;
  feesKobo: number | null;
  subaccountCode: string | null;
  paidAt: string | null;
  gatewayResponse: string | null;
  card: { bin: string | null; last4: string | null; brand: string | null } | null;
}

export interface PaystackApi {
  readonly publicKey: string;
  /** Paystack signs webhooks with the secret key (HMAC-SHA512, AD §11.4). */
  readonly webhookSecret: string;
  initialize(request: InitializeRequest): Promise<InitializeResult>;
  /** undefined when Paystack has no transaction with this reference. */
  verify(reference: string): Promise<VerifiedTransaction | undefined>;
}
