import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';

import { fromHeader } from '../../integrations/email/resend.ts';
import { customEmail, designEmail } from './email-designs.ts';
import { emailAssetRoutes, emailAssetsUrl } from './email-assets.ts';
import {
  EMAIL_ASSETS,
  escapeHtml,
  renderEmailHtml,
  safeUrl,
  type EmailDoc,
} from './email-layout.ts';
import { emailParts } from './service.ts';
import { changeOn, hourRange, summaryLine, summaryView } from './summary.ts';
import { BUILT_IN_TEMPLATES, placeholders, render, type TemplateKey } from './templates.ts';

/** Every value a built-in template needs, so each can be rendered. */
function paramsFor(key: TemplateKey): Record<string, string> {
  const t = BUILT_IN_TEMPLATES.find((x) => x.key === key);
  const names = placeholders(`${t?.subject ?? ''} ${t?.body ?? ''}`);
  const params: Record<string, string> = Object.fromEntries(names.map((n) => [n, `[${n}]`]));
  params.link = 'https://stores.skipa.ng/refunds/1';
  params.code = '482915';
  return params;
}

const emailKeys = BUILT_IN_TEMPLATES.filter((t) => t.channel === 'email').map((t) => t.key);

describe('HTML layout', () => {
  const doc: EmailDoc = {
    preview: 'Preview <line>',
    header: { kind: 'store', storeName: 'Ade & Sons', primary: '#7A1F4A', onPrimary: '#FFFFFF' },
    label: 'Lekki Phase 1',
    headline: 'Thanks <b>Sola</b>',
    items: [{ name: 'Rice "5kg"', detail: '1 × ₦9,000', amount: '₦9,000' }],
    total: { label: 'Total paid', value: '₦9,000' },
    cta: { label: 'Open receipt', url: 'javascript:alert(1)' },
    sections: [{ title: 'Receipt details', rows: [{ label: 'Receipt', value: 'LK-04822' }] }],
    footer: ['Ade & Sons'],
    powered: true,
  };
  const html = renderEmailHtml(doc, 'Subject');

  it('escapes every value', () => {
    expect(html).toContain('Thanks &lt;b&gt;Sola&lt;/b&gt;');
    expect(html).toContain('Ade &amp; Sons');
    expect(html).toContain('Rice &quot;5kg&quot;');
    expect(html).not.toContain('<b>Sola</b>');
  });

  it('only links to http(s)', () => {
    expect(html).not.toContain('javascript:');
    expect(safeUrl('https://shop.skipa.ng/receipts/1?x=1&y=2')).toBe(
      'https://shop.skipa.ng/receipts/1?x=1&amp;y=2',
    );
    expect(safeUrl('data:text/html,hi')).toBe('#');
  });

  it('wears the store brand, keeps Powered by Skipa, and stacks below 480 px', () => {
    expect(html).toContain('background:#7A1F4A');
    expect(html).toContain('Powered by');
    expect(html).toContain('@media only screen and (max-width:480px)');
    expect(html).toMatch(/max-width:600px/);
    // Reads with images off: there are none.
    expect(html).not.toMatch(/<img/i);
  });

  it('loads no web fonts', () => {
    expect(html).not.toContain('fonts.googleapis.com');
  });

  it('hides the preview line in the body', () => {
    expect(html).toContain(`display:none`);
    expect(html).toContain(escapeHtml('Preview <line>'));
  });
});

