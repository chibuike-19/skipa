// Enqueue side of notifications (AD §6.9). Called by other modules inside their transaction:
// the notification row and its job exist only if the caller's change commits.
//
// The message is rendered now (the code or link exists only in the caller's memory) and travels
// to the worker sealed with AES-256-GCM in the job payload, bound to the notification id. Neither
// the notifications table nor the job table ever holds a phone number, email address or code in
// clear; finished jobs are deleted after an hour (platform/queue.ts).
import {
  ALERT_PREFERENCES,
  alertKeyForTemplate,
  codesForAlertKey,
  effectivePreference,
  isAlertKey,
  isCriticalAlert,
  placeholdersOf,
  sendsToTelegramAtOnce,
  templateProblem,
} from '@skipa/domain/notifications';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import type { PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import { customEmail, designEmail, type EmailExtras, type EmailSender } from './email-designs.ts';
import { renderEmailHtml } from './email-layout.ts';
import * as repo from './repo.ts';
import {
  BUILT_IN_TEMPLATES,
  builtInTemplate,
  render,
  type Channel,
  type TemplateKey,
} from './templates.ts';

export interface SealedMessage {
  to: string;
  subject: string | null;
  text: string;
  /** The designed HTML part (email only; older sealed jobs have none). */
  html?: string | null;
  sender?: EmailSender;
  headers?: Record<string, string>;
}

export interface MessageInput {
  /** E.164 phone for SMS, email address for email. */
  to: string;
  destinationMasked: string;
  templateKey: TemplateKey;
  params: Readonly<Record<string, string>>;
  recipient: { type: repo.RecipientType; id: string | null };
  /** Structured data only the HTML part shows (receipt lines, the store's brand, figures). */
  extras?: EmailExtras;
  organisationId?: string | null;
  related?: { type: string; id: string };
}

// pg-boss runs higher numbers first.
const JOB_PRIORITY: Record<repo.Priority, number> = { critical: 10, normal: 5, bulk: 0 };
const PAGE_SIZE = 50;
/** Alert list filters: `active` (the default) is open and acknowledged. */
const STATUS_FILTERS: Record<string, readonly string[]> = {
  active: ['open', 'acknowledged'],
  open: ['open'],
  acknowledged: ['acknowledged'],
  resolved: ['resolved'],
  all: ['open', 'acknowledged', 'resolved'],
};

/**
 * The HTML part, sender and headers of an email: the template's design, or a super admin's own
 * wording in the same frame when they published a version (NT-03).
 */
export function emailParts(
  input: Pick<MessageInput, 'templateKey' | 'params' | 'extras'>,
  message: { subject: string | null; text: string },
  custom: boolean,
  /** The public base URL of the email images; without it the wordmark is text. */
  assetsUrl?: string,
): Pick<SealedMessage, 'html' | 'sender' | 'headers'> {
  const subject = message.subject ?? '';
  const designed = custom
    ? customEmail(input.templateKey, input.params, input.extras ?? {}, {
        subject,
        text: message.text,
      })
    : designEmail(input.templateKey, input.params, input.extras);
  if (designed === null) return { html: null };
  return {
    html: renderEmailHtml(designed.doc, subject, assetsUrl === undefined ? {} : { assetsUrl }),
    sender: designed.sender,
    ...(designed.headers && { headers: designed.headers }),
  };
}

export function sealContext(notificationId: string) {
  return `notification:${notificationId}`;
}

export class NotificationsService {
  private readonly queue: Enqueuer;
  private readonly crypto: PiiCrypto;
  /** The alert centre, preferences and templates read through it (worker-only uses omit it). */
  private readonly db: Database | undefined;
  private readonly now: () => Date;
  private readonly emailAssetsUrl: string | undefined;

  constructor(deps: {
    queue: Enqueuer;
    crypto: PiiCrypto;
    db?: Database;
    now?: () => Date;
    /** Public base URL of the email images (`<PUBLIC_API_URL>/email-assets`). */
    emailAssetsUrl?: string;
  }) {
    this.queue = deps.queue;
    this.crypto = deps.crypto;
    this.db = deps.db;
    this.emailAssetsUrl = deps.emailAssetsUrl;
    this.now = deps.now ?? (() => new Date());
  }

  private database(): Database {
    if (!this.db) throw new Error('NotificationsService needs a database for this call');
    return this.db;
  }

  /**
   * Raise (or count again) an alert for the alert centre, inside the caller's transaction. A new
   * critical or high platform alert also goes to the Skipa team's Telegram (AD-05).
   */
  async raiseAlertIn(tx: Tx, alert: repo.NewAlert, now = new Date()) {
    const { id, inserted } = await repo.raiseAlert(tx, alert, now);
    if (inserted) await this.fanOutIn(tx, id, alert);
  }

  /** Raise an alert unless one with the same key is already open; true when this call raised it. */
  async raiseNewAlertIn(tx: Tx, alert: repo.NewAlert, now = new Date()) {
    const id = await repo.raiseNewAlert(tx, alert, now);
    if (id !== null) await this.fanOutIn(tx, id, alert);
    return id !== null;
  }

  private async fanOutIn(tx: Tx, alertId: string, alert: repo.NewAlert) {
    if (alert.scope !== 'platform' || !sendsToTelegramAtOnce(alert.severity)) return;
    await this.queue.enqueue(
      tx,
      'notifications.send_telegram',
      { alertId },
      { priority: alert.severity === 'critical' ? 10 : 5 },
    );
  }

  async resolveAlertIn(tx: Tx, dedupeKey: string, now = new Date()) {
    await repo.resolveAlert(tx, dedupeKey, now);
  }

  /** SMS is for shopper sign-in and registration codes only (brief §2). */
  async sendSms(tx: Tx, input: MessageInput): Promise<string> {
    if (!input.to.startsWith('+234')) throw new Error('SMS goes only to +234 numbers');
    return this.enqueue(tx, 'sms', 'critical', input);
  }

  async sendEmail(tx: Tx, input: MessageInput & { priority: repo.Priority }): Promise<string> {
    return this.enqueue(tx, 'email', input.priority, input);
  }

  /**
   * A staff alert by email, unless the person switched that kind off (NT-04; critical kinds cannot
   * be): then null and nothing is sent.
   */
  async sendAlertEmail(
    tx: Tx,
    input: MessageInput & { priority: repo.Priority },
  ): Promise<string | null> {
    const key = alertKeyForTemplate(input.templateKey);
    if (
      input.recipient.type === 'user' &&
      input.recipient.id !== null &&
      key &&
      !isCriticalAlert(key)
    ) {
      const saved = (await repo.preferences(tx, input.recipient.id)).find(
        (p) => p.alertKey === key,
      );
      if (!effectivePreference(key, saved).email) return null;
    }
    return this.enqueue(tx, 'email', input.priority, input);
  }

  private async enqueue(
    tx: Tx,
    channel: Channel,
    priority: repo.Priority,
    input: MessageInput,
  ): Promise<string> {
    const saved = await repo.activeTemplate(tx, input.templateKey, channel);
    const template = saved ?? builtInTemplate(input.templateKey, channel);
    if (!template) throw new Error(`no ${channel} template ${input.templateKey}`);
    const message: SealedMessage = {
      to: input.to,
      subject: template.subject === null ? null : render(template.subject, input.params),
      text: render(template.body, input.params),
    };
    if (channel === 'email') {
      // Staff emails name the store in the header ("Adunni Mart · Lekki Phase 1", EM-F02).
      const extras: EmailExtras = { ...input.extras };
      if (
        extras.organisationName === undefined &&
        extras.brand === undefined &&
        input.organisationId
      )
        extras.organisationName = await repo.organisationName(tx, input.organisationId);
      Object.assign(
        message,
        emailParts({ ...input, extras }, message, saved !== undefined, this.emailAssetsUrl),
      );
    }
    const id = await repo.insertNotification(tx, {
      organisationId: input.organisationId ?? null,
      recipientType: input.recipient.type,
      recipientId: input.recipient.id,
      channel,
      templateKey: template.key,
      templateVersion: template.version,
      priority,
      destinationMasked: input.destinationMasked,
      relatedType: input.related?.type ?? null,
      relatedId: input.related?.id ?? null,
    });
    const sealed = this.crypto.encrypt(JSON.stringify(message), sealContext(id)).toString('base64');
    await this.queue.enqueue(
      tx,
      channel === 'sms' ? 'notifications.send_sms' : 'notifications.send_email',
      { notificationId: id, sealed },
      { priority: JOB_PRIORITY[priority] },
    );
    return id;
  }

  // ---- alert centre (PRD 9, 14.4) ---------------------------------------------------------------

  private alertOut(a: repo.AlertRow) {
    return {
      id: a.id,
      severity: a.severity,
      code: a.code,
      title: a.title,
      body: a.body,
      linkPath: a.linkPath,
      status: a.status,
      occurrences: a.occurrences,
      firstSeenAt: a.firstSeenAt.toISOString(),
      lastSeenAt: a.lastSeenAt.toISOString(),
      branchId: a.branchId,
      branchName: a.branchName,
    };
  }

  private statusFilter(status: string | undefined) {
    const statuses = STATUS_FILTERS[status ?? 'active'];
    if (!statuses)
      throw new AppError('SYS-400', {
        message: 'status is active, open, acknowledged, resolved or all',
        details: { field: 'status' },
      });
    return statuses;
  }

  private cursor(cursor: string | undefined) {
    if (cursor === undefined || cursor === '') return null;
    const id = Buffer.from(cursor, 'base64url').toString('utf8');
    if (!/^[0-9a-f-]{36}$/.test(id))
      throw new AppError('SYS-400', { message: 'bad cursor', details: { field: 'cursor' } });
    return id;
  }

  private page(rows: repo.AlertRow[]) {
    const data = rows.slice(0, PAGE_SIZE);
    const last = data.at(-1);
    return {
      data: data.map((a) => this.alertOut(a)),
      nextCursor:
        rows.length > PAGE_SIZE && last ? Buffer.from(last.id).toString('base64url') : null,
    };
  }

  /**
   * GET /v1/store/alerts: the organisation's alerts (a manager's: their branches and store-wide),
   * without the non-critical kinds this person switched off on the dashboard (NT-04).
   */
  async storeAlerts(
    actor: StaffIdentity,
    query: { status?: string; cursor?: string; branchId?: string },
  ) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    const one = query.branchId === undefined || query.branchId === '' ? null : query.branchId;
    if (one !== null && actor.role !== 'head_office_admin' && !actor.branchIds.includes(one))
      throw new AppError('AUTH-005', { message: 'not your branch' });
    const statuses = this.statusFilter(query.status);
    const before = this.cursor(query.cursor);
    return this.database().withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const saved = await repo.preferences(tx, actor.id);
      const excludeCodes = saved.flatMap((p) =>
        isAlertKey(p.alertKey) && !effectivePreference(p.alertKey, p).inApp
          ? codesForAlertKey(p.alertKey)
          : [],
      );
      const rows = await repo.listAlerts(tx, {
        platform: false,
        organisationId,
        branchIds:
          one !== null ? [one] : actor.role === 'head_office_admin' ? null : actor.branchIds,
        statuses,
        excludeCodes,
        before,
        limit: PAGE_SIZE + 1,
      });
      return this.page(rows);
    });
  }

  /** POST /v1/store/alerts/{alertId}/acknowledge. */
  async acknowledgeStoreAlert(actor: StaffIdentity, alertId: string) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    await this.database().withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const alert = await repo.alertById(tx, alertId);
      if (
        !alert ||
        alert.scope === 'platform' ||
        alert.organisationId !== organisationId ||
        (actor.role !== 'head_office_admin' &&
          alert.branchId !== null &&
          !actor.branchIds.includes(alert.branchId))
      )
        throw new AppError('SYS-404', { message: 'no such alert' });
      await this.acknowledgeIn(tx, alert, actor.id);
    });
  }

  private async acknowledgeIn(tx: Tx, alert: repo.AlertRow, userId: string) {
    if (alert.status === 'resolved')
      throw new AppError('SYS-409', { message: 'this alert is already resolved' });
    await repo.acknowledgeAlert(tx, alert.id, userId);
  }

  /** GET /v1/admin/alerts: the platform alert centre (mirrors Telegram, 14.4). */
  async platformAlerts(query: { status?: string; cursor?: string }) {
    const statuses = this.statusFilter(query.status);
    const before = this.cursor(query.cursor);
    return this.database().withPlatformTx(async (tx) =>
      this.page(
        await repo.listAlerts(tx, {
          platform: true,
          organisationId: null,
          branchIds: null,
          statuses,
          excludeCodes: [],
          before,
          limit: PAGE_SIZE + 1,
        }),
      ),
    );
  }

  /** POST /v1/admin/alerts/{alertId}/acknowledge. Critical alerts stop re-sending to Telegram. */
  async acknowledgePlatformAlert(actor: StaffIdentity, alertId: string) {
    await this.database().withPlatformTx(async (tx) => {
      const alert = await repo.alertById(tx, alertId);
      if (alert?.scope !== 'platform') throw new AppError('SYS-404', { message: 'no such alert' });
      await this.acknowledgeIn(tx, alert, actor.id);
    });
  }

  // ---- preferences (NT-04) ----------------------------------------------------------------------

  /** GET /v1/me/notification-preferences: every alert kind, with this person's setting. */
  async preferencesOf(actor: StaffIdentity) {
    return this.database().withPlatformTx(async (tx) => {
      const saved = await repo.preferences(tx, actor.id);
      return ALERT_PREFERENCES.map((p) => ({
        alertKey: p.key,
        ...effectivePreference(
          p.key,
          saved.find((s) => s.alertKey === p.key),
        ),
        critical: p.critical,
      }));
    });
  }

  /**
   * PUT /v1/me/notification-preferences: non-critical kinds only; a critical one switched off is
   * refused (409), an unknown kind is 400.
   */
  async savePreferencesOf(
    actor: StaffIdentity,
    rows: { alertKey: string; inApp: boolean; email: boolean }[],
  ) {
    const unknown = rows.filter((r) => !isAlertKey(r.alertKey)).map((r) => r.alertKey);
    if (unknown.length > 0)
      throw new AppError('SYS-400', {
        message: `unknown alert: ${unknown.join(', ')}`,
        details: { field: 'alertKey' },
      });
    const locked = rows.filter(
      (r) => isAlertKey(r.alertKey) && isCriticalAlert(r.alertKey) && (!r.inApp || !r.email),
    );
    if (locked.length > 0)
      throw new AppError('SYS-409', {
        message: `critical alerts cannot be switched off: ${locked.map((r) => r.alertKey).join(', ')}`,
        details: { alertKeys: locked.map((r) => r.alertKey) },
      });
    await this.database().withPlatformTx((tx) =>
      repo.savePreferences(
        tx,
        actor.id,
        rows.map((r) => ({ alertKey: r.alertKey, inApp: r.inApp, email: r.email })),
      ),
    );
    return this.preferencesOf(actor);
  }

  // ---- templates (NT-03) ------------------------------------------------------------------------

  /** GET /v1/admin/templates: each built-in template and every saved version. */
  async templates() {
    return this.database().withPlatformTx(async (tx) => {
      const saved = await repo.templateVersions(tx);
      const builtIn = BUILT_IN_TEMPLATES.map((b) => ({
        key: b.key,
        channel: b.channel,
        version: b.version,
        subject: b.subject,
        body: b.body,
        active: !saved.some((s) => s.key === b.key && s.channel === b.channel && s.active),
        // Built into the code: no date or author.
        updatedAt: null,
        updatedByName: null,
      }));
      // Gap 99: each saved version's date and author ("last edited 18 Nov").
      const versions = saved.map(({ createdAt, ...v }) => ({
        ...v,
        updatedAt: createdAt.toISOString(),
      }));
      return [...builtIn, ...versions].sort(
        (a, b) =>
          a.key.localeCompare(b.key) || a.channel.localeCompare(b.channel) || b.version - a.version,
      );
    });
  }

  /**
   * PUT /v1/admin/templates/{templateKey}/{channel}: a new version (never an edit), active when
   * asked. Only templates the code sends, with the placeholders it fills. Audited.
   */
  async saveTemplate(
    actor: StaffIdentity,
    key: string,
    channel: string,
    input: { subject?: string | undefined; body: string; activate?: boolean | undefined },
  ) {
    const builtIn = BUILT_IN_TEMPLATES.find((b) => b.key === key && b.channel === channel);
    if (!builtIn) throw new AppError('SYS-404', { message: `no ${channel} template ${key}` });
    const subject = input.subject ?? null;
    const problem = templateProblem({
      channel,
      subject,
      body: input.body,
      allowed: placeholdersOf(`${builtIn.subject ?? ''} ${builtIn.body}`),
    });
    if (problem !== null)
      throw new AppError('SYS-400', { message: problem, details: { field: 'body' } });
    const now = this.now();
    return this.database().withPlatformTx(async (tx) => {
      const latest = await repo.lockLatestTemplate(tx, key, channel);
      const version = Math.max(latest ?? 0, builtIn.version) + 1;
      const active = input.activate ?? false;
      await repo.insertTemplate(tx, {
        key,
        channel,
        version,
        subject,
        body: input.body,
        active,
        updatedBy: actor.id,
        now,
      });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'notifications.template_save',
        targetType: 'notification_template',
        before: { key, channel, version: latest },
        after: { key, channel, version, active },
        requestId: currentRequestId() ?? null,
      });
      return {
        key,
        channel: channel as Channel,
        version,
        subject,
        body: input.body,
        active,
        updatedAt: now.toISOString(),
        updatedByName: actor.name,
      };
    });
  }
}
