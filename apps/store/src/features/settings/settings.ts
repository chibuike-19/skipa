// Settings (SD-Settings): a branch's settings (flagging rules, random checks, limits, payment
// channels), its entrance QR codes and signs, and the signed-in person's alert channels. Values and
// their allowed ranges come from @skipa/domain/settings, the same rules the API checks (CS-06).
import { ApiError, unwrap, type Schema } from '@skipa/api-client';
import { formatNaira, kobo, nairaDecimal, parseNaira } from '@skipa/domain/money';
import {
  SETTING_RULES,
  validateSettings,
  type SettingKey,
  type SettingProblem,
  type SettingValues,
} from '@skipa/domain/settings';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type BranchSettings = Schema<'BranchSettings'>;
export type QrCode = Schema<'QrCode'>;
export type Preference = Schema<'NotificationPreference'>;
export type { SettingKey, SettingValues };

const KEY = ['store', 'settings'] as const;

export const settingsQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...KEY, 'branch', branchId],
    queryFn: () =>
      unwrap(api.GET('/v1/store/branches/{branchId}/settings', { params: { path: { branchId } } })),
    staleTime: 0,
  });

export const qrCodesQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...KEY, 'qr', branchId],
    queryFn: () =>
      unwrap(api.GET('/v1/store/branches/{branchId}/qr-codes', { params: { path: { branchId } } })),
    staleTime: 0,
  });

/** Each payment channel's last 7 days at a branch (gap 35, PY-11). */
export const paymentChannelsQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...KEY, 'channels', branchId],
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/branches/{branchId}/payment-channels', {
          params: { path: { branchId } },
        }),
      ),
  });

/** What a QR code's printed sign shows (gap 37): the dashboard draws it; not counted as printed. */
export const qrSignQuery = (qrCodeId: string) =>
  queryOptions({
    queryKey: [...KEY, 'qr-sign', qrCodeId],
    queryFn: () =>
      unwrap(api.GET('/v1/store/qr-codes/{qrCodeId}/sign', { params: { path: { qrCodeId } } })),
  });

export const preferencesQuery = () =>
  queryOptions({
    queryKey: [...KEY, 'preferences'],
    queryFn: () => unwrap(api.GET('/v1/me/notification-preferences')),
    staleTime: 0,
  });

// ---- fields --------------------------------------------------------------------------------------

/** How a setting is typed: a switch, naira, a whole number, a percentage held in basis points. */
export type FieldKind = 'toggle' | 'naira' | 'int' | 'percent' | 'rate';

export const KIND: Record<SettingKey, FieldKind> = {
  ruleExtraChecksEnabled: 'toggle',
  rulePriceThresholdEnabled: 'toggle',
  priceThresholdKobo: 'naira',
  ruleItemCountEnabled: 'toggle',
  largeBasketItems: 'int',
  ruleBasketValueEnabled: 'toggle',
  basketValueThresholdKobo: 'naira',
  rulePreviousMismatchEnabled: 'toggle',
  randomCheckRatePct: 'rate',
  weightToleranceBps: 'percent',
  cartMaxValueKobo: 'naira',
  cartMaxItems: 'int',
  exitWindowMinutes: 'int',
  sessionTimeoutMinutes: 'int',
  exitSessionIdleHours: 'int',
  refundHeadOfficeThresholdKobo: 'naira',
  supportFirstReplyMinutes: 'int',
  stalePriceHours: 'int',
  channelCardEnabled: 'toggle',
  channelTransferEnabled: 'toggle',
  channelUssdEnabled: 'toggle',
};

/** A draft value: switches as booleans, everything else as the text in its field. */
export type Draft = Partial<Record<SettingKey, string | boolean>>;

/** 2500000 kobo → "25000"; 1250 kobo → "12.50". */
function nairaText(amount: number): string {
  return amount % 100 === 0 ? String(amount / 100) : nairaDecimal(kobo(amount));
}

/** The text a field starts with. */
export function toDraft(key: SettingKey, value: number | boolean | undefined): string | boolean {
  if (typeof value === 'boolean') return value;
  if (value === undefined) return '';
  switch (KIND[key]) {
    case 'naira':
      return nairaText(value);
    case 'percent':
      return String(value / 100);
    default:
      return String(value);
  }
}

/** "2.5" → 250 basis points; null when it isn't a percentage with at most two decimals. */
function parsePercent(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (m === null) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}

/** A field's value as the API takes it, or null when the text can't be read. */
export function fromDraft(key: SettingKey, draft: string | boolean): number | boolean | null {
  if (typeof draft === 'boolean') return draft;
  const text = draft.trim();
  switch (KIND[key]) {
    case 'naira':
      try {
        return parseNaira(text);
      } catch {
        return null;
      }
    case 'percent':
      return parsePercent(text);
    default:
      return /^\d+$/.test(text) ? Number(text) : null;
  }
}

