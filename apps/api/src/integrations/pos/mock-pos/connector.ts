// mock_pos (AD §6.7): an API-mode POS for local, staging and tests. It serves the seed's catalogue
// for one seeded organisation (config.seedOrganisation), at the seed's prices and stock, so a pull
// keeps local data fresh. Tests and demos change it through MockPosState: price and stock
// changes, removed products, and outages (the POS answers 503) for the conformance suite.
import type { PosProduct } from '@skipa/domain/pos';

import { branchPriceKobo, generateCatalogue } from '../../../db/seed/catalogue-data.ts';
import { FIXTURE, ORGANISATIONS } from '../../../db/seed/seed.ts';
import { PosConnectorError, type ConnectorCtx, type PosConnector } from '../connector.ts';

type Key = `${string}|${string}`; // posProductId|branchCode

export class MockPosState {
  private readonly prices = new Map<Key, number>();
  private readonly stock = new Map<Key, number | null>();
  private readonly inactive = new Set<string>();
  private readonly extra = new Map<string, PosProduct[]>();
  private outageUntil: Date | null = null;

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

  reset() {
    this.prices.clear();
    this.stock.clear();
    this.inactive.clear();
    this.extra.clear();
    this.outageUntil = null;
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
      postSale: false,
      postRefund: false,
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
  };
}
