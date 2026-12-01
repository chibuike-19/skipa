// The POS connector framework (AD §6.7). A connector maps one vendor's POS to the shared format in
// @skipa/domain/pos; the catalogue sync and the postings worker only ever see that format, so
// adding a POS never changes core code.
import type {
  PosPostResult,
  PosProduct,
  PosRefund,
  PosRowError,
  PosSale,
  ShiftCloseReport,
} from '@skipa/domain/pos';

export interface ConnectorCtx {
  organisationId: string;
  /** The organisation's connector settings (pos_connections.config_enc, decrypted). */
  config: Record<string, unknown>;
  now: Date;
}

export interface PosConnector {
  /** 'generic_csv', 'mock_pos', '<vendor>_api'. */
  key: string;
  mode: 'api' | 'file';
  capabilities: {
    pullCatalogue: boolean;
    pushWebhook: boolean;
    postSale: boolean;
    postRefund: boolean;
    shiftClose: 'api' | 'file' | 'none';
  };
  testConnection(ctx: ConnectorCtx): Promise<{ ok: boolean; detail: string }>;
  /** Every product per branch, or those changed since `since` when the POS can tell. */
  pullCatalogue?(ctx: ConnectorCtx, since: Date | null): AsyncIterable<PosProduct>;
  /** Throws PosConnectorError('POS-003') on a bad signature. */
  verifyPush?(ctx: ConnectorCtx, headers: Record<string, string>, rawBody: Buffer): PosProduct[];
  /** Files are small (≤ 5 MB), so they arrive whole. Bad rows come back with their line. */
  parseProductFile?(ctx: ConnectorCtx, file: Buffer): AsyncIterable<PosProduct | PosRowError>;
  /** MUST be idempotent on idempotencyKey/receiptNumber. */
  postSale?(ctx: ConnectorCtx, sale: PosSale): Promise<PosPostResult>;
  postRefund?(ctx: ConnectorCtx, refund: PosRefund): Promise<PosPostResult>;
  /** File mode: the day's sales and refunds for one branch, for the store to import (PO-03). */
  buildSalesFile?(
    ctx: ConnectorCtx,
    date: string,
    items: (PosSale | PosRefund)[],
  ): Promise<PosFile>;
  /** The Skipa till's shift-close for one branch and day (PO-06). */
  buildShiftClose?(ctx: ConnectorCtx, date: string, report: ShiftCloseReport): Promise<PosFile>;
}

/** A generated file for the store to download. */
export interface PosFile {
  filename: string;
  contentType: string;
  body: Buffer;
  /** Data rows (not the header). */
  rowCount: number;
}

/** A connector failure. `retryable` decides whether the job tries again (AD §6.10). */
export class PosConnectorError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, detail: string, options: { retryable: boolean; cause?: unknown }) {
    super(detail, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'PosConnectorError';
    this.code = code;
    this.retryable = options.retryable;
  }
}

/** The file header a connector needs, so uploads can be checked before they are stored. */
export class PosFileHeaderError extends Error {
  override name = 'PosFileHeaderError';
}
