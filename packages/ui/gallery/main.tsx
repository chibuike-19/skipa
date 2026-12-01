// Component gallery: every packages/ui component and state, in the brand chosen with ?brand=
// (skipa | adunni | harbour). Playwright screenshots each section in all three modes (e2e/).
// Sample content is the canvas's (05 Components); in the apps all copy comes from i18n/en.ts.
import './gallery.css';

import { StrictMode, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import {
  Avatar,
  AVATARS,
  BranchMenu,
  BrandScope,
  Breadcrumbs,
  Button,
  CartBar,
  ChatBubble,
  Checkbox,
  ColourField,
  ConfirmDialog,
  ExitBand,
  ExitChecklist,
  ExitQr,
  ExitResult,
  ExitScanner,
  Keypad,
  WeightCheck,
  WeightEntry,
  Feedback,
  HoldButton,
  Icon,
  GLYPHS,
  Kpi,
  LogoUpload,
  Mark,
  NavTabs,
  OtpField,
  Pagination,
  PayMethod,
  PayStatus,
  ProductRow,
  QuestionChips,
  ReceiptCard,
  ProgressBar,
  RadioGroup,
  ScanToast,
  Scanner,
  Segmented,
  SelectField,
  Sheet,
  SidePanel,
  Sidebar,
  SkeletonRows,
  SkeletonTable,
  SkipaHeader,
  Spinner,
  State,
  StatusChip,
  STATUSES,
  StepBar,
  StarRating,
  Stepper,
  StoreHeader,
  TabBar,
  Tour,
  Table,
  Tabs,
  TextArea,
  TextField,
  Toggle,
  Tooltip,
  TooltipProvider,
  TopBar,
  Wordmark,
  type AvatarId,
  type ButtonVariant,
  type CartBarState,
  type ExitResultKind,
  type PayChannel,
  type PayStatusState,
  type ProductRowState,
  type ReceiptState,
  type ScannerState,
  type FeedbackKind,
  type FeedbackTone,
  type Glyph,
  type Status,
} from '../src/index.ts';

const BRANDS = ['skipa', 'adunni', 'harbour'] as const;
type Brand = (typeof BRANDS)[number];
const param = new URLSearchParams(location.search).get('brand');
const brand: Brand = (BRANDS as readonly string[]).includes(param ?? '')
  ? (param as Brand)
  : 'skipa';
const STORE = {
  skipa: { name: 'Bode’s Supermarket', logo: null },
  adunni: { name: 'Adunni Mart', logo: '/brands/adunni-wide-white.svg' },
  harbour: { name: 'Harbour Grocers', logo: '/brands/harbour-wide-white.svg' },
}[brand];
const noop = () => undefined;

function Section({
  id,
  title,
  children,
  wide = false,
}: {
  id: string;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <section
      data-testid={`section-${id}`}
      aria-labelledby={`h-${id}`}
      className={
        wide
          ? 'flex flex-col gap-4 rounded-lg bg-surface p-5'
          : 'flex max-w-[480px] flex-col gap-4 rounded-lg bg-surface p-5'
      }
    >
      <h2 id={`h-${id}`} className="t-d-h3 m-0">
        {title}
      </h2>
      {children}
    </section>
  );
}

const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-3">{children}</div>
);

const VARIANTS: [ButtonVariant, string][] = [
  ['primary', 'Pay ₦31,300'],
  ['secondary', 'Add item'],
  ['tertiary', 'Cancel'],
  ['link', 'See receipt'],
  ['destructive', 'Switch off'],
  ['success', 'All match'],
  ['pay', 'Try again'],
  ['inverse', 'Type barcode'],
];

function Buttons() {
  return (
    <Section id="buttons" title="Button" wide>
      {VARIANTS.map(([v, label]) => (
        <div
          key={v}
          className={
            v === 'inverse'
              ? 'flex flex-wrap items-center gap-3 rounded-md bg-inverse p-3'
              : 'flex flex-wrap items-center gap-3'
          }
        >
          <code
            className={v === 'inverse' ? 't-d-label w-[96px] text-inverse' : 't-d-label w-[96px]'}
          >
            {v}
          </code>
          <Button variant={v} size="md" label={label} />
          <Button variant={v} size="md" label={label} disabled />
          <Button variant={v} size="md" label={label} loading />
        </div>
      ))}
      <Row>
        <Button size="lg" label="Large 56" />
        <Button size="md" label="Medium 48" />
        <Button size="sm" label="Small 40" />
        <Button variant="secondary" size="md" icon="download" label="Export CSV" />
        <Button variant="tertiary" size="md" iconRight="arrow-right" label="See all" />
        <Button variant="secondary" size="lg" icon="scan" iconOnly label="Scan another item" />
        <Button variant="tertiary" size="md" icon="close" iconOnly label="Close" />
      </Row>
    </Section>
  );
}

function Chips() {
  return (
    <Section id="status-chips" title="StatusChip" wide>
      <Row>
        {(Object.keys(STATUSES) as Status[]).map((s) => (
          <StatusChip key={s} status={s} />
        ))}
      </Row>
      <Row>
        <StatusChip status="paid" size="sm" />
        <StatusChip status="pending" size="sm" />
        <StatusChip status="synced" size="sm" label="Synced 2 min ago" />
      </Row>
    </Section>
  );
}

function Fields() {
  const [otp, setOtp] = useState('4821');
  return (
    <Section id="fields" title="Field">
      <TextField label="Your name" placeholder="e.g. Ngozi Adeyemi" />
      <TextField
        kind="phone"
        label="Phone number"
        defaultValue="803 123 4567"
        hint="We’ll text you a code. No spam."
      />
      <TextField
        kind="phone"
        label="Phone number"
        defaultValue="803 12"
        error="Enter a Nigerian mobile number, like 803 123 4567."
      />
      <TextField kind="email" label="Email" optional placeholder="you@example.com" />
      <OtpField
        label="Enter the 6-digit code"
        value={otp}
        onChange={setOtp}
        hint="Sent to +234 803 123 4567. Resend in 0:42"
      />
      <OtpField
        label="Enter the 6-digit code"
        value="482913"
        onChange={noop}
        error="That code isn’t right. Check and try again."
      />
      <TextField
        kind="search"
        label="Search receipts"
        placeholder="Receipt number, phone or amount"
      />
      <TextField kind="number" label="Barcode number" defaultValue="6151100054321" disabled />
      <SelectField label="Branch" defaultValue="lk">
        <option value="lk">Lekki Phase 1</option>
        <option value="ik">Ikeja GRA</option>
      </SelectField>
      <TextArea label="What went wrong?" placeholder="Tell the store in a sentence or two" />
    </Section>
  );
}

