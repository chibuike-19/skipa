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
    permissions: [
      'live.view',
      'receipts.view',
      'refunds.decide',
      'refunds.record',
      'support.reply',
    ],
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
