// Store branding (SD-Branding, BR-01–09), mirroring apps/api branding/service.ts: one draft per
// store beside its published version and history. The brand slots and the contrast report come
// from @skipa/domain/contrast (the code the API runs); publishing is refused unless every pair
// reads (BR-04), makes the draft live at every branch and keeps the old version as history;
// restoring copies an old version into the draft (BR-03). Managers read; head office
// (`branding.publish`) changes it.
//
// Images: the API re-encodes uploads to WebP within the size limits (BR-05). The mock can't, so it
// keeps the file as sent (its object URL in a browser), reports `bytes` as the smaller of the file
// and the limit, and leaves width and height out.
import { contrastReport, deriveSlots, isHex, type BrandSlots } from '@skipa/domain/contrast';
import { hasPermission, type Role } from '@skipa/domain/rbac';

import { storeAudit } from './audit.ts';
import {
  BRANCHES,
  fixtures,
  HEAD_OFFICE,
  ORG,
  SKIPA_DEFAULT_BRAND,
  type SeedBranch,
} from './seed.ts';

export const ASSET_KINDS = ['logo_square', 'logo_wide', 'cover'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];
/** branding/images.ts ASSET_RULES and MAX_UPLOAD_BYTES. */
const MAX_BYTES: Record<AssetKind, number> = {
  logo_square: 50_000,
  logo_wide: 50_000,
  cover: 150_000,
};
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']);
const SOCIAL_KEYS = new Set(['instagram', 'facebook', 'x', 'tiktok', 'whatsapp', 'website']);
const LIMITS = {
  displayName: [2, 60],
  welcomeMessage: 140,
  receiptHeader: 200,
  receiptFooter: 300,
};

export interface BrandingActor {
  id: string;
  name: string;
  role: string;
  organisationId: string;
}

export interface DraftInput {
  displayName: string;
  primaryColor: string;
  accentColor: string;
  logoSquareAssetId?: string | null;
  logoWideAssetId?: string | null;
  coverAssetId?: string | null;
  welcomeMessage?: string;
  receiptHeader?: string;
  receiptFooter?: string;
  socialLinks?: Record<string, unknown>;
  qrSignDesign?: Record<string, unknown>;
}

interface Asset {
  id: string;
  organisationId: string;
  kind: AssetKind;
  url: string;
  bytes: number;
  /** The uploaded name, cleaned (migration 0017); null for images from before it. */
  fileName: string | null;
}

interface Version {
  id: string;
  organisationId: string;
  version: number;
  status: 'draft' | 'published' | 'superseded';
  displayName: string;
  primaryColor: string;
  accentColor: string;
  logoSquare: string | null;
  logoWide: string | null;
  cover: string | null;
  welcomeMessage: string | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
  socialLinks: Record<string, unknown>;
  qrSignDesign: Record<string, unknown>;
  publishedAt: string | null;
  publishedByName: string | null;
  /** Set on every draft save (migration 0017). */
  updatedAt: string;
  updatedByName: string | null;
}

/** The editor's fields as stored (no identity, status or publishing). */
type Columns = Omit<
  Version,
  | 'id'
  | 'version'
  | 'status'
  | 'publishedAt'
  | 'publishedByName'
  | 'organisationId'
  | 'updatedAt'
  | 'updatedByName'
>;

const columnsOf = (v: Version): Columns => ({
  displayName: v.displayName,
  primaryColor: v.primaryColor,
  accentColor: v.accentColor,
  logoSquare: v.logoSquare,
  logoWide: v.logoWide,
  cover: v.cover,
  welcomeMessage: v.welcomeMessage,
  receiptHeader: v.receiptHeader,
  receiptFooter: v.receiptFooter,
  socialLinks: v.socialLinks,
  qrSignDesign: v.qrSignDesign,
});

export type BrandingFailure =
  | { code: 'SYS-400'; field: string; reason: string }
  | { code: 'SYS-409'; message: string; contrast?: ReturnType<typeof contrastReport> }
  | { code: 'SYS-404' | 'AUTH-005' };

