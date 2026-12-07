// Message templates (AD §6.9). Version 1 of each template lives here so a fresh database (and
// production, which is never seeded) can send codes and invites. A super admin can publish a new
// version in notification_templates (M6); an active row there takes precedence.
export type Channel = 'sms' | 'email';

export interface Template {
  key: string;
  channel: Channel;
  version: number;
  subject: string | null;
  body: string;
}

const t = (key: string, channel: Channel, subject: string | null, body: string): Template => ({
  key,
  channel,
  version: 1,
  subject,
  body,
});

export const BUILT_IN_TEMPLATES = [
  t(
    'shopper_code',
    'sms',
    null,
    "Your Skipa code is {{code}}. It expires in 10 minutes. Don't share it with anyone.",
  ),
  t(
    'staff_code',
    'email',
    'Your Skipa sign-in code',
    [
      'Your Skipa sign-in code is {{code}}.',
      '',
      "It expires in 10 minutes. If you didn't try to sign in, you can ignore this email.",
      '',
      'Skipa',
    ].join('\n'),
  ),
  t(
    'admin_code',
    'email',
    'Your super admin sign-in code',
    [
      'Your Skipa admin sign-in code is {{code}}.',
      '',
      "It expires in 10 minutes. If you didn't try to sign in, tell the Skipa team at once.",
      '',
      'Skipa',
    ].join('\n'),
  ),
  t(
    'staff_invite',
    'email',
    '{{inviterName}} invited you to {{organisationName}} on Skipa',
    [
      'Hello {{name}},',
      '',
      '{{inviterName}} has invited you to join {{organisationName}} on Skipa as {{roleLabel}}.',
      '',
      'Accept the invite: {{link}}',
      '',
      'The link works once and expires on {{expiresOn}}.',
      '',
      'Skipa',
    ].join('\n'),
  ),
  t(
    'admin_new_device',
    'email',
    'New sign-in to Skipa super admin',
    [
      'Your Skipa admin account was signed in to from a new device on {{when}} (WAT).',
      '',
      'Browser: {{browser}}',
      '',
      "If this wasn't you, tell the Skipa team at once.",
      '',
      'Skipa',
    ].join('\n'),
  ),
  // SH-21: app + email, never SMS. Prices and items are filled in by the receipts module.
  t(
    'receipt',
    'email',
    'Your receipt from {{storeName}} · {{total}}',
    [
      'Thank you for shopping at {{storeName}}, {{branchName}}.',
      '',
      'Receipt {{receiptNumber}} · {{issuedAt}} (WAT)',
      '',
      '{{lines}}',
      '',
      'Total: {{total}}',
      'Paid by {{paymentMethod}}',
      '',
      'Your receipt and exit code: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  // EXIT-004 (AD §6.9): store alert by email to the branch managers, never SMS.
  t(
    'exit_offline',
    'email',
    'Exit phone offline at {{branchName}}',
    [
      'Hello {{name}},',
      '',
      '{{deviceLabel}} at {{branchName}} has had no connection since {{since}} (WAT).',
      'Exit checks are paused on that phone until it reconnects.',
      '',
      'Check its Wi-Fi or mobile data, or use another exit phone.',
      '',
      'Skipa',
    ].join('\n'),
  ),
  // AD-07, AD §6.9: refunds are paid by the store outside Skipa; Skipa only records them.
  t(
    'refund_update',
    'email',
    '{{status}} · {{amount}} at {{storeName}}',
    [
      '{{headline}}',
      '',
      'Receipt {{receiptNumber}} · {{amount}}',
      '{{detail}}',
      '',
      'See it in the app: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  t(
    'refund_requested',
    'email',
    'Refund requested at {{branchName}} · {{receiptNumber}}',
    [
      'Hello {{name}},',
      '',
      'A refund of {{amount}} was requested for receipt {{receiptNumber}} at {{branchName}}.',
      'Reason: {{reason}}',
      '',
      'Approve or decline it on the dashboard: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  // SD-07, SD-Email "weekly": pilot stores, head office only.
  t(
    'weekly_loss',
    'email',
    'Pilot loss report · {{weekRange}} · {{change}}',
    [
      'Hello {{name}},',
      '',
      '{{headline}}.',
      '',
      '{{figures}}',
      '',
      'Open the full report: {{link}}',
      '',
      'Change which emails you get: {{settingsLink}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  // SD-06, SD-Email "daily".
  t(
    'daily_summary',
    'email',
    'Today at {{storeName}} · {{total}} through Skipa',
    [
      'Hello {{name}},',
      '',
      '{{headline}}.',
      '',
      '{{figures}}',
      '',
      'By branch:',
      '{{lines}}',
      '',
      "Open today's dashboard: {{link}}",
      '',
      "Figures come from Skipa's records and match your receipts and payouts.",
      'Change which emails you get: {{settingsLink}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  t(
    'platform_alert',
    'email',
    'Skipa alert · {{title}}',
    '{{text}}\n\n(Telegram could not be reached.)',
  ),
  t(
    'recon_items',
    'email',
    '{{title}}',
    ['Hello {{name}},', '', '{{detail}}', '', 'See the items: {{link}}', '', 'Skipa'].join('\n'),
  ),
  t(
    'pos_posting_failing',
    'email',
    '{{title}}',
    [
      'Hello {{name}},',
      '',
      '{{detail}}',
      '',
      'See what is waiting and retry: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  t(
    'refund_head_office',
    'email',
    'Refund of {{amount}} needs your approval · {{branchName}}',
    [
      'Hello {{name}},',
      '',
      'A refund of {{amount}} for receipt {{receiptNumber}} at {{branchName}} is above',
      "your organisation's limit of {{threshold}} and needs head office to decide.",
      'Reason: {{reason}}',
      '',
      'Decide on the dashboard: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  t(
    'refund_record_reminder',
    'email',
    'Record the refund payment · {{receiptNumber}}',
    [
      'Hello {{name}},',
      '',
      'The refund of {{amount}} for receipt {{receiptNumber}} at {{branchName}} was approved',
      '{{hours}} hours ago, but nobody has recorded paying the shopper yet.',
      '',
      'Once the store has paid them, record how and when: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  // BR-09: the Skipa team reset a store's branding to the default look.
  t(
    'branding_reset',
    'email',
    'Your Skipa branding was reset',
    [
      'Hello {{name}},',
      '',
      "Skipa's team reset {{storeName}} to Skipa's default look. Reason: {{reason}}",
      '',
      "Shoppers now see Skipa's colours with your store's name. Your versions are kept: restore one",
      'and publish it again from the dashboard: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  // PY-09, AD §6.9: head office hears of a chargeback; Skipa answers it automatically.
  t(
    'chargeback_raised',
    'email',
    'Chargeback raised · {{amount}} · {{receiptNumber}}',
    [
      'Hello {{name}},',
      '',
      "A shopper's bank has disputed {{amount}} paid for receipt {{receiptNumber}} at {{branchName}}.",
      'Skipa is sending the receipt, the items and the exit check to Paystack as evidence; you',
      "don't need to do anything now. If the chargeback is lost, the amount is listed as owed.",
      '',
      'Follow it on the dashboard: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  // AD §6.9: a store reply reaches the Support tab and, when we have an address, email.
  t(
    'support_reply',
    'email',
    '{{storeName}} replied · {{ticketNumber}}',
    [
      '{{storeName}} {{branchName}} replied to your message:',
      '',
      '{{reply}}',
      '',
      'Reply in the app: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
  // HP-12: no first reply in time → head office.
  t(
    'ticket_late',
    'email',
    'No reply yet · {{ticketNumber}} at {{branchName}}',
    [
      'Hello {{name}},',
      '',
      'Support message {{ticketNumber}} at {{branchName}} has had no reply within the time you set.',
      '',
      'Reply or pass it on: {{link}}',
      '',
      'Skipa',
    ].join('\n'),
  ),
] as const satisfies readonly Template[];

export type TemplateKey = (typeof BUILT_IN_TEMPLATES)[number]['key'];

export function builtInTemplate(key: TemplateKey, channel: Channel): Template | undefined {
  return BUILT_IN_TEMPLATES.find((x) => x.key === key && x.channel === channel);
}

export class TemplateError extends Error {
  override name = 'TemplateError';
}

const PLACEHOLDER = /\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g;

/** Fill {{placeholders}}. A missing value is a bug, so it throws instead of sending "{{code}}". */
export function render(text: string, params: Readonly<Record<string, string>>): string {
  return text.replace(PLACEHOLDER, (_match, name: string) => {
    const value = params[name];
    if (value === undefined) throw new TemplateError(`missing value for {{${name}}}`);
    return value;
  });
}

export function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '');
}
