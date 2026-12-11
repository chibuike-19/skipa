// Seed-consistent mock data (brief §5): Adunni Mart (pilot; LK Lekki Phase 1, IK Ikeja GRA) and
// Harbour Grocers (paid 2%; VI). Everything starts from the pack fixtures (validated against the
// contract); the other branches reuse them with their own IDs and brand. Names are the canvas's
// sample people; emails use the reserved .example domain.
import catalogueFixture from '../fixtures/catalogue.json' with { type: 'json' };
import checkInFixture from '../fixtures/check-in.json' with { type: 'json' };
import exitFlaggedFixture from '../fixtures/exit-flagged.json' with { type: 'json' };
import exitUsedFixture from '../fixtures/exit-invalid-used.json' with { type: 'json' };
import orderPendingFixture from '../fixtures/order-pending.json' with { type: 'json' };
import paymentAttemptFixture from '../fixtures/payment-attempt.json' with { type: 'json' };
import receiptFixture from '../fixtures/receipt-valid.json' with { type: 'json' };
import refundFixture from '../fixtures/refund-awaiting-ho.json' with { type: 'json' };
import { permissionsFor } from '@skipa/domain/rbac';

export const fixtures = {
  catalogue: catalogueFixture.data,
  checkIn: checkInFixture.data,
  exitFlagged: exitFlaggedFixture.data,
  exitUsed: exitUsedFixture.data,
  orderPending: orderPendingFixture.data,
  paymentAttempt: paymentAttemptFixture.data,
  receipt: receiptFixture.data,
  refund: refundFixture.data,
};

type BranchPublic = typeof checkInFixture.data.branch;
type Brand = BranchPublic['brand'];

const adunniBrand: Brand = fixtures.checkIn.branch.brand;

const harbourBrand: Brand = {
  displayName: 'Harbour Grocers',
  logoSquareUrl: 'https://assets.skipa.ng/o/harbour/logo-sq.51c0.webp',
  logoWideUrl: 'https://assets.skipa.ng/o/harbour/logo-wide.a7d2.webp',
  coverUrl: 'https://assets.skipa.ng/o/harbour/cover.0e44.webp',
  // Same values as the [data-brand="harbour"] block in tokens.css v1.1.
  primary: '#B3400F',
  primaryHover: '#9A370D',
  primaryPressed: '#812E0B',
  onPrimary: '#FFFFFF',
  primaryText: '#B3400F',
  primarySubtle: '#F7ECE7',
  accent: '#1D6F8A',
  onAccent: '#FFFFFF',
  accentSubtle: '#E8F1F3',
  welcomeMessage:
    'Welcome to Harbour Grocers Victoria Island. Scan as you shop and skip the queue.',
  receiptHeader: 'Harbour Grocers · Victoria Island',
  receiptFooter: 'Thank you for shopping at Harbour Grocers.',
  socialLinks: { instagram: 'https://instagram.com/harbourgrocers' },
};

export const ORG = {
  adunni: fixtures.checkIn.branch.organisationId,
  harbour: '0193a1f2-0000-7000-8000-00000000000b',
} as const;

/** Every day of the week, so "Open now" works on any day (the pack fixture lists Mon and Sun). */
const WEEK = (open: string, close: string, sunday: [string, string]) => ({
  mon: [[open, close]],
  tue: [[open, close]],
  wed: [[open, close]],
  thu: [[open, close]],
  fri: [[open, close]],
  sat: [[open, close]],
  sun: [sunday],
});

const lekki: BranchPublic = {
  ...fixtures.checkIn.branch,
  openingHours: WEEK('08:00', '21:00', ['12:00', '20:00']),
};
const ikeja: BranchPublic = {
  ...lekki,
  branchId: '0193a1f2-0000-7000-8000-0000000000a2',
  branchName: 'Ikeja GRA',
  area: 'Ikeja',
  address: '9 Isaac John Street, Ikeja GRA, Lagos',
  latitude: 6.5806,
  longitude: 3.3561,
  openingHours: WEEK('08:00', '20:00', ['12:00', '19:00']),
  brand: { ...adunniBrand, receiptHeader: 'Adunni Mart · Ikeja GRA' },
  phone: '+234 803 000 1181',
};
const victoriaIsland: BranchPublic = {
  ...lekki,
  branchId: '0193a1f2-0000-7000-8000-0000000000b1',
  organisationId: ORG.harbour,
  storeName: 'Harbour Grocers',
  branchName: 'Victoria Island',
  area: 'Victoria Island',
  address: '27 Adetokunbo Ademola Street, Victoria Island, Lagos',
  latitude: 6.4281,
  longitude: 3.4219,
  openingHours: WEEK('08:00', '21:00', ['10:00', '18:00']),
  brand: harbourBrand,
  serviceDesk: 'Help desk next to the bakery',
  phone: '+234 803 000 2210',
};

export interface SeedBranch {
  code: 'LK' | 'IK' | 'VI';
  /** Entrance QR code (CheckInRequest.qrCode pattern). */
  qrCode: string;
  branch: BranchPublic;
  plan: 'pilot' | 'paid';
}

export const BRANCHES: readonly SeedBranch[] = [
  { code: 'LK', qrCode: 'QR-ADU-LKI-01', branch: lekki, plan: 'pilot' },
  { code: 'IK', qrCode: 'QR-ADU-IKJ-01', branch: ikeja, plan: 'pilot' },
  { code: 'VI', qrCode: 'QR-HBR-VIC-01', branch: victoriaIsland, plan: 'paid' },
];

export const branchById = (id: string): SeedBranch | undefined =>
  BRANCHES.find((b) => b.branch.branchId === id);

export const SKIPA_DEFAULT_BRAND = { primary: '#23336B', accent: '#E8A317' } as const;

export type Surface = 'shopper' | 'exit' | 'store' | 'admin';

/** Head office for Adunni Mart: both branches, plus "All branches" (canvas SD-Live all-branches). */
export const HEAD_OFFICE = {
  id: '0193a1f2-0000-7000-8000-00000000c004',
  name: 'Femi Ogunleye',
  email: 'femi.o@adunnimart.example',
  role: 'head_office_admin',
  organisationId: ORG.adunni,
  branchIds: [lekki.branchId, ikeja.branchId],
  permissions: permissionsFor('head_office_admin'),
  plan: 'pilot',
} as const;

