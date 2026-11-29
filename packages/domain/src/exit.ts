// The exit plan decided when an order becomes Paid (EX-07, AD §6.5): which rules flag it for a
// check, and whether it is one of the branch's random checks. Pure: the API supplies the branch
// settings in force, the shopper's history and a CSPRNG.

export const RANDOM_RATES = [1, 2, 5, 10, 15, 20] as const;
export type RandomRate = (typeof RANDOM_RATES)[number];

export type FlagRule =
  'extra_checks' | 'price_threshold' | 'item_count' | 'basket_value' | 'previous_mismatch';

export type FlagReason = { rule: FlagRule; orderItemId?: string };

export interface PlanItem {
  id: string;
  checkLevel: 'standard' | 'extra';
  extraChecks: boolean;
  unitPriceKobo: number;
  quantity: number;
  weightGrams: number;
}

export interface FlagRules {
  extraChecks: boolean;
  priceThreshold: { enabled: boolean; kobo: number };
  itemCount: { enabled: boolean; largeBasketItems: number };
  basketValue: { enabled: boolean; kobo: number };
  previousMismatch: boolean;
}

/** Why the receipt is flagged by the branch's rules (6.3); empty means not flagged by rules. */
export function flagReasons(
  items: readonly PlanItem[],
  rules: FlagRules,
  history: { recentMismatch: boolean },
): FlagReason[] {
  const reasons: FlagReason[] = [];
  for (const item of items) {
    // CT-03/CT-04: an extra-checks category or product is always looked at.
    if (rules.extraChecks && (item.checkLevel === 'extra' || item.extraChecks))
      reasons.push({ rule: 'extra_checks', orderItemId: item.id });
    if (rules.priceThreshold.enabled && item.unitPriceKobo >= rules.priceThreshold.kobo)
      reasons.push({ rule: 'price_threshold', orderItemId: item.id });
  }
  const itemCount = items.reduce((n, i) => n + i.quantity, 0);
  const total = items.reduce((n, i) => n + i.unitPriceKobo * i.quantity, 0);
  if (rules.itemCount.enabled && itemCount > rules.itemCount.largeBasketItems)
    reasons.push({ rule: 'item_count' });
  if (rules.basketValue.enabled && total > rules.basketValue.kobo)
    reasons.push({ rule: 'basket_value' });
  if (rules.previousMismatch && history.recentMismatch) reasons.push({ rule: 'previous_mismatch' });
  return reasons;
}

export function expectedWeightGrams(items: readonly PlanItem[]): number {
  return items.reduce((n, i) => n + i.weightGrams * i.quantity, 0);
}

/**
 * Stratified random checks: each block of receipts holds exactly k random checks at positions
 * chosen by a CSPRNG, so the rate holds over any window while positions stay unpredictable.
 * Blocks are 200/rate receipts with k = 2 (1% → 200, 20% → 10); 15% is 40 receipts with k = 6.
 */
export function blockShape(rate: RandomRate): { size: number; picks: number } {
  if (rate === 15) return { size: 40, picks: 6 };
  return { size: 200 / rate, picks: 2 };
}

/** `randomInt(max)` returns an integer in [0, max), e.g. node:crypto's randomInt. */
export function newBlock(rate: RandomRate, randomInt: (max: number) => number): number[] {
  const { size, picks } = blockShape(rate);
  // Partial Fisher–Yates: the first `picks` entries are a uniform random subset.
  const positions = Array.from({ length: size }, (_, i) => i);
  for (let i = 0; i < picks; i++) {
    const j = i + randomInt(size - i);
    [positions[i], positions[j]] = [positions[j] as number, positions[i] as number];
  }
  return positions.slice(0, picks).sort((a, b) => a - b);
}

export interface BlockState {
  rate: RandomRate;
  size: number;
  positions: number[];
  next: number;
}

/**
 * Take the next receipt's place in the branch's block. A finished block, or a rate change (EX-11),
 * starts a new block.
 */
export function drawRandomCheck(
  state: BlockState | undefined,
  rate: RandomRate,
  randomInt: (max: number) => number,
): { selected: boolean; state: BlockState } {
  let current = state;
  if (current?.rate !== rate || current.next >= current.size)
    current = { rate, size: blockShape(rate).size, positions: newBlock(rate, randomInt), next: 0 };
  const selected = current.positions.includes(current.next);
  return { selected, state: { ...current, next: current.next + 1 } };
}
