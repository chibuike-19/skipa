// HTML email layout (design: 15 Emails EM-F00 "Email system" and EmailT; SD-Email for the summaries).
//
// One single-column layout, 600 px wide, built from tables with inline styles because email clients
// ignore most CSS: no variables, no flexbox, no grid. Below 480 px a small <style> block stacks the
// label/value rows and makes the button full width (EM-01m, EM-11m); clients that drop it still
// get a readable 600 px email. Colours are the tokens.css v1.1 values written out. No web fonts are
// loaded (that would tell Google every time someone opens an email); Inter and Bricolage Grotesque
// are named first for people who have them, then Arial. The only images are the Skipa wordmarks
// (hosted PNG, EM-F00), with alt text, so every email still reads well with images off.
//
// Every value is HTML-escaped here; designs pass plain text only.

/** Email images served at `<PUBLIC_API_URL>/email-assets/<name>` (email-assets.ts). */
export const EMAIL_ASSETS = {
  /** Cream wordmark with amber dots, for the indigo header; shown at 60 × 26. */
  headerWordmark: 'wordmark-header@2x.png',
  /** Indigo wordmark on a sand tile for "Powered by" in the footer; shown at 40 × 22. */
  footerWordmark: 'wordmark-footer@2x.png',
} as const;

export type Tone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export type EmailHeader =
  /** Shopper emails from a store wear its brand (D-13); `onPrimary` is from its brand slots. */
  | { kind: 'store'; storeName: string; primary: string; onPrimary: string }
  /** Account, staff and security emails: indigo with the Skipa wordmark. */
  | { kind: 'skipa' }
  /** Critical alerts only (14.4): the one red header. */
  | { kind: 'critical' };

export interface EmailRow {
  label: string;
  value: string;
  /** References (receipt numbers, codes) get a little letter spacing. */
  ref?: boolean;
  strong?: boolean;
  /** Shown in the error text colour, with weight, so colour is not the only signal. */
  bad?: boolean;
}

export interface EmailSection {
  title?: string;
  rows: EmailRow[];
}

export interface EmailLink {
  label: string;
  url: string;
}

export interface EmailDoc {
  /** Inbox preview line; hidden in the body. Never a sign-in code. */
  preview: string;
  header: EmailHeader;
  /** Top-right of the header: branch, "Store dashboard", a time. */
  label: string;
  headline: string;
  lead?: string;
  /** Free text (a super admin's own template wording): one paragraph each, links made clickable. */
  paragraphs?: string[];
  code?: { value: string; note: string };
  callout?: { tone: Tone; title: string; text: string };
  /** A support conversation: the shopper's message and the store's reply. */
  quotes?: { who: string; text: string; mine: boolean }[];
  items?: { name: string; detail: string; amount: string }[];
  total?: { label: string; value: string };
  /** Figure tiles (summaries), two per row. */
  tiles?: { label: string; value: string; detail: string; bad?: boolean }[];
  cta?: EmailLink;
  cta2?: EmailLink;
  /** The summaries put their button after the lists. */
  ctaLast?: boolean;
  sections?: EmailSection[];
  notes?: string[];
  footer: string[];
  /** "Powered by Skipa" on store-branded emails (BR-08). */
  powered?: boolean;
}

export const EMAIL_COLOURS = {
  indigo: '#23336B',
  wordmark: '#FBF5EA',
  wordmarkAccent: '#E8A317',
  page: '#EDE4D6',
  footer: '#F3E7D3',
  sunken: '#F3E7D3',
  white: '#FFFFFF',
  ink: '#23190F',
  secondary: '#3D3125',
  muted: '#6A5A48',
  borderSubtle: '#EDE4D6',
  borderStrong: '#8A7A66',
  onDarkMuted: '#C9D2F0',
  link: '#23336B',
  critical: '#C0261C',
} as const;

