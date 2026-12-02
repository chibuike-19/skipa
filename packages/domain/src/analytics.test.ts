import { describe, expect, it } from 'vitest';

import {
  cleanProperties,
  distinctIdOf,
  forwardDecision,
  occurredAtProblem,
  userAgentClass,
} from './analytics.ts';

describe('cleanProperties (AN-03, AN-06)', () => {
  it("keeps the plan's plain values and drops the rest", () => {
    expect(
      cleanProperties(
        {
          tab: 'stores',
          result_count: 4,
          email: 'a@b.c',
          nested: { a: 1 },
          query_type: 'x'.repeat(300),
        },
        ['tab', 'result_count', 'query_type', 'nested'],
      ),
    ).toEqual({
      kept: { tab: 'stores', result_count: 4, query_type: 'x'.repeat(200) },
      dropped: ['email', 'nested'],
    });
  });
});

describe('occurredAtProblem', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  it('allows a little skew and a week of outbox', () => {
    expect(occurredAtProblem(new Date('2026-12-02T10:04:00Z'), now)).toBeNull();
    expect(occurredAtProblem(new Date('2026-12-02T10:06:00Z'), now)).toBe(
      'occurredAt is in the future',
    );
    expect(occurredAtProblem(new Date('2026-11-24T10:00:00Z'), now)).toBe(
      'occurredAt is more than 7 days old',
    );
  });
});

describe('userAgentClass', () => {
  it('classes the device and browser without model strings', () => {
    expect(
      userAgentClass(
        'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0 Mobile Safari/537.36',
      ),
    ).toEqual({ device: 'mobile', browser: 'samsung' });
    expect(
      userAgentClass(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({ device: 'mobile', browser: 'safari' });
    expect(userAgentClass(undefined)).toEqual({ device: null, browser: null });
  });
});

describe('forwarding to PostHog (AN-07)', () => {
  it('counts the shopper first, and samples only client events over the cap', () => {
    expect(distinctIdOf({ shopperId: null, deviceId: 'd', userId: 'u' })).toBe('d');
    const base = { monthCount: 900_000, monthlyCap: 900_000 };
    expect(forwardDecision({ ...base, source: 'server', id: 'x' })).toBe(true);
    expect(forwardDecision({ ...base, monthCount: 10, source: 'client', id: 'x' })).toBe(true);
    const sampled = Array.from({ length: 1_000 }, (_, i) =>
      forwardDecision({ ...base, source: 'client', id: `0193a1f2-${String(i)}` }),
    ).filter(Boolean).length;
    expect(sampled).toBeGreaterThan(50);
    expect(sampled).toBeLessThan(150);
  });
});