const state = {
  versions: new Map<string, Version>(),
  assets: new Map<string, Asset>(),
  /** Organisations whose branding was published in this tab: shoppers get the new tokens. */
  republished: new Set<string>(),
};

const asset = (n: number) => `0193a1f2-7777-7000-8000-${String(n).padStart(12, '0')}`;
const version = (n: number) => `0193a1f2-7777-7000-8000-${String(100 + n).padStart(12, '0')}`;

const adunni = fixtures.checkIn.branch.brand;
const harbour = BRANCHES.find((b) => b.code === 'VI')?.branch.brand ?? adunni;

function seedAssets(): Asset[] {
  const a = (
    n: number,
    organisationId: string,
    kind: AssetKind,
    url: string | null,
    fileName: string | null = null,
    bytes = MAX_BYTES[kind] / 2,
  ): Asset[] =>
    url === null ? [] : [{ id: asset(n), organisationId, kind, url, bytes, fileName }];
  return [
    // Canvas: "adunni-square.svg · 9 KB", "adunni-wide.png · 31 KB".
    ...a(1, ORG.adunni, 'logo_square', adunni.logoSquareUrl, 'adunni-square.svg', 9_216),
    ...a(2, ORG.adunni, 'logo_wide', adunni.logoWideUrl, 'adunni-wide.png', 31_744),
    ...a(3, ORG.adunni, 'cover', adunni.coverUrl, 'adunni-cover.jpg', 118_784),
    // The wide logo before 9 Nov (canvas: "New wide logo"), uploaded before names were kept.
    ...a(4, ORG.adunni, 'logo_wide', 'https://assets.skipa.ng/o/adunni/logo-wide.02b9.webp'),
    ...a(5, ORG.harbour, 'logo_square', harbour.logoSquareUrl),
    ...a(6, ORG.harbour, 'logo_wide', harbour.logoWideUrl),
    ...a(7, ORG.harbour, 'cover', harbour.coverUrl),
    // The draft's new cover (canvas: "adire-cover.jpg · 132 KB").
    ...a(
      8,
      ORG.adunni,
      'cover',
      'https://assets.skipa.ng/o/adunni/cover.5d10.webp',
      'adire-cover.jpg',
      135_168,
    ),
  ];
}

