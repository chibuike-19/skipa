// Which design each email wears (15 Emails EM-F01–F03, EmailT; SD-Email for the summaries).
//
// A design takes the same params as the plain-text template, plus optional structured extras
// (receipt lines, the store's brand, summary figures) that only the HTML can show. Where the canvas
// and the architecture disagree, the architecture wins (AD-04 invites by email for every role,
// AD-05 never SMS for alerts, AD-07 refunds paid by the store, not through Paystack).
//
// When a super admin has published their own wording for a template (NT-03), that wording wins:
// `customEmail` puts their text into the same frame (header, button-free body, footer).
import type { EmailDoc, EmailHeader, EmailRow, EmailSection, Tone } from './email-layout.ts';
import type { TemplateKey } from './templates.ts';

/** Who an email is from: a display name and the part before the @ (EM-F00 "Email catalogue"). */
export interface EmailSender {
  name: string;
  local: 'receipts' | 'help' | 'privacy' | 'team' | 'alerts' | 'reports' | 'security';
}

export interface StoreBrand {
  /** The store's display name (its published branding, else its own name). */
  name: string;
  primary: string;
  onPrimary: string;
}

export interface EmailExtras {
  /** Shopper emails from a store: its brand for the header and button (D-13). */
  brand?: StoreBrand;
  /** Staff emails: the store's name for the header ("Adunni Mart · Lekki Phase 1"). */
  organisationName?: string;
  /** Header label on sign-in codes: which app the code opens. */
  surfaceLabel?: string;
  shopperFirstName?: string | null;
  /** Receipt lines. */
  items?: { name: string; detail: string; amount: string }[];
  /** Receipt facts and other label/value rows. */
  rows?: EmailRow[];
  /** Receipt: the exit window ("15:05"), the store's own footer text, why it was sent. */
  exitValidUntil?: string;
  storeNote?: string | null;
  receiptTrigger?: 'auto_opt_in' | 'shopper_request';
  /** Refund updates. */
  refund?: {
    decision: 'approved' | 'declined' | 'paid';
    reason: string;
    declineReason: string | null;
    method: string | null;
    paidOn: string | null;
    reference: string | null;
  };
  /** The time a support reply was sent (WAT). */
  replyAt?: string;
  /** Platform alerts: severity decides the red header. */
  severity?: string;
  /** Summaries: figure tiles and lists. */
  tiles?: EmailDoc['tiles'];
  sections?: EmailSection[];
}

export interface DesignedEmail {
  doc: EmailDoc;
  sender: EmailSender;
  /** Extra headers, e.g. List-Unsubscribe on emails people can switch off (NT-04). */
  headers?: Record<string, string>;
}

type Params = Readonly<Record<string, string>>;

const p = (params: Params, key: string, fallback = ''): string => params[key] ?? fallback;

const SKIPA: EmailHeader = { kind: 'skipa' };

function storeHeader(x: EmailExtras, params: Params): EmailHeader {
  if (x.brand)
    return {
      kind: 'store',
      storeName: x.brand.name,
      primary: x.brand.primary,
      onPrimary: x.brand.onPrimary,
    };
  // No brand given: Skipa's colours with the store's name (BR-07).
  return {
    kind: 'store',
    storeName: p(params, 'storeName', 'Skipa'),
    primary: '#23336B',
    onPrimary: '#FFFFFF',
  };
}

function storeName(x: EmailExtras, params: Params) {
  return x.brand?.name ?? p(params, 'storeName', 'the store');
}

/** The store dashboard's notification settings, from any dashboard link in the email. */
function settingsUrl(params: Params): string | null {
  try {
    return `${new URL(p(params, 'link')).origin}/settings?tab=notifications`;
  } catch {
    return null;
  }
}

function shopperFooter(store: string, branch: string, why: string): string[] {
  return [
    branch === '' ? store : `${store}, ${branch}`,
    'Replies to this email aren’t read. For help, open your receipt in Skipa and tap Need help.',
    `Why you got this: ${why}`,
  ];
}