function Controls() {
  const [agree, setAgree] = useState(true);
  const [emails, setEmails] = useState(true);
  const [method, setMethod] = useState('card');
  const [qty, setQty] = useState(2);
  return (
    <Section id="controls" title="Control">
      <Checkbox label="I agree to the privacy notice" checked={agree} onCheckedChange={setAgree} />
      <Checkbox
        label="Send me offers from Adunni Mart"
        description="You can change this any time in Profile."
        checked={false}
        onCheckedChange={noop}
      />
      <Checkbox
        label="I agree to the privacy notice"
        checked={false}
        onCheckedChange={noop}
        disabled
      />
      <RadioGroup
        label="How do you want to pay?"
        value={method}
        onValueChange={setMethod}
        options={[
          { value: 'card', label: 'Card', description: 'Visa, Mastercard, Verve' },
          { value: 'transfer', label: 'Bank transfer' },
          { value: 'ussd', label: 'USSD', disabled: true },
        ]}
      />
      <Toggle
        label="Email my receipts"
        description="We’ll email every receipt to you."
        checked={emails}
        onCheckedChange={setEmails}
      />
      <Toggle label="Email my receipts" checked={false} onCheckedChange={noop} disabled />
      <Row>
        <Stepper value={qty} onChange={setQty} />
        <Stepper value={1} onChange={noop} />
        <Stepper value={30} onChange={noop} atMax />
      </Row>
    </Section>
  );
}

const TONES: FeedbackTone[] = ['success', 'pending', 'warning', 'error', 'info', 'neutral'];
const FEEDBACK: Record<FeedbackKind, Record<FeedbackTone, [string, string?, string?]>> = {
  toast: {
    success: ['Added to cart', 'Evaporated milk 160 g · ₦650', 'Undo'],
    pending: ['Sending…'],
    warning: ['Price updated', 'Vegetable oil is now ₦3,450'],
    error: ['Couldn’t remove item', 'Try again', 'Retry'],
    info: ['Receipt sent by email', 'To a***@mail.example'],
    neutral: ['Copied'],
  },
  alert: {
    success: ['Refund approved', 'The store will pay you back directly.'],
    pending: ['Waiting for head office', 'Refunds over ₦20,000 need a second approval.'],
    warning: [
      '12 products are missing a weight',
      'They stay hidden from shoppers until you add one.',
      'Add weights',
    ],
    error: [
      'That code has expired',
      'Codes last 10 minutes. We can send a new one.',
      'Send a new code',
    ],
    info: ['Prices refresh every 5 minutes', 'Last synced from your POS at 14:31.'],
    neutral: ['Tip', 'Hold the barcode flat and in good light.'],
  },
  banner: {
    success: ['Back online', 'Your cart is synced.'],
    pending: ['Confirming 2 payments'],
    warning: [
      'Skipa is switched off at this branch',
      'Please pay at the tills. Payments already started can finish.',
    ],
    error: [
      'POS sync failing for 42 min',
      'Sales are queued and will post when it’s back. Head office alerted.',
      'View sync log',
    ],
    info: ['You’re offline', 'Scanning still works. Pay needs a connection.'],
    neutral: ['Viewing as Adunni Mart', 'Read only. Every view is logged.'],
  },
};

function Feedbacks() {
  return (
    <Section id="feedback" title="Feedback" wide>
      {(['toast', 'alert', 'banner'] as FeedbackKind[]).map((kind) => (
        <div
          key={kind}
          className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(328px,1fr))]"
        >
          {TONES.map((tone) => {
            const [title, body, action] = FEEDBACK[kind][tone];
            return (
              <Feedback
                key={tone}
                kind={kind}
                tone={tone}
                title={title}
                body={body}
                action={action === undefined ? undefined : { label: action, onClick: noop }}
                onDismiss={kind === 'alert' && action === undefined ? noop : undefined}
              />
            );
          })}
        </div>
      ))}
    </Section>
  );
}

function Loadings() {
  return (
    <Section id="loading" title="Loading">
      <ProgressBar
        value={72}
        label="Loading Adunni Mart’s products"
        caption="1,284 products · once loaded, scanning works without data"
      />
      <StepBar label="Registration progress" step={2} caption="Step 2 of 3 · Check your phone" />
      <Spinner label="Checking prices…" />
      <SkeletonRows label="Loading your cart…" />
      <SkeletonTable label="Loading receipts" />
    </Section>
  );
}

function States() {
  return (
    <Section id="states" title="State" wide>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(360px,1fr))]">
        <State
          art="basket"
          title="Your cart is empty"
          body="Scan the barcode on anything from drinks, snacks, packaged food or household. It appears here in a second."
          action={{ label: 'Start scanning', icon: 'scan', onClick: noop }}
        />
        <State
          art="receipt"
          title="No receipts yet"
          body="After your first Skipa visit, every receipt from every store lives here."
        />
        <State
          art="inbox"
          title="No open tickets"
          body="Nice. New shopper messages for Lekki Phase 1 appear here with their order details attached."
        />
        <State
          art="receipt"
          title="No receipts match “SKP-LK-0999”"
          body="Check the number, or search by phone number or amount instead."
          action={{ label: 'Clear search', variant: 'secondary', icon: 'close', onClick: noop }}
        />
        <State
          art="error"
          title="Something went wrong on our side"
          body="Your cart is safe on this phone. Try again; if it keeps happening, tell the store this reference."
          reference={{ label: 'Reference', requestId: '91c0-44ad', code: 'SYS-500' }}
          action={{ label: 'Try again', icon: 'refresh', onClick: noop }}
        />
        <State
          art="off"
          title="Skipa is off at this branch right now"
          body="Please pay at the tills today. Your items are still on the shelf, nothing was charged."
        />
      </div>
    </Section>
  );
}