export const STAFF = {
  exit: {
    id: '0193a1f2-0000-7000-8000-00000000c001',
    name: 'Chidi O.',
    email: 'chidi.o@adunnimart.example',
    role: 'exit_checker',
    organisationId: ORG.adunni,
    branchIds: [lekki.branchId],
    permissions: ['exit.check'],
    plan: 'pilot',
  },
  store: {
    id: '0193a1f2-0000-7000-8000-00000000c002',
    name: 'Bisi Kalu',
    email: 'bisi.kalu@adunnimart.example',
    role: 'store_manager',
    organisationId: ORG.adunni,
    branchIds: [lekki.branchId],
    permissions: permissionsFor('store_manager'),
    plan: 'pilot',
  },
  admin: {
    id: '0193a1f2-0000-7000-8000-00000000c003',
    name: 'Tolu Adebayo',
    email: 'tolu@skipa.example',
    role: 'super_admin',
    organisationId: null,
    branchIds: [],
    permissions: ['platform.all'],
  },
} as const;

/** A dashboard alert (contract `Alert`) and, for the mock's branch scope, its branch. */
export interface StoreAlert {
  id: string;
  code: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'store';
  status: 'open' | 'acknowledged' | 'resolved';
  title: string;
  body: string;
  firstSeenAt: string;
  lastSeenAt?: string;
  linkPath?: string | null;
  occurrences?: number;
  /** null: organisation-wide (head office). Not sent: the contract's Alert has no branch. */
  branchId: string | null;
}

const minutesAgo = (m: number): string => new Date(Date.now() - m * 60_000).toISOString();

/** LK-04821's exit check: the open mismatch in the log, and the one its alert links to. */
export const OPEN_MISMATCH_ID = '0193a1f2-0000-7000-8000-0000000e4821';

/** The canvas's "Needs action" (SD-Live): built at each reset so their ages read "11 min" etc. */
export function seedStoreAlerts(): StoreAlert[] {
  return [
    {
      id: '0193a1f2-0000-7000-8000-0000000a1e01',
      code: 'EXIT-006',
      severity: 'store',
      status: 'open',
      title: 'Mismatch at exit · SKP-LK-04821',
      body: 'Red wine 75 cl in the bag, not on the receipt. Shopper sent to till 2.',
      firstSeenAt: minutesAgo(11),
      // The API's own paths; the dashboard maps them to its screens.
      linkPath: `/exit-log?check=${OPEN_MISMATCH_ID}`,
      branchId: lekki.branchId,
    },
    {
      id: '0193a1f2-0000-7000-8000-0000000a1e02',
      code: 'SUPP-004',
      severity: 'medium',
      status: 'open',
      title: 'Support ticket past the 15-minute target',
      body: '“Paid but receipt won’t scan” · Ikeja GRA',
      firstSeenAt: minutesAgo(22),
      linkPath: '/support',
      branchId: ikeja.branchId,
    },
    {
      id: '0193a1f2-0000-7000-8000-0000000a1e03',
      code: 'PAY-022',
      severity: 'medium',
      status: 'open',
      title: 'Record the refund payment · SKP-LK-04815',
      body: 'Approved yesterday. Record how the store paid the shopper back.',
      firstSeenAt: minutesAgo(64),
      linkPath: '/refunds/0193a1f2-0000-7000-8000-0000000f4815',
      branchId: lekki.branchId,
    },
    {
      id: '0193a1f2-0000-7000-8000-0000000a1e04',
      code: 'PAY-021',
      severity: 'medium',
      status: 'open',
      title: 'Refund waiting for head office · ₦24,800',
      body: 'SKP-LK-04790 · above the ₦20,000 branch limit.',
      firstSeenAt: minutesAgo(95),
      linkPath: '/refunds/0193a1f2-0000-7000-8000-0000000f4790',
      branchId: null,
    },
  ];
}

type Refund = typeof refundFixture.data;
type MockRefundFields = Omit<
  Refund,
  'note' | 'declineReason' | 'paymentMethod' | 'paidAt' | 'recordedByName' | 'ticketId'
> & {
  note: string | null;
  declineReason: string | null;
  paymentMethod: string | null;
  paidAt: string | null;
  recordedByName: string | null;
  ticketId: string | null;
  /** Store views only (added by the handler): when it was approved, who, what we found. */
  approvedAt?: string | null;
  shopperLabel?: string;
  findings?: { successfulCharges: number; exitResult: ExitResult | null };
};
type ExitResult = 'clear' | 'match' | 'mismatch' | 'invalid' | 'abandoned';
export interface SeedRefund {
  refund: MockRefundFields;
  branchId: string;
}

/** Branch refund limit in the mocks: above it head office decides (PY-08, canvas ₦20,000). */
export const REFUND_HEAD_OFFICE_KOBO = 2_000_000;

/**
 * Refunds on the store dashboard (canvas SD-Refunds, AD-07): two to decide and one waiting for
 * head office (the pack fixture) at Lekki, one approved and waiting to be recorded (the PAY-022
 * alert), one paid and one declined; one to decide at Ikeja.
 */
