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

/** A chargeback as Paystack reports it (GET /dispute/:id). */
export interface PaystackDispute {
  id: number;
  /** awaiting-merchant-feedback, pending, awaiting-bank-feedback, resolved, archived. */
  status: string;
  /** merchant-accepted, declined (or automatic forms); null while unresolved. */
  resolution: string | null;
  category: string | null;
  /** The disputed amount in kobo. */
  amountKobo: number;
  currency: string;
  transactionReference: string | null;
  dueAt: string | null;
}

/**
 * Evidence for a chargeback (POST /dispute/:id/evidence). Paystack requires a customer email, name
 * and phone; Skipa sends only pseudonymous values (AD §6.6), never the shopper's.
 */
export interface DisputeEvidence {
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  serviceDetails: string;
  deliveryAddress?: string;
  deliveryDate?: string;
}

export interface PaystackDisputes {
  /** undefined when Paystack has no dispute with this id. */
  fetchDispute(id: number): Promise<PaystackDispute | undefined>;
  disputeUploadUrl(id: number, filename: string): Promise<{ signedUrl: string; fileName: string }>;
  /** PUT the evidence file to the signed URL Paystack handed out. */
  uploadDisputeFile(signedUrl: string, body: Buffer, contentType: string): Promise<void>;
  addDisputeEvidence(id: number, evidence: DisputeEvidence): Promise<{ evidenceId: number }>;
  /** We contest the chargeback (`declined`) with the uploaded file and evidence. */
  resolveDispute(
    id: number,
    request: {
      resolution: 'declined';
      message: string;
      refundAmountKobo: number;
      uploadedFilename: string;
      evidenceId: number;
    },
  ): Promise<void>;
}

export interface PaystackApi extends PaystackDisputes {
  readonly publicKey: string;
  /** Paystack signs webhooks with the secret key (HMAC-SHA512, AD §11.4). */
  readonly webhookSecret: string;
  initialize(request: InitializeRequest): Promise<InitializeResult>;
  /** undefined when Paystack has no transaction with this reference. */
  verify(reference: string): Promise<VerifiedTransaction | undefined>;
}
