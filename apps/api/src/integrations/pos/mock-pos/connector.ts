// mock_pos (AD §6.7): an API-mode POS for local, staging and tests. It serves the seed's catalogue
// for one seeded organisation (config.seedOrganisation), at the seed's prices and stock, so a pull
// keeps local data fresh, and takes sales, refunds and chargebacks on the Skipa till. Like a real
// POS that enforces unique references, posting the same receipt twice returns the first POS
// reference. Tests and demos change it through MockPosState: price and stock changes, removed
// products, outages (the POS answers 503), rejected receipts and lost responses (the POS keeps the
// sale but the answer never arrives) for the conformance suite.
import type { PosPostResult, PosProduct, PosRefund, PosSale } from '@skipa/domain/pos';

import { branchPriceKobo, generateCatalogue } from '../../../db/seed/catalogue-data.ts';
import { FIXTURE, ORGANISATIONS } from '../../../db/seed/seed.ts';
import { PosConnectorError, type ConnectorCtx, type PosConnector } from '../connector.ts';

type Key = `${string}|${string}`; // posProductId|branchCode

export type MockPosEntry = {
  key: string;
  posReference: string;
  kind: 'sale' | 'refund' | 'chargeback';
  tillId: string;
  totalKobo: number;
  payload: PosSale | PosRefund;
};

export class MockPosState {
  private readonly prices = new Map<Key, number>();
  private readonly stock = new Map<Key, number | null>();
  private readonly inactive = new Set<string>();
  private readonly extra = new Map<string, PosProduct[]>();
  private outageUntil: Date | null = null;
  private readonly entries = new Map<string, MockPosEntry>();
  private readonly rejected = new Set<string>();
  private lostResponses = 0;
  private sequence = 0;
  /** Every posting call that reached the POS, including duplicates and failures. */
  calls = 0;

  setPrice(posProductId: string, branchCode: string, priceKobo: number) {
    this.prices.set(`${posProductId}|${branchCode}`, priceKobo);
  }

  setStock(posProductId: string, branchCode: string, stockQty: number | null) {
    this.stock.set(`${posProductId}|${branchCode}`, stockQty);
  }

  /** The product is deleted or deactivated in the POS. */
  deactivate(posProductId: string) {
    this.inactive.add(posProductId);
  }

  /** A product the store adds in its POS (per organisation). */
  add(organisationId: string, product: PosProduct) {
    this.extra.set(organisationId, [...(this.extra.get(organisationId) ?? []), product]);
  }

  /** The POS is unreachable until this time (503 on every call). */
  failUntil(until: Date | null) {
    this.outageUntil = until;
  }

  isDown(now: Date): boolean {
    return this.outageUntil !== null && now < this.outageUntil;
  }

  /** The POS refuses this receipt number (or refund key) as invalid: never retryable. */
  reject(key: string) {
    this.rejected.add(key);
  }

  /** The next `count` postings are kept by the POS but their answer is lost (a timeout). */
  loseResponses(count: number) {
    this.lostResponses = count;
  }

  /** What the POS holds: one entry per receipt number (sales) or refund key. */
  posted(): readonly MockPosEntry[] {
    return [...this.entries.values()];
  }

  reset() {
    this.prices.clear();
    this.stock.clear();
    this.inactive.clear();
    this.extra.clear();
    this.outageUntil = null;
    this.entries.clear();
    this.rejected.clear();
    this.lostResponses = 0;
    this.sequence = 0;
    this.calls = 0;
  }

  /** Post once per key; a repeat returns the first reference (AD §6.7 idempotency at the POS). */
  post(key: string, entry: Omit<MockPosEntry, 'key' | 'posReference'>, now: Date): PosPostResult {
    this.calls += 1;
    if (this.isDown(now))
      return {
        ok: false,
        retryable: true,
        code: 'POS-503',
        detail: 'mock_pos: 503 Service Unavailable',
      };
    if (this.rejected.has(key))
      return {
        ok: false,
        retryable: false,
        code: 'POS-422',
        detail: `mock_pos: ${key} is invalid`,
      };
    let stored = this.entries.get(key);
    if (!stored) {
      this.sequence += 1;
      stored = { key, posReference: `MOCK-${String(this.sequence).padStart(6, '0')}`, ...entry };
      this.entries.set(key, stored);
    }
    if (this.lostResponses > 0) {
      this.lostResponses -= 1;
      throw new PosConnectorError('POS-504', 'mock_pos: no answer (timeout)', { retryable: true });
    }
    return { ok: true, posReference: stored.posReference };
  }