export function seedStoreRefunds(): SeedRefund[] {
  const r = (
    n: number,
    fields: Partial<MockRefundFields> &
      Pick<MockRefundFields, 'receiptNumber' | 'amountKobo' | 'status' | 'reason' | 'createdAt'>,
  ): MockRefundFields => ({
    id: `0193a1f2-0000-7000-8000-00000000f${String(n).padStart(3, '0')}`,
    orderId: `0193a1f2-0000-7000-8000-00000000e${String(n).padStart(3, '0')}`,
    note: null,
    needsHeadOffice: fields.amountKobo > REFUND_HEAD_OFFICE_KOBO,
    declineReason: null,
    paymentMethod: null,
    paidAt: null,
    recordedByName: null,
    ticketId: null,
    ...fields,
  });
  return [
    {
      branchId: lekki.branchId,
      refund: r(1, {
        receiptNumber: 'LK-04818',
        amountKobo: 1_245_000,
        status: 'requested',
        reason: 'charged_twice',
        note: 'I was charged twice at 14:12.',
        createdAt: minutesAgo(64),
        shopperLabel: 'Halima S.',
        findings: { successfulCharges: 2, exitResult: 'match' },
      }),
    },
    {
      branchId: lekki.branchId,
      refund: r(2, {
        receiptNumber: 'LK-04809',
        amountKobo: 1_870_000,
        status: 'requested',
        reason: 'other',
        note: 'The bread was damaged.',
        createdAt: minutesAgo(151),
        shopperLabel: 'Kemi O.',
        findings: { successfulCharges: 1, exitResult: 'match' },
      }),
    },
    {
      branchId: lekki.branchId,
      refund: {
        ...structuredClone(fixtures.refund),
        createdAt: minutesAgo(120),
        shopperLabel: 'Shopper · 803 *** 0091',
        findings: { successfulCharges: 1, exitResult: null },
      },
    },
    {
      branchId: lekki.branchId,
      refund: r(4, {
        receiptNumber: 'LK-04815',
        amountKobo: 930_000,
        status: 'approved',
        reason: 'wrong_price',
        note: 'The app showed ₦9,300 for the rice; the shelf said ₦8,100.',
        createdAt: minutesAgo(26 * 60),
        // Approved yesterday: past the 24 hours to pay (PAY-022).
        approvedAt: minutesAgo(25 * 60),
        shopperLabel: 'Ibrahim M.',
        findings: { successfulCharges: 1, exitResult: 'clear' },
      }),
    },
    {
      branchId: lekki.branchId,
      refund: r(5, {
        receiptNumber: 'LK-04711',
        amountKobo: 415_000,
        status: 'paid',
        reason: 'item_missing',
        createdAt: minutesAgo(4 * 24 * 60),
        paymentMethod: 'cash',
        approvedAt: minutesAgo(4 * 24 * 60 - 30),
        shopperLabel: 'Guest',
        findings: { successfulCharges: 1, exitResult: 'match' },
        paidAt: minutesAgo(3 * 24 * 60),
        recordedByName: 'Bisi Kalu',
      }),
    },
    {
      branchId: lekki.branchId,
      refund: r(6, {
        receiptNumber: 'LK-04650',
        amountKobo: 390_000,
        status: 'declined',
        reason: 'item_missing',
        createdAt: minutesAgo(5 * 24 * 60),
        declineReason: 'Our exit check matched all 4 items when you left.',
        shopperLabel: 'Shopper · 816 *** 4471',
        findings: { successfulCharges: 1, exitResult: 'match' },
      }),
    },
    {
      branchId: ikeja.branchId,
      refund: r(7, {
        receiptNumber: 'IK-01902',
        amountKobo: 765_000,
        status: 'requested',
        reason: 'item_missing',
        createdAt: minutesAgo(40),
        shopperLabel: 'Guest',
        findings: { successfulCharges: 1, exitResult: 'clear' },
      }),
    },
  ];
}

export interface SeedDispute {
  branchId: string;
  dispute: {
    id: string;
    orderId: string;
    orderNumber: string;
    amountKobo: number;
    status: 'open' | 'evidence_submitted' | 'awaiting_bank' | 'won' | 'lost' | 'accepted';
    dueAt: string;
    evidenceSubmittedAt: string | null;
    liability: 'store' | 'skipa';
    category: string | null;
    /** When the shopper's bank raised it. */
    createdAt: string;
  };
}

/** Chargebacks (canvas SD-Refunds, Chargebacks tab): Skipa answers each one with the evidence. */
export function seedStoreDisputes(): SeedDispute[] {
  const days = (d: number) => minutesAgo(-d * 24 * 60);
  return [
    {
      branchId: lekki.branchId,
      dispute: {
        id: '0193a1f2-0000-7000-8000-00000000d501',
        orderId: '0193a1f2-0000-7000-8000-00000000e501',
        orderNumber: 'SKP-LK-04760',
        amountKobo: 3_130_000,
        status: 'evidence_submitted',
        dueAt: days(7),
        createdAt: days(-14),
        evidenceSubmittedAt: days(-1),
        liability: 'store',
        category: 'Goods not received',
      },
    },
    {
      branchId: lekki.branchId,
      dispute: {
        id: '0193a1f2-0000-7000-8000-00000000d502',
        orderId: '0193a1f2-0000-7000-8000-00000000e502',
        orderNumber: 'SKP-LK-04402',
        amountKobo: 2_275_000,
        status: 'won',
        dueAt: days(-12),
        createdAt: days(-26),
        evidenceSubmittedAt: days(-19),
        liability: 'store',
        category: 'Fraudulent transaction',
      },
    },
    {
      branchId: ikeja.branchId,
      dispute: {
        id: '0193a1f2-0000-7000-8000-00000000d503',
        orderId: '0193a1f2-0000-7000-8000-00000000e503',
        orderNumber: 'SKP-IK-01877',
        amountKobo: 740_000,
        status: 'lost',
        dueAt: days(-22),
        createdAt: days(-36),
        evidenceSubmittedAt: days(-29),
        liability: 'skipa',
        category: 'Duplicate charge',
      },
    },
  ];
}

export const SHOPPER = {
  id: '0193a1f2-0000-7000-8000-00000000d001',
  name: 'Ada Nwosu',
  phoneMasked: '+234 *** *** 4471',
  email: 'ada.n@mail.example',
  avatar: 'tomi',
  emailReceipts: true,
  starsTotal: 42,
  marketingConsent: false,
} as const;

/** Receipts on the seeded shopper's account (Skipa home, recent receipts). */
export const SHOPPER_RECEIPTS = [
  {
    id: fixtures.receipt.id,
    receiptNumber: fixtures.receipt.receiptNumber,
    storeName: 'Adunni Mart',
    branchName: 'Lekki Phase 1',
    issuedAt: fixtures.receipt.issuedAt,
    totalKobo: fixtures.receipt.totalKobo,
    status: 'exited',
    itemCount: fixtures.receipt.itemCount,
  },
  {
    id: '0193a1f2-7777-7000-8000-000000000002',
    receiptNumber: 'VI-01377',
    storeName: 'Harbour Grocers',
    branchName: 'Victoria Island',
    issuedAt: '2026-11-18T16:12:09Z',
    totalKobo: 895000,
    status: 'exited',
    itemCount: 6,
  },
] as const;

