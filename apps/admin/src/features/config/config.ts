// Configuration (Admin-A10, SA-Config; 11.1, SA-04, CS-06, 7.2, NT-03): feature flags and who gets
// them, platform defaults and timeouts, the standard category list and message templates. Reads for
// everyone in the admin; changes need `admin.flags` (flags) or `admin.config` (the rest), and each
// is in the audit log. Limits are the API's, checked here first.
import { unwrap, type Schema } from '@skipa/api-client';
import { placeholdersOf, templateProblem } from '@skipa/domain/notifications';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type Flag = Schema<'FeatureFlag'>;
export type Rollout = Flag['rollout'];
export type StandardCategory = Schema<'StandardCategory'>;
export type Template = Schema<'Template'>;

export const CONFIG_TABS = ['flags', 'defaults', 'categories', 'templates'] as const;
export type ConfigTab = (typeof CONFIG_TABS)[number];
export const isConfigTab = (v: unknown): v is ConfigTab =>
  typeof v === 'string' && (CONFIG_TABS as readonly string[]).includes(v);

const KEY = ['admin', 'config'] as const;

export const flagsQuery = queryOptions({
  queryKey: [...KEY, 'flags'],
  queryFn: () => unwrap(api.GET('/v1/admin/feature-flags')),
  staleTime: 30_000,
});

export const settingsQuery = queryOptions({
  queryKey: [...KEY, 'settings'],
  queryFn: async () => toSettings(await unwrap(api.GET('/v1/admin/settings'))),
  staleTime: 30_000,
});

export const categoriesQuery = queryOptions({
  queryKey: [...KEY, 'categories'],
  queryFn: () => unwrap(api.GET('/v1/admin/standard-categories')),
  staleTime: 60_000,
});

export const templatesQuery = queryOptions({
  queryKey: [...KEY, 'templates'],
  queryFn: () => unwrap(api.GET('/v1/admin/templates')),
  staleTime: 60_000,
});

// ---------- flags ----------

/** tenancy/admin.ts reasonOf. */
export const REASON_MIN = 5;

/** "Everyone", "Nobody", "50% of shoppers at Adunni Mart", "2 branches". */
export function rolloutParts(
  flag: Flag,
  storeName: (id: string) => string | undefined,
): { kind: 'nobody' | 'everyone' | 'some'; stores: string[]; branches: number; percent?: number } {
  if (!flag.enabled) return { kind: 'nobody', stores: [], branches: 0 };
  const r = flag.rollout;
  const stores = (r.organisationIds ?? []).map((id) => storeName(id) ?? id.slice(0, 8));
  const branches = r.branchIds?.length ?? 0;
  const percent = r.percent;
  if (stores.length === 0 && branches === 0 && (percent === undefined || percent === 100))
    return { kind: 'everyone', stores, branches };
  return { kind: 'some', stores, branches, ...(percent === undefined ? {} : { percent }) };
}

export interface FlagChange {
  key: string;
  enabled: boolean;
  rollout: Rollout;
  reason: string;
}

export function useUpdateFlag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, ...body }: FlagChange) =>
      unwrap(
        api.PATCH('/v1/admin/feature-flags/{flagKey}', {
          params: { path: { flagKey: key } },
          body: { ...body, rollout: body.rollout as Record<string, never> },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'flags'] });
    },
  });
}

// ---------- settings ----------

export type Unit =
  'naira' | 'count' | 'percent' | 'days' | 'hours' | 'minutes' | 'bps' | 'tolerance';

/** The settings the API seeds, with how each is shown and edited. Unknown keys are kept as sent. */
export const DEFAULT_FIELDS = [
  { key: 'cartMaxValueKobo', unit: 'naira' },
  { key: 'cartMaxItems', unit: 'count' },
  { key: 'exitWindowMinutes', unit: 'minutes' },
  { key: 'refundHeadOfficeThresholdKobo', unit: 'naira' },
  { key: 'platformFeeBps', unit: 'bps' },
  // What a new branch's exit checks start with (gap 99); each branch can change its own.
  { key: 'priceThresholdKobo', unit: 'naira' },
  { key: 'largeBasketItems', unit: 'count' },
  { key: 'randomCheckRatePct', unit: 'percent' },
  { key: 'weightToleranceBps', unit: 'tolerance' },
  { key: 'stalePriceHours', unit: 'hours' },
] as const satisfies readonly { key: string; unit: Unit }[];

export const TIMEOUT_FIELDS = [
  { key: 'shopperIdleDays', unit: 'days' },
  { key: 'exitIdleHours', unit: 'hours' },
  { key: 'storeIdleHours', unit: 'hours' },
  { key: 'adminIdleMinutes', unit: 'minutes' },
  { key: 'adminAbsoluteHours', unit: 'hours' },
] as const satisfies readonly { key: string; unit: Unit }[];

export const RESERVE_FIELDS = [
  { key: 'emailDailyReserve', unit: 'count' },
  { key: 'chargebackReserveLowWaterKobo', unit: 'naira' },
] as const satisfies readonly { key: string; unit: Unit }[];

export type SettingsGroup = 'defaults' | 'timeouts' | 'reserves';
export const GROUP_FIELDS = {
  defaults: DEFAULT_FIELDS,
  timeouts: TIMEOUT_FIELDS,
  reserves: RESERVE_FIELDS,
} as const;

export interface Settings {
  defaults: Record<string, number>;
  timeouts: Record<string, number>;
  reserves: Record<string, number>;
}

