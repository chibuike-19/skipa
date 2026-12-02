import type { PosProduct } from '@skipa/domain/pos';
import { describe, expect, it } from 'vitest';

import { PosConnectorError } from '../connector.ts';
import {
  createMockPos,
  MAX_PUSH_PRODUCTS,
  MockPosState,
  seededPosProducts,
  signMockPush,
  verifyMockPush,
} from './connector.ts';

const now = new Date('2026-11-29T10:00:00Z');
const ctx = { organisationId: 'org-a', config: { seedOrganisation: 'adunni' }, now };

async function pull(state: MockPosState, at = now) {
  const pos = createMockPos(state);
  if (!pos.pullCatalogue) throw new Error('mock_pos pulls');
  const out: PosProduct[] = [];
  for await (const p of pos.pullCatalogue({ ...ctx, now: at }, null)) out.push(p);
  return out;
}

describe('mock_pos', () => {
  it("serves the seed's catalogue for each branch, fixtures included", async () => {
    const all = await pull(new MockPosState());
    expect(all.length).toBe(2 * 1_303);
    expect(new Set(all.map((p) => p.branchCode))).toEqual(new Set(['LK', 'IK']));
    expect(all.find((p) => p.posProductId === 'FIX-1' && p.branchCode === 'LK')).toMatchObject({
      barcode: '6156000231187',
      priceKobo: 40_000,
      department: 'DRINKS',
    });
  });

  it('applies price, stock, removal and added products', async () => {
    const state = new MockPosState();
    state.setPrice('FIX-1', 'LK', 45_000);
    state.setStock('FIX-1', 'LK', null);
    state.deactivate('FIX-2');
    const added: PosProduct = {
      posProductId: 'NEW-1',
      barcode: null,
      name: 'New thing',
      department: null,
      branchCode: 'LK',
      priceKobo: 1_000,
      stockQty: 1,
      active: true,
      variablePrice: false,
      soldByWeight: false,
    };
    state.add('org-a', added);
    const all = await pull(state);
    expect(all.find((p) => p.posProductId === 'FIX-1' && p.branchCode === 'LK')).toMatchObject({
      priceKobo: 45_000,
      stockQty: null,
    });
    expect(all.find((p) => p.posProductId === 'FIX-1' && p.branchCode === 'IK')?.priceKobo).toBe(
      40_000,
    );
    expect(all.filter((p) => p.posProductId === 'FIX-2').every((p) => !p.active)).toBe(true);
    expect(all.at(-1)).toEqual(added);
    state.reset();
    expect((await pull(state)).length).toBe(2 * 1_303);
  });

  it('answers 503 during a simulated outage, and recovers after it', async () => {
    const state = new MockPosState();
    state.failUntil(new Date(now.getTime() + 2 * 3_600_000));
    const error = await pull(state).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PosConnectorError);
    expect(error).toMatchObject({ code: 'POS-002', retryable: true });
    await expect(createMockPos(state).testConnection(ctx)).resolves.toMatchObject({ ok: false });
    const later = new Date(now.getTime() + 2 * 3_600_000 + 1);
    expect((await pull(state, later)).length).toBe(2 * 1_303);
  });

  it('needs a known seed organisation', async () => {
    await expect(
      createMockPos(new MockPosState()).testConnection({ ...ctx, config: {} }),
    ).resolves.toEqual({ ok: false, detail: 'mock_pos needs config.seedOrganisation' });
    expect(() => [...seededPosProducts('nope')]).toThrow(PosConnectorError);
  });
});

describe('mock_pos pushes', () => {
  const secret = 'a'.repeat(32);
  const pushCtx = { ...ctx, config: { ...ctx.config, pushSecret: secret } };
  const product: PosProduct = {
    posProductId: 'FIX-1',
    barcode: null,
    name: 'Malt',
    department: 'DRINKS',
    branchCode: 'LK',
    priceKobo: 40_000,
    stockQty: 3,
    active: true,
    variablePrice: false,
    soldByWeight: false,
  };
  const body = Buffer.from(JSON.stringify({ products: [product] }));
  const signed = (b: Buffer | string = body, at = now.getTime() / 1000, key = secret) =>
    signMockPush(key, b, at);
  const code = (fn: () => unknown) => {
    try {
      fn();
    } catch (error) {
      return error instanceof PosConnectorError ? error.code : 'other';
    }
    return null;
  };

  it('says it takes pushes and returns the products of a signed body', () => {
    const pos = createMockPos(new MockPosState());
    expect(pos.capabilities.pushWebhook).toBe(true);
    expect(pos.verifyPush?.(pushCtx, signed(), body)).toEqual([product]);
  });

  it('refuses a bad signature, a changed body, a replay and an unset secret (POS-003)', () => {
    expect(code(() => verifyMockPush(pushCtx, signed(body, undefined, 'b'.repeat(32)), body))).toBe(
      'POS-003',
    );
    const tampered = Buffer.from(body.toString().replace('40000', '100'));
    expect(code(() => verifyMockPush(pushCtx, signed(), tampered))).toBe('POS-003');
    expect(
      code(() => verifyMockPush(pushCtx, signed(body, now.getTime() / 1000 - 301), body)),
    ).toBe('POS-003');
    expect(
      code(() => verifyMockPush(pushCtx, signed(body, now.getTime() / 1000 + 299), body)),
    ).toBe(null);
    expect(code(() => verifyMockPush(ctx, signed(), body))).toBe('POS-003');
    expect(code(() => verifyMockPush(pushCtx, {}, body))).toBe('POS-003');
  });

  it('refuses a signed body that is not a push (POS-004)', () => {
    const bad = (raw: string) => () => verifyMockPush(pushCtx, signed(raw), Buffer.from(raw));
    expect(code(bad('nope'))).toBe('POS-004');
    expect(code(bad('{"items":[]}'))).toBe('POS-004');
    const many = JSON.stringify({
      products: Array.from({ length: MAX_PUSH_PRODUCTS + 1 }, () => product),
    });
    expect(code(bad(many))).toBe('POS-004');
  });
});