/** Support conversations for the seeded shopper (Support tab, D-12). */
export const SHOPPER_TICKETS = [
  {
    id: '0193a1f2-8888-7000-8000-000000000001',
    ticketNumber: 'T-LK-0192',
    status: 'new',
    category: 'Payment',
    branchId: lekki.branchId,
    storeName: 'Adunni Mart Lekki',
    orderId: fixtures.receipt.orderId,
    lastMessageAt: '2026-11-29T13:52:00Z',
    unreadForShopper: true,
    createdAt: '2026-11-29T13:40:00Z',
    resolvedAt: null,
    rating: null,
  },
  {
    id: '0193a1f2-8888-7000-8000-000000000002',
    ticketNumber: 'T-VI-0044',
    status: 'in_progress',
    category: 'Refund',
    branchId: victoriaIsland.branchId,
    storeName: 'Harbour Grocers V.I.',
    orderId: null,
    lastMessageAt: '2026-11-25T10:05:00Z',
    unreadForShopper: false,
    createdAt: '2026-11-25T09:30:00Z',
    resolvedAt: null,
    rating: null,
  },
  {
    id: '0193a1f2-8888-7000-8000-000000000003',
    ticketNumber: 'T-IK-0310',
    status: 'resolved',
    category: 'Question',
    branchId: ikeja.branchId,
    storeName: 'Adunni Mart Ikeja',
    orderId: null,
    lastMessageAt: '2026-10-24T15:20:00Z',
    unreadForShopper: false,
    createdAt: '2026-10-24T14:02:00Z',
    resolvedAt: '2026-10-24T15:20:00Z',
    rating: 5,
  },
] as const;

/** Skipa's own questions (Support tab). Plain English from the content guide. */
export const SKIPA_FAQS = [
  {
    id: '0193a1f2-9999-7000-8000-000000000001',
    question: 'How Skipa works',
    answer:
      'Scan the QR code at the store entrance, scan your items as you shop, pay on your phone, then show your receipt code at the express exit.',
  },
  {
    id: '0193a1f2-9999-7000-8000-000000000002',
    question: 'My payment is taking long',
    answer:
      'Don’t pay again. We keep checking with your bank and update your receipt as soon as it confirms. If it takes more than 2 minutes, tap Need help.',
  },
  {
    id: '0193a1f2-9999-7000-8000-000000000003',
    question: 'Refunds',
    answer:
      'Open the receipt and tap Request a refund. The store will pay you back directly — usually at the customer service desk or by bank transfer. Don’t share card details or PINs in chat.',
  },
  {
    id: '0193a1f2-9999-7000-8000-000000000004',
    question: 'What are stars?',
    answer:
      'Registered shoppers earn 1 star for each visit once they have paid and left the store. Stars are kept for each store.',
  },
  {
    id: '0193a1f2-9999-7000-8000-000000000005',
    question: 'Your data and privacy',
    answer:
      'We keep your name, phone and receipts to run Skipa for you. You can see, download or delete them from Profile → Privacy and your data.',
  },
] as const;

// ---------- the shopping catalogue (F2) ----------
// The pack fixture has three products (malt drink, stout in an off category, till-only oil). The
// scan and cart screens need a basket's worth, so the seed adds the canvas's cart (SH-F03) and a
// product in each state the phone must handle. Barcodes carry valid check digits; one is a UPC-A
// code that a UPC-E label expands to (brief §11.3).

/** GS1 check digit for the first 7, 11 or 12 digits of an EAN-8, UPC-A or EAN-13. */
export function gs1CheckDigit(body: string): string {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? digit * 3 : digit;
  }
  return String((10 - (sum % 10)) % 10);
}
const ean = (body: string): string => body + gs1CheckDigit(body);

type CatalogueProduct = (typeof fixtures.catalogue.products)[number];
type ProductStatus = 'available' | 'till_only' | 'category_off' | 'price_updating' | 'not_ready';

const CATEGORY = {
  drinks: '0193a1f2-2222-7000-8000-000000000001',
  alcohol: '0193a1f2-2222-7000-8000-000000000002',
  food: '0193a1f2-2222-7000-8000-000000000003',
  household: '0193a1f2-2222-7000-8000-000000000004',
  baby: '0193a1f2-2222-7000-8000-000000000005',
  snacks: '0193a1f2-2222-7000-8000-000000000006',
} as const;

const product = (
  n: number,
  barcode: string,
  name: string,
  naira: number,
  category: keyof typeof CATEGORY,
  status: ProductStatus = 'available',
): CatalogueProduct => ({
  id: `0193a1f2-3333-7000-8000-${String(n).padStart(12, '0')}`,
  barcode,
  name,
  priceKobo: naira * 100,
  categoryId: CATEGORY[category],
  status,
});

export const CATALOGUE_PRODUCTS: readonly CatalogueProduct[] = [
  ...fixtures.catalogue.products,
  product(10, ean('615000010001'), 'Parboiled rice 5 kg', 9_800, 'food'),
  product(11, ean('615000010002'), 'Parboiled rice 25 kg', 46_800, 'food'),
  product(12, ean('615000010003'), 'Rechargeable torch', 7_500, 'household'),
  product(13, ean('615000010004'), 'Groundnut oil 1 L', 3_200, 'food'),
  product(14, ean('615000010005'), 'Instant noodles 70 g', 350, 'food'),
  product(15, ean('615000010006'), 'Evaporated milk 160 g', 650, 'food'),
  product(16, ean('615000010007'), 'Groundnut paste 340 g', 2_100, 'food', 'price_updating'),
  product(17, ean('615000010008'), 'Baby formula 900 g', 18_500, 'baby'),
  product(18, ean('615000010009'), 'Red wine 75 cl', 6_500, 'alcohol', 'category_off'),
  product(19, ean('615000010010'), 'Bottled water 75 cl', 200, 'drinks'),
  product(20, ean('615000010011'), 'Sardines in oil 125 g', 900, 'food'),
  product(21, ean('615000010012'), 'Tomato paste 400 g', 1_400, 'food'),
  product(22, ean('615000010013'), 'Spaghetti 500 g', 950, 'food'),
  product(23, ean('615000010014'), 'Laundry detergent 900 g', 2_800, 'household'),
  product(24, ean('615000010015'), 'Toilet roll 4 pack', 2_200, 'household'),
  product(25, ean('615000010016'), 'Plantain chips 75 g', 500, 'snacks'),
  product(26, ean('615000010017'), 'Cream crackers 100 g', 300, 'snacks'),
  product(27, ean('6150000'), 'Chin chin 50 g', 250, 'snacks'),
  // UPC-A 042100005264: what the UPC-E label 04252614 expands to (stored as the POS sends it).
  product(28, '042100005264', 'Chewing gum 10 pack', 400, 'snacks'),
  product(29, ean('615000010018'), 'Mosquito coil 10 pack', 1_100, 'household', 'not_ready'),
];