function Headers() {
  return (
    <Section id="headers" title="SkipaHeader · StoreHeader · TabBar">
      <div className="flex w-[360px] flex-col gap-3">
        <SkipaHeader avatar={{ id: 'tomi', onClick: noop }} />
        <SkipaHeader title="Your receipts" onBack={noop} onHelp={noop} />
        <StoreHeader storeName={STORE.name} logoUrl={STORE.logo} onHelp={noop} />
        <StoreHeader
          storeName={STORE.name}
          logoUrl={STORE.logo}
          branch="Lekki Phase 1"
          onSwitchStore={noop}
          onHelp={noop}
        />
        <StoreHeader storeName={STORE.name} logoUrl={null} onBack={noop} onHelp={noop} />
        <StoreHeader storeName={STORE.name} logoUrl={null} variant="pay" onHelp={noop} />
        <TabBar
          active="home"
          items={[
            { id: 'home', href: '#home', label: 'Home' },
            { id: 'stores', href: '#stores', label: 'Stores' },
            {
              id: 'support',
              href: '#support',
              label: 'Support',
              badge: { count: 1, label: '1 new reply' },
            },
            { id: 'profile', href: '#profile', label: 'Profile' },
          ]}
        />
      </div>
    </Section>
  );
}

const STORE_NAV = [
  ['live', 'Live view'],
  ['receipt', 'Receipts'],
  ['exit', 'Exit checks', 1, true],
  ['refund', 'Refunds and disputes', 2],
  ['chat', 'Support inbox', 3],
  ['chart', 'Analytics'],
  ['check-circle', 'Reconciliation'],
  ['tag', 'Catalogue'],
  ['star', 'Shoppers and stars'],
  ['help', 'FAQs'],
  ['user', 'Staff'],
  ['store', 'Branding'],
  ['settings', 'Settings'],
  ['lock', 'Data and privacy'],
] as const;

function Dashboard() {
  const [tab, setTab] = useState('decide');
  const [range, setRange] = useState('7d');
  const [page, setPage] = useState(1);
  const items = STORE_NAV.map(([glyph, label, count, urgent]) => ({
    href: `#${label}`,
    label,
    glyph,
    count,
    urgent,
  }));
  return (
    <Section id="dashboard" title="DashNav · NavBits · KPI" wide>
      <div className="flex gap-4">
        <div className="h-[760px]">
          <Sidebar
            label="Store dashboard"
            product="for Adunni Mart"
            items={items}
            currentHref="#Live view"
          />
        </div>
        <div className="h-[760px]">
          <Sidebar
            label="Store dashboard"
            product="for Adunni Mart"
            items={items}
            currentHref="#Receipts"
            compact
          />
        </div>
        <div className="flex flex-1 flex-col gap-4">
          <TopBar
            branch={{
              name: 'Lekki Phase 1',
              label: 'Choose branch',
              options: [
                { id: 'all', name: 'All branches' },
                { id: 'lk', name: 'Lekki Phase 1' },
                { id: 'ik', name: 'Ikeja GRA' },
              ],
              selectedId: 'lk',
              onSelect: noop,
            }}
            status="live"
            updated="Live · updated 3 s ago"
            alerts={{ count: 4, label: 'Notifications, 4 need action', onOpen: noop }}
            user={{
              name: 'Bisi Kalu',
              role: 'Store manager',
              menuLabel: 'Bisi Kalu, account menu',
              menu: [{ label: 'Sign out', glyph: 'power', onSelect: noop }],
            }}
          />
          <BranchMenu
            label="Choose branch"
            selectedId="lk"
            onSelect={noop}
            options={[
              { id: 'all', name: 'All branches', detail: 'Combined view · head office' },
              { id: 'lk', name: 'Lekki Phase 1', detail: '23 shoppers in store' },
              { id: 'ik', name: 'Ikeja GRA', detail: '9 shoppers in store' },
            ]}
          />
          <NavTabs
            label="Reports"
            currentHref="#funnel"
            items={[
              { href: '#traffic', value: 'traffic', label: 'Traffic' },
              { href: '#funnel', value: 'funnel', label: 'Funnel' },
              { href: '#sales', value: 'sales', label: 'Sales' },
              { href: '#exit', value: 'exit', label: 'Exit and loss', count: 1 },
              { href: '#support', value: 'support', label: 'Support' },
            ]}
          />
          <Tabs
            label="Refunds"
            value={tab}
            onValueChange={setTab}
            items={[
              { value: 'decide', label: 'To decide', count: 2 },
              { value: 'head-office', label: 'Waiting for head office' },
              { value: 'record', label: 'To record' },
              { value: 'chargebacks', label: 'Chargebacks' },
            ]}
          >
            <p className="t-d-body m-0 text-secondary">Panel: {tab}</p>
          </Tabs>
          <Segmented
            label="Date range"
            value={range}
            onValueChange={setRange}
            items={[
              { value: 'today', label: 'Today' },
              { value: '7d', label: '7 days' },
              { value: '30d', label: '30 days' },
              { value: 'custom', label: 'Custom' },
            ]}
          />
          <Breadcrumbs
            items={[
              { label: 'Receipts', href: '#r' },
              { label: '22 Nov 2026', href: '#d' },
              { label: 'SKP-LK-04822' },
            ]}
          />
          <Pagination
            page={page}
            pageCount={4}
            onPage={setPage}
            summary="Showing 1–12 of 41 receipts"
          />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            <Kpi
              href="#sales"
              label="Sales today · 41 receipts"
              value="₦1,284,600"
              delta={{ text: '12% more than last Saturday', glyph: 'arrow-right', tone: 'good' }}
              definition="Sum of Paid receipts since 00:00 WAT, minus refunds. Source: Skipa database."
            />
            <Kpi
              href="#confirming"
              label="Payments confirming"
              value="2"
              delta={{ text: 'Oldest 1 min 40 s', glyph: 'clock', tone: 'neutral' }}
              definition="Orders in Pending state."
            />
            <Kpi
              href="#mismatch"
              label="Mismatch rate · 7 days"
              value="2.6%"
              delta={{
                text: 'Up from 0.9%. Above your 2% alert',
                glyph: 'arrow-right',
                tone: 'bad',
              }}
              definition="Mismatches ÷ flagged checks, last 7 days."
            />
            <Kpi
              href="#sync"
              label="POS sync"
              value=""
              loading
              definition="Last successful POS posting."
            />
          </div>
        </div>
      </div>
    </Section>
  );
}

interface ReceiptRow {
  id: string;
  time: string;
  who: string;
  channel: string;
  amount: string;
  status: Status;
  tone?: 'new' | 'selected' | 'mismatch';
}

