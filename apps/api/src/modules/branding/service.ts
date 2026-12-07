// Store branding (PRD 10.3, BR-01–11; AD §6.13). Head office edits one draft per store: name,
// colours, images, welcome and receipt text. The server derives the brand slots and the contrast
// report (packages/domain/contrast.ts, the same code the editor runs) and refuses to publish
// unless every pair reads (BR-04). Publishing makes the draft live at every branch and keeps the
// old version as history; restoring copies an old version into the draft (BR-03). The Skipa team
// sees every store's live branding and can reset a store to the default look (BR-09). Every
// change is in the audit log. Pay, status colours, exit mode and the exit QR never use brand
// slots (BR-06): that is enforced in the apps, which take only these tokens.
import { contrastReport, deriveSlots, isHex, type BrandSlots } from '@skipa/domain/contrast';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { maskEmail, type PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import type { AssetStore } from '../../integrations/storage/types.ts';
import type { ServerAnalytics } from '../analytics/service.ts';
import type { IdentityService } from '../identity/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import { ASSET_KINDS, ImageError, processImage, type AssetKind } from './images.ts';
import * as repo from './repo.ts';

export interface Context {
  actor: StaffIdentity;
  ip: string;
}

export interface BrandingDeps {
  db: Database;
  crypto: PiiCrypto;
  logger: Logger;
  assets: AssetStore;
  /** R2_PUBLIC_BASE_URL; locally the API serves images under /dev-assets. */
  assetsBaseUrl: string | undefined;
  analytics: ServerAnalytics;
  identity: Pick<IdentityService, 'headOfficeAdminsIn'>;
  notifications: Pick<NotificationsService, 'sendEmail'>;
  storeAppUrl: string;
  now?: (() => Date) | undefined;
}

/** The editor's fields (contract BrandingDraft). */
export interface DraftInput {
  displayName: string;
  primaryColor: string;
  accentColor: string;
  logoSquareAssetId?: string | null | undefined;
  logoWideAssetId?: string | null | undefined;
  coverAssetId?: string | null | undefined;
  welcomeMessage?: string | undefined;
  receiptHeader?: string | undefined;
  receiptFooter?: string | undefined;
  socialLinks?: Record<string, unknown> | undefined;
  qrSignDesign?: Record<string, unknown> | undefined;
}

const SOCIAL_KEYS = new Set(['instagram', 'facebook', 'x', 'tiktok', 'whatsapp', 'website']);
const LIMITS = {
  displayName: [2, 60] as const,
  welcomeMessage: 140,
  receiptHeader: 200,
  receiptFooter: 300,
};
const QR_DESIGN_MAX_BYTES = 4_096;
/** Draft fields compared for `branding_published.fields_changed`. */
const COMPARED: readonly (keyof repo.DraftColumns)[] = [
  'displayName',
  'primaryColor',
  'accentColor',
  'logoSquareKey',
  'logoWideKey',
  'coverKey',
  'welcomeMessage',
  'receiptHeader',
  'receiptFooter',
  'socialLinks',
  'qrSignDesign',
];

function bad(field: string, message: string) {
  return new AppError('SYS-400', { message, details: { field } });
}

const optionalText = (value: string | undefined, field: string, max: number) => {
  const text = value?.trim() ?? '';
  if (text.length > max) throw bad(field, `${field} is at most ${String(max)} characters`);
  return text === '' ? null : text;
};

/** A file name as the uploader's device sent it: the last path part, printable, 200 characters. */
function cleanFileName(name: string | null): string | null {
  if (name === null) return null;
  // Printable characters only (no control characters from the device).
  const base = (name.split(/[\\/]/).pop() ?? '').replace(/\p{Cc}/gu, '').trim();
  return base === '' ? null : base.slice(0, 200);
}

export class BrandingService {
  private readonly deps: BrandingDeps;

  constructor(deps: BrandingDeps) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  private url(key: string | null) {
    if (key === null) return null;
    const base = (this.deps.assetsBaseUrl ?? '/dev-assets').replace(/\/+$/, '');
    return `${base}/${key}`;
  }

  private orgOf(actor: StaffIdentity) {
    if (actor.organisationId === null) throw new AppError('AUTH-005');
    return actor.organisationId;
  }

  // ---- views -----------------------------------------------------------------------------------

  /** BrandingVersion: the editor's fields, the tokens shoppers get, and the contrast report. */
  private async view(tx: Tx, rows: repo.VersionRow[], storeNames?: Map<string, string>) {
    const keys = rows.flatMap((r) =>
      [r.logoSquareKey, r.logoWideKey, r.coverKey].filter((k): k is string => k !== null),
    );
    const assets = new Map(
      (await repo.assetsByKeys(tx, keys)).map((a) => [a.storageKey, a] as const),
    );
    const idOf = (key: string | null) => (key === null ? null : (assets.get(key)?.id ?? null));
    /** The image in a slot, with what the editor shows after a reload (BR-05). */
    const image = (key: string | null) => {
      const a = key === null ? undefined : assets.get(key);
      if (key === null) return null;
      return {
        assetId: a?.id ?? null,
        url: this.url(key) ?? '',
        fileName: a?.fileName ?? null,
        bytes: a?.bytes ?? null,
      };
    };
    return rows.map((r) => {
      const slots = r.derivedTokens as BrandSlots;
      return {
        id: r.id,
        version: r.version,
        status: r.status as 'draft' | 'published' | 'superseded',
        draft: {
          displayName: r.displayName,
          primaryColor: r.primaryColor,
          accentColor: r.accentColor,
          logoSquareAssetId: idOf(r.logoSquareKey),
          logoWideAssetId: idOf(r.logoWideKey),
          coverAssetId: idOf(r.coverKey),
          ...(r.welcomeMessage !== null && { welcomeMessage: r.welcomeMessage }),
          ...(r.receiptHeader !== null && { receiptHeader: r.receiptHeader }),
          ...(r.receiptFooter !== null && { receiptFooter: r.receiptFooter }),
          socialLinks: r.socialLinks as Record<string, unknown>,
          qrSignDesign: r.qrSignDesign as Record<string, unknown>,
        },
        tokens: {
          displayName: r.displayName,
          logoSquareUrl: this.url(r.logoSquareKey),
          logoWideUrl: this.url(r.logoWideKey),
          coverUrl: this.url(r.coverKey),
          ...slots,
          ...(r.welcomeMessage !== null && { welcomeMessage: r.welcomeMessage }),
          ...(r.receiptHeader !== null && { receiptHeader: r.receiptHeader }),
          ...(r.receiptFooter !== null && { receiptFooter: r.receiptFooter }),
          socialLinks: r.socialLinks as Record<string, unknown>,
        },
        contrast: r.contrastReport as ReturnType<typeof contrastReport>,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        publishedByName: r.publishedByName,
        updatedAt: (r.updatedAt ?? r.createdAt).toISOString(),
        updatedByName: r.updatedByName,
        images: {
          logoSquare: image(r.logoSquareKey),
          logoWide: image(r.logoWideKey),
          cover: image(r.coverKey),
        },
        ...(storeNames && {
          organisationId: r.organisationId,
          storeName: storeNames.get(r.organisationId) ?? '',
        }),
      };
    });
  }

  private async one(tx: Tx, organisationId: string, id: string) {
    const row = await repo.versionById(tx, organisationId, id);
    if (!row) throw new Error('branding version vanished');
    const [out] = await this.view(tx, [row]);
    if (!out) throw new Error('branding view empty');
    return out;
  }

  /** GET /v1/store/branding: draft, live and history, newest first. */
  async list(actor: StaffIdentity) {
    const organisationId = this.orgOf(actor);
    return this.deps.db.withPlatformTx(async (tx) =>
      this.view(tx, await repo.versions(tx, organisationId)),
    );
  }

  // ---- draft -----------------------------------------------------------------------------------

  /** Validates the editor's fields and turns asset ids into storage keys. */
  private async columns(tx: Tx, organisationId: string, input: DraftInput) {
    const displayName = input.displayName.trim();
    const [min, max] = LIMITS.displayName;
    if (displayName.length < min || displayName.length > max)
      throw bad('displayName', `the display name is ${String(min)}–${String(max)} characters`);
    for (const field of ['primaryColor', 'accentColor'] as const)
      if (!isHex(input[field]) || input[field] !== input[field].toUpperCase())
        throw bad(field, `${field} is a colour like #7A1F4A`);

    const wanted: [AssetKind, string | null | undefined][] = [
      ['logo_square', input.logoSquareAssetId],
      ['logo_wide', input.logoWideAssetId],
      ['cover', input.coverAssetId],
    ];
    const ids = wanted.map(([, id]) => id).filter((id): id is string => typeof id === 'string');
    const found = new Map((await repo.assetsByIds(tx, organisationId, ids)).map((a) => [a.id, a]));
    const keyOf = (kind: AssetKind, id: string | null | undefined) => {
      if (id === null || id === undefined) return null;
      const asset = found.get(id);
      if (!asset) throw bad(`${kind}AssetId`, 'no such image for this store');
      if (asset.kind !== kind)
        throw bad(`${kind}AssetId`, `that image was uploaded as ${asset.kind}`);
      return asset.storageKey;
    };

    const social = input.socialLinks ?? {};
    for (const [key, value] of Object.entries(social)) {
      if (!SOCIAL_KEYS.has(key))
        throw bad(`socialLinks.${key}`, `social links are ${[...SOCIAL_KEYS].join(', ')}`);
      if (typeof value !== 'string' || value.length > 200)
        throw bad(`socialLinks.${key}`, 'a social link is text up to 200 characters');
    }
    const qr = input.qrSignDesign ?? {};
    if (Buffer.byteLength(JSON.stringify(qr)) > QR_DESIGN_MAX_BYTES)
      throw bad('qrSignDesign', 'the QR sign design is too large');

    const slots = deriveSlots(input.primaryColor, input.accentColor);
    return {
      displayName,
      primaryColor: input.primaryColor,
      accentColor: input.accentColor,
      logoSquareKey: keyOf('logo_square', input.logoSquareAssetId),
      logoWideKey: keyOf('logo_wide', input.logoWideAssetId),
      coverKey: keyOf('cover', input.coverAssetId),
      derivedTokens: slots,
      contrastReport: contrastReport(slots),
      welcomeMessage: optionalText(input.welcomeMessage, 'welcomeMessage', LIMITS.welcomeMessage),
      receiptHeader: optionalText(input.receiptHeader, 'receiptHeader', LIMITS.receiptHeader),
      receiptFooter: optionalText(input.receiptFooter, 'receiptFooter', LIMITS.receiptFooter),
      socialLinks: social,
      qrSignDesign: qr,
    } satisfies repo.DraftColumns;
  }

  private async lock(tx: Tx, organisationId: string) {
    const org = await repo.lockOrganisation(tx, organisationId);
    if (!org) throw new AppError('SYS-404', { message: 'no such store' });
    if (org.status === 'ended')
      throw new AppError('SYS-409', { message: 'this store has left Skipa' });
    return org;
  }

  /** Writes the draft (creating it as the next version if none is open); returns its id. */
  private async saveDraftIn(
    tx: Tx,
    organisationId: string,
    columns: repo.DraftColumns,
    actorId: string,
  ) {
    const draft = await repo.versionWithStatus(tx, organisationId, 'draft');
    if (draft) {
      await repo.updateDraft(tx, draft.id, columns, actorId, this.now());
      return draft.id;
    }
    return repo.insertDraft(tx, {
      ...columns,
      organisationId,
      createdBy: actorId,
      now: this.now(),
    });
  }

  /** PUT /v1/store/branding/draft (BR-02, BR-04): the whole draft; contrast is reported, not enforced. */
  async saveDraft(context: Context, input: DraftInput) {
    const organisationId = this.orgOf(context.actor);
    return this.deps.db.withPlatformTx(async (tx) => {
      await this.lock(tx, organisationId);
      const columns = await this.columns(tx, organisationId, input);
      const id = await this.saveDraftIn(tx, organisationId, columns, context.actor.id);
      await this.audit(tx, context, organisationId, 'branding.draft_save', id, null, {
        primaryColor: columns.primaryColor,
        accentColor: columns.accentColor,
        contrastPasses: columns.contrastReport.passes,
      });
      return this.one(tx, organisationId, id);
    });
  }

  // ---- images ----------------------------------------------------------------------------------

  /** POST /v1/store/branding/assets (BR-05): re-encoded and stored before the draft uses it. */
  async uploadAsset(
    context: Context,
    kind: string | undefined,
    file: Buffer,
    fileName: string | null = null,
  ) {
    const organisationId = this.orgOf(context.actor);
    if (kind === undefined || !(ASSET_KINDS as readonly string[]).includes(kind))
      throw bad('kind', `kind is ${ASSET_KINDS.join(', ')}`);
    const assetKind = kind as AssetKind;
    let image;
    try {
      image = await processImage(file, assetKind);
    } catch (error) {
      if (error instanceof ImageError) throw bad('file', error.message);
      throw error;
    }
    const key = `o/${organisationId}/${assetKind.replace('_', '-')}.${image.hash}.webp`;
    await this.deps.assets.put(key, image.body, 'image/webp');
    return this.deps.db.withPlatformTx(async (tx) => {
      const asset = await repo.insertAsset(tx, {
        organisationId,
        kind: assetKind,
        storageKey: key,
        bytes: image.body.length,
        width: image.width,
        height: image.height,
        originalBytes: file.length,
        uploadedBy: context.actor.id,
        fileName: cleanFileName(fileName),
        now: this.now(),
      });
      await this.audit(tx, context, organisationId, 'branding.asset_upload', asset.id, null, {
        kind: assetKind,
        bytes: asset.bytes,
        originalBytes: file.length,
      });
      return {
        assetId: asset.id,
        url: this.url(asset.storageKey) ?? '',
        bytes: asset.bytes,
        width: asset.width,
        height: asset.height,
        fileName: asset.fileName,
      };
    });
  }

  // ---- publish and restore ---------------------------------------------------------------------

  /** POST /v1/store/branding/publish (BR-03, BR-04): blocked unless every pair reads. */
  async publish(context: Context) {
    const organisationId = this.orgOf(context.actor);
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      await this.lock(tx, organisationId);
      const draft = await repo.versionWithStatus(tx, organisationId, 'draft');
      if (!draft) throw new AppError('SYS-409', { message: 'there is no draft to publish' });
      // Recomputed, so a stored report can never let a failing colour through.
      const slots = deriveSlots(draft.primaryColor, draft.accentColor);
      const report = contrastReport(slots);
      if (!report.passes)
        throw new AppError('SYS-409', {
          message: 'some colours are hard to read; fix them before publishing',
          details: { contrast: report },
        });
      const live = await repo.versionWithStatus(tx, organisationId, 'published');
      await repo.supersedePublished(tx, organisationId);
      await repo.markPublished(
        tx,
        draft.id,
        { derivedTokens: slots, contrastReport: report },
        context.actor.id,
        now,
      );
      const changed = COMPARED.filter(
        (k) => live === undefined || JSON.stringify(live[k]) !== JSON.stringify(draft[k]),
      );
      await this.audit(
        tx,
        context,
        organisationId,
        'branding.publish',
        draft.id,
        live ? { version: live.version } : null,
        { version: draft.version, changed },
      );
      await this.deps.analytics.track(
        tx,
        'branding_published',
        { app: 'store', userId: context.actor.id, organisationId },
        { fields_changed: changed.join(',') },
      );
      return this.one(tx, organisationId, draft.id);
    });
  }

  /** POST /v1/store/branding/versions/{id}/restore (BR-03): an old version becomes the draft. */
  async restore(context: Context, versionId: string) {
    const organisationId = this.orgOf(context.actor);
    return this.deps.db.withPlatformTx(async (tx) => {
      await this.lock(tx, organisationId);
      const source = await repo.versionById(tx, organisationId, versionId);
      if (!source) throw new AppError('SYS-404', { message: 'no such branding version' });
      if (source.status === 'draft')
        throw new AppError('SYS-409', { message: 'that version is already the draft' });
      const slots = deriveSlots(source.primaryColor, source.accentColor);
      const columns: repo.DraftColumns = {
        displayName: source.displayName,
        logoSquareKey: source.logoSquareKey,
        logoWideKey: source.logoWideKey,
        coverKey: source.coverKey,
        primaryColor: source.primaryColor,
        accentColor: source.accentColor,
        derivedTokens: slots,
        contrastReport: contrastReport(slots),
        welcomeMessage: source.welcomeMessage,
        receiptHeader: source.receiptHeader,
        receiptFooter: source.receiptFooter,
        socialLinks: source.socialLinks,
        qrSignDesign: source.qrSignDesign,
      };
      const id = await this.saveDraftIn(tx, organisationId, columns, context.actor.id);
      await this.audit(tx, context, organisationId, 'branding.restore', id, null, {
        fromVersion: source.version,
      });
      return this.one(tx, organisationId, id);
    });
  }

  // ---- Skipa team (BR-09) ----------------------------------------------------------------------

  /** GET /v1/admin/branding: every store's live branding. */
  async listAll() {
    return this.deps.db.withPlatformTx(async (tx) => {
      const rows = await repo.allPublished(tx);
      const names = await repo.organisationNames(tx, [
        ...new Set(rows.map((r) => r.organisationId)),
      ]);
      return this.view(tx, rows, names);
    });
  }

  /**
   * POST /v1/admin/organisations/{id}/branding/reset: the live version goes back to history, so
   * shoppers see Skipa's colours with the store's name until head office publishes again. Head
   * office is told by email, with the reason.
   */
  async reset(context: Context, organisationId: string, rawReason: string) {
    const reason = rawReason.trim();
    if (reason.length < 3) throw bad('reason', 'give a reason (at least 3 characters)');
    return this.deps.db.withPlatformTx(async (tx) => {
      const org = await this.lock(tx, organisationId);
      const live = await repo.versionWithStatus(tx, organisationId, 'published');
      if (!live)
        throw new AppError('SYS-409', { message: 'this store already has the default look' });
      await repo.supersedePublished(tx, organisationId);
      await this.audit(
        tx,
        context,
        organisationId,
        'branding.reset',
        live.id,
        { version: live.version },
        { status: 'superseded' },
        reason,
      );
      for (const h of await this.deps.identity.headOfficeAdminsIn(tx, organisationId))
        await this.deps.notifications.sendEmail(tx, {
          to: h.email,
          destinationMasked: maskEmail(h.email),
          templateKey: 'branding_reset',
          priority: 'normal',
          params: {
            name: h.name,
            storeName: org.name,
            reason,
            link: `${this.deps.storeAppUrl.replace(/\/$/, '')}/branding`,
          },
          recipient: { type: 'user', id: h.id },
          organisationId,
          related: { type: 'branding', id: live.id },
        });
      const names = new Map([[organisationId, org.name]]);
      const row = await repo.versionById(tx, organisationId, live.id);
      const [out] = await this.view(tx, row ? [row] : [], names);
      if (!out) throw new Error('branding version vanished');
      return out;
    });
  }

  private async audit(
    tx: Tx,
    context: Context,
    organisationId: string,
    action: string,
    targetId: string,
    before: unknown,
    after: unknown,
    reason: string | null = null,
  ) {
    await repo.insertAudit(tx, {
      actorId: context.actor.id,
      actorRole: context.actor.role,
      organisationId,
      action,
      targetId,
      before,
      after,
      reason,
      requestId: currentRequestId() ?? null,
      ipHash: this.deps.crypto.lookupKey('ip', context.ip),
    });
  }
}
