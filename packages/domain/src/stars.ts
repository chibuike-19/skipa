// Stars (PRD 5.10, ST-01–10, AD §6.13). A registered shopper earns stars for a visit once they
// have paid and walked out with a clear or matching exit check (none after a mismatch), capped
// per store per WAT day. Stars are a ledger: the balance is the sum, and a refund paid or a
// chargeback lost adds a reversal row. Tiers are stored but off (ST-10). Pure: no I/O.

export type StarReason =
  'visit' | 'bonus' | 'refund_reversal' | 'chargeback_reversal' | 'guest_claim' | 'adjustment';

export interface StarRules {
  version: number;
  perVisit: number;
  dailyCapPerStore: number;
  bonuses: Record<string, unknown>[];
  tiersEnabled: boolean;
}

/** Rules v1 (seeded too): 1 star a visit, at most 1 a store a day. Used when none are stored. */
export const DEFAULT_RULES: StarRules = {
  version: 1,
  perVisit: 1,
  dailyCapPerStore: 1,
  bonuses: [],
  tiersEnabled: false,
};

/** ST-07: guests who register can claim visits from the same phone in the last 30 days. */
export const GUEST_CLAIM_DAYS = 30;

/** ST-01: only a clear or matching exit earns stars; a mismatch or an abandoned check does not. */
export function earnsStars(exitResult: string | null): boolean {
  return exitResult === 'clear' || exitResult === 'match';
}

/** ST-03: how many stars this visit adds, given what the shopper already earned there today. */
export function starsForVisit(rules: StarRules, earnedTodayAtStore: number): number {
  const room = rules.dailyCapPerStore * rules.perVisit - earnedTodayAtStore;
  return Math.max(0, Math.min(rules.perVisit, room));
}

/** ST-06: the reversal for an order is minus what it still holds; nothing if it holds nothing. */
export function reversalFor(netForOrder: number): number {
  return netForOrder > 0 ? -netForOrder : 0;
}

export type RulesProblem = 'per_visit' | 'daily_cap' | 'tiers_off';

/** Super admin edits (ST-02): small whole numbers; tiers stay off in the MVP (ST-10). */
export function rulesProblem(rules: Omit<StarRules, 'version' | 'bonuses'>): RulesProblem | null {
  if (!Number.isInteger(rules.perVisit) || rules.perVisit < 1 || rules.perVisit > 10)
    return 'per_visit';
  if (
    !Number.isInteger(rules.dailyCapPerStore) ||
    rules.dailyCapPerStore < 1 ||
    rules.dailyCapPerStore > 10
  )
    return 'daily_cap';
  if (rules.tiersEnabled) return 'tiers_off';
  return null;
}
