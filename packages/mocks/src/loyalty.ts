// Star rules (SA-Loyalty: ST-02, ST-03, ST-10), as apps/api stars/service.ts keeps them: versions,
// never edited, each with the time it starts. The rules in force are the newest that has started;
// a save must name the next version number (so two admins can't overwrite each other), keeps
// 1–10 stars a visit and 1–10 visits a store a day, and refuses bonuses and tiers (not in the MVP).
import { rulesProblem } from '@skipa/domain/stars';

export interface RulesVersion {
  version: number;
  perVisit: number;
  dailyCapPerStore: number;
  effectiveFrom: string;
}

export type LoyaltyFailure =
  | { code: 'SYS-400'; field: string; message: string }
  | { code: 'SYS-409'; message: string; expectedVersion: number };

/** Canvas SA-Loyalty: version 3 live since 16 Nov. */
function seed(): RulesVersion[] {
  return [
    { version: 2, perVisit: 1, dailyCapPerStore: 2, effectiveFrom: '2026-10-01T00:00:00.000Z' },
    { version: 3, perVisit: 1, dailyCapPerStore: 1, effectiveFrom: '2026-11-16T07:00:00.000Z' },
  ];
}

let versions = seed();

export function resetLoyalty(): void {
  versions = seed();
}

const current = (now: number) =>
  versions
    .filter((v) => Date.parse(v.effectiveFrom) <= now)
    .sort((a, b) => b.version - a.version)[0];

export const loyalty = {
  rules() {
    const v = current(Date.now());
    return {
      version: v?.version ?? 1,
      perVisit: v?.perVisit ?? 1,
      dailyCapPerStore: v?.dailyCapPerStore ?? 1,
      bonuses: [],
      tiersEnabled: false,
      ...(v && { effectiveFrom: v.effectiveFrom }),
    };
  },

  save(input: {
    version: unknown;
    perVisit: unknown;
    dailyCapPerStore: unknown;
    bonuses?: unknown;
    tiersEnabled: unknown;
    effectiveFrom?: unknown;
  }): { saved: RulesVersion; before: RulesVersion | undefined } | LoyaltyFailure {
    const perVisit = Number(input.perVisit);
    const dailyCapPerStore = Number(input.dailyCapPerStore);
    const problem = rulesProblem({
      perVisit,
      dailyCapPerStore,
      tiersEnabled: input.tiersEnabled === true,
    });
    if (problem === 'tiers_off')
      return {
        code: 'SYS-400',
        field: 'tiersEnabled',
        message: 'tiers are not part of the MVP (ST-10)',
      };
    if (problem !== null) {
      const field = problem === 'per_visit' ? 'perVisit' : 'dailyCapPerStore';
      return { code: 'SYS-400', field, message: `${field} must be 1–10` };
    }
    if (Array.isArray(input.bonuses) && input.bonuses.length > 0)
      return { code: 'SYS-400', field: 'bonuses', message: 'bonuses are not part of the MVP' };
    const now = Date.now();
    const effectiveFrom =
      typeof input.effectiveFrom === 'string' ? Date.parse(input.effectiveFrom) : now;
    if (Number.isNaN(effectiveFrom) || effectiveFrom < now - 60_000)
      return {
        code: 'SYS-400',
        field: 'effectiveFrom',
        message: 'new rules cannot start in the past',
      };
    const latest = [...versions].sort((a, b) => b.version - a.version)[0];
    const next = (latest?.version ?? 1) + 1;
    if (input.version !== next)
      return {
        code: 'SYS-409',
        message: `the next rules version is ${String(next)}`,
        expectedVersion: next,
      };
    const saved: RulesVersion = {
      version: next,
      perVisit,
      dailyCapPerStore,
      effectiveFrom: new Date(effectiveFrom).toISOString(),
    };
    versions.push(saved);
    return { saved, before: latest };
  },
};
