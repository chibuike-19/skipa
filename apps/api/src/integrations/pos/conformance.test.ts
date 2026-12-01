// Shared POS connector conformance suite (AD §6.7 "Adding a connector" step 4, §13.3).
//   pnpm --filter @skipa/api test:pos-conformance mock_pos
// Every connector with a driver below runs it in CI. A vendor connector adds a driver that talks to
// recorded fixtures here, and to the store's test environment before go-live (12.6).
//
// What it proves, for each capability the connector claims: a sale, refund and chargeback post; the
// same posting twice returns the same POS reference and the POS holds it once; after a 2-hour
// outage every posting succeeds once with no duplicates, even when an answer was lost; a price
// change shows on the next pull; malformed file rows come back with their line numbers; a sales
// file carries every line of every sale and refund.
import {
  afterPostingFailure,
  isPosRowError,
  type PosPostResult,
  type PosProduct,
  type PosRefund,
  type PosRowError,
  type PosSale,
} from '@skipa/domain/pos';
import { describe, expect, it } from 'vitest';

import { PosConnectorError, type ConnectorCtx, type PosConnector } from './connector.ts';
import { genericCsv } from './generic-csv/connector.ts';
import { createMockPos, MockPosState } from './mock-pos/connector.ts';

interface Driver {
  connector: PosConnector;
  ctx(now: Date): ConnectorCtx;
  /** The POS cannot be reached between these (simulated) times. */
  outage?(from: Date, until: Date): void;
  /** The POS keeps the next posting but its answer never arrives. */
  loseNextResponse?(): void;
  /** How many entries the POS holds for a receipt number (sale) or refund key. */
  held?(key: string): number;
  /** Change a product's price in the POS; a pull must then show it (PO-02). */
  setPrice?(posProductId: string, branchCode: string, priceKobo: number): void;
  /** A product the POS sells, for sample sales. */
  product: { posProductId: string; barcode: string | null; branchCode: string; priceKobo: number };
  /** A product file with one good row and malformed rows on known lines. */
  badFile?: { body: Buffer; badLines: number[] };
}

const DRIVERS: Record<string, () => Driver> = {
  mock_pos: () => {
    const state = new MockPosState();
    return {
      connector: createMockPos(state),
      ctx: (now) => ({ organisationId: 'org-conf', config: { seedOrganisation: 'adunni' }, now }),
      outage: (_from, until) => {
        state.failUntil(until);
      },
      loseNextResponse: () => {
        state.loseResponses(1);
      },
      held: (key) => state.posted().filter((e) => e.key === key).length,
      setPrice: (id, branch, price) => {
        state.setPrice(id, branch, price);
      },
      product: {
        posProductId: 'FIX-1',
        barcode: '6156000231187',
        branchCode: 'LK',
        priceKobo: 40_000,
      },
    };
  },
  generic_csv: () => ({
    connector: genericCsv,
    ctx: (now) => ({ organisationId: 'org-conf', config: {}, now }),
    product: {
      posProductId: 'P-1',
      barcode: '4006381333931',
      branchCode: 'LK',
      priceKobo: 125_050,
    },
    badFile: {
      body: Buffer.from(
        [
          'pos_product_id,barcode,name,department,branch_code,price_naira,stock_qty,active',
          'P-1,4006381333931,Malt 33cl,DRINKS,LK,1250.50,10,true',
          'P-2,,Bread,BAKERY,LK,twelve,5,true',
          'P-3,,Rice 5kg,GROCERY,LK,9000,lots,true',
        ].join('\n'),
      ),
      badLines: [3, 4],
    },
  }),
};

const START = new Date('2026-12-02T09:00:00Z');
const minutes = (n: number) => new Date(START.getTime() + n * 60_000);

function sale(d: Driver, n: number): PosSale {
  const receiptNumber = `R-LK-${String(n).padStart(5, '0')}`;
  const qty = 1 + (n % 3);
  return {
    idempotencyKey: `sale:conf-${String(n)}`,
    receiptNumber,
    branchCode: d.product.branchCode,
    tillId: 'SKIPA',
    paidAt: START.toISOString(),
    lines: [
      {
        posProductId: d.product.posProductId,
        barcode: d.product.barcode,
        quantity: qty,
        unitPriceKobo: d.product.priceKobo,
        lineTotalKobo: qty * d.product.priceKobo,
      },
    ],
    totalKobo: qty * d.product.priceKobo,
    tenders: [
      { channel: 'card', amountKobo: qty * d.product.priceKobo, reference: `ref-${String(n)}` },
    ],
  };
}

function refundOf(s: PosSale, reason: 'refund' | 'chargeback'): PosRefund {
  return {
    idempotencyKey: `${reason}:${s.receiptNumber}`,
    originalReceiptNumber: s.receiptNumber,
    branchCode: s.branchCode,
    tillId: s.tillId,
    refundedAt: START.toISOString(),
    reason,
    lines: s.lines,
    totalKobo: s.totalKobo,
    method: reason === 'refund' ? 'cash' : 'chargeback',
  };
}

/** One attempt as the postings worker makes it: a thrown error is a retryable failure. */
async function attempt(d: Driver, item: PosSale | PosRefund, now: Date): Promise<PosPostResult> {
  try {
    if ('receiptNumber' in item) {
      if (!d.connector.postSale) throw new Error('no postSale');
      return await d.connector.postSale(d.ctx(now), item);
    }
    if (!d.connector.postRefund) throw new Error('no postRefund');
    return await d.connector.postRefund(d.ctx(now), item);
  } catch (error) {
    return {
      ok: false,
      retryable: error instanceof PosConnectorError ? error.retryable : true,
      code: error instanceof PosConnectorError ? error.code : 'thrown',
      detail: String(error),
    };
  }
}