const TONES: Record<Tone, { bg: string; bar: string; text: string; mark: string }> = {
  success: { bg: '#E6F4EC', bar: '#0A7A3E', text: '#0A6B36', mark: '✓' },
  warning: { bg: '#FFF4E0', bar: '#B25E00', text: '#8A4B00', mark: '!' },
  error: { bg: '#FDECEA', bar: '#C0261C', text: '#A1271B', mark: '!' },
  info: { bg: '#E8F0FE', bar: '#1F5BB5', text: '#1A4A9C', mark: 'i' },
  neutral: { bg: '#F3E7D3', bar: '#8A7A66', text: '#23190F', mark: '“' },
};

const FONT = "Inter, 'Segoe UI', Arial, Helvetica, sans-serif";
const DISPLAY = "'Bricolage Grotesque', Inter, 'Segoe UI', Arial, Helvetica, sans-serif";
const C = EMAIL_COLOURS;

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Only http(s) links reach an href; anything else becomes "#". */
export function safeUrl(url: string): string {
  return /^https?:\/\/[^\s"'<>]+$/i.test(url) ? escapeHtml(url) : '#';
}

/** Escaped text with its http(s) links made clickable. */
function linkify(text: string): string {
  return escapeHtml(text)
    .replace(/https?:\/\/[^\s<]+/g, (match) => {
      // A full stop or bracket after a link ends the sentence, not the link.
      const url = match.replace(/[.,;:!?)]+$/, '');
      const rest = match.slice(url.length);
      return `<a href="${url}" style="color:${C.link};text-decoration:underline">${url}</a>${rest}`;
    })
    .replaceAll('\n', '<br>');
}

/** Line breaks in plain text become <br>. */
function textHtml(text: string): string {
  return escapeHtml(text).replaceAll('\n', '<br>');
}

export interface RenderOptions {
  /** Public base URL of the email images (EM-F00: wordmark as hosted PNG). Without it, text. */
  assetsUrl?: string;
}

/**
 * A solid colour that dark mode leaves alone. Gmail's iPhone and Android apps invert every colour
 * written into an email (the light-only colour-scheme meta does not stop them) but not background
 * images, so the colour is also painted as a one-colour gradient image (EM-F00: "header colours
 * stay, white body may invert"). `bgcolor` stays for Outlook on Windows, which ignores both.
 */
function fixedBackground(colour: string): string {
  return `background:${colour};background-image:linear-gradient(${colour},${colour})`;
}

/**
 * Text that must keep its colour on a fixed background (header, buttons). Gmail's dark mode also
 * inverts text colours, so white on indigo turned dark. Gmail alone gets a style rule (`u + .body`
 * matches only there) that paints the text from a one-colour background image instead; every other
 * app ignores the rule and shows the inline colour. Tested on Gmail for iPhone (dark and light) and
 * Gmail on the web, 10 Dec 2026.
 */
function fixedText(html: string, colour: string, font: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour)?.[1]?.toUpperCase();
  const cls = hex === undefined ? '' : ` class="sk-fx-${hex}"`;
  return `<span${cls} style="font:${font};color:${colour}">${html}</span>`;
}

/** The Gmail-only rules for the fixed text colours used in `html`. */
function fixedTextRules(html: string): string {
  const colours = new Set([...html.matchAll(/class="sk-fx-([0-9A-F]{6})"/g)].map((m) => m[1]));
  return [...colours]
    .map(
      (hex) =>
        `u + .body .sk-fx-${String(hex)}{color:transparent !important;background-image:linear-gradient(#${String(hex)},#${String(hex)});-webkit-background-clip:text;background-clip:text}`,
    )
    .join('\n');
}

function wordmark(opts: RenderOptions): string {
  if (opts.assetsUrl === undefined)
    return `<span style="font:800 24px/28px ${DISPLAY};letter-spacing:-0.02em;color:${C.wordmark}">Skip<span style="color:${C.wordmarkAccent}">a</span></span>`;
  // Alt text styled like the wordmark, for people with images off.
  return `<img src="${safeUrl(`${opts.assetsUrl}/${EMAIL_ASSETS.headerWordmark}`)}" width="60" height="26" alt="Skipa" style="display:block;border:0;outline:none;font:800 20px/26px ${DISPLAY};color:${C.wordmark}">`;
}