describe('designs', () => {
  it('has a design for every email template and none for the shopper code SMS', () => {
    for (const key of emailKeys) expect(designEmail(key, paramsFor(key)), key).not.toBeNull();
    expect(designEmail('shopper_code', paramsFor('shopper_code'))).toBeNull();
  });

  it('renders every design to HTML without throwing', () => {
    for (const key of emailKeys) {
      const params = paramsFor(key);
      const t = BUILT_IN_TEMPLATES.find((x) => x.key === key && x.channel === 'email');
      const message = {
        subject: render(t?.subject ?? '', params),
        text: render(t?.body ?? '', params),
      };
      const parts = emailParts({ templateKey: key, params }, message, false);
      expect(parts.html, key).toMatch(/^<!DOCTYPE html>/);
      expect(parts.sender, key).toBeDefined();
    }
  });

  it('keeps sign-in codes out of the subject and the preview (EM-F00)', () => {
    for (const key of ['staff_code', 'admin_code'] as const) {
      const d = designEmail(key, paramsFor(key));
      expect(d?.doc.preview).not.toContain('482915');
      expect(d?.doc.code?.value).toBe('482915');
      const custom = customEmail(
        key,
        paramsFor(key),
        {},
        {
          subject: 'Code',
          text: 'Your code is 482915.\n\nSkipa',
        },
      );
      expect(custom?.doc.preview).not.toContain('482915');
    }
  });

  it('sends store emails as "<store> via Skipa" in the store brand (D-13)', () => {
    const d = designEmail('receipt', paramsFor('receipt'), {
      brand: { name: 'Adunni Mart', primary: '#7A1F4A', onPrimary: '#FFFFFF' },
      shopperFirstName: 'Sola',
      exitValidUntil: '15:05',
    });
    expect(d?.sender).toEqual({ name: 'Adunni Mart via Skipa', local: 'receipts' });
    expect(d?.doc.header).toMatchObject({ kind: 'store', primary: '#7A1F4A' });
    expect(d?.doc.headline).toBe('Thanks, Sola. You’ve paid [total].');
    expect(d?.doc.callout?.title).toBe('Paid · exit code valid until 15:05');
    expect(d?.doc.powered).toBe(true);
  });

  it('thanks guests without a name and drops the exit window once it has passed', () => {
    const d = designEmail('receipt', paramsFor('receipt'), { shopperFirstName: null });
    expect(d?.doc.headline).toBe('Thanks for shopping. You’ve paid [total].');
    expect(d?.doc.callout).toBeUndefined();
  });

  it('says the store pays refunds itself (AD-07)', () => {
    const approved = designEmail('refund_update', paramsFor('refund_update'), {
      refund: {
        decision: 'approved',
        reason: 'Charged twice',
        declineReason: null,
        method: null,
        paidOn: null,
        reference: null,
      },
    });
    expect(approved?.doc.callout?.text).toContain('pays refunds itself, not through Skipa');
    const paid = designEmail('refund_update', paramsFor('refund_update'), {
      refund: {
        decision: 'paid',
        reason: 'Charged twice',
        declineReason: null,
        method: 'Bank transfer',
        paidOn: '23 Nov 2026, 09:14',
        reference: 'TRF-1',
      },
    });
    expect(paid?.doc.headline).toBe('Your refund has been paid');
    expect(paid?.doc.sections?.[0]?.rows).toContainEqual({
      label: 'Refund reference',
      value: 'TRF-1',
      ref: true,
    });
    const declined = designEmail('refund_update', paramsFor('refund_update'), {
      refund: {
        decision: 'declined',
        reason: 'Charged twice',
        declineReason: 'One payment only.',
        method: null,
        paidOn: null,
        reference: null,
      },
    });
    expect(declined?.doc.callout).toMatchObject({ tone: 'neutral', text: 'One payment only.' });
  });

  it('gives switchable staff alerts a List-Unsubscribe to their settings (NT-04)', () => {
    const d = designEmail('ticket_late', paramsFor('ticket_late'));
    expect(d?.headers).toEqual({
      'List-Unsubscribe': '<https://stores.skipa.ng/settings?tab=notifications>',
    });
    // Critical alerts cannot be switched off.
    expect(designEmail('exit_offline', paramsFor('exit_offline'))?.headers).toBeUndefined();
  });

  it('uses the red header only for critical platform alerts', () => {
    expect(
      designEmail('platform_alert', paramsFor('platform_alert'), { severity: 'critical' })?.doc
        .header,
    ).toEqual({ kind: 'critical' });
    expect(
      designEmail('platform_alert', paramsFor('platform_alert'), { severity: 'high' })?.doc.header,
    ).toEqual({ kind: 'skipa' });
  });

  it('puts a super admin’s own wording into the frame with clickable links', () => {
    const params = paramsFor('ticket_late');
    const d = customEmail(
      'ticket_late',
      params,
      {},
      {
        subject: 'Late ticket',
        text: 'Hi,\n\nPlease reply: https://stores.skipa.ng/support/1.\n\nSkipa',
      },
    );
    expect(d?.doc.headline).toBe('Late ticket');
    expect(d?.doc.paragraphs).toHaveLength(3);
    const html = renderEmailHtml(d?.doc as EmailDoc, 'Late ticket');
    expect(html).toContain('<a href="https://stores.skipa.ng/support/1"');
    expect(html).toContain('</a>.');
  });
});