export const CATALOGUE_CATEGORIES = [
  ...fixtures.catalogue.categories,
  { id: CATEGORY.food, name: 'Packaged food', active: true },
  { id: CATEGORY.household, name: 'Household', active: true },
  { id: CATEGORY.baby, name: 'Baby', active: true },
  { id: CATEGORY.snacks, name: 'Snacks', active: true },
] as const;

export const productById = (id: string): CatalogueProduct | undefined =>
  CATALOGUE_PRODUCTS.find((p) => p.id === id);

/** A second exit checker at Lekki, for the exit log and its signals (canvas SD-Exit). */
export const TOBI = { id: '0193a1f2-0000-7000-8000-00000000c005', name: 'Tobi A.' } as const;

export interface SeedExitLogRow {
  checkerId: string;
  check: {
    id: string;
    branchId: string;
    receiptNumber: string | null;
    decision: 'clear' | 'flagged' | 'invalid';
    result: 'clear' | 'match' | 'mismatch' | 'invalid' | 'abandoned' | null;
    randomCheck: boolean;
    flagReasons: string[];
    expectedWeightGrams: number | null;
    actualWeightGrams: number | null;
    notes: string | null;
    checkerName: string;
    startedAt: string;
    completedAt: string | null;
    durationMs: number | null;
  };
}

/**
 * The exit check log (canvas SD-Exit): today and earlier this week at Lekki (Chidi O. and Tobi A.)
 * and today at Ikeja. Flag reasons are the domain's rule codes.
 */
export function seedExitLog(): SeedExitLogRow[] {
  const chidi = { id: STAFF.exit.id, name: STAFF.exit.name };
  let n = 0;
  const row = (
    who: { id: string; name: string },
    branchId: string,
    minutes: number,
    seconds: number,
    fields: Partial<SeedExitLogRow['check']> &
      Pick<SeedExitLogRow['check'], 'receiptNumber' | 'decision' | 'result'>,
  ): SeedExitLogRow => {
    n += 1;
    const startedAt = minutesAgo(minutes);
    return {
      checkerId: who.id,
      check: {
        id: `0193a1f2-0000-7000-8000-0000000ec${String(n).padStart(3, '0')}`,
        branchId,
        randomCheck: false,
        flagReasons: [],
        expectedWeightGrams: null,
        actualWeightGrams: null,
        notes: null,
        checkerName: who.name,
        startedAt,
        completedAt: new Date(Date.parse(startedAt) + seconds * 1000).toISOString(),
        durationMs: seconds * 1000,
        ...fields,
      },
    };
  };
  const lk = lekki.branchId;
  return [
    row(chidi, lk, 8, 6, { receiptNumber: 'LK-04822', decision: 'clear', result: 'clear' }),
    row(chidi, lk, 16, 52, {
      id: OPEN_MISMATCH_ID,
      receiptNumber: 'LK-04821',
      decision: 'flagged',
      result: 'mismatch',
      flagReasons: ['extra_checks', 'basket_value'],
      notes: 'Second bottle of red wine in the bag, not on the receipt',
    }),
    row(TOBI, lk, 25, 5, {
      receiptNumber: 'LK-04816',
      decision: 'flagged',
      result: 'match',
      flagReasons: ['extra_checks'],
    }),
    row(chidi, lk, 32, 4, { receiptNumber: 'LK-04815', decision: 'clear', result: 'clear' }),
    row(TOBI, lk, 38, 41, {
      receiptNumber: 'LK-04812',
      decision: 'flagged',
      result: 'match',
      flagReasons: ['item_count'],
      expectedWeightGrams: 9_416,
      actualWeightGrams: 9_510,
    }),
    row(TOBI, lk, 49, 12, {
      receiptNumber: 'LK-04807',
      decision: 'invalid',
      result: 'invalid',
      notes: 'Screenshot of an earlier receipt; sent to the till',
    }),
    row(chidi, lk, 56, 35, {
      receiptNumber: 'LK-04804',
      decision: 'flagged',
      result: 'match',
      randomCheck: true,
      notes: 'Full check, all present',
    }),
    row(TOBI, lk, 63, 58, {
      receiptNumber: 'LK-04801',
      decision: 'flagged',
      result: 'mismatch',
      flagReasons: ['item_count'],
      expectedWeightGrams: 9_420,
      actualWeightGrams: 8_620,
      notes: 'Detergent 2 kg on the receipt, not in the basket. Refund offered at the till',
    }),
    row(TOBI, lk, 70, 3, { receiptNumber: 'LK-04798', decision: 'clear', result: 'clear' }),
    row(TOBI, lk, 2 * 24 * 60, 4, {
      receiptNumber: 'LK-04788',
      decision: 'flagged',
      result: 'match',
      flagReasons: ['extra_checks'],
    }),
    row(chidi, lk, 3 * 24 * 60, 0, {
      receiptNumber: 'LK-04761',
      decision: 'flagged',
      result: 'abandoned',
      flagReasons: ['price_threshold'],
      completedAt: null,
      durationMs: null,
    }),
    row({ id: '0193a1f2-0000-7000-8000-00000000c006', name: 'Ngozi E.' }, ikeja.branchId, 14, 7, {
      receiptNumber: 'IK-01905',
      decision: 'clear',
      result: 'clear',
    }),
  ];
}

export interface SeedCheckerSignal {
  branchId: string;
  signal: {
    userId: string;
    name: string;
    signal: 'low_mismatch_rate' | 'fast_flagged_checks' | 'large_basket_not_weighed';
    metrics: Record<string, unknown>;
    windowEnd: string;
  };
}

/** Unusual checker patterns this week (EX-08, canvas SD-Exit): signals, never proof. */
export function seedCheckerSignals(): SeedCheckerSignal[] {
  return [
    {
      branchId: lekki.branchId,
      signal: {
        userId: TOBI.id,
        name: 'Tobi Adewale',
        signal: 'fast_flagged_checks',
        metrics: {
          flaggedChecks: 18,
          mismatchRateBps: 0,
          branchMismatchRateBps: 260,
          medianDurationMs: 9_000,
          largeBaskets: 7,
          notWeighed: 2,
        },
        windowEnd: minutesAgo(5),
      },
    },
  ];
}

