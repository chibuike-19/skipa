// Branding (SA-Branding: BR-09) and Loyalty (SA-Loyalty: ST-02, ST-03, ST-10) for the Skipa team.
//
// Branding: every store's published look (listAllBranding), its changes from the audit log
// (`branding.publish` and `branding.reset`: the API has no branding history list for the Skipa
// team), and a reset to Skipa's default look with a logged reason (resetBranding, admin.stores).
//
// Loyalty: the star rules in force (getLoyalty) and a new rules version (saveLoyalty,
// admin.config). The API keeps 1–10 stars a visit and 1–10 rewarded visits a store a day; bonuses
// and tiers are refused in the MVP (ST-10), so they are shown as off.
import { unwrap, type Schema } from '@skipa/api-client';
import { deriveSlots } from '@skipa/domain/contrast';
import { rulesProblem } from '@skipa/domain/stars';
import type { BrandColours } from '@skipa/ui';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type BrandingVersion = Schema<'BrandingVersion'>;
export type AuditEntry = Schema<'AuditEntry'>;
export type LoyaltyRules = Schema<'LoyaltyRules'>;

const KEY = ['admin', 'brand'] as const;

export const brandingQuery = queryOptions({
  queryKey: [...KEY, 'branding'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/branding')),
  staleTime: 30_000,
});

/** The branding actions the change lists show: publishes and resets (not draft saves). */
export const BRANDING_ACTIONS = ['branding.publish', 'branding.reset'] as const;

/** Changes shown: the newest this many, all stores or one. */
export const CHANGES_SHOWN = 20;

/**
 * Publishes and resets, newest first, from the audit log: all stores, or one store's history.
 * One page of each action is enough for the newest few; older entries are in the audit log.
 */
export const brandingChangesQuery = (organisationId: string | null) =>
  queryOptions({
    queryKey: [...KEY, 'changes', organisationId] as const,
    queryFn: async () => {
      const pages = await Promise.all(
        BRANDING_ACTIONS.map((action) =>
          unwrap(
            api.GET('/v1/admin/audit-log', {
              params: {
                query: { action, ...(organisationId === null ? {} : { organisationId }) },
              },
            }),
          ),
        ),
      );
      return pages
        .flatMap((p) => p.data)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
        .slice(0, CHANGES_SHOWN);
    },
    staleTime: 30_000,
  });

/**
 * The brand slots of a published version: the server's contrast-checked tokens, with the slots it
 * leaves out derived from its two colours by the same code (domain contrast).
 */
export function brandColours(v: BrandingVersion): BrandColours {
  const k = v.tokens;
  const d = deriveSlots(k.primary, k.accent);
  return {
    primary: k.primary,
    primaryHover: k.primaryHover ?? d.primaryHover,
    primaryPressed: k.primaryPressed ?? d.primaryPressed,
    onPrimary: k.onPrimary,
    primaryText: k.primaryText,
    primarySubtle: k.primarySubtle ?? d.primarySubtle,
    accent: k.accent,
    onAccent: k.onAccent,
    accentSubtle: k.accentSubtle ?? d.accentSubtle,
  };
}

/** "9.1": a contrast ratio to one decimal. */
export const ratioText = (ratio: number): string =>
  ratio.toLocaleString('en-NG', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The lowest contrast ratio of a published version's pairs (all pass: it was published). */
export function lowestRatio(v: BrandingVersion): number | null {
  const ratios = v.contrast.pairs.map((p) => p.ratio);
  return ratios.length === 0 ? null : Math.min(...ratios);
}

export const hasLogo = (v: BrandingVersion): boolean =>
  (v.tokens.logoWideUrl ?? v.tokens.logoSquareUrl ?? null) !== null;

/** A publish's after: { version, changed: field names }; a reset's before: { version }. */
export function versionOf(entry: AuditEntry): number | null {
  const side = (entry.action === 'branding.reset' ? entry.before : entry.after) as Record<
    string,
    unknown
  > | null;
  const v = side?.version;
  return typeof v === 'number' ? v : null;
}

export function changedFields(entry: AuditEntry): string[] {
  const changed: unknown = (entry.after as Record<string, unknown> | null)?.changed;
  if (!Array.isArray(changed)) return [];
  return (changed as unknown[]).filter((c): c is string => typeof c === 'string');
}

/** Reasons the API takes for a reset (SwitchOff schema). */
export const RESET_REASON = { min: 3, max: 300 } as const;

export function useResetBranding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ organisationId, reason }: { organisationId: string; reason: string }) =>
      unwrap(
        api.POST('/v1/admin/organisations/{organisationId}/branding/reset', {
          params: { path: { organisationId } },
          body: { reason },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });
}

// ---------- loyalty ----------

export const loyaltyQuery = queryOptions({
  queryKey: [...KEY, 'loyalty'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/loyalty')),
  staleTime: 30_000,
});

/** What the API accepts for each number (domain rulesProblem). */
export const RULE_LIMITS = { min: 1, max: 10 } as const;

export type RuleField = 'perVisit' | 'dailyCapPerStore';

/** The field a draft breaks, checked with the API's own rule; null when it can be saved. */
export function ruleProblem(draft: {
  perVisit: number;
  dailyCapPerStore: number;
}): RuleField | null {
  const problem = rulesProblem({ ...draft, tiersEnabled: false });
  if (problem === 'per_visit') return 'perVisit';
  if (problem === 'daily_cap') return 'dailyCapPerStore';
  return null;
}

export function useSaveLoyalty() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (rules: { version: number; perVisit: number; dailyCapPerStore: number }) =>
      unwrap(
        api.PUT('/v1/admin/loyalty', {
          // Bonuses and tiers stay off in the MVP (ST-10); the rules start now.
          body: { ...rules, bonuses: [], tiersEnabled: false },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'loyalty'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });
}