describe('From header', () => {
  it('uses the design’s name and address on the configured domain', () => {
    expect(
      fromHeader('Skipa <no-reply@skipa.ng>', { name: 'Adunni Mart via Skipa', local: 'receipts' }),
    ).toBe('"Adunni Mart via Skipa" <receipts@skipa.ng>');
    expect(fromHeader('no-reply@skipa.ng', { name: 'Skipa', local: 'team' })).toBe(
      '"Skipa" <team@skipa.ng>',
    );
  });

  it('keeps the address on Resend’s test domain', () => {
    expect(
      fromHeader('Skipa <onboarding@resend.dev>', { name: 'Skipa alerts', local: 'alerts' }),
    ).toBe('"Skipa alerts" <onboarding@resend.dev>');
  });

  it('cannot be used to inject headers', () => {
    expect(
      fromHeader('Skipa <no-reply@skipa.ng>', { name: 'A"\r\nBcc: x@y.z <b>', local: 'receipts' }),
    ).toBe('"ABcc: x@y.z b" <receipts@skipa.ng>');
    expect(fromHeader('Skipa <no-reply@skipa.ng>', { name: 'X', local: 'a@b' })).toBe(
      '"X" <no-reply@skipa.ng>',
    );
  });
});

describe('daily summary figures (SD-Email)', () => {
  const branch = (id: string, name: string, amountKobo: number) => ({
    branchId: id,
    name,
    code: id.toUpperCase(),
    sales: 10,
    amountKobo,
    checks: 9,
    mismatches: 1,
    refunds: 0,
    openAlerts: 0,
  });

  it('compares with the same weekday last week', () => {
    expect(changeOn(111, 100)).toBe('+11%');
    expect(changeOn(96, 100)).toBe('−4%');
    expect(changeOn(5, 0)).toBeNull();
  });

  it('writes hours in WAT ranges', () => {
    expect(hourRange(13)).toBe('13:00–14:00');
    expect(hourRange(23)).toBe('23:00–00:00');
  });

  it('builds the tiles, lists and branch problems', () => {
    const view = summaryView(
      {
        receipts: 214,
        amountKobo: 341_280_000,
        lastWeekReceipts: 190,
        lastWeekAmountKobo: 307_459_459,
        shoppers: 236,
        returning: 146,
        checks: 207,
        flagged: 33,
        mismatches: 3,
        refunds: 2,
        waiting: 1,
        topProducts: [{ name: 'Instant noodles 70 g', units: 128 }],
        peakHours: [{ hour: 13, amountKobo: 21_240_000 }],
      },
      [branch('lk', 'Lekki Phase 1', 231_840_000), branch('ik', 'Ikeja GRA', 109_440_000)],
      new Map([['ik', ['POS sync failed 42 min']]]),
      'Saturday',
    );
    expect(view.tiles.map((t) => [t.label, t.value, t.detail])).toEqual([
      ['Sales', '₦3,412,800', '214 receipts · +11% on last Saturday'],
      ['Shoppers', '236', '62% returning'],
      ['Exit checks', '207', '33 flagged · 3 mismatches'],
      ['Refunds', '2', '1 waiting for you'],
    ]);
    expect(view.sections.map((s) => s.title)).toEqual(['Top products', 'Peak hours', 'By branch']);
    expect(view.sections[2]?.rows[1]).toEqual({
      label: 'Ikeja GRA',
      value: '₦1,094,400 · POS sync failed 42 min',
      bad: true,
    });
  });

  it('names the open problem in the text part instead of counting alerts', () => {
    expect(
      summaryLine(branch('ik', 'Ikeja GRA', 100_000), ['POS sync failing', 'Exit phone offline']),
    ).toBe(
      'Ikeja GRA (IK): 10 sales, ₦1,000 · 9 exit checks, 1 mismatch · POS sync failing (+1 more)',
    );
  });
});