export interface SeedStoreTicket {
  ticket: {
    id: string;
    ticketNumber: string;
    status: 'new' | 'in_progress' | 'waiting_for_shopper' | 'resolved';
    category: string;
    branchId: string;
    storeName: string;
    orderId: string | null;
    lastMessageAt: string;
    unreadForShopper: boolean;
    createdAt: string;
    resolvedAt: string | null;
    rating: number | null;
  };
  /** Store-only: the HP-08 snapshot, the first-reply target and what happened since. */
  meta: {
    context: Record<string, unknown>;
    firstReplyDueAt: string;
    firstRepliedAt: string | null;
    escalatedAt: string | null;
  };
  messages: {
    id: string;
    authorType: 'shopper' | 'store' | 'skipa' | 'bot' | 'system';
    authorName?: string;
    body: string;
    internalNote?: boolean;
    createdAt: string;
  }[];
}

/** First reply within 15 minutes (HP-12, the canvas's target). */
export const FIRST_REPLY_MINUTES = 15;

/**
 * Other shoppers' tickets in the store inbox (canvas SD-Support): new, past the target (Ikeja, the
 * SUPP-004 alert), in progress, waiting for the shopper and resolved. Each carries the HP-08
 * snapshot the API attaches: order, payments, refund, app version, help chat, request IDs.
 */
export function seedStoreTickets(): SeedStoreTicket[] {
  const id = (n: number) => `0193a1f2-0000-7000-8000-0000000a7${String(n).padStart(3, '0')}`;
  const msg = (n: number, m: number) =>
    `0193a1f2-0000-7000-8000-0000000a8${String(n)}${String(m).padStart(2, '0')}`;
  const order = (
    n: number,
    orderNumber: string,
    status: string,
    totalKobo: number,
    itemCount: number,
    paidMinutesAgo: number | null,
    extra: Record<string, unknown> = {},
  ) => ({
    orderNumber,
    status,
    totalKobo,
    itemCount,
    paidAt: paidMinutesAgo === null ? null : minutesAgo(paidMinutesAgo),
    receiptNumber: paidMinutesAgo === null ? null : orderNumber.replace(/^SKP-/, ''),
    // The API's keys (batch 2): reference, channel, status, amountKobo, createdAt.
    payments: [
      {
        reference: `T28491${String(1000 + n)}`,
        channel: 'card',
        status: paidMinutesAgo === null ? 'pending' : 'success',
        amountKobo: totalKobo,
        createdAt: minutesAgo((paidMinutesAgo ?? 4) + 1),
      },
    ],
    refund: null,
    ...extra,
  });
  const ticket = (
    n: number,
    fields: Pick<
      SeedStoreTicket['ticket'],
      'ticketNumber' | 'status' | 'category' | 'branchId' | 'storeName'
    > & { minutes: number; orderId?: string | null; resolvedMinutesAgo?: number },
  ): SeedStoreTicket['ticket'] => ({
    id: id(n),
    ticketNumber: fields.ticketNumber,
    status: fields.status,
    category: fields.category,
    branchId: fields.branchId,
    storeName: fields.storeName,
    // null means a ticket about no order (T-LK-1038); left out, a made-up order of its own.
    orderId:
      fields.orderId === undefined
        ? `0193a1f2-0000-7000-8000-0000000a9${String(n).padStart(3, '0')}`
        : fields.orderId,
    lastMessageAt: minutesAgo(Math.max(0, fields.minutes - 1)),
    unreadForShopper: false,
    createdAt: minutesAgo(fields.minutes),
    resolvedAt:
      fields.resolvedMinutesAgo === undefined ? null : minutesAgo(fields.resolvedMinutesAgo),
    rating: null,
  });
  const due = (minutes: number) => minutesAgo(minutes - FIRST_REPLY_MINUTES);
  const ctx = (category: string, o: Record<string, unknown> | null, chat: number) => ({
    capturedAt: minutesAgo(1),
    category,
    appVersion: '1.4.0',
    deviceId: null,
    registered: true,
    order: o,
    chatTranscript: Array.from({ length: chat }, (_, i) =>
      i % 2 === 1
        ? { from: 'bot', text: 'I’ve asked the store team to look.' }
        : { from: 'shopper', text: 'I need help with my order.' },
    ),
    recentRequestIds: ['req_3c9e77a1'],
  });
  const lk = { branchId: lekki.branchId, storeName: 'Adunni Mart Lekki Phase 1' };
  const ik = { branchId: ikeja.branchId, storeName: 'Adunni Mart Ikeja GRA' };
  return [
    {
      ticket: ticket(1, {
        ...lk,
        ticketNumber: 'T-LK-1049',
        status: 'new',
        category: 'payment',
        minutes: 3,
      }),
      meta: {
        context: ctx('payment', order(1, 'SKP-LK-04823', 'pending', 3_130_000, 12, null), 2),
        firstReplyDueAt: due(3),
        firstRepliedAt: null,
        escalatedAt: null,
      },
      messages: [
        {
          id: msg(1, 1),
          authorType: 'shopper',
          body: 'Payment is taking long',
          createdAt: minutesAgo(4),
        },
        {
          id: msg(1, 2),
          authorType: 'bot',
          authorName: 'Skipa assistant',
          body: 'Your payment of ₦31,300 is being confirmed. I’ve asked the store team to look.',
          createdAt: minutesAgo(3),
        },
      ],
    },
    {
      ticket: ticket(2, {
        ...ik,
        ticketNumber: 'T-IK-1047',
        status: 'new',
        category: 'exit',
        minutes: 22,
      }),
      meta: {
        context: ctx('exit', order(2, 'SKP-IK-01904', 'paid', 2_218_000, 9, 29), 3),
        firstReplyDueAt: due(22),
        firstRepliedAt: null,
        escalatedAt: null,
      },
      messages: [
        {
          id: msg(2, 1),
          authorType: 'shopper',
          body: 'Paid but receipt won’t scan',
          createdAt: minutesAgo(23),
        },
        {
          id: msg(2, 2),
          authorType: 'bot',
          authorName: 'Skipa assistant',
          body: 'Your payment of ₦22,180 is confirmed by Paystack. If the exit screen disagrees, I’ll get the store team.',
          createdAt: minutesAgo(23),
        },
        {
          id: msg(2, 3),
          authorType: 'shopper',
          body: 'I’m at the door, the man says not paid. Please help me.',
          createdAt: minutesAgo(22),
        },
      ],
    },
    {
      ticket: ticket(3, {
        ...lk,
        ticketNumber: 'T-LK-1046',
        status: 'in_progress',
        category: 'refund',
        minutes: 64,
        // The refund already asked for (seedStoreRefunds, LK-04818).
        orderId: '0193a1f2-0000-7000-8000-00000000e001',
      }),
      meta: {
        context: ctx(
          'refund',
          order(3, 'SKP-LK-04818', 'refund_requested', 1_245_000, 6, 70, {
            refund: { status: 'requested', amountKobo: 1_245_000 },
          }),
          0,
        ),
        firstReplyDueAt: due(64),
        firstRepliedAt: minutesAgo(58),
        // Escalated to Skipa as a platform fault (the SUPP-002 platform alert).
        escalatedAt: minutesAgo(25),
      },
      messages: [
        {
          id: msg(3, 1),
          authorType: 'shopper',
          body: 'I was charged twice at 14:12.',
          createdAt: minutesAgo(64),
        },
        {
          id: msg(3, 2),
          authorType: 'store',
          authorName: 'Bisi K.',
          body: 'Thanks, Halima. We can see two charges and are sorting it now.',
          createdAt: minutesAgo(58),
        },
        {
          id: msg(3, 3),
          authorType: 'store',
          authorName: 'Bisi K.',
          internalNote: true,
          body: 'Two Paystack charges, 14:12:08 and 14:12:31. Approve the refund.',
          createdAt: minutesAgo(57),
        },
      ],
    },
    {
      ticket: ticket(4, {
        ...lk,
        ticketNumber: 'T-LK-1043',
        status: 'waiting_for_shopper',
        category: 'wrong_price',
        minutes: 100,
      }),
      meta: {
        context: ctx('wrong_price', order(4, 'SKP-LK-04806', 'exited', 845_000, 4, 110), 0),
        firstReplyDueAt: due(100),
        firstRepliedAt: minutesAgo(92),
        escalatedAt: null,
      },
      messages: [
        {
          id: msg(4, 1),
          authorType: 'shopper',
          body: 'Wrong price on the noodles',
          createdAt: minutesAgo(100),
        },
        {
          id: msg(4, 2),
          authorType: 'store',
          authorName: 'Bisi K.',
          body: 'We’ve checked with the POS team. Can you send a photo of the shelf label?',
          createdAt: minutesAgo(92),
        },
      ],
    },
    {
      ticket: ticket(5, {
        ...lk,
        ticketNumber: 'T-LK-1038',
        status: 'resolved',
        category: 'other',
        minutes: 300,
        orderId: null,
        resolvedMinutesAgo: 240,
      }),
      meta: {
        context: ctx('other', null, 1),
        firstReplyDueAt: due(300),
        firstRepliedAt: minutesAgo(295),
        escalatedAt: null,
      },
      messages: [
        {
          id: msg(5, 1),
          authorType: 'shopper',
          body: 'Where is the customer service desk?',
          createdAt: minutesAgo(300),
        },
        {
          id: msg(5, 2),
          authorType: 'store',
          authorName: 'Bisi K.',
          body: 'By the bakery, on your left as you come in.',
          createdAt: minutesAgo(295),
        },
      ],
    },
  ];
}

