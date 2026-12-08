// Branding (SD-Branding, BR-01–09): the store's draft, live version and history; the editor's form;
// contrast from @skipa/domain/contrast, the code the API runs when it saves and publishes (BR-04),
// so the editor's warnings and suggested shades match the server's; and saving, uploading,
// publishing and restoring. Head office (`branding.publish`) changes it; managers read it.
import { ApiError, idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import {
  contrastRatio,
  contrastReport,
  deriveSlots,
  isHex,
  WHITE,
  type BrandSlots,
  type ContrastReport,
} from '@skipa/domain/contrast';
import type { ContrastResult } from '@skipa/ui';
import { color } from '@skipa/tokens';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import { api } from '../../api.ts';

export type BrandingVersion = Schema<'BrandingVersion'>;
export type BrandingDraft = Schema<'BrandingDraft'>;
export type UploadedAsset = Schema<'UploadedAsset'>;

const KEY = ['store', 'branding'] as const;

export const brandingQuery = () =>
  queryOptions({
    queryKey: KEY,
    queryFn: () => unwrap(api.GET('/v1/store/branding')),
    staleTime: 0,
  });

/** Skipa's own colours (tokens.css v1.1): what shoppers see before a store brands. */
export const SKIPA_COLOURS = {
  primary: color['skipa-primary'],
  accent: color['skipa-accent'],
} as const;

export interface Versions {
  draft: BrandingVersion | undefined;
  live: BrandingVersion | undefined;
  /** Every version but the draft, newest first. */
  history: BrandingVersion[];
}

export function sortVersions(list: readonly BrandingVersion[]): Versions {
  const sorted = [...list].sort((a, b) => b.version - a.version);
  return {
    draft: sorted.find((v) => v.status === 'draft'),
    live: sorted.find((v) => v.status === 'published'),
    history: sorted.filter((v) => v.status !== 'draft'),
  };
}

// ---- the form ------------------------------------------------------------------------------------

export const IMAGE_SLOTS = ['logoSquare', 'logoWide', 'cover'] as const;
export type ImageSlot = (typeof IMAGE_SLOTS)[number];

/** The API's asset kinds and their size limits after compression (branding/images.ts, BR-05). */
export const IMAGE_KIND: Record<ImageSlot, 'logo_square' | 'logo_wide' | 'cover'> = {
  logoSquare: 'logo_square',
  logoWide: 'logo_wide',
  cover: 'cover',
};
export const IMAGE_LIMIT_BYTES: Record<ImageSlot, number> = {
  logoSquare: 50_000,
  logoWide: 50_000,
  cover: 150_000,
};
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'] as const;

export interface FormImage {
  assetId: string;
  url: string | null;
  /** Set for an image uploaded in this visit: its file name, size before and after. */
  upload?: { name: string; originalBytes: number; bytes: number };
  /** The saved image's name and size (`BrandingVersion.images`); null for older uploads. */
  file?: { name: string | null; bytes: number | null };
}

export interface BrandForm {
  displayName: string;
  primaryColor: string;
  accentColor: string;
  logoSquare: FormImage | null;
  logoWide: FormImage | null;
  cover: FormImage | null;
  welcomeMessage: string;
  receiptHeader: string;
  receiptFooter: string;
}

/** The API's limits (branding/service.ts). */
export const LIMITS = {
  displayName: { min: 2, max: 60 },
  welcomeMessage: 140,
  receiptHeader: 200,
  receiptFooter: 300,
} as const;

const image = (
  id: string | null | undefined,
  url: string | null | undefined,
  saved: Schema<'BrandImage'> | null | undefined,
): FormImage | null =>
  id === null || id === undefined
    ? null
    : {
        assetId: id,
        url: url ?? null,
        ...(saved?.assetId === id && { file: { name: saved.fileName, bytes: saved.bytes } }),
      };

/** The editor starts from the draft, else the live version, else Skipa's colours. */
export function formOf(version: BrandingVersion | undefined): BrandForm {
  if (version === undefined)
    return {
      displayName: '',
      primaryColor: SKIPA_COLOURS.primary,
      accentColor: SKIPA_COLOURS.accent,
      logoSquare: null,
      logoWide: null,
      cover: null,
      welcomeMessage: '',
      receiptHeader: '',
      receiptFooter: '',
    };
  const { draft, tokens, images } = version;
  return {
    displayName: draft.displayName,
    primaryColor: draft.primaryColor,
    accentColor: draft.accentColor,
    logoSquare: image(draft.logoSquareAssetId, tokens.logoSquareUrl, images?.logoSquare),
    logoWide: image(draft.logoWideAssetId, tokens.logoWideUrl, images?.logoWide),
    cover: image(draft.coverAssetId, tokens.coverUrl, images?.cover),
    welcomeMessage: draft.welcomeMessage ?? '',
    receiptHeader: draft.receiptHeader ?? '',
    receiptFooter: draft.receiptFooter ?? '',
  };
}

/** Optional text as the API stores it: trimmed, absent when empty. */
const text = (value: string | undefined) => {
  const t = value?.trim() ?? '';
  return t === '' ? undefined : t;
};

/**
 * The whole draft (PUT replaces it). Links and the QR sign design aren't edited here, so they are
 * sent back as they are.
 */
export function draftOf(form: BrandForm, base: BrandingDraft | undefined): BrandingDraft {
  const welcomeMessage = text(form.welcomeMessage);
  const receiptHeader = text(form.receiptHeader);
  const receiptFooter = text(form.receiptFooter);
  return {
    displayName: form.displayName.trim(),
    primaryColor: form.primaryColor.trim().toUpperCase(),
    accentColor: form.accentColor.trim().toUpperCase(),
    logoSquareAssetId: form.logoSquare?.assetId ?? null,
    logoWideAssetId: form.logoWide?.assetId ?? null,
    coverAssetId: form.cover?.assetId ?? null,
    ...(welcomeMessage === undefined ? {} : { welcomeMessage }),
    ...(receiptHeader === undefined ? {} : { receiptHeader }),
    ...(receiptFooter === undefined ? {} : { receiptFooter }),
    socialLinks: base?.socialLinks ?? {},
    qrSignDesign: base?.qrSignDesign ?? {},
  };
}

export type FormField =
  | 'displayName'
  | 'primaryColor'
  | 'accentColor'
  | 'welcomeMessage'
  | 'receiptHeader'
  | 'receiptFooter';

/** What the API would refuse, checked first so the person sees it by the field. */
export function problemsOf(form: BrandForm): Partial<Record<FormField, 'length' | 'colour'>> {
  const out: Partial<Record<FormField, 'length' | 'colour'>> = {};
  const name = form.displayName.trim().length;
  if (name < LIMITS.displayName.min || name > LIMITS.displayName.max) out.displayName = 'length';
  if (!isColour(form.primaryColor)) out.primaryColor = 'colour';
  if (!isColour(form.accentColor)) out.accentColor = 'colour';
  for (const f of ['welcomeMessage', 'receiptHeader', 'receiptFooter'] as const)
    if (form[f].trim().length > LIMITS[f]) out[f] = 'length';
  return out;
}

/** "#7a1f4a" or "#7A1F4A"; the form upper-cases it before sending. */
export const isColour = (value: string) =>
  /^#[0-9A-Fa-f]{6}$/.test(value.trim()) && isHex(value.trim());

// ---- what changed --------------------------------------------------------------------------------

export type ChangeKey =
  'name' | 'colours' | 'logoSquare' | 'logoWide' | 'cover' | 'welcome' | 'receipt' | 'other';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The parts of `next` that differ from `previous`. */
export function changesBetween(next: BrandingDraft, previous: BrandingDraft): ChangeKey[] {
  // In the order of the form: name and logos, colours, welcome and cover, receipts.
  const out: ChangeKey[] = [];
  if (!same(next.displayName, previous.displayName)) out.push('name');
  if (!same(next.logoSquareAssetId, previous.logoSquareAssetId)) out.push('logoSquare');
  if (!same(next.logoWideAssetId, previous.logoWideAssetId)) out.push('logoWide');
  if (
    !same(next.primaryColor, previous.primaryColor) ||
    !same(next.accentColor, previous.accentColor)
  )
    out.push('colours');
  if (!same(text(next.welcomeMessage), text(previous.welcomeMessage))) out.push('welcome');
  if (!same(next.coverAssetId, previous.coverAssetId)) out.push('cover');
  if (
    !same(text(next.receiptHeader), text(previous.receiptHeader)) ||
    !same(text(next.receiptFooter), text(previous.receiptFooter))
  )
    out.push('receipt');
  if (
    !same(next.socialLinks ?? {}, previous.socialLinks ?? {}) ||
    !same(next.qrSignDesign ?? {}, previous.qrSignDesign ?? {})
  )
    out.push('other');
  return out;
}

// ---- colours -------------------------------------------------------------------------------------

/** One decimal, rounded down: the field shows one decimal, so 4.46 must not read as "4.5". */
const down = (ratio: number) => Math.floor(ratio * 10) / 10;

export interface ColourCheck {
  slots: BrandSlots;
  report: ContrastReport;
  primary: ContrastResult & { passes: boolean };
  accent: ContrastResult & { passes: boolean; darkText: boolean };
  /** How many of the two colours fail. */
  failing: number;
}

/** The contrast the API will report for these colours (both must be #RRGGBB). */
export function checkColours(primaryColor: string, accentColor: string): ColourCheck {
  const slots = deriveSlots(primaryColor.trim(), accentColor.trim());
  const report = contrastReport(slots);
  const pairs = (prefix: string) => report.pairs.filter((p) => p.name.startsWith(prefix));
  const worst = (prefix: string) => Math.min(...pairs(prefix).map((p) => p.ratio));
  const suggestion = (prefix: string) => {
    const hex = pairs(prefix).find((p) => !p.passes)?.suggested ?? null;
    return hex === null ? {} : { suggestion: { hex, ratio: down(contrastRatio(WHITE, hex)) } };
  };
  const primaryPasses = pairs('onPrimary/').every((p) => p.passes);
  const accentPasses = pairs('onAccent/').every((p) => p.passes);
  return {
    slots,
    report,
    primary: {
      onColour: slots.onPrimary,
      buttonRatio: down(worst('onPrimary/')),
      textRatio: down(worst('primaryText/')),
      ...suggestion('onPrimary/'),
      passes: primaryPasses && pairs('primaryText/').every((p) => p.passes),
    },
    accent: {
      onColour: slots.onAccent,
      buttonRatio: down(worst('onAccent/')),
      textRatio: down(worst('onAccent/')),
      ...suggestion('onAccent/'),
      passes: accentPasses,
      darkText: slots.onAccent !== WHITE,
    },
    failing: (primaryPasses ? 0 : 1) + (accentPasses ? 0 : 1),
  };
}

// ---- requests ------------------------------------------------------------------------------------

/** "9 KB", "1.9 MB". */
const kb = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 });
const mb = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 1 });
export const formatBytes = (bytes: number) =>
  bytes < 1_000_000
    ? `${kb.format(Math.max(1, bytes / 1000))} KB`
    : `${mb.format(bytes / 1_000_000)} MB`;