function header(doc: EmailDoc, opts: RenderOptions): string {
  const h = doc.header;
  const bg = h.kind === 'store' ? h.primary : h.kind === 'critical' ? C.critical : C.indigo;
  const fg = h.kind === 'store' ? h.onPrimary : C.white;
  const left =
    h.kind === 'store'
      ? fixedText(escapeHtml(h.storeName), fg, `800 20px/26px ${DISPLAY}`)
      : h.kind === 'critical'
        ? fixedText('&#9888; CRITICAL', C.white, `800 18px/24px ${FONT};letter-spacing:0.04em`)
        : wordmark(opts);
  const labelColour = h.kind === 'skipa' ? C.onDarkMuted : fg;
  return `<tr><td class="sk-px sk-hd" bgcolor="${bg}" style="${fixedBackground(bg)};padding:20px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="left" valign="middle">${left}</td>
<td align="right" valign="middle">${fixedText(escapeHtml(doc.label), labelColour, `600 13px/18px ${FONT}`)}</td>
</tr></table></td></tr>`;
}

function block(html: string, gap = 20): string {
  return `<tr><td style="padding:0 0 ${String(gap)}px 0">${html}</td></tr>`;
}

function codeBox(code: NonNullable<EmailDoc['code']>): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="${C.sunken}" style="background:${C.sunken};border:1px dashed ${C.borderStrong};border-radius:12px;padding:20px 16px">
<div style="font:600 13px/18px ${FONT};color:${C.secondary}">Your code</div>
<div class="sk-code" style="font:700 42px/1.1 ${FONT};letter-spacing:0.12em;color:${C.indigo};padding:4px 0">${escapeHtml(code.value)}</div>
<div style="font:500 13px/18px ${FONT};color:${C.secondary}">${escapeHtml(code.note)}</div>
</td></tr></table>`;
}

function callout(c: NonNullable<EmailDoc['callout']>): string {
  const t = TONES[c.tone];
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td bgcolor="${t.bg}" style="background:${t.bg};border-left:4px solid ${t.bar};border-radius:12px;padding:14px 16px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="top" style="padding:0 12px 0 0"><span style="display:inline-block;width:22px;height:22px;border-radius:11px;background:${t.bar};color:${C.white};font:700 14px/22px ${FONT};text-align:center">${t.mark}</span></td>
<td valign="top"><div style="font:700 16px/22px ${FONT};color:${t.text}">${escapeHtml(c.title)}</div>
<div style="font:400 15px/22px ${FONT};color:${C.ink}">${textHtml(c.text)}</div></td>
</tr></table></td></tr></table>`;
}

function quotes(list: NonNullable<EmailDoc['quotes']>, accent: string, subtle: string): string {
  return list
    .map((q) => {
      const style = q.mine
        ? `background:${C.sunken}`
        : `background:${subtle};border-left:4px solid ${accent}`;
      return `<table role="presentation" width="88%" align="${q.mine ? 'right' : 'left'}" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px 0"><tr>
<td style="${style};border-radius:14px;padding:12px 16px">
<div style="font:600 13px/18px ${FONT};color:${C.secondary}">${escapeHtml(q.who)}</div>
<div style="font:400 15px/22px ${FONT};color:${C.ink}">${textHtml(q.text)}</div>
</td></tr></table>`;
    })
    .join('\n')
    .concat('<div style="clear:both"></div>');
}