// ---------- staff and roles (SD-Staff, RB-01, RB-03) ----------

/** A staff member as the API lists them (contract `StaffMember`). */
export interface SeedStaffMember {
  id: string;
  name: string;
  email: string;
  role: 'exit_checker' | 'store_manager' | 'head_office_admin';
  status: 'pending' | 'active' | 'suspended';
  branchIds: string[];
  invitedAt: string | null;
  lastSignInAt: string | null;
  activeSessions: number;
}

/** Adunni Mart's team (canvas SD-Staff): head office covers every branch, so has none listed. */
export function seedStoreStaff(): SeedStaffMember[] {
  const lk = lekki.branchId;
  const ik = ikeja.branchId;
  const member = (
    n: number,
    m: Omit<SeedStaffMember, 'id' | 'invitedAt'> & { id?: string; invitedMinutesAgo?: number },
  ): SeedStaffMember => {
    const { id, invitedMinutesAgo, ...rest } = m;
    return {
      id: id ?? `0193a1f2-0000-7000-8000-00000000c1${String(n).padStart(2, '0')}`,
      invitedAt: minutesAgo(invitedMinutesAgo ?? 60 * 24 * 90),
      ...rest,
    };
  };
  return [
    member(0, {
      id: HEAD_OFFICE.id,
      name: HEAD_OFFICE.name,
      email: HEAD_OFFICE.email,
      role: 'head_office_admin',
      status: 'active',
      branchIds: [],
      lastSignInAt: minutesAgo(1),
      activeSessions: 1,
    }),
    member(0, {
      id: STAFF.store.id,
      name: STAFF.store.name,
      email: STAFF.store.email,
      role: 'store_manager',
      status: 'active',
      branchIds: [lk],
      lastSignInAt: minutesAgo(2),
      activeSessions: 2,
    }),
    member(1, {
      name: 'Musa Ibrahim',
      email: 'musa.i@adunnimart.example',
      role: 'store_manager',
      status: 'active',
      branchIds: [ik],
      lastSignInAt: minutesAgo(60),
      activeSessions: 1,
    }),
    member(0, {
      id: STAFF.exit.id,
      name: 'Chidi Okafor',
      email: STAFF.exit.email,
      role: 'exit_checker',
      status: 'active',
      branchIds: [lk],
      lastSignInAt: minutesAgo(0),
      activeSessions: 1,
    }),
    member(0, {
      id: TOBI.id,
      name: 'Tobi Adewale',
      email: 'tobi.a@adunnimart.example',
      role: 'exit_checker',
      status: 'active',
      branchIds: [lk],
      lastSignInAt: minutesAgo(18),
      activeSessions: 1,
    }),
    member(2, {
      name: 'Amaka Eze',
      email: 'amaka.e@adunnimart.example',
      role: 'exit_checker',
      status: 'pending',
      branchIds: [lk],
      invitedMinutesAgo: 95,
      lastSignInAt: null,
      activeSessions: 0,
    }),
    member(3, {
      name: 'Yemi Lawal',
      email: 'yemi.l@adunnimart.example',
      role: 'exit_checker',
      status: 'suspended',
      branchIds: [ik],
      lastSignInAt: minutesAgo(60 * 24 * 29),
      activeSessions: 0,
    }),
  ];
}

