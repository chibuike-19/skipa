// The checks this phone is working on (EX-01–07): each lookup's decision, the lines ticked, the
// weight typed, and how it ended. Kept in memory for the shift only: there is no offline queue
// (D-16), and nothing about a check outlives the tab. The API stays the record (every result is
// saved by the request that made it); this lets the screens move between result, checklist, weigh
// and mismatch, and keeps ticks while checks are paused for the connection.
import type { Schema } from '@skipa/api-client';
import { useSyncExternalStore } from 'react';

export type Decision = Schema<'ExitDecision'>;
export type DecisionItem = NonNullable<Decision['items']>[number];
export type WeightResult = Schema<'WeightResult'>;

export type Outcome = 'clear' | 'match' | 'mismatch' | 'invalid';

export interface CheckState {
  decision: Decision;
  /** Lines the checker must tick: the flagged ones, or every line on a full check (6.4, EX-04). */
  required: Set<string>;
  ticked: Set<string>;
  /** Why every line must be ticked, if it must. */
  fullCheck: 'random' | 'weight' | null;
  /** The reading typed in, in grams, and what the API said about it. */
  weight: { grams: number; result: WeightResult } | null;
  outcome: Outcome | null;
  /** When this phone got the result (the last-check strip). */
  at: Date;
}

export interface LastCheck {
  receiptNumber: string | null;
  outcome: Outcome | 'open';
  at: Date;
}

const checks = new Map<string, CheckState>();
let last: LastCheck | null = null;
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
  version += 1;
  for (const l of listeners) l();
}

function summarise(check: CheckState): LastCheck {
  return {
    receiptNumber: check.decision.receipt?.receiptNumber ?? null,
    outcome: check.outcome ?? 'open',
    at: check.at,
  };
}

export const checkStore = {
  /** A lookup's answer. Clear and invalid results are already recorded by the API (EX-02). */
  add(decision: Decision, at = new Date()): CheckState {
    const items = decision.items ?? [];
    const random = decision.randomCheck === true;
    const required = new Set(items.filter((i) => random || i.flagged).map((i) => i.orderItemId));
    const check: CheckState = {
      decision,
      required,
      ticked: new Set(),
      fullCheck: random ? 'random' : null,
      weight: null,
      outcome:
        decision.decision === 'clear'
          ? 'clear'
          : decision.decision === 'invalid'
            ? 'invalid'
            : null,
      at,
    };
    checks.set(decision.checkId, check);
    last = summarise(check);
    changed();
    return check;
  },

  get: (checkId: string): CheckState | undefined => checks.get(checkId),

  tick(checkId: string, orderItemId: string, on: boolean): void {
    const check = checks.get(checkId);
    if (check === undefined) return;
    if (on) check.ticked.add(orderItemId);
    else check.ticked.delete(orderItemId);
    changed();
  },

  /** The scale reading (EX-04). Outside the tolerance every line becomes a must-tick. */
  weighed(checkId: string, grams: number, result: WeightResult): void {
    const check = checks.get(checkId);
    if (check === undefined) return;
    check.weight = { grams, result };
    if (result.requiresFullCheck) {
      check.fullCheck = 'weight';
      for (const i of check.decision.items ?? []) check.required.add(i.orderItemId);
    }
    changed();
  },

  /** The API recorded the result (completeCheck). */
  finish(checkId: string, outcome: 'match' | 'mismatch'): void {
    const check = checks.get(checkId);
    if (check === undefined) return;
    check.outcome = outcome;
    check.at = new Date();
    last = summarise(check);
    changed();
  },

  last: (): LastCheck | null => last,

  /** Hand over or sign out: the next checker starts clean. */
  clear(): void {
    checks.clear();
    last = null;
    changed();
  },
};

/** Every required line is ticked (6.4: "All match" unlocks). */
export function allTicked(check: CheckState): boolean {
  for (const id of check.required) if (!check.ticked.has(id)) return false;
  return true;
}

/** Re-renders when any check changes. */
export function useChecks(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => version,
  );
}