  apply(p: PosProduct): PosProduct {
    const key: Key = `${p.posProductId}|${p.branchCode}`;
    return {
      ...p,
      priceKobo: this.prices.get(key) ?? p.priceKobo,
      stockQty: this.stock.has(key) ? (this.stock.get(key) ?? null) : p.stockQty,
      active: p.active && !this.inactive.has(p.posProductId),
    };
  }

  added(organisationId: string): readonly PosProduct[] {
    return this.extra.get(organisationId) ?? [];
  }
}

/** The seeded catalogue as the POS holds it: one row per product and branch. */
export function* seededPosProducts(seedOrganisation: string): Generator<PosProduct> {
  const org = ORGANISATIONS.find((o) => o.key === seedOrganisation);
  if (!org)
    throw new PosConnectorError('POS-001', `unknown seed organisation ${seedOrganisation}`, {
      retryable: false,
    });
  const generated = generateCatalogue(org.barcodePrefix);
  for (const [branchIndex, branch] of org.branches.entries()) {
    for (const p of generated) {
      yield {
        posProductId: p.posProductId,
        barcode: p.barcode,
        name: p.name,
        department: p.posDepartment,
        branchCode: branch.code,
        priceKobo: branchPriceKobo(p.basePriceKobo, branchIndex + 1, p.index),
        stockQty: p.index % 41 === 3 ? 0 : 20 + (p.index % 180),
        active: true,
        variablePrice: p.variablePrice,
        soldByWeight: p.soldByWeight,
      };
    }
    if (org.id === FIXTURE.adunniOrgId) {
      for (const [i, p] of FIXTURE.products.entries()) {
        yield {
          posProductId: `FIX-${String(i + 1)}`,
          barcode: p.barcode,
          name: p.name,
          department: p.category.toUpperCase(),
          branchCode: branch.code,
          priceKobo: p.priceKobo,
          stockQty: 50,
          active: true,
          variablePrice: false,
          soldByWeight: false,
        };
      }
    }
  }
}

function seedOrganisation(ctx: ConnectorCtx): string {
  const key = ctx.config.seedOrganisation;
  if (typeof key !== 'string')
    throw new PosConnectorError('POS-001', 'mock_pos needs config.seedOrganisation', {
      retryable: false,
    });
  return key;
}

export function createMockPos(state: MockPosState): PosConnector {
  const unavailable = () =>
    new PosConnectorError('POS-002', 'mock_pos: 503 Service Unavailable (simulated outage)', {
      retryable: true,
    });
  return {
    key: 'mock_pos',
    mode: 'api',
    capabilities: {
      pullCatalogue: true,
      pushWebhook: false,
      postSale: true,
      postRefund: true,
      shiftClose: 'none',
    },
    testConnection(ctx) {
      if (state.isDown(ctx.now)) return Promise.resolve({ ok: false, detail: '503 from mock_pos' });
      try {
        seedOrganisation(ctx);
      } catch (error) {
        return Promise.resolve({ ok: false, detail: (error as Error).message });
      }
      return Promise.resolve({ ok: true, detail: 'mock_pos reachable' });
    },
    // Always the full catalogue: the mock has no change log, so `since` is ignored.
    async *pullCatalogue(ctx) {
      if (state.isDown(ctx.now)) throw unavailable();
      for (const p of seededPosProducts(seedOrganisation(ctx))) yield state.apply(p);
      for (const p of state.added(ctx.organisationId)) yield state.apply(p);
      await Promise.resolve();
    },
    // The POS's own reference is the receipt number, so a sale can only be entered once.
    postSale(ctx, sale) {
      return Promise.resolve(
        state.post(
          sale.receiptNumber,
          { kind: 'sale', tillId: sale.tillId, totalKobo: sale.totalKobo, payload: sale },
          ctx.now,
        ),
      );
    },
    postRefund(ctx, refund) {
      return Promise.resolve(
        state.post(
          refund.idempotencyKey,
          {
            kind: refund.reason,
            tillId: refund.tillId,
            totalKobo: refund.totalKobo,
            payload: refund,
          },
          ctx.now,
        ),
      );
    },
  };
}
