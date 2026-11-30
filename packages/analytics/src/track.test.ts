import 'fake-indexeddb/auto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { dexieOutbox, OUTBOX_LIMIT } from './outbox-dexie.ts';
import { assertSafeProperties, CLIENT_EVENT_NAMES, PLAN } from './plan.ts';
import { createTracker, memoryOutbox, type ClientEvent, type Tracker } from './track.ts';

let tracker: Tracker | undefined;
afterEach(() => {
  tracker?.stop();
  tracker = undefined;
  vi.useRealTimers();
});

function setup(send: (e: ClientEvent[]) => Promise<void>, extra = {}) {
  let n = 0;
  tracker = createTracker({
    send,
    strict: true,
    uuid: () => `0193a1f2-0000-7000-8000-${String(++n).padStart(12, '0')}`,
    now: () => new Date('2026-11-29T10:00:00Z'),
    ...extra,
  });
  return tracker;
}

describe('tracking plan', () => {
  it('lists every client event from AD §9.1 that the apps send', () => {
    expect(CLIENT_EVENT_NAMES).toEqual(
      expect.arrayContaining([
        'qr_code_scanned',
        'skipa_home_viewed',
        'store_search_performed',
        'store_switched',
        'web_app_loaded',
        'registration_started',
        'continued_as_guest',
        'avatar_changed',
        'product_scanned',
        'product_not_included',
        'product_not_found',
        'cart_item_added',
        'cart_item_removed',
        'cart_quantity_changed',
        'checkout_started',
        'rating_submitted',
        'help_opened',
        'help_chat_question_asked',
        'help_chat_resolved',
        'dashboard_viewed',
        'tour_started',
        'tour_skipped',
        'tour_completed',
      ]),
    );
    for (const name of CLIENT_EVENT_NAMES) expect(name).toMatch(/^[a-z]+(_[a-z]+)+$/);
  });

  it('drops properties that are not in the plan', () => {
    expect(assertSafeProperties('skipa_home_viewed', { tab: 'home', extra: 'x' } as never)).toEqual(
      { tab: 'home' },
    );
  });

  it('refuses personal data in values (AN-06)', () => {
    expect(() => assertSafeProperties('help_opened', { screen: 'ada.n@mail.example' })).toThrow(
      /personal data/,
    );
    expect(() => assertSafeProperties('help_opened', { screen: '+2348031234567' })).toThrow();
    // Barcodes are product codes, not personal data.
    expect(
      assertSafeProperties('product_not_found', { barcode: '6151100030010', typed: true }),
    ).toEqual({ barcode: '6151100030010', typed: true });
  });

  it('accepts UUIDs whose digit runs look like a card number', () => {
    const props = {
      product_id: '0193a1f2-3333-7000-8000-000000000010',
      price_kobo: 980_000,
      quantity: 1,
      cart_value_kobo: 980_000,
    };
    expect(assertSafeProperties('cart_item_added', props)).toEqual(props);
    // A card number is still refused in a free-text value.
    expect(() => assertSafeProperties('help_opened', { screen: '4084 0840 8408 4081' })).toThrow(
      /personal data/,
    );
  });

  it('never has a key that could carry a location (NF-29)', () => {
    for (const keys of Object.values(PLAN))
      for (const k of keys as readonly string[])
        expect(k).not.toMatch(/^(lat|lng|lon|latitude|longitude|coords?|location|geo)$/);
  });
});

describe('track()', () => {
  it('batches events and sends them after 5 s', async () => {
    vi.useFakeTimers();
    const send = vi.fn<(events: ClientEvent[]) => Promise<void>>(() => Promise.resolve());
    const t = setup(send, { context: () => ({ sessionId: null, screen: 'home' }) });
    t.track('skipa_home_viewed', { tab: 'home' });
    t.track('continued_as_guest', {});
    await vi.advanceTimersByTimeAsync(4_999);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({
        name: 'skipa_home_viewed',
        occurredAt: '2026-11-29T10:00:00.000Z',
        screen: 'home',
        sessionId: null,
        branchId: null,
        properties: { tab: 'home' },
      }),
      expect.objectContaining({ name: 'continued_as_guest', properties: {} }),
    ]);
  });

  it('sends at once when 20 are waiting', async () => {
    vi.useFakeTimers();
    const send = vi.fn<(events: ClientEvent[]) => Promise<void>>(() => Promise.resolve());
    const t = setup(send);
    for (let i = 0; i < 20; i++) t.track('help_opened', { screen: 'scan' });
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toHaveLength(20);
  });

  it('keeps events when sending fails and retries with backoff', async () => {
    vi.useFakeTimers();
    const box = memoryOutbox();
    const send = vi
      .fn<(e: ClientEvent[]) => Promise<void>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue();
    const t = setup(send, { outbox: box });
    t.track('skipa_home_viewed', { tab: 'stores' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await box.count()).toBe(1);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await box.count()).toBe(0);
  });

  it('flushes when the phone comes back online', async () => {
    const send = vi.fn<(events: ClientEvent[]) => Promise<void>>(() => Promise.resolve());
    const t = setup(send, { intervalMs: 60_000 });
    t.track('skipa_home_viewed', { tab: 'home' });
    await Promise.resolve();
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  it('throws on personal data in strict mode, drops it otherwise', () => {
    const t = setup(() => Promise.resolve());
    expect(() => {
      t.track('help_opened', { screen: 'ada.n@mail.example' });
    }).toThrow();
    const dropped = vi.fn();
    tracker?.stop();
    tracker = createTracker({ send: () => Promise.resolve(), onDropped: dropped });
    tracker.track('help_opened', { screen: 'ada.n@mail.example' });
    expect(dropped).toHaveBeenCalledWith('help_opened', expect.stringMatching(/personal data/));
  });
});

describe('Dexie outbox', () => {
  const event = (i: number): ClientEvent => ({
    clientEventId: `id-${String(i)}`,
    name: 'help_opened',
    occurredAt: '2026-11-29T10:00:00Z',
    sessionId: null,
    branchId: null,
    properties: { screen: 'home' },
  });

  it('keeps events in order across reopening and removes sent ones', async () => {
    const name = `t-${crypto.randomUUID()}`;
    const box = dexieOutbox(name);
    await box.add(event(1));
    await box.add(event(2));
    await box.add(event(3));
    const again = dexieOutbox(name);
    expect((await again.peek(2)).map((e) => e.clientEventId)).toEqual(['id-1', 'id-2']);
    await again.remove(['id-1', 'id-2']);
    expect(await again.count()).toBe(1);
  });

  it(`drops the oldest beyond ${String(OUTBOX_LIMIT)} events`, async () => {
    const box = dexieOutbox(`t-${crypto.randomUUID()}`);
    for (let i = 0; i < OUTBOX_LIMIT + 2; i++) await box.add(event(i));
    expect(await box.count()).toBe(OUTBOX_LIMIT);
    expect((await box.peek(1))[0]?.clientEventId).toBe('id-2');
    // 2,002 sequential writes to fake IndexedDB: about 2 s alone, longer on a busy CI runner.
  }, 30_000);
});