/** Adunni Mart's history from the canvas (SD-Branding history), and Harbour's go-live. */
function seedVersions(): Version[] {
  const live: Omit<
    Version,
    'id' | 'version' | 'status' | 'publishedAt' | 'publishedByName' | 'updatedAt' | 'updatedByName'
  > = {
    organisationId: ORG.adunni,
    displayName: adunni.displayName,
    primaryColor: adunni.primary,
    accentColor: adunni.accent,
    logoSquare: asset(1),
    logoWide: asset(2),
    cover: asset(3),
    welcomeMessage: adunni.welcomeMessage,
    receiptHeader: adunni.receiptHeader,
    receiptFooter: adunni.receiptFooter,
    socialLinks: adunni.socialLinks,
    qrSignDesign: {},
  };
  const v2 = { ...live, logoWide: asset(4), receiptFooter: 'Thank you for shopping with us.' };
  const v1 = {
    ...v2,
    primaryColor: SKIPA_DEFAULT_BRAND.primary,
    accentColor: SKIPA_DEFAULT_BRAND.accent,
  };
  return [
    {
      ...v1,
      id: version(1),
      version: 1,
      status: 'superseded',
      publishedAt: '2026-10-20T08:03:00.000Z',
      publishedByName: 'Tolu Adebayo',
      updatedAt: '2026-10-20T08:01:00.000Z',
      updatedByName: 'Tolu Adebayo',
    },
    {
      ...v2,
      id: version(2),
      version: 2,
      status: 'superseded',
      publishedAt: '2026-10-28T09:12:00.000Z',
      publishedByName: HEAD_OFFICE.name,
      updatedAt: '2026-10-28T09:05:00.000Z',
      updatedByName: HEAD_OFFICE.name,
    },
    {
      ...live,
      id: version(3),
      version: 3,
      status: 'published',
      publishedAt: '2026-11-09T15:40:00.000Z',
      publishedByName: HEAD_OFFICE.name,
      updatedAt: '2026-11-09T15:31:00.000Z',
      updatedByName: HEAD_OFFICE.name,
    },
    {
      // Canvas draft: "Welcome message, cover image".
      ...live,
      id: version(4),
      version: 4,
      status: 'draft',
      welcomeMessage: 'Welcome to Adunni Mart Lekki! Skip the queue on your everyday shopping.',
      cover: asset(8),
      publishedAt: null,
      publishedByName: null,
      // Canvas: "Draft · edited by Femi, 10 min ago".
      updatedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
      updatedByName: HEAD_OFFICE.name,
    },
    {
      organisationId: ORG.harbour,
      id: version(11),
      version: 1,
      status: 'published',
      displayName: harbour.displayName,
      primaryColor: harbour.primary,
      accentColor: harbour.accent,
      logoSquare: asset(5),
      logoWide: asset(6),
      cover: asset(7),
      welcomeMessage: harbour.welcomeMessage,
      receiptHeader: harbour.receiptHeader,
      receiptFooter: harbour.receiptFooter,
      socialLinks: harbour.socialLinks,
      qrSignDesign: {},
      publishedAt: '2026-11-02T11:20:00.000Z',
      publishedByName: 'Tolu Adebayo',
      updatedAt: '2026-11-02T11:20:00.000Z',
      updatedByName: 'Tolu Adebayo',
    },
    {
      // SA-Branding: colours and a welcome, no logo yet. Eko Fresh Market has published nothing.
      organisationId: BODES,
      id: version(21),
      version: 1,
      status: 'published',
      displayName: 'Bode’s Supermarket',
      primaryColor: '#1F5C3A',
      accentColor: '#E8A317',
      logoSquare: null,
      logoWide: null,
      cover: null,
      welcomeMessage: 'Welcome to Bode’s! Scan as you shop and skip the queue.',
      receiptHeader: null,
      receiptFooter: null,
      socialLinks: {},
      qrSignDesign: {},
      publishedAt: '2026-11-20T15:02:00.000Z',
      publishedByName: 'Bode Akinola',
      updatedAt: '2026-11-20T15:02:00.000Z',
      updatedByName: 'Bode Akinola',
    },
  ];
}

/** Bode's Supermarket (admin.ts seeds it). */
const BODES = '0193a1f2-0000-7000-8000-00000000000c';

export function resetBranding(): void {
  state.versions = new Map(seedVersions().map((v) => [v.id, v]));
  state.assets = new Map(seedAssets().map((a) => [a.id, a]));
  state.republished.clear();
}
resetBranding();

// ---- views ---------------------------------------------------------------------------------------

const urlOf = (id: string | null) => (id === null ? null : (state.assets.get(id)?.url ?? null));

/** branding/service.ts imagesOf: each slot's file, with its name and size. */
function imageOf(id: string | null) {
  const a = id === null ? undefined : state.assets.get(id);
  return a === undefined
    ? null
    : { assetId: a.id, url: a.url, fileName: a.fileName, bytes: a.bytes };
}

function tokensOf(v: Version) {
  const slots: BrandSlots = deriveSlots(v.primaryColor, v.accentColor);
  return {
    displayName: v.displayName,
    logoSquareUrl: urlOf(v.logoSquare),
    logoWideUrl: urlOf(v.logoWide),
    coverUrl: urlOf(v.cover),
    ...slots,
    ...(v.welcomeMessage !== null && { welcomeMessage: v.welcomeMessage }),
    ...(v.receiptHeader !== null && { receiptHeader: v.receiptHeader }),
    ...(v.receiptFooter !== null && { receiptFooter: v.receiptFooter }),
    socialLinks: v.socialLinks,
  };
}