const ROWS: ReceiptRow[] = [
  {
    id: 'SKP-LK-04831',
    time: '14:41',
    who: 'Guest · +234 803 *** 4567',
    channel: 'Transfer',
    amount: '₦8,950',
    status: 'paid',
    tone: 'new',
  },
  {
    id: 'SKP-LK-04822',
    time: '14:36',
    who: 'Ngozi A.',
    channel: 'Card',
    amount: '₦31,300',
    status: 'exited',
    tone: 'selected',
  },
  {
    id: 'SKP-LK-04821',
    time: '14:29',
    who: 'Guest · +234 816 *** 2201',
    channel: 'Card',
    amount: '₦22,180',
    status: 'mismatch',
    tone: 'mismatch',
  },
  {
    id: 'SKP-LK-04818',
    time: '14:21',
    who: 'Tunde B.',
    channel: 'USSD',
    amount: '₦4,500',
    status: 'pending',
  },
  {
    id: 'SKP-LK-04815',
    time: '14:12',
    who: 'Halima S.',
    channel: 'Card',
    amount: '₦12,450',
    status: 'refund-requested',
  },
  {
    id: 'SKP-LK-04809',
    time: '13:58',
    who: 'Guest · +234 905 *** 7780',
    channel: 'Card',
    amount: '₦1,950',
    status: 'failed',
  },
];

function Tables() {
  return (
    <Section id="table" title="Table" wide>
      <Table
        caption="Receipts today at Lekki Phase 1"
        rows={ROWS}
        rowKey={(r) => r.id}
        rowTone={(r) => r.tone}
        toolbar={
          <>
            <div className="min-w-[280px] flex-1">
              <TextField kind="search" label="Search receipts" />
            </div>
            <Button variant="secondary" size="sm" icon="calendar" label="Today" />
            <Button variant="secondary" size="sm" icon="filter" label="Status: all" />
            <Button variant="secondary" size="sm" icon="download" label="Export CSV" />
          </>
        }
        columns={[
          {
            id: 'id',
            header: 'Receipt',
            cell: (r) => <span className="t-ref text-[13px]/[20px]">{r.id}</span>,
          },
          { id: 'time', header: 'Time', cell: (r) => r.time, sort: 'descending', onSort: noop },
          { id: 'who', header: 'Shopper', cell: (r) => r.who },
          { id: 'channel', header: 'Channel', cell: (r) => r.channel },
          { id: 'amount', header: 'Amount', align: 'right', cell: (r) => r.amount },
          {
            id: 'status',
            header: 'Status',
            cell: (r) => <StatusChip status={r.status} size="sm" />,
          },
        ]}
        footer={
          <Pagination page={1} pageCount={4} onPage={noop} summary="Showing 1–12 of 41 receipts" />
        }
      />
    </Section>
  );
}

const COPY = {
  pass: 'Readable. You can publish this colour.',
  buttonOnly: 'Fine for buttons. Too light for text links.',
  fail: 'Too hard to read. This colour can’t be published.',
  ratios: (r: { button: string; text: string }) =>
    `Button text ${r.button}:1 · as text on the page ${r.text}:1 · needs 4.5:1`,
  suggestion: (hex: string, ratio: string) => (
    <>
      Nearest readable shade <b>{hex}</b> ({ratio}:1)
    </>
  ),
  useSuggestion: 'Use this shade',
  previewButton: 'Pay ₦4,500',
};

function BrandInputs() {
  return (
    <Section id="brand-input" title="BrandInput">
      <LogoUpload
        label="Logo (square)"
        state="empty"
        title="Drop your logo here, or choose a file"
        message="PNG or SVG, square and wide versions. We compress it to under 50 KB."
        buttonLabel="Choose file"
        onFile={noop}
      />
      <LogoUpload
        label="Logo (square)"
        state="uploading"
        progress={64}
        title="adunni-logo-square.png"
        message="Uploading and compressing… 64%"
        buttonLabel="Cancel"
        onFile={noop}
        onCancel={noop}
      />
      <LogoUpload
        label="Logo (square)"
        state="error"
        title="adunni-logo.gif"
        message="This file type isn’t supported. Use PNG or SVG."
        buttonLabel="Choose file"
        onFile={noop}
      />
      {/* Contrast figures as packages/domain/contrast.ts will compute them (WCAG relative luminance). */}
      <ColourField
        label="Brand colour (primary)"
        hex="#7A1F4A"
        onHexChange={noop}
        copy={COPY}
        contrast={{ onColour: '#FFFFFF', buttonRatio: 10.4, textRatio: 9.6 }}
      />
      <ColourField
        label="Brand colour (primary)"
        hex="#F2C230"
        onHexChange={noop}
        onUseSuggestion={noop}
        copy={COPY}
        contrast={{
          onColour: '#23190F',
          buttonRatio: 10.9,
          textRatio: 1.6,
          suggestion: { hex: '#7F6619', ratio: 4.6 },
        }}
      />
    </Section>
  );
}

function BrandArt() {
  return (
    <Section id="brand" title="Wordmark · Mark · Avatar · Icon" wide>
      <Row>
        <Wordmark height={64} />
        <Wordmark height={30} />
        <Wordmark height={64} version="classic" />
        <span className="rounded-md bg-(--indigo-700) p-3">
          <Wordmark height={30} fg="var(--paper)" />
        </span>
        <Mark size={64} />
        <Mark size={32} />
        <Mark size={16} />
      </Row>
      <Row>
        {(Object.keys(AVATARS) as AvatarId[]).map((a, i) => (
          <Avatar key={a} avatar={a} size={56} selected={i === 0} />
        ))}
        {(Object.keys(AVATARS) as AvatarId[]).map((a) => (
          <Avatar key={a} avatar={a} size={36} />
        ))}
      </Row>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
        {(Object.keys(GLYPHS) as Glyph[]).map((g) => (
          <span key={g} className="t-d-caption flex flex-col items-center gap-1 text-secondary">
            <Icon glyph={g} size={24} className="text-primary" />
            {g}
          </span>
        ))}
      </div>
    </Section>
  );
}