/** The field the API refused (SYS-400 details.field), when it's one of the form's. */
export function refusedField(error: unknown): FormField | undefined {
  if (!(error instanceof ApiError) || error.code !== 'SYS-400') return undefined;
  const field = error.detail('field');
  const known: readonly string[] = [
    'displayName',
    'primaryColor',
    'accentColor',
    'welcomeMessage',
    'receiptHeader',
    'receiptFooter',
  ];
  return field !== null && known.includes(field) ? (field as FormField) : undefined;
}

export function useSaveDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (draft: BrandingDraft) =>
      unwrap(api.PUT('/v1/store/branding/draft', { body: draft })),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}

export function useUploadImage() {
  return useMutation({
    mutationFn: ({ slot, file }: { slot: ImageSlot; file: File }) => {
      const form = new FormData();
      form.set('file', file);
      form.set('kind', IMAGE_KIND[slot]);
      return unwrap(
        api.POST('/v1/store/branding/assets', {
          body: { file: file.name, kind: IMAGE_KIND[slot] },
          bodySerializer: () => form,
        }),
      );
    },
  });
}

/** Publishing carries an Idempotency-Key, kept across retries until one succeeds. */
export function usePublish() {
  const queryClient = useQueryClient();
  const key = useRef(crypto.randomUUID());
  return useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/v1/store/branding/publish', {
          params: { header: idempotencyHeader(key.current) },
        }),
      ),
    onSuccess: () => {
      key.current = crypto.randomUUID();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}

export function useRestore() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (versionId: string) =>
      unwrap(
        api.POST('/v1/store/branding/versions/{versionId}/restore', {
          params: { path: { versionId } },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}