function items(doc: EmailDoc): string {
  const rows = (doc.items ?? [])
    .map(
      (it) => `<tr>
<td valign="top" style="padding:10px 16px 10px 0;border-bottom:1px solid ${C.borderSubtle}">
<div style="font:500 15px/22px ${FONT};color:${C.ink}">${escapeHtml(it.name)}</div>
<div style="font:500 13px/18px ${FONT};color:${C.secondary}">${escapeHtml(it.detail)}</div></td>
<td valign="top" align="right" style="padding:10px 0;border-bottom:1px solid ${C.borderSubtle};font:600 15px/22px ${FONT};color:${C.ink};white-space:nowrap">${escapeHtml(it.amount)}</td>
</tr>`,
    )
    .join('\n');
  const total = doc.total
    ? `<tr><td style="padding:12px 0 0 0;font:700 16px/22px ${FONT};color:${C.ink}">${escapeHtml(doc.total.label)}</td>
<td align="right" style="padding:12px 0 0 0;font:700 24px/30px ${FONT};color:${C.ink};white-space:nowrap">${escapeHtml(doc.total.value)}</td></tr>`
    : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}${total}</table>`;
}

function tiles(list: NonNullable<EmailDoc['tiles']>): string {
  const cells = list.map(
    (t) => `<td class="sk-tile" width="50%" valign="top" style="padding:5px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td bgcolor="${C.sunken}" style="background:${C.sunken};border-radius:10px;padding:12px 14px">
<div style="font:500 13px/18px ${FONT};color:${C.secondary}">${escapeHtml(t.label)}</div>
<div style="font:700 22px/30px ${FONT};color:${t.bad === true ? TONES.error.text : C.ink}">${escapeHtml(t.value)}</div>
<div style="font:500 13px/18px ${FONT};color:${C.muted}">${escapeHtml(t.detail)}</div>
</td></tr></table></td>`,
  );
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 2)
    rows.push(
      `<tr>${cells[i] ?? ''}${cells[i + 1] ?? '<td class="sk-tile" width="50%"></td>'}</tr>`,
    );
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 -5px">${rows.join('\n')}</table>`;
}

function button(link: EmailLink, bg: string, fg: string): string {
  return `<table role="presentation" class="sk-btn" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="${bg}" style="${fixedBackground(bg)};border-radius:999px">
<a href="${safeUrl(link.url)}" style="display:inline-block;padding:14px 26px;font:700 16px/20px ${FONT};color:${fg};text-decoration:none;border-radius:999px">${fixedText(escapeHtml(link.label), fg, `700 16px/20px ${FONT}`)}</a>
</td></tr></table>`;
}

function ctas(doc: EmailDoc): string {
  if (!doc.cta) return '';
  const h = doc.header;
  const bg = h.kind === 'store' ? h.primary : h.kind === 'critical' ? C.critical : C.indigo;
  const fg = h.kind === 'store' ? h.onPrimary : C.white;
  const second = doc.cta2
    ? `<div style="padding:10px 0 0 0"><a href="${safeUrl(doc.cta2.url)}" style="font:600 14px/20px ${FONT};color:${C.link};text-decoration:underline">${escapeHtml(doc.cta2.label)}</a></div>`
    : '';
  return block(button(doc.cta, bg, fg) + second);
}

function section(s: EmailSection): string {
  const title = s.title
    ? `<div style="font:700 15px/22px ${FONT};color:${C.secondary};padding:0 0 4px 0">${escapeHtml(s.title)}</div>`
    : '';
  const rows = s.rows
    .map((r) => {
      const weight = r.strong === true || r.bad === true ? 700 : 600;
      const colour = r.bad === true ? TONES.error.text : C.ink;
      const spacing = r.ref === true ? 'letter-spacing:0.03em;' : '';
      return `<tr>
<td class="sk-k" valign="top" style="padding:9px 20px 9px 0;border-bottom:1px solid ${C.borderSubtle};font:500 14px/20px ${FONT};color:${C.secondary}">${escapeHtml(r.label)}</td>
<td class="sk-v" valign="top" align="right" style="padding:9px 0;border-bottom:1px solid ${C.borderSubtle};font:${String(weight)} 14px/20px ${FONT};${spacing}color:${colour};text-align:right">${textHtml(r.value)}</td>
</tr>`;
    })
    .join('\n');
  return `${title}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`;
}

const STYLE = `
body{margin:0;padding:0;background:${C.page}}
a{color:${C.link}}
@media only screen and (max-width:480px){
  .sk-wrap{padding:0 !important}
  .sk-px{padding-left:20px !important;padding-right:20px !important}
  .sk-k,.sk-v{display:block !important;width:100% !important;text-align:left !important;border-bottom:0 !important}
  .sk-k{padding:9px 0 0 0 !important}
  .sk-v{padding:2px 0 9px 0 !important;border-bottom:1px solid ${C.borderSubtle} !important}
  .sk-btn{width:100% !important}
  .sk-btn a{display:block !important}
  .sk-tile{display:block !important;width:100% !important}
  .sk-code{font-size:36px !important}
}`;