function Overlays() {
  const [sheet, setSheet] = useState<
    'not-included' | 'not-found' | 'price-changed' | 'remove' | null
  >(null);
  const [dialog, setDialog] = useState(false);
  const [panel, setPanel] = useState(false);
  const [install, setInstall] = useState(false);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  return (
    <Section id="overlays" title="Sheet · Overlay">
      <Row>
        <Button
          variant="secondary"
          size="md"
          label="Not included"
          onClick={() => {
            setSheet('not-included');
          }}
        />
        <Button
          variant="secondary"
          size="md"
          label="Not found"
          onClick={() => {
            setSheet('not-found');
          }}
        />
        <Button
          variant="secondary"
          size="md"
          label="Price changed"
          onClick={() => {
            setSheet('price-changed');
          }}
        />
        <Button
          variant="secondary"
          size="md"
          label="Remove item"
          onClick={() => {
            setSheet('remove');
          }}
        />
        <Button
          variant="secondary"
          size="md"
          label="Switch off"
          onClick={() => {
            setDialog(true);
          }}
        />
        <Button
          variant="secondary"
          size="md"
          label="Receipt panel"
          onClick={() => {
            setPanel(true);
          }}
        />
        <Button
          variant="secondary"
          size="md"
          label="Install"
          onClick={() => {
            setInstall(true);
          }}
        />
        <span data-gallery="tour-target">
          <Button
            variant="secondary"
            size="md"
            label="Tour"
            onClick={() => {
              setTourStep(1);
            }}
          />
        </span>
        <Tooltip
          content={
            <>
              <b>Mismatch rate</b> = mismatches ÷ flagged checks, last 7 days, WAT.
            </>
          }
        >
          <Button
            variant="tertiary"
            size="md"
            icon="info"
            iconOnly
            label="What is the mismatch rate?"
          />
        </Tooltip>
      </Row>
      <Sheet
        open={install}
        onOpenChange={setInstall}
        art={
          <span className="flex size-[64px] flex-none items-center justify-center rounded-[14px] bg-skipa-primary">
            <Wordmark height={19} fg="var(--paper)" />
          </span>
        }
        title="Add Skipa to your home screen"
        body={
          'One app for every Skipa store. Opens to Skipa home, with Adunni Mart one tap away. No app store, about 1\u00a0MB.'
        }
        primary={{
          label: 'Add to home screen',
          onClick: () => {
            setInstall(false);
          },
        }}
        secondary={{
          label: 'Not now',
          onClick: () => {
            setInstall(false);
          },
        }}
      />
      <Tour
        open={tourStep !== null}
        step={tourStep ?? 1}
        total={4}
        target='[data-gallery="tour-target"]'
        title="Start at the store’s QR code"
        body="Every Skipa store has a QR code by the entrance. Scan it here to open that store and start shopping."
        onNext={() => {
          setTourStep((n) => (n === null || n >= 4 ? null : n + 1));
        }}
        onBack={() => {
          setTourStep((n) => (n === null || n <= 1 ? n : n - 1));
        }}
        onSkip={() => {
          setTourStep(null);
        }}
        copy={{
          skip: 'Skip tour',
          back: 'Back',
          next: 'Next',
          done: 'Done',
          intro: 'Quick tour · 30 seconds',
          counter: (step, total) => `${String(step)} of ${String(total)}`,
        }}
      />
      <Sheet
        open={sheet === 'not-included'}
        onOpenChange={() => {
          setSheet(null);
        }}
        glyph="info"
        tone="info"
        title="Not sold through Skipa here yet"
        body="Red wine 75 cl isn’t in the sections you can scan at Adunni Mart. Please pay for it at the till."
        primary={{
          label: 'OK, keep scanning',
          onClick: () => {
            setSheet(null);
          },
        }}
      />
      <Sheet
        open={sheet === 'not-found'}
        onOpenChange={() => {
          setSheet(null);
        }}
        glyph="search"
        title="We can’t read that barcode"
        body="Type the number printed under the barcode. It’s usually 13 digits."
        primary={{ label: 'Add item', onClick: noop }}
        secondary={{
          label: 'Cancel',
          onClick: () => {
            setSheet(null);
          },
        }}
      >
        <TextField kind="number" label="Barcode number" defaultValue="6151100054321" />
      </Sheet>
      <Sheet
        open={sheet === 'price-changed'}
        onOpenChange={() => {
          setSheet(null);
        }}
        glyph="tag"
        tone="warning"
        title="A price changed"
        body="The store updated a price since you scanned. Check the new total before you pay."
        primary={{ label: 'Pay ₦31,800', onClick: noop }}
        secondary={{ label: 'Remove this item', onClick: noop }}
      >
        <div className="flex flex-col rounded-md border border-subtle">
          <div className="flex justify-between gap-3 px-4 py-3">
            <span className="t-body-strong">Vegetable oil 1 L × 2</span>
            <span className="flex items-baseline gap-2">
              <s className="t-caption text-muted">₦6,400</s>
              <span className="t-money">₦6,900</span>
            </span>
          </div>
          <div className="flex justify-between gap-3 border-t border-subtle px-4 py-3">
            <span className="t-body-strong">New total</span>
            <span className="t-money">₦31,800</span>
          </div>
        </div>
      </Sheet>
      <Sheet
        open={sheet === 'remove'}
        onOpenChange={() => {
          setSheet(null);
        }}
        glyph="trash"
        title="Remove vegetable oil?"
        body="Both bottles will come off your cart. Put them back on the shelf."
        primary={{
          label: 'Remove',
          variant: 'destructive',
          onClick: () => {
            setSheet(null);
          },
        }}
        secondary={{
          label: 'Keep them',
          onClick: () => {
            setSheet(null);
          },
        }}
      />
      <ConfirmDialog
        open={dialog}
        onOpenChange={setDialog}
        glyph="power"
        tone="error"
        title="Switch off Skipa at Lekki Phase 1?"
        description="Takes effect within 10 seconds. You can switch it back on at any time."
        actions={
          <>
            <Button
              variant="tertiary"
              size="md"
              label="Keep it on"
              onClick={() => {
                setDialog(false);
              }}
            />
            <HoldButton
              label={held ? 'Switched off' : 'Hold to switch off'}
              holdingLabel="Keep holding…"
              onConfirm={() => {
                setHeld(true);
              }}
            />
          </>
        }
      >
        <ul className="t-d-body m-0 flex flex-col gap-[6px] rounded-md bg-sunken py-[14px] pr-4 pl-[34px]">
          <li>23 shoppers in store will be told to pay at the tills.</li>
          <li>2 payments already confirming will finish normally.</li>
          <li>New QR scans show “Skipa is off at this branch”.</li>
        </ul>
        <SelectField label="Reason (required, logged)" defaultValue="pos">
          <option value="pos">POS is down; can’t post sales</option>
          <option value="other">Something else</option>
        </SelectField>
        <span className="t-d-caption text-right text-muted">
          Press and hold for 1.5 seconds. Keyboard: hold Enter.
        </span>
      </ConfirmDialog>
      <SidePanel
        open={panel}
        onOpenChange={setPanel}
        eyebrow="SKP-LK-04822"
        title="₦31,300 · 13 items"
      >
        <Row>
          <StatusChip status="exited" />
          <StatusChip status="synced" label="Synced 2 min ago" />
        </Row>
      </SidePanel>
    </Section>
  );
}