describe('dark mode and the hosted wordmark (EM-F00)', () => {
  const doc: EmailDoc = {
    preview: 'No connection since 15:54.',
    header: { kind: 'skipa' },
    label: 'Adunni Mart · Lekki Phase 1',
    headline: 'Exit phone 1 is offline',
    cta: { label: 'Open exit phones', url: 'https://stores.skipa.ng/exit-devices' },
    footer: ['You get this as a manager of this branch.'],
    powered: true,
  };
  const assetsUrl = 'https://api.skipa.ng/email-assets';

  it('paints the header and button colours as images too, so Gmail dark mode keeps them', () => {
    const html = renderEmailHtml(doc, 'Subject', { assetsUrl });
    expect(html).toContain('background:#23336B;background-image:linear-gradient(#23336B,#23336B)');
    expect(html.match(/linear-gradient\(#23336B,#23336B\)/g)).toHaveLength(2);
  });

  it('shows the wordmark as a hosted PNG with alt text', () => {
    const html = renderEmailHtml(doc, 'Subject', { assetsUrl });
    expect(html).toContain(
      '<img src="https://api.skipa.ng/email-assets/wordmark-header@2x.png" width="60" height="26" alt="Skipa"',
    );
    expect(html).toContain(
      '<img src="https://api.skipa.ng/email-assets/wordmark-footer@2x.png" width="40" height="22" alt="Skipa"',
    );
  });

  it('keeps header and button text colours in Gmail only (u + .body), inline everywhere else', () => {
    const html = renderEmailHtml(doc, 'Subject', { assetsUrl });
    expect(html).toContain('<body class="body"');
    // The label keeps its muted colour, the button its white.
    expect(html).toContain('<span class="sk-fx-C9D2F0" style="font:600 13px/18px');
    expect(html).toContain('class="sk-fx-FFFFFF"');
    expect(html).toContain(
      'u + .body .sk-fx-FFFFFF{color:transparent !important;background-image:linear-gradient(#FFFFFF,#FFFFFF);-webkit-background-clip:text;background-clip:text}',
    );
    expect(html).toContain('u + .body .sk-fx-C9D2F0{');
    // One rule per colour, in the head.
    expect(html.match(/u \+ \.body \.sk-fx-FFFFFF\{/g)).toHaveLength(1);
    expect(html.indexOf('u + .body')).toBeLessThan(html.indexOf('</head>'));
  });

  it('does the same for a store header in the store colour, including dark text', () => {
    const html = renderEmailHtml(
      {
        ...doc,
        header: {
          kind: 'store',
          storeName: 'Ade & Sons',
          primary: '#F2B705',
          onPrimary: '#23190F',
        },
      },
      'Subject',
      { assetsUrl },
    );
    expect(html).toContain('<span class="sk-fx-23190F" style="font:800 20px/26px');
    expect(html).toContain('Ade &amp; Sons');
    expect(html).toContain('background-image:linear-gradient(#F2B705,#F2B705)');
  });

  it('falls back to the text wordmark without an assets URL', () => {
    const html = renderEmailHtml(doc, 'Subject');
    expect(html).not.toContain('<img');
    expect(html).toContain('Skip<span style="color:#E8A317">a</span>');
  });

  it('serves the wordmarks and nothing else', async () => {
    const app = Fastify();
    await app.register(emailAssetRoutes);
    const png = await app.inject({
      method: 'GET',
      url: `/email-assets/${EMAIL_ASSETS.headerWordmark}`,
    });
    expect(png.statusCode).toBe(200);
    expect(png.headers['content-type']).toBe('image/png');
    expect(png.rawPayload.subarray(1, 4).toString()).toBe('PNG');
    const other = await app.inject({ method: 'GET', url: '/email-assets/..%2Fservice.ts' });
    expect(other.statusCode).not.toBe(200);
    expect(emailAssetsUrl('https://api.skipa.ng/')).toBe(assetsUrl);
    await app.close();
  });
});