/** The whole HTML document for one email. */
export function renderEmailHtml(doc: EmailDoc, subject: string, opts: RenderOptions = {}): string {
  const h = doc.header;
  const accent = h.kind === 'store' ? h.primary : C.indigo;
  const subtle = h.kind === 'store' ? tintOf(h.primary) : '#E9EBF0';
  const body: string[] = [
    block(
      `<h1 style="margin:0;font:800 28px/34px ${DISPLAY};letter-spacing:-0.01em;color:${C.ink}">${escapeHtml(doc.headline)}</h1>`,
    ),
  ];
  if (doc.lead !== undefined)
    body.push(
      block(
        `<p style="margin:0;font:400 16px/24px ${FONT};color:${C.secondary}">${textHtml(doc.lead)}</p>`,
      ),
    );
  for (const p of doc.paragraphs ?? [])
    body.push(
      block(`<p style="margin:0;font:400 16px/24px ${FONT};color:${C.ink}">${linkify(p)}</p>`, 16),
    );
  if (doc.code) body.push(block(codeBox(doc.code)));
  if (doc.callout) body.push(block(callout(doc.callout)));
  if (doc.quotes && doc.quotes.length > 0) body.push(block(quotes(doc.quotes, accent, subtle)));
  if (doc.items && doc.items.length > 0) body.push(block(items(doc)));
  if (doc.tiles && doc.tiles.length > 0) body.push(block(tiles(doc.tiles)));
  if (doc.ctaLast !== true) body.push(ctas(doc));
  for (const s of doc.sections ?? []) if (s.rows.length > 0) body.push(block(section(s)));
  if (doc.ctaLast === true) body.push(ctas(doc));
  for (const n of doc.notes ?? [])
    body.push(
      block(
        `<p style="margin:0;font:400 14px/21px ${FONT};color:${C.secondary}">${textHtml(n)}</p>`,
        12,
      ),
    );

  const footer = doc.footer
    .map((f) => `<div style="padding:0 0 4px 0">${textHtml(f)}</div>`)
    .concat(
      doc.powered === true
        ? [
            `<div style="padding:4px 0 0 0">Powered by ${
              opts.assetsUrl === undefined
                ? `<b style="font:800 13px/18px ${DISPLAY};color:${C.indigo}">Skip<span style="color:${C.wordmarkAccent}">a</span></b>`
                : `<img src="${safeUrl(`${opts.assetsUrl}/${EMAIL_ASSETS.footerWordmark}`)}" width="40" height="22" alt="Skipa" style="border:0;outline:none;vertical-align:middle;font:800 13px/14px ${DISPLAY};color:${C.indigo}">`
            }</div>`,
          ]
        : [],
    )
    .join('\n');

  const page = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
<style>${STYLE}</style>
</head>
<body class="body" style="margin:0;padding:0;background:${C.page}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(doc.preview)}${'&#8204;&nbsp;'.repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background:${C.page}">
<tr><td class="sk-wrap" align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${C.white};border-radius:12px;overflow:hidden">
${header(doc, opts)}
<tr><td class="sk-px" style="padding:32px 32px 12px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${body.join('\n')}
</table>
</td></tr>
<tr><td class="sk-px" bgcolor="${C.footer}" style="background:${C.footer};padding:20px 32px;font:500 12px/18px ${FONT};color:${C.secondary}">
${footer}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  return page.replace('<style>', `<style>${fixedTextRules(page)}\n`);
}

/** A 10% tint of a #RRGGBB colour on white (the design's brand-primary-subtle). */
function tintOf(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return '#F3E7D3';
  const n = Number.parseInt(m[1], 16);
  const mix = (c: number) => Math.round(255 - (255 - c) * 0.1);
  const out = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(mix);
  return `#${out
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}