const selected = Object.keys(DRIVERS);

describe.each(selected)('POS conformance: %s', (key) => {
  const driver = DRIVERS[key];
  if (!driver) throw new Error(`no conformance driver for ${key}`);
  const caps = driver().connector.capabilities;

  it('declares a key, a mode and a working connection test', async () => {
    const d = driver();
    expect(d.connector.key).toBe(key);
    expect(['api', 'file']).toContain(d.connector.mode);
    expect((await d.connector.testConnection(d.ctx(START))).ok).toBe(true);
  });

  it.runIf(caps.postSale)('posts a sale and returns a POS reference', async () => {
    const d = driver();
    const result = await attempt(d, sale(d, 1), START);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.posReference).not.toBe('');
  });

  it.runIf(caps.postSale)('the same sale twice returns the same reference, held once', async () => {
    const d = driver();
    const s = sale(d, 2);
    const first = await attempt(d, s, START);
    const second = await attempt(d, { ...s }, minutes(1));
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) expect(second.posReference).toBe(first.posReference);
    if (d.held) expect(d.held(s.receiptNumber)).toBe(1);
  });

  it.runIf(caps.postRefund)('posts a refund and a chargeback against the sale', async () => {
    const d = driver();
    const s = sale(d, 3);
    expect((await attempt(d, s, START)).ok).toBe(true);
    for (const reason of ['refund', 'chargeback'] as const) {
      const r = refundOf(s, reason);
      const first = await attempt(d, r, minutes(1));
      const again = await attempt(d, r, minutes(2));
      expect(first.ok && again.ok).toBe(true);
      if (first.ok && again.ok) expect(again.posReference).toBe(first.posReference);
      if (d.held) expect(d.held(r.idempotencyKey)).toBe(1);
    }
  });

  it.runIf(caps.postSale && caps.postRefund)(
    'after a 2-hour outage every posting succeeds once with no duplicates (12.5)',
    async () => {
      const d = driver();
      if (!d.outage) throw new Error(`${key}: the driver must simulate an outage`);
      d.outage(START, minutes(120));
      const sales = Array.from({ length: 20 }, (_, i) => sale(d, 100 + i));
      const items: (PosSale | PosRefund)[] = [...sales, refundOf(sales[0] as PosSale, 'refund')];
      const pending = items.map((item) => ({ item, failures: 0, next: START, done: false }));
      // Walk simulated time minute by minute, retrying as the worker would (1, 2, 5, 10, 10 … min).
      for (let m = 0; m <= 24 * 60 && pending.some((p) => !p.done); m += 1) {
        const now = minutes(m);
        if (m === 121) d.loseNextResponse?.(); // the first answer after the outage is lost
        for (const p of pending) {
          if (p.done || p.next > now) continue;
          const result = await attempt(d, p.item, now);
          if (result.ok) {
            p.done = true;
            continue;
          }
          p.failures += 1;
          const after = afterPostingFailure({
            failures: p.failures,
            retryable: result.retryable,
            createdAt: START,
            now,
          });
          expect(after.status, `${result.code}: ${result.detail}`).toBe('failed');
          p.next = after.nextAttemptAt ?? now;
        }
      }
      expect(pending.every((p) => p.done)).toBe(true);
      if (d.held)
        for (const item of items)
          expect(d.held('receiptNumber' in item ? item.receiptNumber : item.idempotencyKey)).toBe(
            1,
          );
    },
  );

  it.runIf(caps.pullCatalogue)(
    'a price change in the POS shows on the next pull (PO-02)',
    async () => {
      const d = driver();
      if (!d.setPrice || !d.connector.pullCatalogue) throw new Error(`${key}: needs setPrice`);
      const find = async () => {
        const pull = d.connector.pullCatalogue?.(d.ctx(START), null);
        if (!pull) throw new Error('no pull');
        for await (const p of pull)
          if (p.posProductId === d.product.posProductId && p.branchCode === d.product.branchCode)
            return p;
        return undefined;
      };
      expect((await find())?.priceKobo).toBe(d.product.priceKobo);
      d.setPrice(d.product.posProductId, d.product.branchCode, d.product.priceKobo + 5_000);
      expect((await find())?.priceKobo).toBe(d.product.priceKobo + 5_000);
    },
  );

  it.runIf(driver().connector.buildSalesFile !== undefined)(
    'builds a sales file with every line of every sale and refund (file round trip)',
    async () => {
      const d = driver();
      if (!d.connector.buildSalesFile) throw new Error('no buildSalesFile');
      const s = sale(d, 7);
      const items = [s, refundOf(s, 'refund'), refundOf(s, 'chargeback')];
      const file = await d.connector.buildSalesFile(d.ctx(START), '2026-12-02', items);
      expect(file.rowCount).toBe(items.reduce((n, i) => n + i.lines.length, 0));
      expect(file.body.length).toBeGreaterThan(0);
      const text = file.body.toString('utf8');
      expect(text.split(/\r?\n/).filter((l) => l.includes(s.receiptNumber))).toHaveLength(
        file.rowCount,
      );
    },
  );

  it.runIf(driver().connector.parseProductFile !== undefined)(
    'rejects malformed product rows with their line numbers',
    async () => {
      const d = driver();
      if (!d.badFile || !d.connector.parseProductFile) throw new Error(`${key}: needs badFile`);
      const rows: (PosProduct | PosRowError)[] = [];
      for await (const r of d.connector.parseProductFile(d.ctx(START), d.badFile.body))
        rows.push(r);
      expect(rows.filter(isPosRowError).map((r) => r.row)).toEqual(d.badFile.badLines);
      expect(rows.filter((r) => !isPosRowError(r))).toHaveLength(1);
    },
  );
});