const numbers = (v: unknown): Record<string, number> =>
  typeof v === 'object' && v !== null
    ? Object.fromEntries(
        Object.entries(v as Record<string, unknown>).filter(
          (e): e is [string, number] => typeof e[1] === 'number',
        ),
      )
    : {};

function toSettings(s: Schema<'PlatformSettings'>): Settings {
  return {
    defaults: numbers(s.defaults),
    timeouts: numbers(s.timeouts),
    reserves: {
      ...(s.emailDailyReserve === undefined ? {} : { emailDailyReserve: s.emailDailyReserve }),
      ...(s.chargebackReserveLowWaterKobo === undefined
        ? {}
        : { chargebackReserveLowWaterKobo: s.chargebackReserveLowWaterKobo }),
    },
  };
}

/** A stored value as the form edits it: naira from kobo, percent from basis points. */
export function toInput(unit: Unit, value: number | undefined): string {
  if (value === undefined) return '';
  if (unit === 'naira') return String(value / 100);
  if (unit === 'bps' || unit === 'tolerance') return String(value / 100);
  return String(value);
}

/** The form's text back to the stored value, or null when it isn't one the API takes. */
export function fromInput(key: string, unit: Unit, text: string): number | null {
  const t = text.trim().replaceAll(',', '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  if (unit === 'naira' || unit === 'bps') return Math.round(n * 100);
  // settings/service.ts: a branch's weight tolerance is at most 50%.
  if (unit === 'tolerance') return n > 50 ? null : Math.round(n * 100);
  if (!Number.isInteger(n)) return null;
  if (unit === 'percent' && n > 100) return null;
  // tenancy/admin.ts: the email reserve is 0–100 a day.
  if (key === 'emailDailyReserve' && n > 100) return null;
  return n;
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      group,
      values,
      current,
    }: {
      group: SettingsGroup;
      values: Record<string, number>;
      current: Settings;
    }) => {
      // defaults and timeouts are saved whole, so keys the form doesn't show are kept.
      const body = group === 'reserves' ? values : { [group]: { ...current[group], ...values } };
      return toSettings(await unwrap(api.PATCH('/v1/admin/settings', { body: body })));
    },
    onSuccess: (next) => {
      queryClient.setQueryData(settingsQuery.queryKey, next);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: settingsQuery.queryKey });
    },
  });
}

// ---------- standard categories ----------

export const CATEGORY_KEY = /^[a-z][a-z0-9_]{1,39}$/;

/** "Personal care" → "personal_care". */
export const keyFromName = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+|_+$/g, '')
    .slice(0, 40);

export function categoryProblem(input: { key: string; name: string }) {
  const name = input.name.trim();
  return {
    key: !CATEGORY_KEY.test(input.key.trim()),
    name: name.length < 2 || name.length > 60,
  };
}

export function useCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<StandardCategory, 'id'>) =>
      unwrap(
        api.POST('/v1/admin/standard-categories', {
          // The contract reuses StandardCategory for the body; the API makes the id.
          body: { ...input, id: crypto.randomUUID() },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: categoriesQuery.queryKey });
    },
  });
}

/** Change a standard category's name, description or check level, or retire it (never its key). */
export function useUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; patch: Schema<'StandardCategoryPatch'> }) =>
      unwrap(
        api.PATCH('/v1/admin/standard-categories/{categoryId}', {
          params: { path: { categoryId: input.id } },
          body: input.patch,
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: categoriesQuery.queryKey });
    },
  });
}

// ---------- templates ----------

export interface TemplateGroup {
  key: string;
  channel: Template['channel'];
  /** The version being sent. */
  live: Template;
  /** The newest version (may be a draft, not yet in use). */
  latest: Template;
  versions: number;
  /** Placeholders the code fills, from version 1 (the API's rule). */
  placeholders: string[];
}

/** One row per template and channel: what is sent now, and the newest version. */
export function templateGroups(rows: readonly Template[]): TemplateGroup[] {
  const groups = new Map<string, Template[]>();
  for (const r of rows) {
    const id = `${r.key}|${r.channel}`;
    groups.set(id, [...(groups.get(id) ?? []), r]);
  }
  return [...groups.values()].flatMap((versions) => {
    const sorted = [...versions].sort((a, b) => b.version - a.version);
    const latest = sorted[0];
    const first = sorted.at(-1);
    if (latest === undefined || first === undefined) return [];
    return [
      {
        key: latest.key,
        channel: latest.channel,
        live: sorted.find((v) => v.active) ?? first,
        latest,
        versions: sorted.length,
        placeholders: placeholdersOf(`${first.subject ?? ''} ${first.body}`),
      },
    ];
  });
}

/** The API's check (notifications templateProblem), or null when the text can be saved. */
export const templateCheck = (group: TemplateGroup, subject: string, body: string): string | null =>
  templateProblem({
    channel: group.channel,
    subject: group.channel === 'email' ? subject : null,
    body,
    allowed: group.placeholders,
  });

export function useSaveTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      group,
      subject,
      body,
      activate,
    }: {
      group: TemplateGroup;
      subject: string;
      body: string;
      activate: boolean;
    }) =>
      unwrap(
        api.PUT('/v1/admin/templates/{templateKey}/{channel}', {
          params: { path: { templateKey: group.key, channel: group.channel } },
          body: { ...(group.channel === 'email' ? { subject } : {}), body, activate },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: templatesQuery.queryKey });
    },
  });
}