const SCANNER_COPY = {
  label: 'Barcode scanner',
  offline: 'No connection. Scanning still works; you’ll need data to pay.',
  torchOn: 'Turn on torch',
  torchOff: 'Turn off torch',
  typeBarcode: 'Type the barcode',
  deniedTitle: 'Your camera is off for this site',
  deniedBody:
    'Allow camera access in your browser settings, or type the number printed under each barcode.',
  noCameraTitle: 'We can’t find a camera',
  noCameraBody: 'Type the number printed under each barcode instead.',
  typeInstead: 'Type the barcode instead',
};

const ROW_COPY = {
  each: (u: string) => `${u} each`,
  removed: (n: string) => `${n} removed`,
  undo: 'Undo',
  remove: 'Remove',
  quantity: (n: string) => `Quantity of ${n}`,
  removeItem: 'Remove item',
  oneFewer: 'One fewer',
  oneMore: 'Add one more',
};

const SCANNER_STATES: [ScannerState, boolean][] = [
  ['ready', false],
  ['reading', false],
  ['added', false],
  ['ready', true],
  ['denied', false],
];

const BAR_STATES: [CartBarState, string, string, string?][] = [
  ['default', '13 items', '₦31,300'],
  ['empty', '0 items', '₦0'],
  [
    'limit',
    '9 items',
    '₦155,500',
    'Skipa takes baskets up to ₦150,000. Remove items, or pay for this basket at the till.',
  ],
  [
    'offline',
    '4 items',
    '₦12,750',
    'You’re offline. Keep scanning; Pay works when you’re back online.',
  ],
  ['checking', '13 items', '₦31,300'],
  ['off', '13 items', '₦31,300'],
];

const PRODUCT_ROWS: [ProductRowState, string, string, number, string, string?, string?][] = [
  ['default', 'Parboiled rice 5 kg', '₦9,800', 1, '₦9,800'],
  ['default', 'Vegetable oil 1 L', '₦3,200', 2, '₦6,400'],
  ['price-changed', 'Vegetable oil 1 L', '₦3,450', 2, '₦6,900', '₦6,400', 'Price went up ₦250'],
  [
    'paused',
    'Groundnut paste 340 g',
    '₦2,100',
    1,
    '₦2,100',
    undefined,
    'Price updating. Pay at the till',
  ],
  ['removed', 'Vegetable oil 1 L', '₦3,200', 2, '₦6,400'],
];

function Shopper() {
  return (
    <Section id="shopper" title="Scanner · CartBar · ProductRow" wide>
      <Row>
        {SCANNER_STATES.map(([state, offline]) => (
          <div key={`${state}-${String(offline)}`} className="flex h-[440px] w-[300px] flex-col">
            <Scanner
              state={state}
              offline={offline}
              hint={state === 'reading' ? 'Reading barcode…' : 'Point at a barcode. Hold still.'}
              torch={{ on: false, onToggle: noop }}
              onType={noop}
              copy={SCANNER_COPY}
              {...(state === 'added'
                ? {
                    toast: (
                      <ScanToast
                        title="Added: Evaporated milk 160 g"
                        detail="₦650 · 4 items · ₦12,750"
                        undoLabel="Undo"
                        onUndo={noop}
                      />
                    ),
                  }
                : {})}
            />
          </div>
        ))}
      </Row>
      <Row>
        {BAR_STATES.map(([state, count, total, notice]) => (
          <div key={state} className="w-[360px]">
            <CartBar
              state={state}
              countLabel={count}
              total={total}
              payLabel={
                state === 'empty'
                  ? 'Scan an item to start'
                  : state === 'off'
                    ? 'Pay at the till today'
                    : `Pay ${total}`
              }
              checkingLabel="Checking prices…"
              onPay={noop}
              secondary={{ glyph: 'scan', label: 'Scan another item', onClick: noop }}
              {...(notice === undefined ? {} : { notice })}
              footer={
                <>
                  Powered by <Wordmark height={14} />
                </>
              }
            />
          </div>
        ))}
      </Row>
      <div className="flex w-[360px] flex-col gap-2">
        {PRODUCT_ROWS.map(([state, name, unit, qty, total, oldTotal, note]) => (
          <ProductRow
            key={`${state}-${name}`}
            state={state}
            name={name}
            unit={unit}
            quantity={qty}
            total={total}
            {...(oldTotal === undefined ? {} : { oldTotal })}
            {...(note === undefined ? {} : { note })}
            onQuantity={noop}
            onRemove={noop}
            onUndo={noop}
            copy={ROW_COPY}
          />
        ))}
      </div>
    </Section>
  );
}

const QR_SAMPLE = 'v1.k1.eyJqIjoiMDE5M2ExZjIiLCJiIjoiYTEiLCJlIjoxNzk1NTI5MTQxfQ.c2lnbmF0dXJl';

const PAY_STATUSES: [PayStatusState, string, string, string, string?, string?][] = [
  [
    'pending',
    'Confirming',
    'Confirming your payment',
    'Paystack is checking with your bank. This usually takes a few seconds. Keep this screen open.',
  ],
  [
    'pending-long',
    'Still confirming',
    'This is taking longer than usual',
    'We couldn’t confirm your payment yet. Don’t pay again; we’re still checking.',
  ],
  [
    'confirmed',
    'Paid',
    'Payment confirmed',
    'Paid at 14:36. Your receipt is ready.',
    'Show my receipt',
  ],
  [
    'failed',
    'Not paid',
    'Payment didn’t go through',
    'Your payment wasn’t completed. You haven’t been charged.',
    'Try again',
    'Choose another way to pay',
  ],
  [
    'unavailable',
    'Paused',
    'Please pay at the till',
    'We can’t confirm payments right now, so we’ve stopped new payments. You haven’t been charged.',
    'OK, I’ll go to the till',
  ],
];

const RECEIPTS: [ReceiptState, string, string, string][] = [
  [
    'valid',
    'Paid · valid for exit',
    'Until 15:06',
    'Show this code at the express exit. It works once.',
  ],
  [
    'expiring',
    'Paid · 4 min left to exit',
    'Until 15:06',
    'Head to the express exit now. After 15:06, show this receipt at a till.',
  ],
  [
    'used',
    'Already used for exit',
    'Used 14:39',
    'This code was scanned at the exit at 14:39. If that wasn’t you, tap Need help.',
  ],
];