function view(v: Version) {
  return {
    id: v.id,
    version: v.version,
    status: v.status,
    draft: {
      displayName: v.displayName,
      primaryColor: v.primaryColor,
      accentColor: v.accentColor,
      logoSquareAssetId: v.logoSquare,
      logoWideAssetId: v.logoWide,
      coverAssetId: v.cover,
      ...(v.welcomeMessage !== null && { welcomeMessage: v.welcomeMessage }),
      ...(v.receiptHeader !== null && { receiptHeader: v.receiptHeader }),
      ...(v.receiptFooter !== null && { receiptFooter: v.receiptFooter }),
      socialLinks: v.socialLinks,
      qrSignDesign: v.qrSignDesign,
    },
    tokens: tokensOf(v),
    contrast: contrastReport(deriveSlots(v.primaryColor, v.accentColor)),
    publishedAt: v.publishedAt,
    publishedByName: v.publishedByName,
    updatedAt: v.updatedAt,
    updatedByName: v.updatedByName,
    images: {
      logoSquare: imageOf(v.logoSquare),
      logoWide: imageOf(v.logoWide),
      cover: imageOf(v.cover),
    },
  };
}

const ofOrg = (organisationId: string) =>
  [...state.versions.values()]
    .filter((v) => v.organisationId === organisationId)
    .sort((a, b) => b.version - a.version);

const withStatus = (organisationId: string, status: Version['status']) =>
  ofOrg(organisationId).find((v) => v.status === status);

/**
 * The brand shoppers get at a branch: the seeded branch brand until head office publishes in this
 * tab, then the published version's tokens (the API serves the published version at every branch).
 */
export function shopperBrand(seed: SeedBranch): SeedBranch['branch']['brand'] {
  const live = withStatus(seed.branch.organisationId, 'published');
  if (!state.republished.has(seed.branch.organisationId)) return seed.branch.brand;
  // Reset by the Skipa team (BR-09): Skipa's colours with the store's name until head office
  // publishes again.
  if (live === undefined)
    return {
      ...seed.branch.brand,
      logoSquareUrl: null,
      logoWideUrl: null,
      coverUrl: null,
      ...deriveSlots(SKIPA_DEFAULT_BRAND.primary, SKIPA_DEFAULT_BRAND.accent),
    } as unknown as SeedBranch['branch']['brand'];
  return {
    ...tokensOf(live),
    welcomeMessage: live.welcomeMessage ?? '',
  } as SeedBranch['branch']['brand'];
}

// ---- rules ---------------------------------------------------------------------------------------

const bad = (field: string, reason: string): BrandingFailure => ({
  code: 'SYS-400',
  field,
  reason,
});

/** Trimmed text, null when empty; undefined when it is longer than `max`. */
function optionalText(value: string | undefined, max: number): { text: string | null } | undefined {
  const text = value?.trim() ?? '';
  if (text.length > max) return undefined;
  return { text: text === '' ? null : text };
}

const mayRead = (actor: BrandingActor) =>
  actor.role === 'store_manager' || actor.role === 'head_office_admin';
const mayEdit = (actor: BrandingActor) => hasPermission(actor.role as Role, 'branding.publish');