// ---------- store FAQs (SD-FAQs, HP-02) ----------

/** A store FAQ as the API lists it (contract `Faq`), with the organisation it belongs to. */
/** The owner of platform FAQs in the mocks' FAQ state (the API stores them with no organisation). */
export const PLATFORM_FAQS = 'skipa';

const PLATFORM_KEYWORDS: Record<string, readonly string[]> = {
  '0193a1f2-9999-7000-8000-000000000001': ['how does skipa work', 'getting started'],
  '0193a1f2-9999-7000-8000-000000000002': ['payment pending', 'confirming'],
  '0193a1f2-9999-7000-8000-000000000003': ['refund', 'money back'],
  '0193a1f2-9999-7000-8000-000000000004': ['stars', 'points'],
  '0193a1f2-9999-7000-8000-000000000005': ['privacy', 'delete my data'],
};

export interface SeedFaq {
  organisationId: string;
  faq: {
    id: string;
    question: string;
    answer: string;
    keywords: string[];
    screens: string[];
    orderStates: string[];
    offerSupport: boolean;
    active: boolean;
    /** The help chat's last 30 days (gap 24): answers given, and how many said it helped. */
    askedCount: number;
    helpedPct: number | null;
    notHelpedCount: number;
    topic: 'payment' | 'refund' | 'wrong_price' | 'exit' | 'app' | 'account' | 'other' | null;
    /** A different answer at one branch (gap 26). */
    branchAnswers: { branchId: string; answer: string }[];
  };
}

/** Usage over 30 days: asked, and the share of those who answered who said it helped. */
const usage = (asked: number, helped: number | null) => ({
  askedCount: asked,
  helpedPct: helped,
  notHelpedCount: helped === null ? 0 : Math.round((asked * 0.6 * (100 - helped)) / 100),
});

const PLATFORM_USAGE: Record<
  string,
  {
    askedCount: number;
    helpedPct: number | null;
    notHelpedCount: number;
    topic: SeedFaq['faq']['topic'];
  }
> = {
  '0193a1f2-9999-7000-8000-000000000001': { ...usage(1_204, 92), topic: 'app' },
  '0193a1f2-9999-7000-8000-000000000002': { ...usage(612, 71), topic: 'payment' },
  '0193a1f2-9999-7000-8000-000000000003': { ...usage(388, 84), topic: 'refund' },
  '0193a1f2-9999-7000-8000-000000000004': { ...usage(301, 95), topic: 'account' },
  '0193a1f2-9999-7000-8000-000000000005': { ...usage(142, 93), topic: 'account' },
};

/** Each organisation's FAQs (canvas SD-FAQs for Adunni Mart). No screens means every screen. */
export function seedStoreFaqs(): SeedFaq[] {
  const faq = (
    organisationId: string,
    n: number,
    f: Partial<SeedFaq['faq']> & { question: string; answer: string },
  ): SeedFaq => ({
    organisationId,
    faq: {
      id: `0193a1f2-9999-7000-8000-0000000000${String(n).padStart(2, '0')}`,
      keywords: [],
      screens: [],
      orderStates: [],
      offerSupport: false,
      active: true,
      ...usage(0, null),
      topic: null,
      branchAnswers: [],
      ...f,
    },
  });
  const a = ORG.adunni;
  const h = ORG.harbour;
  return [
    // Skipa's own answers (SA-Support "Platform FAQs"), used by the help chat at every store.
    ...SKIPA_FAQS.map((f) => ({
      organisationId: PLATFORM_FAQS,
      faq: {
        ...f,
        keywords: [...(PLATFORM_KEYWORDS[f.id] ?? [])],
        screens: [],
        orderStates: [],
        offerSupport: f.id.endsWith('2'),
        active: true,
        // The canvas's SA-Support figures, across every store (gap 98).
        ...(PLATFORM_USAGE[f.id] ?? { ...usage(0, null), topic: null }),
        branchAnswers: [],
      },
    })),
    faq(a, 11, {
      ...usage(96, 81),
      question: 'What can I scan here?',
      answer:
        'You can scan drinks, packaged food, household and personal care. Fresh food and anything weighed at the counter: pay at the till.',
      keywords: ['products', 'scan', 'not included'],
      screens: ['scan', 'cart'],
    }),
    faq(a, 12, {
      ...usage(214, 94),
      question: 'What time do you close?',
      answer:
        'Lekki Phase 1 is open 8:00–21:00 Monday to Saturday and 12:00–20:00 on Sunday. Ikeja GRA closes an hour earlier.',
      keywords: ['opening hours', 'are you open sunday', 'closing time'],
      branchAnswers: [
        {
          branchId: ikeja.branchId,
          answer: 'Ikeja GRA is open 8:00–20:00 Monday to Saturday and 12:00–19:00 on Sunday.',
        },
      ],
    }),
    faq(a, 13, {
      ...usage(131, 88),
      question: 'What is your returns policy?',
      answer:
        'Bring it with your receipt to the customer service desk within 7 days. For a refund of a Skipa order, open the receipt and tap Request a refund.',
      keywords: ['returns policy', 'exchange'],
      screens: ['receipt', 'refund'],
      offerSupport: true,
    }),
    faq(a, 14, {
      ...usage(64, 97),
      question: 'Where is the customer service desk?',
      answer: 'By the bakery, near the main entrance.',
      keywords: ['help desk', 'customer service'],
      screens: ['receipt'],
    }),
    faq(a, 15, {
      ...usage(41, 52),
      question: 'Can I pay with cash?',
      answer: 'Not in the app. Pay cash at any till, as usual.',
      keywords: ['cash', 'pay at till'],
      screens: ['pay'],
    }),
    faq(a, 16, {
      ...usage(18, 89),
      question: 'Do you deliver?',
      answer: 'Not yet. Skipa is for shopping in store.',
      keywords: ['delivery'],
      active: false,
    }),
    faq(h, 21, {
      question: 'What can I scan here?',
      answer: 'Everything with a barcode except alcohol, which you pay for at the till.',
      screens: ['scan'],
    }),
    faq(h, 22, {
      question: 'Where is the customer service desk?',
      answer: 'By the exit.',
    }),
  ];
}