function Pay() {
  const [channel, setChannel] = useState<PayChannel>('card');
  return (
    <Section id="pay" title="PayMethod · PayStatus · Receipt · ExitQr" wide>
      <Row>
        <div className="w-[328px]">
          <PayMethod
            value={channel}
            onChange={setChannel}
            legend="How do you want to pay?"
            note="Paid securely through Paystack. Skipa never sees your card details."
            options={[
              { value: 'card', title: 'Card', description: 'Verve, Visa or Mastercard' },
              {
                value: 'bank_transfer',
                title: 'Bank transfer',
                description: 'Transfer from your banking app',
              },
              {
                value: 'ussd',
                title: 'USSD',
                description: 'Not available at this store',
                disabled: true,
              },
            ]}
          />
        </div>
        <ExitQr value={QR_SAMPLE} label="Exit code for receipt LK-04822" />
        <ExitQr value={QR_SAMPLE} label="Used exit code" invalid size={120} />
      </Row>
      <Row>
        {PAY_STATUSES.map(([state, chip, title, body, primary, secondary]) => (
          <div key={state} className="flex h-[620px] w-[320px] flex-col">
            <PayStatus
              state={state}
              chip={chip}
              title={title}
              amount="₦31,300"
              body={body}
              {...(state.startsWith('pending')
                ? {
                    dontPayAgain:
                      'Please don’t pay again. If money left your account, it will reach the store or come back to you.',
                  }
                : {})}
              {...(state === 'failed' ? { reference: 'Reference for support: SKP-LK-04815' } : {})}
              {...(primary === undefined
                ? {}
                : {
                    primary: {
                      label: primary,
                      onClick: noop,
                      ...(state === 'confirmed' ? { variant: 'success' as const } : {}),
                    },
                  })}
              {...(secondary === undefined
                ? {}
                : { secondary: { label: secondary, onClick: noop } })}
            />
          </div>
        ))}
      </Row>
      <Row>
        {RECEIPTS.map(([state, band, right, help]) => (
          <div key={state} className="w-[328px]">
            <ReceiptCard
              state={state}
              band={band}
              bandRight={right}
              receiptNumber="LK-04822"
              qrPayload={QR_SAMPLE}
              qrLabel="Exit code for receipt LK-04822"
              instruction={help}
              rows={[
                { label: 'Store', value: <b>Adunni Mart, Lekki Phase 1</b> },
                { label: 'Paid', value: '22 Nov 2026, 14:36 WAT' },
                { label: 'Items', value: '13 items' },
                { label: 'Method', value: 'Card ••••4567' },
              ]}
              totalLabel="Total"
              total="₦31,300"
            />
          </div>
        ))}
      </Row>
    </Section>
  );
}

const RATING_WORDS = ['Poor', 'Not great', 'OK', 'Good', 'Excellent'] as const;

function Rating() {
  const [score, setScore] = useState<number | null>(4);
  return (
    <Section id="rating" title="StarRating">
      <Row>
        <StarRating
          value={null}
          onChange={noop}
          legend="How was your visit?"
          words={RATING_WORDS}
          caption="Tap a star"
          starLabel={(n, w) => `${String(n)} of 5, ${w}`}
        />
        <StarRating
          value={score}
          onChange={setScore}
          legend="How was your visit?"
          words={RATING_WORDS}
          caption={`${RATING_WORDS[(score ?? 1) - 1] ?? ''}. Thanks! Add a comment if you like.`}
          starLabel={(n, w) => `${String(n)} of 5, ${w}`}
        />
      </Row>
    </Section>
  );
}

// Exit (C-Exit): fixed exit colours in every brand mode (BR-06). Shown at 248 × 640 like the canvas
// board; in the app they fill the phone or tablet.
const EXIT_ITEMS = [
  { name: 'Red wine 75 cl', quantity: 1, flagReason: 'Alcoholic drinks', total: '₦14,500' },
  { name: 'Hair dryer 1800 W', quantity: 1, flagReason: 'Over ₦25,000', total: '₦38,500' },
  { name: 'Rechargeable torch', quantity: 1, total: '₦7,500' },
  { name: 'Parboiled rice 5 kg', quantity: 1, total: '₦9,800' },
  { name: 'Vegetable oil 1 L', quantity: 2, total: '₦6,400' },
  { name: 'Instant noodles 70 g', quantity: 5, total: '₦1,750' },
];
const PLAIN = EXIT_ITEMS.slice(2);
const EXIT_RESULTS: {
  kind: ExitResultKind;
  tag: string;
  title: string;
  detail: string;
  action?: string;
  flagged?: boolean;
}[] = [
  {
    kind: 'clear',
    tag: 'Not flagged',
    title: 'Clear to exit',
    detail: 'Let the shopper through.',
    action: 'Scan next receipt',
  },
  {
    kind: 'flagged',
    tag: 'Flagged',
    title: 'Check 2 items',
    detail: 'Tick the flagged items, then glance over the rest.',
    action: 'Start check',
    flagged: true,
  },
  {
    kind: 'large',
    tag: 'Flagged · large basket',
    title: 'Weigh the basket',
    detail: '19 items, over 15. Expected 9.42 kg (±3%).',
    action: 'Enter weight',
  },
  {
    kind: 'random',
    tag: 'Random check',
    title: 'Random full check',
    detail: 'Picked by the system. Check every item below.',
    action: 'Start full check',
  },
  {
    kind: 'mismatch',
    tag: 'Mismatch recorded',
    title: 'Mismatch',
    detail: 'Send the shopper to a till. Manager alerted.',
    action: 'Send to till',
    flagged: true,
  },
  {
    kind: 'invalid',
    tag: 'Invalid',
    title: 'Already used',
    detail: 'This receipt went through the exit at 14:39.',
    action: 'Scan next receipt',
  },
];