function columns(actor: BrandingActor, input: DraftInput): Columns | BrandingFailure {
  const displayName = input.displayName.trim();
  const [min, max] = LIMITS.displayName;
  if (displayName.length < (min ?? 2) || displayName.length > (max ?? 60))
    return bad('displayName', 'length');
  for (const field of ['primaryColor', 'accentColor'] as const)
    if (!isHex(input[field]) || input[field] !== input[field].toUpperCase())
      return bad(field, 'colour');
  const image = (
    kind: AssetKind,
    id: string | null | undefined,
  ): string | null | BrandingFailure => {
    if (id === null || id === undefined) return null;
    const found = state.assets.get(id);
    if (found?.organisationId !== actor.organisationId) return bad(`${kind}AssetId`, 'unknown');
    if (found.kind !== kind) return bad(`${kind}AssetId`, 'kind');
    return id;
  };
  const logoSquare = image('logo_square', input.logoSquareAssetId);
  const logoWide = image('logo_wide', input.logoWideAssetId);
  const cover = image('cover', input.coverAssetId);
  for (const x of [logoSquare, logoWide, cover]) if (x !== null && typeof x === 'object') return x;
  const social = input.socialLinks ?? {};
  for (const [key, value] of Object.entries(social))
    if (!SOCIAL_KEYS.has(key) || typeof value !== 'string' || value.length > 200)
      return bad(`socialLinks.${key}`, 'invalid');
  const welcomeMessage = optionalText(input.welcomeMessage, LIMITS.welcomeMessage);
  const receiptHeader = optionalText(input.receiptHeader, LIMITS.receiptHeader);
  const receiptFooter = optionalText(input.receiptFooter, LIMITS.receiptFooter);
  if (welcomeMessage === undefined) return bad('welcomeMessage', 'length');
  if (receiptHeader === undefined) return bad('receiptHeader', 'length');
  if (receiptFooter === undefined) return bad('receiptFooter', 'length');
  return {
    displayName,
    primaryColor: input.primaryColor,
    accentColor: input.accentColor,
    logoSquare: logoSquare as string | null,
    logoWide: logoWide as string | null,
    cover: cover as string | null,
    welcomeMessage: welcomeMessage.text,
    receiptHeader: receiptHeader.text,
    receiptFooter: receiptFooter.text,
    socialLinks: social,
    qrSignDesign: input.qrSignDesign ?? {},
  };
}

/** Writes the draft, creating it as the next version if none is open. */
function saveDraftIn(actor: BrandingActor, cols: Columns): Version {
  const { organisationId } = actor;
  const open = withStatus(organisationId, 'draft');
  const edited = { updatedAt: new Date().toISOString(), updatedByName: actor.name };
  const next: Version = open
    ? { ...open, ...cols, ...edited }
    : {
        ...cols,
        ...edited,
        id: crypto.randomUUID(),
        organisationId,
        version: (ofOrg(organisationId)[0]?.version ?? 0) + 1,
        status: 'draft',
        publishedAt: null,
        publishedByName: null,
      };
  state.versions.set(next.id, next);
  return next;
}

/** branding/images.ts cleanFileName: the last path part, printable characters, 200 at most. */
function cleanFileName(name: string): string | null {
  const last = name.split(/[\\/]/).pop() ?? '';
  // Control characters (below a space, and DEL) are dropped.
  const clean = last
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 200);
  return clean === '' ? null : clean;
}

const isFailure = (x: object): x is BrandingFailure =>
  'code' in x && typeof x.code === 'string' && /^(SYS|AUTH)-\d{3}$/.test(x.code);

