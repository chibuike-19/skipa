// Staff alert preferences, alert codes and the Telegram format (PRD 9, NT-03, NT-04, AD §6.9).
// Pure: no I/O.

/**
 * What a staff member can choose to see on the dashboard and by email (NT-04, AD §6.9). Critical
 * ones are locked on: a person cannot switch them off. Dashboard-only ones are never emailed (exit
 * phone offline: lead, 10 Dec 2026).
 */
export const ALERT_PREFERENCES = [
  { key: 'refund_requested', critical: false },
  { key: 'refund_head_office', critical: false },
  { key: 'refund_record_reminder', critical: false },
  { key: 'exit_mismatch', critical: false },
  { key: 'exit_offline', critical: true, dashboardOnly: true },
  { key: 'checker_signal', critical: false },
  { key: 'pos_failing', critical: true },
  { key: 'payout_mismatch', critical: true },
  { key: 'chargeback_raised', critical: true },
  { key: 'ticket_late', critical: false },
  { key: 'daily_summary', critical: false },
  { key: 'weekly_loss', critical: false },
] as const;

export type AlertKey = (typeof ALERT_PREFERENCES)[number]['key'];

export function isAlertKey(key: string): key is AlertKey {
  return ALERT_PREFERENCES.some((p) => p.key === key);
}

export function isCriticalAlert(key: AlertKey): boolean {
  return ALERT_PREFERENCES.find((p) => p.key === key)?.critical ?? false;
}

/** The preference that governs a staff email, by its template. */
const TEMPLATE_ALERT: Readonly<Record<string, AlertKey>> = {
  refund_requested: 'refund_requested',
  refund_head_office: 'refund_head_office',
  refund_record_reminder: 'refund_record_reminder',
  exit_mismatch: 'exit_mismatch',
  exit_offline: 'exit_offline',
  checker_signal: 'checker_signal',
  pos_posting_failing: 'pos_failing',
  recon_items: 'payout_mismatch',
  chargeback_raised: 'chargeback_raised',
  ticket_late: 'ticket_late',
  daily_summary: 'daily_summary',
  weekly_loss: 'weekly_loss',
};

export function alertKeyForTemplate(templateKey: string): AlertKey | undefined {
  return TEMPLATE_ALERT[templateKey];
}

/** Dashboard alert codes and the preference that governs them (POS-* and RECON-* below). */
const CODE_ALERT: readonly (readonly [string, AlertKey])[] = [
  ['EXIT-004', 'exit_offline'],
  ['EXIT-006', 'exit_mismatch'],
  ['PAY-012', 'chargeback_raised'],
  ['SUPP-004', 'ticket_late'],
  ['PAY-021', 'refund_head_office'],
  ['PAY-022', 'refund_record_reminder'],
];

/** The preference that governs a dashboard alert, by its code. */
export function alertKeyForCode(code: string): AlertKey | undefined {
  if (code.startsWith('POS-')) return 'pos_failing';
  if (code.startsWith('RECON-')) return 'payout_mismatch';
  return CODE_ALERT.find(([c]) => c === code)?.[1];
}

/** The dashboard codes a (non-critical) preference hides when switched off. */
export function codesForAlertKey(key: AlertKey): string[] {
  return CODE_ALERT.filter(([, k]) => k === key).map(([c]) => c);
}

/** False for a dashboard-only alert: it is never emailed. */
export function isEmailedAlert(key: AlertKey): boolean {
  return !ALERT_PREFERENCES.some((p) => p.key === key && 'dashboardOnly' in p);
}

/**
 * A saved row that switches off a critical alert (refused, 409). Email off is fine for a
 * dashboard-only one: it has no email to switch off.
 */
export function switchesOffCritical(row: { alertKey: string; inApp: boolean; email: boolean }) {
  if (!isAlertKey(row.alertKey) || !isCriticalAlert(row.alertKey)) return false;
  return !row.inApp || (!row.email && isEmailedAlert(row.alertKey));
}

/** The person's setting, or the default (both on). Critical alerts are always on. */
export function effectivePreference(
  key: AlertKey,
  saved: { inApp: boolean; email: boolean } | undefined,
): { inApp: boolean; email: boolean } {
  const email = isEmailedAlert(key);
  if (isCriticalAlert(key) || !saved) return { inApp: true, email };
  return { inApp: saved.inApp, email: email && saved.email };
}

// ---- Telegram (AD-05) ------------------------------------------------------------------------------

export type AlertSeverity = 'critical' | 'high' | 'medium' | 'low' | 'store';

const MARKER: Record<AlertSeverity, string> = {
  critical: '🔴 CRITICAL',
  high: '🟠 HIGH',
  medium: '🟡 MEDIUM',
  low: '⚪ LOW',
  store: '⚪ STORE',
};

/** Telegram re-sends a critical alert this often while it stays open. */
export const CRITICAL_RENOTIFY_MS = 30 * 60 * 1000;

/** Critical and high platform alerts go to Telegram at once; medium and low wait for the digest. */
export function sendsToTelegramAtOnce(severity: AlertSeverity): boolean {
  return severity === 'critical' || severity === 'high';
}

/**
 * One Telegram line (AD §6.9): `🔴 CRITICAL PAY-007 · Payment verification timed out · Harbour
 * Grocers · 212 events · https://admin.skipa.ng/errors/PAY-007`. Emoji only as the severity marker.
 */
export function telegramLine(alert: {
  severity: AlertSeverity;
  code: string;
  title: string;
  storeName: string | null;
  occurrences: number;
  link: string | null;
}): string {
  return [
    `${MARKER[alert.severity]} ${alert.code}`,
    alert.title,
    ...(alert.storeName === null ? [] : [alert.storeName]),
    `${String(alert.occurrences)} event${alert.occurrences === 1 ? '' : 's'}`,
    ...(alert.link === null ? [] : [alert.link]),
  ].join(' · ');
}

// ---- templates (NT-03) -----------------------------------------------------------------------------

const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** The {{placeholders}} a template uses. */
export function placeholdersOf(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? ''))].sort();
}

/**
 * Why a new version cannot be saved, or null: it may only use placeholders the built-in one does
 * (the code fills nothing else), and SMS must fit one 160-character message once filled.
 */
export function templateProblem(input: {
  channel: string;
  subject: string | null;
  body: string;
  allowed: readonly string[];
}): string | null {
  if (input.body.trim() === '') return 'body is empty';
  if (input.body.length > 5_000) return 'body is longer than 5,000 characters';
  if (input.channel === 'email' && (input.subject ?? '').trim() === '')
    return 'email needs a subject';
  const used = placeholdersOf(`${input.subject ?? ''} ${input.body}`);
  const unknown = used.filter((p) => !input.allowed.includes(p));
  if (unknown.length > 0) return `unknown placeholders: ${unknown.join(', ')}`;
  if (input.channel === 'sms' && input.body.replace(PLACEHOLDER, '').length > 140)
    return 'an SMS must stay within 160 characters once filled';
  return null;
}