function Exit() {
  const [ticked, setTicked] = useState<Set<string>>(new Set(['wine']));
  const [weight, setWeight] = useState('9.51');
  const lines = [
    { id: 'wine', name: 'Red wine 75 cl', detail: 'Alcoholic drinks · extra checks', quantity: 1 },
    { id: 'dryer', name: 'Hair dryer 1800 W', detail: 'Over ₦25,000 · ₦38,500', quantity: 1 },
  ].map((l) => ({ ...l, checked: ticked.has(l.id) }));
  const scannerCopy = {
    label: 'Receipt scanner',
    title: 'Scan the receipt QR',
    hint: 'On the shopper’s phone or printed receipt',
    checking: 'Checking receipt…',
    typeNumber: 'Type receipt number',
    torchOn: 'Turn torch on',
    torchOff: 'Turn torch off',
    deniedTitle: 'Camera is off',
    deniedBody: 'Allow the camera for this site, or type the receipt number.',
    noCameraTitle: 'No camera found',
    noCameraBody: 'Type the receipt number printed under the QR code.',
  };
  return (
    <Section id="exit" title="ExitScanner · ExitResult · ExitTools" wide>
      <div className="flex flex-wrap gap-4">
        {EXIT_RESULTS.map((r) => (
          <div key={r.kind} className="flex h-[640px] w-[248px] overflow-hidden rounded-md">
            <ExitResult
              kind={r.kind}
              tag={r.tag}
              title={r.title}
              detail={r.detail}
              facts={['13 items', 'Paid 14:36']}
              reference="LK-04822"
              listTitle="All items on this receipt"
              listSummary={r.flagged === true ? '2 flagged · 6 lines' : '4 lines'}
              items={r.flagged === true ? EXIT_ITEMS : PLAIN}
              {...(r.action === undefined ? {} : { action: { label: r.action, onClick: noop } })}
            />
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-start gap-4">
        <div className="flex h-[560px] w-[390px] overflow-hidden rounded-md">
          <ExitScanner
            state="checking"
            onType={noop}
            torch={{ on: false, onToggle: noop }}
            copy={scannerCopy}
          />
        </div>
        <div className="w-[390px] overflow-hidden rounded-md">
          <ExitBand
            tone="flagged"
            glyph="flag"
            title="Flagged · check 2 items"
            reference="LK-04822"
          />
          <ExitChecklist
            title="Check these items"
            lines={lines}
            onToggle={(id, on) => {
              setTicked((t) => {
                const next = new Set(t);
                if (on) next.add(id);
                else next.delete(id);
                return next;
              });
            }}
            others={{
              title: 'Also on this receipt',
              summary: '4 items · not flagged',
              items: PLAIN,
            }}
            lookedForExtras={{
              label: 'I looked for flagged-category items not on the receipt',
              checked: false,
              onChange: noop,
            }}
            mismatchLabel="Mismatch"
            matchLabel="All match"
            onMismatch={noop}
            onMatch={noop}
            matchLocked={lines.some((l) => !l.checked)}
            note="All match unlocks when every flagged item is ticked."
          />
        </div>
        <div className="flex w-[390px] flex-col gap-4 overflow-hidden rounded-md bg-surface">
          <ExitBand
            tone="flagged"
            glyph="scale"
            title="Large basket · 19 items"
            reference="LK-04822"
          />
          <div className="flex flex-col gap-4 px-6 pb-6">
            <WeightEntry
              label="Weight on the scale in kilograms"
              value={weight}
              onChange={setWeight}
              unit="kg"
            />
            <Keypad
              onKey={(k) => {
                setWeight((w) => (k === 'del' ? w.slice(0, -1) : w + k));
              }}
              labels={{ delete: 'Delete', decimal: 'Decimal point' }}
            />
          </div>
        </div>
        <div className="flex w-[390px] flex-col gap-4 rounded-md bg-surface p-5">
          <WeightCheck
            expectedLabel="Expected"
            expected="9.42 kg"
            allowed="Allowed 9.14 – 9.70 kg (±3%)"
            actualLabel="On the scale"
            actual="9.51 kg"
            actualNote="Typed in by hand"
            within
            result="Within tolerance (+1.0%)"
            position={0.53}
          />
          <WeightCheck
            expectedLabel="Expected"
            expected="9.42 kg"
            allowed="Allowed 9.14 – 9.70 kg (±3%)"
            actualLabel="On the scale"
            actual="8.62 kg"
            actualNote="Typed in by hand"
            within={false}
            result="Outside tolerance (−8.5%). Do a full item check."
            position={0.12}
          />
          <ExitBand tone="mismatch" glyph="alert" title="Record a mismatch" reference="LK-04822" />
        </div>
      </div>
    </Section>
  );
}

function HelpChat() {
  return (
    <Section id="help" title="Help · ChatBubble · QuestionChips">
      <div className="flex w-[328px] flex-col gap-3">
        <ChatBubble from="them" who="Skipa help" bot>
          Hi! I can answer common questions, or pass you to the store’s team.
        </ChatBubble>
        <ChatBubble from="me">My payment is taking long</ChatBubble>
        <ChatBubble from="them" who="Skipa help" bot status="Order SKP-LK-04822 · Confirming">
          Your payment of ₦31,300 is still being confirmed by Paystack. Please don’t pay again.
        </ChatBubble>
        <ChatBubble from="them" who="Bisi, Adunni Mart Lekki">
          We can see your payment came through. Your receipt is ready.
        </ChatBubble>
        <QuestionChips
          label="Tap a question or type your own."
          questions={['How do I pay?', 'What can I scan here?', 'Is my data safe?']}
          onAsk={noop}
        />
      </div>
    </Section>
  );
}

function Gallery() {
  return (
    <TooltipProvider>
      <BrandScope
        brand={brand}
        className="flex min-h-screen flex-col gap-5 bg-page p-5 font-ui text-primary"
      >
        <header className="flex flex-wrap items-center gap-4">
          <Wordmark height={40} />
          <h1 className="t-d-h1 m-0">Components</h1>
          <nav aria-label="Brand mode" className="flex gap-2">
            {BRANDS.map((b) => (
              <a
                key={b}
                href={`?brand=${b}`}
                aria-current={b === brand ? 'page' : undefined}
                className={
                  b === brand
                    ? 't-d-label rounded-pill bg-brand-primary px-3 py-1 text-brand-on-primary no-underline'
                    : 't-d-label rounded-pill px-3 py-1 text-link'
                }
              >
                {b}
              </a>
            ))}
          </nav>
        </header>
        <main className="flex flex-col gap-5">
          <Buttons />
          <Chips />
          <div className="flex flex-wrap items-start gap-5">
            <Fields />
            <Controls />
            <Loadings />
            <Headers />
            <BrandInputs />
            <Overlays />
            <Rating />
            <HelpChat />
          </div>
          <Feedbacks />
          <States />
          <Dashboard />
          <Tables />
          <Shopper />
          <Pay />
          <Exit />
          <BrandArt />
        </main>
      </BrandScope>
    </TooltipProvider>
  );
}

const root = document.getElementById('root');
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <Gallery />
    </StrictMode>,
  );
}