function staffFooter(why: string): string[] {
  return [
    why,
    'Skipa · Lagos, Nigeria',
    'Replies to this email aren’t read. Change which emails you get in Settings → Notifications.',
  ];
}

function staffLabel(x: EmailExtras, params: Params): string {
  const org = x.organisationName;
  const branch = params.branchName;
  if (org !== undefined && branch !== undefined && branch !== '') return `${org} · ${branch}`;
  return org ?? branch ?? 'Store dashboard';
}

/** Staff alerts people may switch off: a List-Unsubscribe header pointing at their settings. */
function switchable(params: Params): Record<string, string> | undefined {
  const url = settingsUrl(params);
  return url === null ? undefined : { 'List-Unsubscribe': `<${url}>` };
}

const link = (label: string, params: Params) => ({ label, url: p(params, 'link') });

const callout = (tone: Tone, title: string, text: string) => ({ tone, title, text });

type Design = (params: Params, x: EmailExtras) => DesignedEmail;

const DESIGNS: Record<TemplateKey, Design | null> = {
  // SMS only (brief §2): never an email.
  shopper_code: null,

  // EM-11: dashboard and exit sign-in code. The code is never in the subject or preview.
  staff_code: (params, x) => ({
    sender: { name: 'Skipa', local: 'team' },
    doc: {
      preview: 'It lasts 10 minutes. Never share it.',
      header: SKIPA,
      label: x.surfaceLabel ?? 'Sign-in',
      headline: 'Your sign-in code',
      lead: 'Type this code on the Skipa sign-in screen.',
      code: { value: p(params, 'code'), note: 'Lasts 10 minutes · works once' },
      notes: [
        'Skipa will never ask for this code by phone, SMS or chat. Didn’t try to sign in? You can ignore this; no one can get in without the code. If it keeps happening, tell your head office admin.',
      ],
      footer: staffFooter('You got this because someone asked to sign in with this email.'),
    },
  }),

  // EM-20.
  admin_code: (params) => ({
    sender: { name: 'Skipa security', local: 'security' },
    doc: {
      preview: 'It lasts 10 minutes. Never share it.',
      header: SKIPA,
      label: 'Super admin',
      headline: 'Super admin sign-in code',
      lead: 'Type this code to open the Skipa super admin dashboard.',
      code: { value: p(params, 'code'), note: 'Lasts 10 minutes · works once' },
      notes: [
        'This account can see every store’s money and shopper data. Skipa will never ask for this code. Didn’t ask for it? Change your email password now and tell the Skipa team; someone may know it.',
      ],
      footer: ['Skipa security', 'Sent to every super admin sign-in request.'],
    },
  }),

  // EM-21 (NF-27).
  admin_new_device: (params) => ({
    sender: { name: 'Skipa security', local: 'security' },
    doc: {
      preview: `${p(params, 'when')} (WAT)`,
      header: SKIPA,
      label: 'Super admin',
      headline: 'New device signed in',
      lead: 'Someone signed in to super admin from a device we haven’t seen before.',
      callout: callout(
        'warning',
        'Was this you?',
        'If yes, there’s nothing to do. If not, change your email password now and tell the Skipa team at once.',
      ),
      sections: [
        {
          title: 'Sign-in',
          rows: [
            { label: 'Browser', value: p(params, 'browser') },
            { label: 'Time', value: `${p(params, 'when')} (WAT)` },
          ],
        },
      ],
      notes: [
        'Your sign-in uses an email code. Turn on the second sign-in step in Configuration before you add another super admin.',
      ],
      footer: ['Skipa security', 'Sent every time super admin is opened on a new device.'],
    },
  }),

  // EM-10. Every role, exit checkers included, is invited by email (AD-04).
  staff_invite: (params) => {
    const org = p(params, 'organisationName');
    return {
      sender: { name: 'Skipa', local: 'team' },
      doc: {
        preview: `Join as ${p(params, 'roleLabel')}. The invite works for 7 days.`,
        header: SKIPA,
        label: org,
        headline: `Join ${org} on Skipa`,
        lead: `${p(params, 'inviterName')} added you as ${p(params, 'roleLabel')}. Accept to start using Skipa at ${org}.`,
        cta: link('Accept invite', params),
        sections: [
          {
            title: 'Your invite',
            rows: [
              { label: 'Role', value: p(params, 'roleLabel') },
              { label: 'Invited by', value: p(params, 'inviterName') },
              { label: 'Expires', value: `${p(params, 'expiresOn')} · works once` },
            ],
          },
        ],
        notes: [
          'There’s no password. You sign in with this email address and a 6-digit code we send each time.',
          'Not expecting this? Ignore it. Nothing happens unless you accept.',
        ],
        footer: staffFooter(`You got this because ${org} invited this email address.`),
      },
    };
  },

  // EM-01. No QR in the email: the button opens the live receipt, which shows its state.
  receipt: (params, x) => {
    const store = storeName(x, params);
    const branch = p(params, 'branchName');
    const total = p(params, 'total');
    const until = x.exitValidUntil;
    const notes = [
      ...(x.storeNote !== undefined && x.storeNote !== null && x.storeNote !== ''
        ? [x.storeNote]
        : []),
      `${until === undefined ? 'When the exit code expires' : `After ${until}`} it stops working at the express exit. Show this receipt at a till; you’ve already paid. Something wrong? Open the receipt and tap Request a refund.`,
    ];
    return {
      sender: { name: `${store} via Skipa`, local: 'receipts' },
      doc: {
        preview: `Paid by ${p(params, 'paymentMethod').toLowerCase()}.${until === undefined ? '' : ` Your exit code works until ${until}.`}`,
        header: storeHeader(x, params),
        label: branch,
        headline:
          x.shopperFirstName !== undefined && x.shopperFirstName !== null
            ? `Thanks, ${x.shopperFirstName}. You’ve paid ${total}.`
            : `Thanks for shopping. You’ve paid ${total}.`,
        lead: `Here’s your receipt from ${store}, ${branch}.`,
        ...(until !== undefined && {
          callout: callout(
            'success',
            `Paid · exit code valid until ${until}`,
            'Open your receipt and show the code at the express exit. It works once.',
          ),
        }),
        ...(x.items && { items: x.items, total: { label: 'Total paid', value: total } }),
        cta: link('Open receipt and exit code', params),
        sections: [
          {
            title: 'Receipt details',
            rows: x.rows ?? [
              { label: 'Receipt number', value: p(params, 'receiptNumber'), ref: true },
              { label: 'Date', value: p(params, 'issuedAt') },
              { label: 'Paid with', value: p(params, 'paymentMethod') },
            ],
          },
        ],
        notes,
        footer: shopperFooter(
          store,
          branch,
          x.receiptTrigger === 'shopper_request'
            ? 'you asked for this receipt by email.'
            : 'you asked for receipts by email.',
        ),
        powered: true,
      },
    };
  },

  // EM-02, EM-03, EM-04. The store pays refunds itself and records it in Skipa (AD-07).
  refund_update: (params, x) => {
    const store = storeName(x, params);
    const amount = p(params, 'amount');
    const receipt = p(params, 'receiptNumber');
    const r = x.refund;
    const base = {
      header: storeHeader(x, params),
      label: p(params, 'branchName', store),
      footer: shopperFooter(store, p(params, 'branchName'), 'you asked this store for a refund.'),
      powered: true,
    };
    const receiptRow: EmailRow = { label: 'Receipt', value: receipt, ref: true };
    const sender: EmailSender = { name: `${store} via Skipa`, local: 'receipts' };
    if (r?.decision === 'declined')
      return {
        sender,
        doc: {
          ...base,
          preview: 'The store couldn’t approve it. Here’s why, and what you can do.',
          headline: 'We couldn’t approve your refund',
          lead: `${store} looked at your request for receipt ${receipt} and couldn’t approve it.`,
          callout: callout('neutral', `${store} said`, r.declineReason ?? ''),
          cta: link('Open your receipt', params),
          sections: [
            {
              title: 'Request details',
              rows: [
                { label: 'Amount asked for', value: `${amount} (whole order)` },
                { label: 'Reason you gave', value: r.reason },
                receiptRow,
              ],
            },
          ],
          notes: [
            'Nothing has been taken from you. Your receipt and stars stay as they were. To ask again, open the receipt and tap Need help.',
          ],
        },
      };
    if (r?.decision === 'paid')
      return {
        sender,
        doc: {
          ...base,
          preview: `${store} paid you back ${amount}.`,
          headline: 'Your refund has been paid',
          lead: `${store} has paid you back ${amount}.`,
          callout: callout(
            'success',
            `Paid · ${amount}`,
            `Paid by ${r.method ?? 'the store'}${r.paidOn === null ? '' : ` on ${r.paidOn}`}. A bank transfer or card reversal can take 1 to 3 working days to show.`,
          ),
          cta: link('View receipt', params),
          sections: [
            {
              title: 'Refund details',
              rows: [
                { label: 'Amount', value: `${amount} (whole order)` },
                ...(r.method === null ? [] : [{ label: 'Paid by', value: r.method }]),
                ...(r.paidOn === null ? [] : [{ label: 'Paid', value: r.paidOn }]),
                ...(r.reference === null
                  ? []
                  : [{ label: 'Refund reference', value: r.reference, ref: true }]),
                receiptRow,
              ],
            },
          ],
          notes: [
            'Haven’t received it after 5 working days? Open the receipt and tap Need help; the store can see the details above.',
          ],
        },
      };
    return {
      sender,
      doc: {
        ...base,
        preview: `${store} will pay you back ${amount} itself.`,
        headline: 'Your refund is approved',
        lead: `${store} approved your refund for receipt ${receipt}.`,
        callout: callout(
          'success',
          `Approved · ${amount}`,
          'The store pays refunds itself, not through Skipa. We’ll email you again when they record it as paid.',
        ),
        cta: link('View refund', params),
        sections: [
          {
            title: 'Refund details',
            rows: [
              { label: 'Amount', value: `${amount} (whole order)` },
              ...(r === undefined ? [] : [{ label: 'Reason you gave', value: r.reason }]),
              receiptRow,
            ],
          },
        ],
      },
    };
  },

  // EM-05. Also in the Support tab; never by SMS (AD-03).
  support_reply: (params, x) => {
    const store = storeName(x, params);
    const reply = p(params, 'reply');
    return {
      sender: { name: `${store} via Skipa`, local: 'help' },
      doc: {
        preview: reply.length > 90 ? `${reply.slice(0, 90)}…` : reply,
        header: storeHeader(x, params),
        label: p(params, 'branchName'),
        headline: `${store} replied to you`,
        lead: `About your message ${p(params, 'ticketNumber')}`,
        quotes: [
          {
            who: `${store}${x.replyAt === undefined ? '' : ` · ${x.replyAt}`}`,
            text: reply,
            mine: false,
          },
        ],
        cta: link('Reply in Skipa', params),
        notes: [
          'Replies to this email don’t reach the store. Use the button to answer; your order details stay attached.',
        ],
        footer: shopperFooter(store, p(params, 'branchName'), 'you messaged this store’s support.'),
        powered: true,
      },
    };
  },

  // EM-12.
  refund_head_office: (params, x) => ({
    sender: { name: 'Skipa alerts', local: 'alerts' },
    headers: switchable(params),
    doc: {
      preview: `Over the ${p(params, 'threshold')} limit. The shopper sees “Waiting for head office”.`,
      header: SKIPA,
      label: staffLabel(x, params),
      headline: 'A refund needs your approval',
      lead: `It’s above the ${p(params, 'threshold')} limit for store managers, so it comes to head office.`,
      callout: callout(
        'warning',
        'Shopper is waiting',
        'They see “Waiting for head office” until you decide.',
      ),
      cta: link('Review refund', params),
      sections: [
        {
          title: 'Request',
          rows: [
            { label: 'Receipt', value: p(params, 'receiptNumber'), ref: true },
            { label: 'Amount', value: `${p(params, 'amount')} (whole order)` },
            { label: 'Reason', value: p(params, 'reason') },
            { label: 'Branch', value: p(params, 'branchName') },
          ],
        },
      ],
      footer: staffFooter('You get this as a head office admin.'),
    },
  }),

  // Not on the canvas; built in the staff alert style of EM-12.
  refund_requested: (params, x) => ({
    sender: { name: 'Skipa alerts', local: 'alerts' },
    headers: switchable(params),
    doc: {
      preview: `${p(params, 'amount')} for receipt ${p(params, 'receiptNumber')}.`,
      header: SKIPA,
      label: staffLabel(x, params),
      headline: 'A shopper asked for a refund',
      lead: `${p(params, 'amount')} for receipt ${p(params, 'receiptNumber')} at ${p(params, 'branchName')}.`,
      cta: link('Approve or decline', params),
      sections: [
        {
          title: 'Request',
          rows: [
            { label: 'Receipt', value: p(params, 'receiptNumber'), ref: true },
            { label: 'Amount', value: `${p(params, 'amount')} (whole order)` },
            { label: 'Reason', value: p(params, 'reason') },
          ],
        },
      ],
      footer: staffFooter('You get this as a manager of this branch.'),
    },
  }),

  // Not on the canvas (PAY-022); staff alert style.
  refund_record_reminder: (params, x) => ({
    sender: { name: 'Skipa alerts', local: 'alerts' },
    headers: switchable(params),
    doc: {
      preview: `Approved ${p(params, 'hours')} hours ago and not recorded as paid.`,
      header: SKIPA,
      label: staffLabel(x, params),
      headline: 'Record the refund payment',
      lead: `The refund of ${p(params, 'amount')} for receipt ${p(params, 'receiptNumber')} was approved ${p(params, 'hours')} hours ago, but nobody has recorded paying the shopper yet.`,
      callout: callout(
        'warning',
        'The shopper is still waiting',
        'Once the store has paid them, record how and when.',
      ),
      cta: link('Record the payment', params),
      sections: [
        {
          rows: [
            { label: 'Receipt', value: p(params, 'receiptNumber'), ref: true },
            { label: 'Amount', value: p(params, 'amount') },
            { label: 'Branch', value: p(params, 'branchName') },
          ],
        },
      ],
      footer: staffFooter('You get this when an approved refund is not recorded in time.'),
    },
  }),

  // EM-13.
  ticket_late: (params, x) => ({
    sender: { name: 'Skipa alerts', local: 'alerts' },
    headers: switchable(params),
    doc: {
      preview: `Support message ${p(params, 'ticketNumber')} is past its first-reply target.`,
      header: SKIPA,
      label: staffLabel(x, params),
      headline: 'A shopper is waiting for a reply',
      lead: 'This message is past your first-reply target and nobody has replied yet.',
      callout: callout('warning', 'Past target', 'Reply, or pass it to someone who can.'),
      cta: link('Open ticket', params),
      sections: [
        {
          title: 'Ticket',
          rows: [
            { label: 'Ticket', value: p(params, 'ticketNumber'), ref: true },
            { label: 'Branch', value: p(params, 'branchName') },
          ],
        },
      ],
      footer: staffFooter('You get this as a head office admin when tickets pass their target.'),
    },
  }),

  // EM-15. Evidence goes to Paystack automatically (PY-09); lost ones are owed by the store (AD-09).
  chargeback_raised: (params, x) => ({
    sender: { name: 'Skipa alerts', local: 'alerts' },
    headers: switchable(params),
    doc: {
      preview: 'Skipa is sending the evidence. No action needed unless you have more.',
      header: SKIPA,
      label: staffLabel(x, params),
      headline: 'A shopper’s bank raised a chargeback',
      lead: 'Skipa is sending Paystack the receipt, the items and the exit check automatically. You only need to act if you have more evidence.',
      callout: callout(
        'info',
        'Evidence on its way',
        'Skipa answers within Paystack’s deadline. Follow it on the dashboard.',
      ),
      cta: link('View dispute', params),
      sections: [
        {
          title: 'Dispute',
          rows: [
            { label: 'Receipt', value: p(params, 'receiptNumber'), ref: true },
            { label: 'Amount', value: p(params, 'amount') },
            { label: 'Branch', value: p(params, 'branchName') },
          ],
        },
      ],
      notes: ['If the chargeback is lost, the amount is listed as owed by the store.'],
      footer: staffFooter('You get this as a head office admin.'),
    },
  }),

  // EM-16.
  pos_posting_failing: (params, x) => ({
    sender: { name: 'Skipa alerts', local: 'alerts' },
    headers: switchable(params),
    doc: {
      preview: 'Shoppers can still pay. Skipa keeps every sale until the POS answers.',
      header: SKIPA,
      label: staffLabel(x, params),
      headline: 'Sales aren’t reaching your POS',
      lead: `${p(params, 'title')}. ${p(params, 'detail')}`,
      callout: callout(
        'error',
        'Shoppers can still pay',
        'Skipa keeps every sale and posts it once the POS answers, with no duplicates.',
      ),
      cta: link('Open reconciliation', params),
      notes: [
        'Check the POS server is on and online. If it is, ask your POS provider about the “Skipa” till.',
      ],
      footer: staffFooter('You get this as a head office admin.'),
    },
  }),

  // EM-17.
  recon_items: (params, x) => ({
    sender: { name: 'Skipa alerts', local: 'alerts' },
    headers: switchable(params),
    doc: {
      preview: p(params, 'detail'),
      header: SKIPA,
      label: staffLabel(x, params),
      headline: p(params, 'title'),
      lead: p(params, 'detail'),
      callout: callout(
        'warning',
        'Nothing changes until someone confirms the cause',
        'Each item shows what didn’t match. Any fix is logged.',
      ),
      cta: link('Investigate in reconciliation', params),
      footer: staffFooter('You get this as a head office admin.'),
    },
  }),

  // Not on the canvas (EXIT-004); staff alert style. Critical: cannot be switched off.
  exit_offline: (params, x) => ({
    sender: { name: 'Skipa alerts', local: 'alerts' },
    doc: {
      preview: `No connection since ${p(params, 'since')}. Checks are paused on it.`,
      header: SKIPA,
      label: staffLabel(x, params),
      headline: `${p(params, 'deviceLabel')} is offline`,
      lead: 'Exit checks are paused on that phone until it reconnects.',
      callout: callout(
        'warning',
        `No connection since ${p(params, 'since')} (WAT)`,
        'Check its Wi-Fi or mobile data, or use another exit phone.',
      ),
      sections: [
        {
          rows: [
            { label: 'Exit phone', value: p(params, 'deviceLabel') },
            { label: 'Branch', value: p(params, 'branchName') },
          ],
        },
      ],
      footer: staffFooter('You get this as a manager of this branch.'),
    },
  }),

  // BR-09; staff style.
  branding_reset: (params) => ({
    sender: { name: 'Skipa', local: 'team' },
    doc: {
      preview: `Reason: ${p(params, 'reason')}`,
      header: SKIPA,
      label: p(params, 'storeName'),
      headline: 'Your branding was reset',
      lead: `Skipa’s team reset ${p(params, 'storeName')} to Skipa’s default look. Shoppers now see Skipa’s colours with your store’s name.`,
      callout: callout('info', 'Reason', p(params, 'reason')),
      cta: link('Open branding', params),
      notes: ['Your versions are kept: restore one and publish it again from the dashboard.'],
      footer: staffFooter('You get this as a head office admin.'),
    },
  }),

  // EM-22: only when Telegram could not take the alert (AD-05). Never SMS.
  platform_alert: (params, x) => {
    const critical = x.severity === 'critical';
    return {
      sender: { name: 'Skipa alerts', local: 'alerts' },
      doc: {
        preview: p(params, 'text').split('\n')[0] ?? '',
        header: critical ? { kind: 'critical' } : SKIPA,
        label:
          x.severity === undefined
            ? 'Platform alert'
            : `${x.severity.charAt(0).toUpperCase()}${x.severity.slice(1)} alert`,
        headline: p(params, 'title'),
        lead: p(params, 'text'),
        notes: ['Telegram could not be reached, so this alert came by email.'],
        footer: [
          `Skipa alerts${x.severity === undefined ? '' : ` · ${x.severity} severity`}`,
          'Critical alerts can’t be switched off (NT-04).',
        ],
      },
    };
  },

  // SD-Email, SD-06.
  daily_summary: (params, x) => ({
    sender: { name: `Skipa for ${p(params, 'storeName')}`, local: 'reports' },
    headers: switchable(params),
    doc: {
      preview: p(params, 'preview'),
      header: SKIPA,
      label: p(params, 'when'),
      headline: p(params, 'headline'),
      ...(x.tiles && { tiles: x.tiles }),
      ...(x.sections && { sections: x.sections }),
      cta: link('Open today’s dashboard', params),
      ctaLast: true,
      notes: ['Figures come from Skipa’s records and match your receipts and payouts.'],
      footer: staffFooter('You get this daily as a store manager or head office admin.'),
    },
  }),

  // SD-Email, SD-07 (pilot stores, head office only).
  weekly_loss: (params, x) => ({
    sender: { name: `Skipa for ${p(params, 'storeName')}`, local: 'reports' },
    headers: switchable(params),
    doc: {
      preview: p(params, 'preview'),
      header: SKIPA,
      label: p(params, 'when'),
      headline: p(params, 'headline'),
      ...(x.tiles && { tiles: x.tiles }),
      ...(x.sections && { sections: x.sections }),
      cta: link('Open the full report', params),
      ctaLast: true,
      notes: ['Figures come from Skipa’s records and the counts your staff entered.'],
      footer: staffFooter('You get this weekly as a head office admin of a pilot store.'),
    },
  }),
};

/** The designed email for a built-in template, or null for SMS-only templates. */
export function designEmail(
  key: TemplateKey,
  params: Params,
  extras: EmailExtras = {},
): DesignedEmail | null {
  const design = DESIGNS[key];
  return design ? design(params, extras) : null;
}

/**
 * A super admin's own wording (NT-03) in the template's frame: same sender, header and footer;
 * the subject as the headline and their text as paragraphs.
 */
export function customEmail(
  key: TemplateKey,
  params: Params,
  extras: EmailExtras,
  message: { subject: string; text: string },
): DesignedEmail | null {
  const base = designEmail(key, params, extras);
  if (base === null) return null;
  const paragraphs = message.text
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
  return {
    ...base,
    doc: {
      // The design's preview line: a custom code email's first paragraph would carry the code.
      preview: base.doc.preview,
      header: base.doc.header,
      label: base.doc.label,
      headline: message.subject,
      paragraphs,
      footer: base.doc.footer,
      ...(base.doc.powered === true && { powered: true }),
    },
  };
}