export const storeBranding = {
  list(actor: BrandingActor) {
    if (!mayRead(actor)) return { code: 'AUTH-005' } as BrandingFailure;
    return ofOrg(actor.organisationId).map(view);
  },

  saveDraft(actor: BrandingActor, input: DraftInput) {
    if (!mayEdit(actor)) return { code: 'AUTH-005' } as BrandingFailure;
    const cols = columns(actor, input);
    if (isFailure(cols)) return cols;
    return view(saveDraftIn(actor, cols));
  },

  upload(actor: BrandingActor, kind: string | null, file: File | null) {
    if (!mayEdit(actor)) return { code: 'AUTH-005' } as BrandingFailure;
    if (kind === null || !(ASSET_KINDS as readonly string[]).includes(kind))
      return bad('kind', 'kind');
    if (file === null || file.size === 0) return bad('file', 'empty');
    if (file.size > MAX_UPLOAD_BYTES) return bad('file', 'too_large');
    if (!IMAGE_TYPES.has(file.type)) return bad('file', 'format');
    const k = kind as AssetKind;
    const id = crypto.randomUUID();
    const url =
      typeof URL.createObjectURL === 'function' && typeof window !== 'undefined'
        ? URL.createObjectURL(file)
        : `https://assets.skipa.ng/o/${actor.organisationId}/${k.replace('_', '-')}.${id.slice(0, 12)}.webp`;
    const created: Asset = {
      id,
      organisationId: actor.organisationId,
      kind: k,
      url,
      bytes: Math.min(file.size, MAX_BYTES[k]),
      fileName: cleanFileName(file.name),
    };
    state.assets.set(id, created);
    return { assetId: id, url, bytes: created.bytes, fileName: created.fileName };
  },

  publish(actor: BrandingActor) {
    if (!mayEdit(actor)) return { code: 'AUTH-005' } as BrandingFailure;
    const draft = withStatus(actor.organisationId, 'draft');
    if (draft === undefined)
      return { code: 'SYS-409', message: 'there is no draft to publish' } as BrandingFailure;
    const report = contrastReport(deriveSlots(draft.primaryColor, draft.accentColor));
    if (!report.passes)
      return {
        code: 'SYS-409',
        message: 'some colours are hard to read; fix them before publishing',
        contrast: report,
      } as BrandingFailure;
    const live = withStatus(actor.organisationId, 'published');
    if (live !== undefined) state.versions.set(live.id, { ...live, status: 'superseded' });
    const published: Version = {
      ...draft,
      status: 'published',
      publishedAt: new Date().toISOString(),
      publishedByName: actor.name,
    };
    state.versions.set(draft.id, published);
    state.republished.add(actor.organisationId);
    const changed = (Object.keys(columnsOf(draft)) as (keyof Columns)[]).filter(
      (k) => live === undefined || JSON.stringify(live[k]) !== JSON.stringify(draft[k]),
    );
    storeAudit.record({
      organisationId: actor.organisationId,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'branding.publish',
      targetType: 'branding_version',
      targetId: draft.id,
      branchId: null,
      before: live === undefined ? null : { version: live.version },
      after: { version: draft.version, changed: changed.map(fieldName) },
      reason: null,
    });
    return view(published);
  },

  restore(actor: BrandingActor, versionId: string) {
    if (!mayEdit(actor)) return { code: 'AUTH-005' } as BrandingFailure;
    const source = state.versions.get(versionId);
    if (source?.organisationId !== actor.organisationId)
      return { code: 'SYS-404' } as BrandingFailure;
    if (source.status === 'draft')
      return { code: 'SYS-409', message: 'that version is already the draft' } as BrandingFailure;
    return view(saveDraftIn(actor, columnsOf(source)));
  },
};

/** The API's names for what changed (branding/service.ts COMPARED): images by their slot. */
const fieldName = (k: keyof Columns): string => k;

/**
 * Super admin (SA-Branding, BR-09), as branding/service.ts listAll and reset: every store's live
 * version with its name; a reset sends the live version to history (shoppers get Skipa's colours
 * with the store's name) and is logged with the reason.
 */
export const adminBranding = {
  listAll(names: (organisationId: string) => string | undefined) {
    return [...state.versions.values()]
      .filter((v) => v.status === 'published')
      .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))
      .map((v) => ({
        ...view(v),
        organisationId: v.organisationId,
        storeName: names(v.organisationId) ?? v.displayName,
      }));
  },

  reset(
    organisationId: string,
    storeName: string,
    reason: string,
    actor: { name: string; role: string },
  ) {
    const live = withStatus(organisationId, 'published');
    if (live === undefined)
      return {
        code: 'SYS-409',
        message: 'this store already has the default look',
      } as BrandingFailure;
    const superseded: Version = { ...live, status: 'superseded' };
    state.versions.set(live.id, superseded);
    state.republished.add(organisationId);
    storeAudit.recordPlatform({
      organisationId,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'branding.reset',
      targetType: 'branding_version',
      targetId: live.id,
      branchId: null,
      before: { version: live.version },
      after: { status: 'superseded' },
      reason,
    });
    return { ...view(superseded), organisationId, storeName };
  },
};

export const isBrandingFailure = isFailure;