/** How a value reads in the confirmation ("₦25,000", "3%", "15", "On"). */
export function display(
  key: SettingKey,
  value: number | boolean | undefined,
  words: { on: string; off: string },
): string {
  if (value === undefined) return '—';
  if (typeof value === 'boolean') return value ? words.on : words.off;
  switch (KIND[key]) {
    case 'naira':
      return formatNaira(kobo(value));
    case 'percent':
    case 'rate':
      return `${KIND[key] === 'percent' ? value / 100 : value}%`;
    default:
      return value.toLocaleString('en-NG');
  }
}

/** A setting's allowed range as it reads ("₦1,000", "₦1,000,000"), for int, naira and percent. */
export function range(key: SettingKey): { min: string; max: string } | null {
  const rule: { kind: string; min?: number; max?: number } = SETTING_RULES[key];
  if (rule.kind !== 'int' || rule.min === undefined || rule.max === undefined) return null;
  return {
    min: display(key, rule.min, { on: '', off: '' }),
    max: display(key, rule.max, { on: '', off: '' }),
  };
}

export type FieldError = 'unreadable' | 'range' | 'no_channel';

/**
 * The changes in a draft (only values that differ from what is saved), and what is wrong with
 * them by the API's rules (validateSettings).
 */
export function changesOf(
  saved: BranchSettings,
  draft: Draft,
): {
  changes: BranchSettings;
  errors: Partial<Record<SettingKey | 'channels', FieldError>>;
} {
  const changes: Partial<Record<SettingKey, number | boolean>> = {};
  const errors: Partial<Record<SettingKey | 'channels', FieldError>> = {};
  for (const [key, text] of Object.entries(draft) as [SettingKey, string | boolean][]) {
    const value = fromDraft(key, text);
    if (value === null) {
      errors[key] = 'unreadable';
      continue;
    }
    if (value !== saved[key]) changes[key] = value;
  }
  // Values the API refuses (a rate it doesn't offer) come back from validateSettings below.
  const typed = changes as BranchSettings;
  const result = {
    channelCardEnabled: typed.channelCardEnabled ?? saved.channelCardEnabled ?? true,
    channelTransferEnabled: typed.channelTransferEnabled ?? saved.channelTransferEnabled ?? true,
    channelUssdEnabled: typed.channelUssdEnabled ?? saved.channelUssdEnabled ?? true,
  };
  for (const p of validateSettings(typed, result))
    errors[p.field] = p.field === 'channels' ? 'no_channel' : 'range';
  return { changes: typed, errors };
}

/** SYS-400 from the API: the settings it refused (details.problems). */
export function serverProblems(error: unknown): SettingProblem[] {
  if (!(error instanceof ApiError) || error.code !== 'SYS-400') return [];
  const problems = error.details.problems;
  return Array.isArray(problems) ? (problems as SettingProblem[]) : [];
}

// ---- actions -------------------------------------------------------------------------------------

export function useSaveSettings(branchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { settings: BranchSettings; reason: string }) =>
      unwrap(
        api.PATCH('/v1/store/branches/{branchId}/settings', {
          params: { path: { branchId } },
          body: input,
        }),
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(settingsQuery(branchId).queryKey, saved);
    },
  });
}

export function useAddQrCode(branchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (locationLabel: string) =>
      unwrap(
        api.POST('/v1/store/branches/{branchId}/qr-codes', {
          params: { path: { branchId } },
          body: { locationLabel },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: qrCodesQuery(branchId).queryKey });
    },
  });
}

/** Save a file the browser holds (a sign PDF) under a name. */
function saveFile(blob: Blob, name: string): void {
  if (typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}

export function useDownloadSign(branchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (qr: QrCode) => {
      const blob = await unwrap(
        api.GET('/v1/store/qr-codes/{qrCodeId}/sign.pdf', {
          params: { path: { qrCodeId: qr.id } },
          parseAs: 'blob',
        }),
      );
      saveFile(blob, `${qr.code}.pdf`);
    },
    // The API counts each sign it renders; show the count without reading the list again.
    onSuccess: (_done, qr) => {
      queryClient.setQueryData(qrCodesQuery(branchId).queryKey, (list) =>
        list?.map((x) =>
          x.id === qr.id
            ? {
                ...x,
                signsPrinted: (x.signsPrinted ?? 0) + 1,
                lastPrintedAt: new Date().toISOString(),
              }
            : x,
        ),
      );
    },
  });
}

export function useSavePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (rows: Preference[]) =>
      unwrap(api.PUT('/v1/me/notification-preferences', { body: rows })),
    onSuccess: (saved) => {
      queryClient.setQueryData(preferencesQuery().queryKey, saved);
    },
  });
}
