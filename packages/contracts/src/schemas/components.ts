// Part of the API contract (Zod source of api/openapi.v1.yaml). Changes need a PR labelled
// contract-change, approved by the frontend agent; breaking changes also need the lead.

import { z } from 'zod';

import { named } from '../openapi/registry.ts';
import { kobo } from './primitives.ts';

export const ErrorSchema = named(
  'Error',
  z.strictObject({
    error: z.strictObject({
      code: z
        .string()
        .regex(new RegExp('^[A-Z]{3,6}-[0-9]{3}$'))
        .meta({ examples: ['PAY-007'] }),
      message: z.string(),
      userMessage: z.string().meta({ description: 'Plain-English message safe to show (ER-07).' }),
      requestId: z.string().meta({ description: 'Short reference shown to users (ER-08).' }),
      details: z
        .looseObject({
          field: z
            .string()
            .optional()
            .meta({ description: 'The request field the error is about.' }),
          reason: z.string().optional().meta({
            description:
              'Which case of the code it is, e.g. SYS-400 already_invited; AUTH-009 wrong_code, required, not_enrolled, already_enrolled or off.',
          }),
          attemptsLeft: z.int().optional().meta({
            description:
              'Wrong codes left before the 15-minute lock (AUTH-002, AUTH-009 wrong_code).',
          }),
        })
        .optional(),
    }),
  }),
);

export const DeviceSchema = named(
  'Device',
  z.strictObject({
    deviceId: z.uuid(),
    deviceToken: z.string().meta({ description: 'Signed token; send as X-Skipa-Device.' }),
  }),
);

export const StreamTicketSchema = named(
  'StreamTicket',
  z.strictObject({
    ticket: z.string().meta({
      description:
        'Pass as ?ticket= on GET /v1/stream, where EventSource cannot send X-Skipa-Device. One minute to open the stream; get a new one for every (re)connect.',
    }),
    expiresAt: z.iso.datetime(),
  }),
);

export const DeviceRegistrationSchema = named(
  'DeviceRegistration',
  z.strictObject({
    platform: z.enum(['web', 'ios', 'android']),
    appVersion: z.string(),
    browser: z.string().optional(),
  }),
);

export const OtpRequestSchema = named(
  'OtpRequest',
  z.strictObject({
    destination: z
      .string()
      .meta({ description: 'E.164 phone (+234…) for shoppers, email for staff.' }),
    purpose: z.enum(['shopper_register', 'shopper_sign_in', 'staff_sign_in', 'admin_sign_in']),
    surface: z.enum(['exit', 'store', 'admin']).optional(),
    inviteToken: z.string().optional(),
  }),
);

export const OtpChallengeSchema = named(
  'OtpChallenge',
  z.strictObject({
    challengeId: z.uuid(),
    destinationMasked: z.string(),
    expiresAt: z.iso.datetime(),
    resendAfter: z.iso.datetime(),
  }),
);

export const OtpVerifySchema = named(
  'OtpVerify',
  z.strictObject({
    challengeId: z.uuid(),
    code: z.string().regex(new RegExp('^[0-9]{6}$')),
    exitDeviceLabel: z.string().optional(),
  }),
);

export const SessionSchema = named(
  'Session',
  z.strictObject({
    token: z
      .string()
      .meta({ description: 'Opaque token. Web apps also receive it as an httpOnly cookie.' }),
    expiresAt: z.iso.datetime(),
    surface: z.enum(['shopper', 'exit', 'store', 'admin']),
    secondStepRequired: z.boolean().optional(),
  }),
);

export const ShopperRegistrationSchema = named(
  'ShopperRegistration',
  z.strictObject({
    registrationToken: z.string(),
    name: z.string().min(2).max(80),
    email: z.email().optional(),
    privacyNoticeVersion: z.string(),
    marketingConsent: z.boolean(),
    emailReceipts: z.boolean().optional(),
    claimGuestStars: z.boolean().optional(),
  }),
);

export const ShopperProfileSchema = named(
  'ShopperProfile',
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    phoneMasked: z.string(),
    email: z.email().nullable().optional(),
    avatar: z.enum(['tomi', 'mimi', 'ata', 'lubo', 'sardi']),
    emailReceipts: z.boolean(),
    starsTotal: z.int(),
    marketingConsent: z.boolean().optional(),
  }),
);

export const ShopperPatchSchema = named(
  'ShopperPatch',
  z.strictObject({
    name: z.string().optional(),
    email: z.email().nullable().optional(),
    avatar: z.enum(['tomi', 'mimi', 'ata', 'lubo', 'sardi']).optional(),
    emailReceipts: z.boolean().optional(),
    marketingConsent: z.boolean().optional(),
  }),
);

export const StaffMeSchema = named(
  'StaffMe',
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    role: z.enum([
      'exit_checker',
      'store_manager',
      'head_office_admin',
      'super_admin',
      'support_agent',
    ]),
    organisationId: z.uuid().nullable(),
    branchIds: z.array(z.uuid()),
    branches: z
      .array(
        z.strictObject({
          id: z.uuid(),
          name: z.string(),
          code: z.string(),
        }),
      )
      .optional()
      .meta({
        description:
          'The branches in branchIds with their names and codes, in the same order (exit bar "Exit · Lekki Phase 1").',
      }),
    permissions: z.array(z.string()),
    plan: z.enum(['pilot', 'paid']).optional(),
    organisationName: z.string().nullable().optional().meta({
      description:
        'The store\'s name ("for Adunni Mart" under the wordmark, the tour welcome); null for Skipa staff.',
    }),
    secondStep: z.enum(['not_required', 'pending', 'passed']).optional().meta({
      description:
        'Super admin authenticator step for this session (SA-01): pending until the code is accepted.',
    }),
    secondStepEnrolled: z.boolean().optional().meta({
      description: 'Whether this person has set up an authenticator (super admins only).',
    }),
  }),
);

export const BrandTokensSchema = named(
  'BrandTokens',
  z.strictObject({
    displayName: z.string(),
    logoSquareUrl: z.string().nullable().optional(),
    logoWideUrl: z.string().nullable().optional(),
    coverUrl: z.string().nullable().optional(),
    primary: z.string(),
    primaryHover: z.string().optional(),
    primaryPressed: z.string().optional(),
    onPrimary: z.string(),
    primaryText: z.string(),
    primarySubtle: z.string().optional(),
    accent: z.string(),
    onAccent: z.string(),
    accentSubtle: z.string().optional(),
    welcomeMessage: z.string().optional(),
    receiptHeader: z.string().optional(),
    receiptFooter: z.string().optional(),
    socialLinks: z.looseObject({}).optional(),
  }),
);

export const BranchPublicSchema = named(
  'BranchPublic',
  z.strictObject({
    branchId: z.uuid(),
    organisationId: z.uuid(),
    storeName: z.string(),
    branchName: z.string(),
    area: z.string(),
    address: z.string().optional(),
    latitude: z.number().nullable().optional(),
    longitude: z.number().nullable().optional(),
    openingHours: z.looseObject({}).optional(),
    skipaStatus: z.enum(['on', 'off', 'payments_unavailable']),
    brand: BrandTokensSchema,
    serviceDesk: z.string().optional(),
    phone: z.string().optional(),
  }),
);

export const CheckInRequestSchema = named(
  'CheckInRequest',
  z.strictObject({
    qrCode: z.string().regex(new RegExp('^QR-[A-Z]{2,4}-[A-Z]{3}-[0-9]{2}$')),
    entryPoint: z.enum(['store_qr', 'skipa_home_scan', 'resume']).optional(),
  }),
);

export const ShoppingSessionSchema = named(
  'ShoppingSession',
  z.strictObject({
    sessionId: z.uuid(),
    branch: BranchPublicSchema,
    status: z.enum(['active', 'switched_off', 'payments_unavailable']),
    catalogueVersion: z.int(),
    limits: z.strictObject({
      maxValueKobo: kobo,
      maxItems: z.int(),
    }),
    paymentChannels: z.array(z.enum(['card', 'bank_transfer', 'ussd'])),
    exitWindowMinutes: z.int(),
    sessionTimeoutMinutes: z.int().optional(),
  }),
);

export const CatalogueProductSchema = named(
  'CatalogueProduct',
  z.strictObject({
    id: z.uuid(),
    barcode: z.string(),
    name: z.string(),
    priceKobo: kobo,
    categoryId: z.uuid(),
    status: z.enum(['available', 'till_only', 'category_off', 'price_updating', 'not_ready']),
  }),
);

export const CatalogueSchema = named(
  'Catalogue',
  z.strictObject({
    branchId: z.uuid(),
    version: z.int(),
    generatedAt: z.iso.datetime(),
    categories: z.array(
      z.strictObject({
        id: z.uuid(),
        name: z.string(),
        active: z.boolean(),
      }),
    ),
    products: z.array(CatalogueProductSchema),
  }),
);

export const CartLineInputSchema = named(
  'CartLineInput',
  z.strictObject({
    productId: z.uuid(),
    quantity: z.int().min(1).max(99),
    expectedUnitPriceKobo: kobo.optional(),
  }),
);

export const CartSnapshotSchema = named(
  'CartSnapshot',
  z.strictObject({
    items: z.array(CartLineInputSchema),
    clientUpdatedAt: z.iso.datetime(),
    lastScreen: z.string().optional(),
  }),
);

export const CartQuoteSchema = named(
  'CartQuote',
  z.strictObject({
    lines: z.array(
      z.strictObject({
        productId: z.uuid(),
        name: z.string(),
        quantity: z.int(),
        unitPriceKobo: kobo,
        lineTotalKobo: kobo,
      }),
    ),
    itemCount: z.int(),
    totalKobo: kobo,
    priceChanges: z.array(
      z.strictObject({
        productId: z.uuid(),
        oldPriceKobo: kobo,
        newPriceKobo: kobo,
      }),
    ),
    blocked: z.array(
      z.strictObject({
        productId: z.uuid(),
        reason: z.enum(['till_only', 'category_off', 'price_updating', 'not_ready']),
      }),
    ),
    limitExceeded: z.enum(['value', 'items']).nullable(),
  }),
);

export const UnknownBarcodeBatchSchema = named(
  'UnknownBarcodeBatch',
  z.strictObject({
    items: z.array(
      z.strictObject({
        clientEventId: z.uuid(),
        barcode: z.string(),
        reason: z.enum(['not_found', 'category_off', 'till_only', 'price_stale', 'missing_weight']),
        typed: z.boolean(),
        scannedAt: z.iso.datetime(),
      }),
    ),
  }),
);

export const CreateOrderSchema = named(
  'CreateOrder',
  z.strictObject({
    sessionId: z.uuid(),
    items: z.array(CartLineInputSchema),
    channel: z.enum(['card', 'bank_transfer', 'ussd']),
  }),
);

export const OrderItemSchema = named(
  'OrderItem',
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    barcode: z.string().optional(),
    quantity: z.int(),
    unitPriceKobo: kobo,
    lineTotalKobo: kobo,
    categoryName: z.string(),
  }),
);

export const OrderSchema = named(
  'Order',
  z.strictObject({
    id: z.uuid(),
    orderNumber: z.string(),
    status: z.enum([
      'created',
      'pending',
      'paid',
      'failed',
      'exited',
      'refund_requested',
      'awaiting_head_office',
      'refunded',
      'partially_refunded',
      'disputed',
      'chargeback_won',
      'chargeback_lost',
    ]),
    branchId: z.uuid(),
    items: z.array(OrderItemSchema),
    itemCount: z.int(),
    totalKobo: kobo,
    createdAt: z.iso.datetime(),
    paidAt: z.iso.datetime().nullable().optional(),
    exitValidUntil: z.iso.datetime().nullable().optional(),
    receiptId: z.uuid().nullable().optional(),
    pendingSince: z.iso.datetime().nullable().optional(),
    pendingTooLong: z
      .boolean()
      .meta({ description: 'True after 2 minutes pending (SH-19, PAY-007).' })
      .optional(),
  }),
);

export const StartPaymentSchema = named(
  'StartPayment',
  z.strictObject({
    channel: z.enum(['card', 'bank_transfer', 'ussd']),
  }),
);

export const PaymentAttemptSchema = named(
  'PaymentAttempt',
  z.strictObject({
    attemptId: z.uuid(),
    reference: z.string(),
    accessCode: z.string().meta({ description: 'Pass to PaystackPop.resumeTransaction().' }),
    authorizationUrl: z.string().meta({ description: 'Redirect fallback (Q09).' }),
    publicKey: z.string(),
    amountKobo: kobo,
  }),
);

export const RefundSchema = named(
  'Refund',
  z.strictObject({
    id: z.uuid(),
    orderId: z.uuid(),
    receiptNumber: z.string().optional(),
    amountKobo: kobo,
    status: z.enum(['requested', 'awaiting_head_office', 'approved', 'declined', 'paid']),
    reason: z.string(),
    note: z.string().nullable().optional(),
    createdAt: z.iso.datetime(),
    needsHeadOffice: z.boolean().optional(),
    declineReason: z.string().nullable().optional(),
    paymentMethod: z
      .enum(['cash', 'bank_transfer', 'card_reversal', 'other'])
      .nullable()
      .optional(),
    paidAt: z.iso.datetime().nullable().optional(),
    recordedByName: z.string().nullable().optional(),
    ticketId: z.uuid().nullable().optional(),
    branchId: z.uuid().optional(),
    branchName: z.string().optional(),
    approvedAt: z.iso.datetime().nullable().optional().meta({
      description: 'When the refund was approved: the store has 24 h to pay it (PAY-022).',
    }),
    shopperLabel: z.string().optional().meta({
      description:
        'Store lists only. "Ngozi A." when the shopper shares their profile with this store (ST-09), otherwise "Shopper · 803 *** 1180", or "Guest".',
    }),
    organisationId: z.uuid().optional().meta({ description: 'Super admin list only.' }),
    storeName: z.string().optional().meta({ description: 'Super admin list only.' }),
    liability: z.enum(['store', 'skipa']).optional().meta({
      description: "Super admin list only: skipa when it was Skipa's fault and Skipa pays (8.4).",
    }),
    findings: z
      .strictObject({
        successfulCharges: z.int().meta({
          description: 'Paystack charges that succeeded for the order (2 or more: charged twice).',
        }),
        exitResult: z.enum(['clear', 'match', 'mismatch', 'invalid', 'abandoned']).nullable(),
      })
      .optional()
      .meta({ description: 'Store lists only: what Skipa saw, to help decide.' }),
  }),
);

export const ReceiptSchema = named(
  'Receipt',
  z.strictObject({
    id: z.uuid(),
    receiptNumber: z.string(),
    orderId: z.uuid(),
    store: BrandTokensSchema,
    branchName: z.string(),
    issuedAt: z.iso.datetime(),
    items: z.array(OrderItemSchema),
    itemCount: z.int().optional(),
    totalKobo: kobo,
    paymentMethod: z.string(),
    cardLast4: z.string().nullable().optional(),
    exit: z.strictObject({
      status: z.enum(['valid', 'used', 'expired', 'refunded']),
      validUntil: z.iso.datetime(),
      usedAt: z.iso.datetime().nullable().optional(),
      qrPayload: z
        .string()
        .meta({ description: 'Signed token rendered as the exit QR (NF-10).' })
        .nullable()
        .optional(),
    }),
    refund: RefundSchema.nullable().optional(),
    rating: z.int().nullable().optional(),
    ratingPrompt: z.boolean().optional(),
  }),
);

export const ReceiptListItemSchema = named(
  'ReceiptListItem',
  z.strictObject({
    id: z.uuid(),
    receiptNumber: z.string(),
    storeName: z.string(),
    branchName: z.string(),
    issuedAt: z.iso.datetime(),
    totalKobo: kobo,
    status: z.enum([
      'created',
      'pending',
      'paid',
      'failed',
      'exited',
      'refund_requested',
      'awaiting_head_office',
      'refunded',
      'partially_refunded',
      'disputed',
      'chargeback_won',
      'chargeback_lost',
    ]),
    itemCount: z.int().optional(),
    channel: z.string().optional(),
    flagged: z.boolean().optional(),
    phoneMasked: z.string().nullable().optional(),
    orderId: z.uuid().optional().meta({ description: 'For the order trace.' }),
    exitResult: z
      .enum(['clear', 'match', 'mismatch', 'invalid', 'abandoned', 'waiting'])
      .nullable()
      .optional()
      .meta({
        description:
          "The latest exit check's result; waiting while a flagged basket has not been checked.",
      }),
    shopperLabel: z.string().optional().meta({
      description:
        'Store lists only. "Ngozi A." when the shopper shares their profile with this store (ST-09), otherwise "Shopper · 803 *** 1180", or "Guest".',
    }),
    paymentState: z.enum(['confirmed', 'charged_twice']).optional().meta({
      description:
        'charged_twice: Paystack took a second payment for this order (a stray charge to refund). Receipts exist only for paid orders, so a payment still verifying never appears here.',
    }),
    posPostingStatus: z
      .enum(['none', 'pending', 'posted', 'failed', 'dead', 'exported', 'confirmed'])
      .optional()
      .meta({
        description:
          "The sale's posting to the POS (gap 82): exported means it is in the end-of-day file.",
      }),
    posAttempts: z.int().optional(),
  }),
);

export const EmailReceiptSchema = named(
  'EmailReceipt',
  z.strictObject({
    email: z.email().optional(),
  }),
);

export const RatingSchema = named(
  'Rating',
  z.strictObject({
    score: z.int().min(1).max(5),
    comment: z.string().max(500).optional(),
  }),
);

export const ExitLookupSchema = named(
  'ExitLookup',
  z.strictObject({
    qrPayload: z.string().optional(),
    receiptNumber: z.string().regex(new RegExp('^[A-Z]{2,4}-[0-9]{5,}$')).optional(),
  }),
);

export const ExitDecisionSchema = named(
  'ExitDecision',
  z.strictObject({
    checkId: z.uuid(),
    decision: z.enum(['clear', 'flagged', 'invalid']),
    invalidReason: z
      .enum(['not_paid', 'already_used', 'expired', 'other_branch', 'not_found', 'refunded'])
      .nullable()
      .optional(),
    usedAt: z.iso.datetime().nullable().optional(),
    branchName: z.string().nullable().optional().meta({
      description:
        'For invalidReason other_branch: the name of the branch the receipt belongs to (RCPT-005).',
    }),
    randomCheck: z.boolean().optional(),
    largeBasket: z.boolean().optional(),
    expectedWeightGrams: z.int().nullable().optional(),
    weightRangeGrams: z
      .strictObject({
        min: z.int(),
        max: z.int(),
      })
      .nullable()
      .optional(),
    receipt: z
      .strictObject({
        receiptNumber: z.string(),
        paidAt: z.iso.datetime(),
        itemCount: z.int(),
        exitValidUntil: z.iso.datetime().optional().meta({
          description: 'End of the 30-minute exit window ("Exit time ended 15:06" when expired).',
        }),
      })
      .nullable(),
    items: z
      .array(
        z.strictObject({
          orderItemId: z.uuid(),
          name: z.string(),
          quantity: z.int(),
          unitPriceKobo: kobo.optional(),
          lineTotalKobo: kobo.optional(),
          flagged: z.boolean(),
          flagReason: z.string().nullable().optional(),
        }),
      )
      .optional(),
  }),
);

export const WeightEntrySchema = named(
  'WeightEntry',
  z.strictObject({
    actualWeightGrams: z.int().min(1),
  }),
);

export const WeightResultSchema = named(
  'WeightResult',
  z.strictObject({
    withinTolerance: z.boolean(),
    deltaBps: z.int(),
    requiresFullCheck: z.boolean(),
  }),
);

export const ExitCompleteSchema = named(
  'ExitComplete',
  z.strictObject({
    result: z.enum(['match', 'mismatch']),
    tickedOrderItemIds: z.array(z.uuid()),
    mismatchReasons: z
      .array(
        z.enum(['item_missing', 'extra_item', 'wrong_item', 'weight_out_of_tolerance', 'other']),
      )
      .optional(),
    notes: z.string().max(1000).optional(),
  }),
);

export const ExitCheckSchema = named(
  'ExitCheck',
  z.strictObject({
    id: z.uuid(),
    branchId: z.uuid(),
    receiptNumber: z.string().nullable().optional(),
    decision: z.enum(['clear', 'flagged', 'invalid']).optional(),
    result: z.enum(['clear', 'match', 'mismatch', 'invalid', 'abandoned']).nullable(),
    randomCheck: z.boolean().optional(),
    flagReasons: z.array(z.string()).optional(),
    expectedWeightGrams: z.int().nullable().optional(),
    actualWeightGrams: z.int().nullable().optional(),
    notes: z.string().nullable().optional(),
    checkerName: z.string(),
    checkerId: z.uuid().optional(),
    paidAt: z.iso.datetime().nullable().optional().meta({
      description: 'When the order was paid, for the time from payment to exit.',
    }),
    startedAt: z.iso.datetime(),
    completedAt: z.iso.datetime().nullable().optional(),
    durationMs: z.int().nullable().optional(),
    mismatchResolvedAt: z.iso.datetime().nullable().optional().meta({
      description: 'A mismatch a manager marked resolved (resolveExitMismatch); null while open.',
    }),
    mismatchResolvedByName: z.string().nullable().optional(),
    mismatchResolution: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'What the manager did, as they wrote it.' }),
  }),
);

export const ExitLogFiguresSchema = named(
  'ExitLogFigures',
  z.strictObject({
    checks: z.int(),
    flagged: z.int(),
    byResult: z.strictObject({
      clear: z.int(),
      match: z.int(),
      mismatch: z.int(),
      invalid: z.int(),
      abandoned: z.int(),
      open: z.int(),
    }),
    mismatchRateBps: z.int().nullable().meta({
      description:
        'Mismatches among flagged checks that ended in a match or mismatch, in basis points; null with none.',
    }),
    medianFlaggedCheckSeconds: z.int().nullable().meta({
      description: 'Median time to check a flagged basket.',
    }),
    medianPaymentToCheckSeconds: z.int().nullable().meta({
      description: 'Median time from payment to the start of the exit check.',
    }),
  }),
);

export const ExitLogSummarySchema = named(
  'ExitLogSummary',
  z.strictObject({
    total: ExitLogFiguresSchema,
    checkers: z
      .array(z.strictObject({ id: z.uuid(), name: z.string(), figures: ExitLogFiguresSchema }))
      .meta({ description: 'Every checker with a check in the period, by name.' }),
    fastestFlagged: z.array(ExitCheckSchema).meta({
      description:
        'With checkerId: that checker’s quickest finished flagged checks, at most 5. Otherwise empty.',
    }),
  }),
);

export const ExitMismatchResolveSchema = named(
  'ExitMismatchResolve',
  z.strictObject({
    note: z
      .string()
      .min(3)
      .max(500)
      .meta({ description: 'What was done, e.g. "Paid for the extra item at till 2".' }),
  }),
);

export const HeartbeatSchema = named(
  'Heartbeat',
  z.strictObject({
    sentAt: z.iso.datetime(),
    appVersion: z.string().optional(),
    networkType: z.string().optional(),
  }),
);

export const ShiftSummarySchema = named(
  'ShiftSummary',
  z.strictObject({
    checks: z.int(),
    flagged: z.int(),
    mismatches: z.int(),
    invalid: z.int(),
    clear: z.int().optional(),
    medianPaymentToExitSeconds: z.int().nullable(),
    startedAt: z.iso.datetime(),
  }),
);

export const RefundRequestSchema = named(
  'RefundRequest',
  z.strictObject({
    reason: z.enum([
      'charged_twice',
      'wrong_price',
      'item_missing',
      'changed_mind',
      'did_not_leave',
      'other',
    ]),
    note: z.string().max(1000).optional(),
    clientRequestId: z.uuid(),
    contactEmail: z.email().optional(),
  }),
);

export const RefundDecisionSchema = named(
  'RefundDecision',
  z.strictObject({
    note: z.string().max(500).optional(),
  }),
);

export const RefundDeclineSchema = named(
  'RefundDecline',
  z.strictObject({
    reason: z.string().min(5).max(500),
  }),
);

export const StoreRefundCreateSchema = named(
  'StoreRefundCreate',
  z.strictObject({
    orderId: z.uuid(),
    reason: z.enum([
      'charged_twice',
      'wrong_price',
      'item_missing',
      'changed_mind',
      'did_not_leave',
      'other',
    ]),
    note: z.string().optional(),
  }),
);

export const RefundPaymentRecordSchema = named(
  'RefundPaymentRecord',
  z.strictObject({
    method: z.enum(['cash', 'bank_transfer', 'card_reversal', 'other']),
    paidAt: z.iso.datetime(),
    reference: z.string().max(100).meta({ description: 'Required for bank_transfer.' }).optional(),
    note: z.string().max(500).optional(),
  }),
);

export const DisputeSchema = named(
  'Dispute',
  z.strictObject({
    id: z.uuid(),
    orderId: z.uuid(),
    orderNumber: z.string().optional(),
    amountKobo: kobo,
    status: z.enum(['open', 'evidence_submitted', 'awaiting_bank', 'won', 'lost', 'accepted']),
    dueAt: z.iso.datetime(),
    evidenceSubmittedAt: z.iso.datetime().nullable().optional(),
    liability: z.enum(['store', 'skipa']).optional(),
    category: z.string().nullable().optional(),
    createdAt: z.iso.datetime().optional().meta({ description: 'When Paystack raised it.' }),
    organisationId: z.uuid().optional(),
    storeName: z.string().optional(),
    branchId: z.uuid().optional(),
    branchName: z.string().optional(),
    reference: z.string().optional().meta({ description: "Paystack's dispute ID." }),
    resolvedAt: z.iso.datetime().nullable().optional().meta({
      description: 'When it was decided (won, lost or accepted).',
    }),
    evidenceAttempts: z.int().optional().meta({
      description: 'Tries to send the evidence to Paystack, the one that worked included (gap 87).',
    }),
    evidenceLastError: z.string().nullable().optional().meta({
      description: 'Why the last try failed; null once sent or before any try.',
    }),
    evidenceLastAttemptAt: z.iso.datetime().nullable().optional(),
  }),
);

export const FaqMatchRequestSchema = named(
  'FaqMatchRequest',
  z.strictObject({
    query: z.string().max(300),
    screen: z.string(),
    branchId: z.uuid().nullable().optional(),
    orderId: z.uuid().nullable().optional(),
  }),
);

export const FaqMatchSchema = named(
  'FaqMatch',
  z.strictObject({
    matched: z.boolean(),
    faqId: z.uuid().nullable().optional(),
    answer: z.string().nullable().optional(),
    confidence: z.number(),
    offerSupport: z.boolean(),
    questionId: z.uuid().nullable().optional().meta({
      description:
        'At a store: send it with POST /v1/help/questions/{questionId}/feedback when the shopper says whether the answer helped.',
    }),
    paymentState: z
      .enum([
        'created',
        'pending',
        'paid',
        'failed',
        'exited',
        'refund_requested',
        'awaiting_head_office',
        'refunded',
        'partially_refunded',
        'disputed',
        'chargeback_won',
        'chargeback_lost',
      ])
      .nullable()
      .optional(),
  }),
);

export const FaqSchema = named(
  'Faq',
  z.strictObject({
    id: z.uuid(),
    question: z.string(),
    answer: z.string(),
    keywords: z.array(z.string()).optional(),
    screens: z.array(z.string()).optional(),
    orderStates: z.array(z.string()).optional(),
    offerSupport: z.boolean().optional(),
    active: z.boolean().optional(),
    askedCount: z.int().optional().meta({
      description: 'Store list: times the help chat gave this answer at the store in 30 days.',
    }),
    helpedPct: z.int().nullable().optional().meta({
      description:
        'Store list: of the shoppers who said whether it helped in 30 days, the share who said yes; null when nobody said.',
    }),
    topic: z
      .enum(['payment', 'refund', 'wrong_price', 'exit', 'app', 'account', 'other'])
      .nullable()
      .optional(),
    branchAnswers: z
      .array(z.strictObject({ branchId: z.uuid(), answer: z.string() }))
      .optional()
      .meta({
        description:
          'Store FAQs (gap 26): a different answer at these branches; the help chat gives it to shoppers there. Shoppers get `answer` already swapped.',
      }),
    notHelpedCount: z.int().optional().meta({
      description:
        "Super admin list: times shoppers said it didn't help in 30 days, at every store (they are offered the store's support).",
    }),
  }),
);

export const HelpFeedbackSchema = named('HelpFeedback', z.strictObject({ helped: z.boolean() }));

export const FaqTestMatchSchema = named(
  'FaqTestMatch',
  z.strictObject({ query: z.string().max(300) }),
);

export const UnmatchedQuestionsSchema = named(
  'UnmatchedQuestions',
  z.strictObject({
    from: z.iso.datetime(),
    data: z.array(
      z.strictObject({
        question: z.string().meta({
          description: 'As asked, with phone numbers, emails, links and long numbers removed.',
        }),
        count: z.int(),
        lastAskedAt: z.iso.datetime(),
      }),
    ),
  }),
);

export const FaqInputSchema = named(
  'FaqInput',
  z.strictObject({
    question: z.string(),
    answer: z.string(),
    keywords: z.array(z.string()).optional(),
    screens: z.array(z.string()).optional(),
    orderStates: z.array(z.string()).optional(),
    offerSupport: z.boolean().optional(),
    active: z.boolean().optional(),
    topic: z
      .enum(['payment', 'refund', 'wrong_price', 'exit', 'app', 'account', 'other'])
      .nullable()
      .optional(),
    branchAnswers: z
      .array(z.strictObject({ branchId: z.uuid(), answer: z.string().min(3).max(2000) }))
      .max(50)
      .optional()
      .meta({
        description:
          'Store FAQs only: replaces every branch answer ([] removes them); omit to leave them as they are.',
      }),
  }),
);

export const TicketCreateSchema = named(
  'TicketCreate',
  z.strictObject({
    branchId: z.uuid(),
    orderId: z.uuid().nullable().optional(),
    category: z.enum(['payment', 'refund', 'wrong_price', 'exit', 'app', 'other']),
    message: z.string().max(4000),
    guestEmail: z.email().meta({ description: 'Optional (HP-09 v2).' }).optional(),
    chatTranscript: z
      .array(
        z.strictObject({
          from: z.enum(['shopper', 'bot']),
          text: z.string(),
        }),
      )
      .optional(),
    recentRequestIds: z.array(z.string()).optional(),
    clientRequestId: z.uuid(),
  }),
);

export const TicketContextSchema = named(
  'TicketContext',
  z
    .looseObject({
      capturedAt: z.iso.datetime().optional(),
      category: z.string().optional(),
      appVersion: z.string().nullable().optional(),
      deviceId: z.uuid().nullable().optional(),
      registered: z.boolean().optional(),
      order: z
        .looseObject({
          orderNumber: z.string().optional(),
          status: z.string().optional(),
          totalKobo: kobo.optional(),
          itemCount: z.int().optional(),
          paidAt: z.iso.datetime().nullable().optional(),
          receiptNumber: z.string().nullable().optional(),
          payments: z
            .array(
              z.looseObject({
                reference: z.string().optional(),
                channel: z.string().nullable().optional(),
                status: z.string().optional(),
                amountKobo: kobo.optional(),
                createdAt: z.iso.datetime().optional(),
              }),
            )
            .optional(),
          refund: z
            .looseObject({ status: z.string().optional(), amountKobo: kobo.optional() })
            .nullable()
            .optional(),
        })
        .nullable()
        .optional(),
      chatTranscript: z
        .array(
          z.looseObject({
            from: z.enum(['shopper', 'bot']).optional(),
            text: z.string().optional(),
          }),
        )
        .optional(),
      recentRequestIds: z.array(z.string()).optional(),
    })
    .meta({
      description:
        "HP-08: what the shopper's app saw when the ticket was opened. Written once; no contact details.",
    }),
);

export const TicketSchema = named(
  'Ticket',
  z.strictObject({
    id: z.uuid(),
    ticketNumber: z.string(),
    status: z.enum(['new', 'in_progress', 'waiting_for_shopper', 'resolved']),
    category: z.string(),
    branchId: z.uuid(),
    storeName: z.string().optional(),
    orderId: z.uuid().nullable().optional(),
    context: TicketContextSchema.optional().meta({
      description: 'HP-08 snapshot (store view only).',
    }),
    firstReplyDueAt: z.iso.datetime().optional(),
    lastMessageAt: z.iso.datetime().optional(),
    unreadForShopper: z.boolean().optional(),
    createdAt: z.iso.datetime(),
    resolvedAt: z.iso.datetime().nullable().optional(),
    rating: z.int().nullable().optional(),
    subject: z.string().optional().meta({
      description: "The shopper's first message, shortened to 80 characters.",
    }),
    lastMessagePreview: z.string().nullable().optional().meta({
      description: 'The latest message anyone but an internal note wrote, shortened to 120.',
    }),
    firstRepliedAt: z.iso.datetime().nullable().optional(),
    escalatedAt: z.iso.datetime().nullable().optional().meta({
      description: 'When the store asked Skipa to look into it (HP-13).',
    }),
    escalatedToHeadOfficeAt: z.iso.datetime().nullable().optional().meta({
      description: 'When a late first reply went to head office (HP-12).',
    }),
    shopperLabel: z.string().optional().meta({
      description:
        'Store views only. "Ngozi A." when the shopper shares their profile with this store (ST-09), otherwise "Shopper · 803 *** 1180", or "Guest".',
    }),
  }),
);

export const TicketEscalateSchema = named(
  'TicketEscalate',
  z.strictObject({
    reason: z.string().max(200).optional().meta({ description: 'What went wrong.' }),
    note: z.string().max(1000).optional().meta({ description: 'Note for Skipa.' }),
  }),
);

export const TicketMessageSchema = named(
  'TicketMessage',
  z.strictObject({
    id: z.uuid(),
    authorType: z.enum(['shopper', 'store', 'skipa', 'bot', 'system']),
    authorName: z.string().optional(),
    body: z.string(),
    internalNote: z.boolean().optional(),
    createdAt: z.iso.datetime(),
  }),
);

export const MessageCreateSchema = named(
  'MessageCreate',
  z.strictObject({
    body: z.string().max(4000),
    clientMessageId: z.uuid(),
    internalNote: z.boolean().optional(),
  }),
);

export const TicketPatchSchema = named(
  'TicketPatch',
  z.strictObject({
    status: z.enum(['in_progress', 'waiting_for_shopper', 'resolved']),
  }),
);

export const StarsSchema = named(
  'Stars',
  z.strictObject({
    total: z.int(),
    byStore: z.array(
      z.strictObject({
        organisationId: z.uuid(),
        storeName: z.string(),
        stars: z.int(),
      }),
    ),
    recent: z.array(
      z.strictObject({
        delta: z.int(),
        reason: z.string(),
        storeName: z.string(),
        createdAt: z.iso.datetime(),
      }),
    ),
  }),
);

export const VisitedStoreSchema = named(
  'VisitedStore',
  z.strictObject({
    organisationId: z.uuid(),
    storeName: z.string(),
    logoUrl: z.string().nullable().optional(),
    lastVisitAt: z.iso.datetime(),
    lastBranchId: z.uuid().optional(),
  }),
);

export const DataRequestSchema = named(
  'DataRequest',
  z.strictObject({
    id: z.uuid(),
    type: z.enum(['export', 'delete']),
    status: z.enum(['received', 'in_progress', 'completed', 'rejected']),
    dueAt: z.iso.datetime(),
    downloadUrl: z.string().nullable().optional(),
    createdAt: z.iso.datetime().optional(),
    completedAt: z.iso.datetime().nullable().optional(),
    shopperLabel: z.string().optional().meta({
      description:
        'Store list only: name if they consented to this store, else masked number; "Former shopper" once deleted.',
    }),
  }),
);

export const TourProgressSchema = named(
  'TourProgress',
  z.strictObject({
    status: z.enum(['seen', 'skipped', 'completed']),
    stepReached: z.int(),
    replay: z.boolean().optional(),
  }),
);

export const ClientEventSchema = named(
  'ClientEvent',
  z.strictObject({
    clientEventId: z.uuid(),
    name: z.string().regex(new RegExp('^[a-z]+(_[a-z]+)+$')),
    occurredAt: z.iso.datetime(),
    sessionId: z.uuid().nullable().optional(),
    branchId: z.uuid().nullable().optional(),
    screen: z.string().optional(),
    networkType: z.string().optional(),
    properties: z.looseObject({}),
  }),
);

export const EventBatchSchema = named(
  'EventBatch',
  z.strictObject({
    events: z.array(ClientEventSchema).max(100),
  }),
);

export const StoreSearchResultSchema = named(
  'StoreSearchResult',
  z.strictObject({
    branchId: z.uuid(),
    organisationId: z.uuid().optional(),
    storeName: z.string(),
    branchName: z.string(),
    area: z.string(),
    latitude: z.number().nullable().optional(),
    longitude: z.number().nullable().optional(),
    openNow: z.boolean().optional(),
    openingHoursToday: z.string().optional(),
    skipaStatus: z.enum(['on', 'off']),
    logoUrl: z.string().nullable().optional(),
  }),
);

export const AlertSchema = named(
  'Alert',
  z.strictObject({
    id: z.uuid(),
    severity: z.enum(['critical', 'high', 'medium', 'low', 'store']),
    code: z.string(),
    title: z.string(),
    body: z.string(),
    linkPath: z.string().nullable().optional(),
    status: z.enum(['open', 'acknowledged', 'resolved']),
    occurrences: z.int().optional(),
    firstSeenAt: z.iso.datetime(),
    lastSeenAt: z.iso.datetime().optional(),
    branchId: z.uuid().nullable().optional().meta({
      description: 'The branch the alert is about; null for store-wide and platform alerts.',
    }),
    branchName: z.string().nullable().optional(),
  }),
);

export const OverviewOrganisationSchema = named(
  'OverviewOrganisation',
  z
    .strictObject({
      id: z.uuid(),
      name: z.string(),
      status: z.enum(['onboarding', 'pilot', 'live', 'paused']),
      branchesLive: z.int().meta({ description: 'Live branches with Skipa switched on.' }),
      shoppersInStore: z.int(),
      salesTodayKobo: kobo,
      errorRatePct: z.number().nullable().meta({
        description: 'Shopper app errors per 100 check-ins today; null with no check-ins.',
      }),
    })
    .meta({ description: 'A store on the admin overview (gap 75); ended stores are left out.' }),
);

export const PlatformSwitchStateSchema = named(
  'PlatformSwitchState',
  z
    .strictObject({
      on: z.boolean(),
      since: z.iso.datetime().nullable().meta({ description: 'Null if never switched.' }),
      reason: z.string().nullable(),
      by: z.string().nullable().meta({ description: 'The super admin who switched it.' }),
    })
    .meta({
      description:
        'Skipa for every store (SA-05, gap 76). Changes are also sent as platform.switched on the platform channel.',
    }),
);

export const QrSignSchema = named(
  'QrSign',
  z.strictObject({
    url: z
      .string()
      .meta({ description: 'What the QR encodes: draw a standard black-on-white code.' }),
    code: z.string(),
    storeName: z
      .string()
      .meta({ description: 'The brand name, or the store name with Skipa branding.' }),
    branchName: z.string(),
    locationLabel: z.string(),
    primary: z.string().meta({ description: 'Brand colour behind the store name (#RRGGBB).' }),
    onPrimary: z.string().meta({ description: 'Text colour on `primary`.' }),
    heading: z.string(),
    subheading: z.string(),
    footer: z.string().meta({ description: '"Powered by Skipa" (BR-08).' }),
  }),
);

export const LiveShoppersSchema = named(
  'LiveShoppers',
  z.strictObject({
    total: z.int().meta({ description: 'Open sessions active in the last 30 minutes.' }),
    data: z
      .array(
        z.strictObject({
          sessionId: z.uuid(),
          branchId: z.uuid(),
          branchName: z.string(),
          shopperLabel: z.string().meta({
            description:
              'First name and initial if the shopper shares their profile with the store, else the masked number, or Guest.',
          }),
          state: z.enum(['shopping', 'paying']),
          itemCount: z.int(),
          cartValueKobo: kobo,
          startedAt: z.iso.datetime(),
          lastActivityAt: z.iso.datetime(),
        }),
      )
      .meta({ description: 'Longest in store first, at most 100.' }),
  }),
);

export const LiveActivitySchema = named(
  'LiveActivity',
  z.strictObject({
    from: z.iso.datetime(),
    data: z
      .array(
        z.strictObject({
          id: z.uuid().meta({ description: 'The session, order, exit check, refund or ticket.' }),
          kind: z.enum(['check_in', 'paid', 'exit_check', 'refund_requested', 'ticket']),
          at: z.iso.datetime(),
          branchId: z.uuid(),
          branchName: z.string(),
          shopperLabel: z.string(),
          amountKobo: kobo.nullable().meta({
            description: 'paid and exit_check: the order total; refund_requested: the refund.',
          }),
          reference: z.string().nullable().meta({
            description: 'The order number, or the ticket number for a ticket.',
          }),
          detail: z.string().nullable().meta({
            description:
              'check_in: entry point (store_qr, skipa_home_scan, resume); paid: channel (card, bank_transfer, ussd); exit_check: result (clear, match, mismatch, invalid, abandoned); refund_requested: reason; ticket: category.',
          }),
        }),
      )
      .meta({ description: 'Newest first, at most 50.' }),
  }),
);

export const LiveSnapshotSchema = named(
  'LiveSnapshot',
  z.strictObject({
    needsAction: z.array(AlertSchema),
    today: z.strictObject({
      salesKobo: kobo,
      receipts: z.int(),
      shoppers: z.int(),
      exitChecks: z.int(),
      mismatches: z.int(),
    }),
    shoppersInStore: z.int(),
    paymentsConfirming: z.int(),
    errorRatePct: z.number().nullable().optional().meta({
      description:
        'Admin overview only (gap 74): shopper app errors per 100 check-ins today; null with no check-ins.',
    }),
    errorRateAlertPct: z.number().optional().meta({
      description: 'Admin overview only: the error rate above which the page warns (2).',
    }),
    organisations: z.array(OverviewOrganisationSchema).optional().meta({
      description: 'Admin overview only (gap 75): every store not ended, by name.',
    }),
    platform: PlatformSwitchStateSchema.optional().meta({
      description: 'Admin overview only (gap 76).',
    }),
    exitDevices: z.array(
      z.strictObject({
        id: z.uuid(),
        label: z.string(),
        status: z.enum(['online', 'offline']),
        lastHeartbeatAt: z.iso.datetime().nullable().optional(),
      }),
    ),
    sameDayLastWeek: z
      .strictObject({
        salesKobo: kobo,
        receipts: z.int(),
        shoppers: z.int(),
      })
      .optional()
      .meta({
        description:
          'The same weekday last week up to the same time of day, for "12% more than last Saturday".',
      }),
    branches: z
      .array(
        z.strictObject({
          id: z.uuid(),
          name: z.string(),
          code: z.string(),
          skipaStatus: z.enum(['on', 'off']),
          switchedOffAt: z.iso.datetime().nullable(),
          switchedOffByName: z.string().nullable(),
          switchedOffReason: z.string().nullable(),
          shoppersInStore: z.int(),
          salesKobo: kobo,
          receipts: z.int(),
          mismatches: z.int(),
          posSync: z.enum(['ok', 'failing', 'not_connected']),
          openAlerts: z.int(),
          lastSwitch: z
            .strictObject({
              offAt: z.iso.datetime(),
              onAt: z.iso.datetime().nullable().meta({ description: 'Null while still off.' }),
              byName: z.string().nullable(),
              reason: z.string().nullable(),
            })
            .nullable()
            .optional()
            .meta({
              description: 'The latest time Skipa was switched off here, and back on (SD-03).',
            }),
          randomChecks7d: z
            .strictObject({
              checked: z.int().meta({ description: 'Random full checks done in 7 days.' }),
              baskets: z.int().meta({ description: 'Paid baskets in 7 days.' }),
            })
            .optional(),
        }),
      )
      .optional()
      .meta({
        description:
          'One row per branch in view (store pages only): its Skipa switch and today so far (SD-01, SD-03).',
      }),
  }),
);

export const ReceiptTraceSchema = named(
  'ReceiptTrace',
  z.strictObject({
    receipt: ReceiptSchema,
    order: OrderSchema,
    requestId: z.string().nullable().optional().meta({
      description: 'The request that created the order, for the API logs (gap 83).',
    }),
    checkIn: z
      .strictObject({
        at: z.iso.datetime(),
        branchName: z.string(),
        entryPoint: z.enum(['store_qr', 'skipa_home_scan', 'resume']),
        device: z.string().meta({ description: 'Platform and browser, e.g. "web · chrome".' }),
        appVersion: z.string(),
      })
      .nullable()
      .optional(),
    cart: z
      .strictObject({
        items: z.int(),
        minutes: z.int().meta({ description: 'From check-in to the order being created.' }),
      })
      .nullable()
      .optional(),
    timeline: z.array(
      z.strictObject({
        at: z.iso.datetime(),
        label: z.string(),
        actor: z.string(),
        requestId: z.string().nullable().optional(),
      }),
    ),
    payment: z.strictObject({
      reference: z.string(),
      channel: z.string(),
      amountKobo: kobo,
      paystackFeesKobo: kobo.nullable().optional(),
      skipaFeeKobo: kobo.optional(),
      cardBin: z.string().nullable().optional(),
      cardLast4: z.string().nullable().optional(),
    }),
    exitChecks: z.array(ExitCheckSchema),
    posPosting: z.strictObject({
      status: z.string(),
      posReference: z.string().nullable().optional(),
      postedAt: z.iso.datetime().nullable().optional(),
    }),
    refund: RefundSchema.nullable().optional(),
    disputes: z.array(DisputeSchema).optional(),
    payout: z
      .strictObject({
        date: z.iso.date(),
        payoutKobo: kobo,
        batchKobo: kobo.nullable().optional().meta({
          description: 'The whole Paystack payout this day went out in; null until settled.',
        }),
        settledOn: z.iso.date().nullable().optional(),
      })
      .nullable()
      .optional(),
  }),
);

export const CheckerSignalSchema = named(
  'CheckerSignal',
  z.strictObject({
    userId: z.uuid(),
    name: z.string(),
    signal: z.enum(['low_mismatch_rate', 'fast_flagged_checks', 'large_basket_not_weighed']),
    metrics: z
      .looseObject({
        flaggedChecks: z.int().optional().meta({
          description: 'low_mismatch_rate, fast_flagged_checks: flagged checks in the window.',
        }),
        mismatchRateBps: z.int().optional().meta({
          description: "low_mismatch_rate: this checker's mismatches per flagged check, in bps.",
        }),
        branchMismatchRateBps: z.int().optional().meta({
          description: "low_mismatch_rate: the branch's rate over the same window, in bps.",
        }),
        medianDurationMs: z.int().optional().meta({
          description: 'fast_flagged_checks: median time of a flagged check.',
        }),
        largeBaskets: z.int().optional().meta({
          description: 'large_basket_not_weighed: large baskets checked.',
        }),
        notWeighed: z.int().optional().meta({
          description: 'large_basket_not_weighed: of those, not weighed.',
        }),
      })
      .meta({ description: 'The figures behind the signal; which keys depends on the signal.' }),
    windowEnd: z.iso.datetime(),
  }),
);

export const CategorySchema = named(
  'Category',
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    kind: z.enum(['standard', 'custom']),
    checkLevel: z.enum(['standard', 'extra']),
    checkLevelFloor: z.enum(['standard', 'extra']),
    branches: z.array(
      z.strictObject({
        branchId: z.uuid(),
        active: z.boolean(),
        activatedAt: z.iso.datetime().nullable().optional(),
        hasBaseline: z.boolean().optional().meta({
          description: 'A loss baseline is recorded for this category at this branch (CT-08).',
        }),
      }),
    ),
    readiness: z
      .strictObject({
        ready: z.int(),
        missingWeight: z.int(),
        missingBarcode: z.int(),
        outOfStock: z.int(),
        tillOnly: z.int(),
        variablePrice: z.int().optional(),
        soldByWeight: z.int().optional(),
        total: z.int().optional().meta({ description: 'Every product in the category.' }),
      })
      .optional(),
  }),
);

export const CategoryCreateSchema = named(
  'CategoryCreate',
  z.strictObject({
    name: z.string(),
    checkLevel: z.enum(['standard', 'extra']).optional(),
    productIds: z.array(z.uuid()).optional(),
    barcodes: z.array(z.string()).optional(),
    posDepartments: z.array(z.string()).optional(),
  }),
);

export const CategoryPatchSchema = named(
  'CategoryPatch',
  z.strictObject({
    name: z.string().optional(),
    checkLevel: z.enum(['standard', 'extra']).optional(),
    addProductIds: z.array(z.uuid()).optional(),
    removeProductIds: z.array(z.uuid()).optional(),
  }),
);

export const BranchCategoryToggleSchema = named(
  'BranchCategoryToggle',
  z.strictObject({
    active: z.boolean(),
    reason: z.string(),
  }),
);

export const ProductSchema = named(
  'Product',
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    barcode: z.string().nullable(),
    categoryId: z.uuid().nullable(),
    posDepartment: z.string().nullable().optional(),
    weightGrams: z.int().nullable().optional(),
    extraChecks: z.boolean(),
    soldThroughSkipa: z.boolean(),
    readiness: z.enum([
      'ready',
      'missing_weight',
      'missing_barcode',
      'variable_price',
      'sold_by_weight',
      'category_off',
      'till_only',
      'price_stale',
    ]),
    branchPrices: z
      .array(
        z.strictObject({
          branchId: z.uuid(),
          priceKobo: kobo,
          priceSyncedAt: z.iso.datetime(),
          stockQty: z.int().nullable().optional(),
        }),
      )
      .optional(),
  }),
);

export const ProductPatchSchema = named(
  'ProductPatch',
  z.strictObject({
    extraChecks: z.boolean().optional(),
    soldThroughSkipa: z.boolean().optional(),
    weightGrams: z.int().min(1).optional(),
    categoryId: z.uuid().optional(),
    reason: z.string(),
  }),
);

export const BaselineSchema = named(
  'Baseline',
  z.strictObject({
    branchId: z.uuid(),
    categoryId: z.uuid(),
    periodStart: z.iso.date(),
    periodEnd: z.iso.date(),
    salesKobo: kobo,
    lossKobo: kobo,
    agreedMarginBps: z.int().optional(),
  }),
);

export const LossCountSchema = named(
  'LossCount',
  z.strictObject({
    branchId: z.uuid(),
    categoryId: z.uuid(),
    weekStart: z.iso.date(),
    lossKobo: kobo,
  }),
);

export const StaffRemovalSchema = named(
  'StaffRemoval',
  z.strictObject({
    reason: z
      .string()
      .max(500)
      .optional()
      .meta({ description: 'Why (RB-04): kept in the audit log.' }),
  }),
);

export const StaffMemberSchema = named(
  'StaffMember',
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    role: z.enum([
      'exit_checker',
      'store_manager',
      'head_office_admin',
      'super_admin',
      'support_agent',
    ]),
    status: z.enum(['pending', 'active', 'suspended', 'removed']),
    branchIds: z.array(z.uuid()),
    invitedAt: z.iso.datetime().nullable().optional(),
    lastSignInAt: z.iso.datetime().nullable().optional(),
    activeSessions: z.int().optional(),
  }),
);

export const StaffInviteSchema = named(
  'StaffInvite',
  z.strictObject({
    name: z.string(),
    email: z.email(),
    role: z.enum(['exit_checker', 'store_manager', 'head_office_admin']),
    branchIds: z.array(z.uuid()),
  }),
);

export const StaffPatchSchema = named(
  'StaffPatch',
  z.strictObject({
    status: z.enum(['active', 'suspended']).optional(),
    role: z.enum(['exit_checker', 'store_manager', 'head_office_admin']).optional(),
    branchIds: z.array(z.uuid()).optional(),
    reason: z.string(),
  }),
);

export const BranchSettingsSchema = named(
  'BranchSettings',
  z.strictObject({
    cartMaxValueKobo: kobo.optional(),
    cartMaxItems: z.int().optional(),
    ruleExtraChecksEnabled: z.boolean().optional(),
    rulePriceThresholdEnabled: z.boolean().optional(),
    priceThresholdKobo: kobo.optional(),
    ruleItemCountEnabled: z.boolean().optional(),
    largeBasketItems: z.int().optional(),
    ruleBasketValueEnabled: z.boolean().optional(),
    basketValueThresholdKobo: kobo.optional(),
    rulePreviousMismatchEnabled: z.boolean().optional(),
    randomCheckRatePct: z.literal([1, 2, 5, 10, 15, 20]).optional(),
    weightToleranceBps: z.int().optional(),
    exitWindowMinutes: z.int().optional(),
    sessionTimeoutMinutes: z.int().optional(),
    exitSessionIdleHours: z.int().optional(),
    refundHeadOfficeThresholdKobo: kobo.optional(),
    supportFirstReplyMinutes: z.int().optional(),
    stalePriceHours: z.int().optional(),
    channelCardEnabled: z.boolean().optional(),
    channelTransferEnabled: z.boolean().optional(),
    channelUssdEnabled: z.boolean().optional(),
  }),
);

export const PaymentChannelStatsSchema = named(
  'PaymentChannelStats',
  z.strictObject({
    from: z.iso.datetime(),
    channels: z.array(
      z.strictObject({
        channel: z.enum(['card', 'bank_transfer', 'ussd']),
        attempts: z.int().meta({ description: 'Payments started that finished, paid or not.' }),
        successPct: z.int().nullable().meta({ description: 'Paid of those; null with none.' }),
        sharePct: z.int().meta({ description: 'Share of all paid baskets.' }),
      }),
    ),
  }),
);

export const SettingsPatchSchema = named(
  'SettingsPatch',
  z.strictObject({
    settings: BranchSettingsSchema,
    reason: z.string().min(3),
  }),
);

export const SwitchOffSchema = named(
  'SwitchOff',
  z.strictObject({
    reason: z.string().min(3).max(300),
  }),
);

export const QrCodeSchema = named(
  'QrCode',
  z.strictObject({
    id: z.uuid(),
    code: z.string(),
    locationLabel: z.string(),
    active: z.boolean(),
    scans7d: z.int(),
    signsPrinted: z.int().optional(),
    lastPrintedAt: z.iso.datetime().nullable().optional(),
  }),
);

export const QrCodeCreateSchema = named(
  'QrCodeCreate',
  z.strictObject({
    locationLabel: z.string(),
  }),
);

export const NotificationPreferenceSchema = named(
  'NotificationPreference',
  z.strictObject({
    alertKey: z.string(),
    inApp: z.boolean(),
    email: z.boolean(),
    critical: z.boolean(),
  }),
);

export const BrandingDraftSchema = named(
  'BrandingDraft',
  z.strictObject({
    displayName: z.string(),
    primaryColor: z.string().regex(new RegExp('^#[0-9A-F]{6}$')),
    accentColor: z.string().regex(new RegExp('^#[0-9A-F]{6}$')),
    logoSquareAssetId: z.uuid().nullable().optional(),
    logoWideAssetId: z.uuid().nullable().optional(),
    coverAssetId: z.uuid().nullable().optional(),
    welcomeMessage: z.string().max(140).optional(),
    receiptHeader: z.string().optional(),
    receiptFooter: z.string().optional(),
    socialLinks: z.looseObject({}).optional(),
    qrSignDesign: z.looseObject({}).optional(),
  }),
);

export const ContrastReportSchema = named(
  'ContrastReport',
  z.strictObject({
    passes: z.boolean(),
    pairs: z.array(
      z.strictObject({
        name: z.string(),
        ratio: z.number(),
        required: z.number(),
        passes: z.boolean(),
        suggested: z.string().nullable().optional(),
      }),
    ),
  }),
);

export const BrandImageSchema = named(
  'BrandImage',
  z.strictObject({
    assetId: z.uuid().nullable(),
    url: z.string(),
    fileName: z.string().nullable().meta({ description: 'As uploaded; null for older images.' }),
    bytes: z.int().nullable(),
  }),
);

export const BrandingVersionSchema = named(
  'BrandingVersion',
  z.strictObject({
    id: z.uuid(),
    version: z.int(),
    status: z.enum(['draft', 'published', 'superseded']),
    draft: BrandingDraftSchema,
    tokens: BrandTokensSchema,
    contrast: ContrastReportSchema,
    publishedAt: z.iso.datetime().nullable().optional(),
    publishedByName: z.string().nullable().optional(),
    updatedAt: z.iso
      .datetime()
      .optional()
      .meta({ description: 'Last saved (a draft: last edit).' }),
    updatedByName: z.string().nullable().optional(),
    images: z
      .strictObject({
        logoSquare: BrandImageSchema.nullable(),
        logoWide: BrandImageSchema.nullable(),
        cover: BrandImageSchema.nullable(),
      })
      .optional()
      .meta({ description: 'The images in use, with what the editor shows after a reload.' }),
    // Added in SKP-40 for the super admin list (BR-09): whose branding this is.
    organisationId: z.uuid().optional(),
    storeName: z.string().optional(),
  }),
);

export const UploadedAssetSchema = named(
  'UploadedAsset',
  z.strictObject({
    assetId: z.uuid(),
    url: z.string(),
    bytes: z.int(),
    width: z.int().optional(),
    height: z.int().optional(),
    fileName: z.string().nullable().optional(),
  }),
);

export const ReconDaySchema = named(
  'ReconDay',
  z.strictObject({
    date: z.iso.date(),
    /** Set on the super admin's list (one row per store); absent on a store's own days. */
    organisationId: z.uuid().optional(),
    storeName: z.string().optional(),
    receipts: z.int(),
    salesKobo: kobo,
    posSalesKobo: kobo,
    payoutKobo: kobo.nullable(),
    unmatched: z.int(),
    status: z.enum(['matched', 'mismatch', 'awaiting_payout', 'resolved']),
  }),
);

export const ReconItemSchema = named(
  'ReconItem',
  z.strictObject({
    id: z.uuid(),
    subjectType: z.string(),
    subjectId: z.uuid(),
    reference: z.string().optional(),
    amountKobo: kobo.optional(),
    cause: z.string(),
    detail: z.string(),
    status: z.enum(['open', 'resolved']),
    receiptOk: z.boolean(),
    posOk: z.boolean(),
    paystackOk: z.boolean(),
    liability: z.enum(['store', 'skipa']).nullable().optional(),
    branchId: z.uuid().nullable().optional().meta({ description: 'Null for a store-wide item.' }),
    branchName: z.string().nullable().optional(),
    businessDate: z.iso.date().optional(),
    organisationId: z.uuid().optional().meta({ description: 'Super admin list only.' }),
    storeName: z.string().optional().meta({ description: 'Super admin list only.' }),
  }),
);

export const ReconSummarySchema = named(
  'ReconSummary',
  z.strictObject({
    from: z.iso.datetime(),
    orders: z.int().meta({ description: 'Paid baskets in the last 30 days.' }),
    matchedFirstTime: z.int().meta({ description: 'Of those, never an unmatched item.' }),
    matchedFirstTimeBps: z
      .int()
      .nullable()
      .meta({ description: 'The share, in basis points (9970 = 99.7%); null with no baskets.' }),
    openItems: z.int(),
    month: z.string().meta({ description: 'YYYY-MM (WAT).' }),
    skipaFeesThisMonthKobo: kobo
      .nullable()
      .meta({ description: "Skipa's fee on this month's payout reports; head office only." }),
  }),
);

export const ReconResolveSchema = named(
  'ReconResolve',
  z.strictObject({
    reason: z.string().min(10),
  }),
);

export const PayoutReportSchema = named(
  'PayoutReport',
  z.strictObject({
    date: z.iso.date(),
    receipts: z.int(),
    salesKobo: kobo,
    paystackFeesKobo: kobo,
    skipaFeeKobo: kobo,
    chargebacksKobo: kobo,
    payoutKobo: kobo,
    refundsPaidByStoreKobo: kobo,
    status: z.enum(['tied', 'mismatch', 'awaiting_payout']),
    bankLast4: z.string().nullable().optional(),
    bankName: z.string().nullable().optional(),
    paidOutOn: z.iso.date().nullable().optional().meta({
      description: 'The day Paystack paid it out. Paystack does not give the bank credit time.',
    }),
  }),
);

export const ShiftCloseSchema = named(
  'ShiftClose',
  z.strictObject({
    date: z.iso.date(),
    branchId: z.uuid(),
    sales: z.strictObject({
      count: z.int(),
      amountKobo: kobo,
    }),
    byChannel: z.array(
      z.strictObject({
        channel: z.string(),
        count: z.int(),
        amountKobo: kobo,
      }),
    ),
    refunds: z.strictObject({
      count: z.int(),
      amountKobo: kobo,
    }),
    itemsSold: z.int(),
  }),
);

export const PosHealthSchema = named(
  'PosHealth',
  z.strictObject({
    mode: z.enum(['api', 'file']),
    connector: z.string().optional(),
    status: z.enum(['testing', 'live', 'failing', 'disabled']),
    lastSyncAt: z.iso.datetime().nullable(),
    lastSuccessAt: z.iso.datetime().nullable().optional(),
    failures24h: z.int(),
    pendingPostings: z.int().optional(),
  }),
);

export const PosConnectionInputSchema = named(
  'PosConnectionInput',
  z.strictObject({
    connectorKey: z.string().regex(new RegExp('^[a-z0-9_]{2,40}$')),
    mode: z.enum(['api', 'file']),
    /** Connector credentials and options; stored encrypted (NF-08), never returned. */
    config: z.looseObject({}).optional(),
    skipaTillId: z.string().max(64).optional(),
    status: z.enum(['testing', 'live', 'disabled']).optional(),
  }),
);

export const PosFileSchema = named(
  'PosFile',
  z.strictObject({
    id: z.uuid(),
    kind: z.enum(['products', 'sales_refunds', 'shift_close', 'weights']),
    direction: z.enum(['inbound', 'outbound']),
    businessDate: z.iso.date().nullable().optional(),
    status: z.string(),
    rowCount: z.int().optional(),
    createdAt: z.iso.datetime(),
    downloadUrl: z.string().nullable().optional(),
    result: z
      .strictObject({
        applied: z.int(),
        rejected: z.int(),
        errors: z.array(z.string()).meta({ description: 'The first 20 bad rows, by line.' }),
      })
      .nullable()
      .optional()
      .meta({ description: 'Once processed or rejected: how many rows applied.' }),
  }),
);

export const ReportInsightSchema = named(
  'ReportInsight',
  z
    .strictObject({
      metric: z.string(),
      change: z
        .number()
        .meta({ description: 'Relative change on the previous period: 0.18 is +18%.' }),
      tone: z.enum(['good', 'bad']),
      text: z.string(),
    })
    .meta({
      description:
        'A "What stands out" note (gap 60): a headline figure that moved 10% or more against the previous period of the same length. Fixed rules, largest change first, at most 3.',
    }),
);

export const ReportSchema = named(
  'Report',
  z.strictObject({
    report: z.string(),
    from: z.iso.date(),
    to: z.iso.date(),
    branchId: z.uuid().nullable().optional(),
    series: z.array(
      z.strictObject({
        key: z.string(),
        points: z.array(
          z.strictObject({
            x: z.string(),
            y: z.number(),
          }),
        ),
      }),
    ),
    totals: z.looseObject({}).meta({
      description:
        'Sums of each series, rates and per-report figures (snake_case numbers, camelCase lists). Store reports: traffic byQrLocation[{location|null, sessions}]; funnel new_visitors, returning_visitors, abandonReasons[{reason, sessions}], abandonedAt[{screen, sessions}]; sales byCategory[{categoryId, category, salesKobo, items}]; products top, not_found_scans, not_included_scans, notFound[{barcode, scans, typed}], notIncluded[{barcode, reason, productName, scans}]; exit_loss byChecker[{checkerId, name, checks, flagged, mismatches, mismatchRate}], byReason[{reason, mismatches}]; payments byChannel, failureReasons[{reason, attempts}], refunds, refunds_kobo, chargebacks, chargebacks_kobo, chargebacks_lost; shoppers ratings, average_rating, byRating[{score, ratings}], comments[{receiptNumber, branchName, score, comment, ratedAt, shopperLabel}] (latest 20); support byCategory[{category, tickets}], byBranch[{branchId, branchName, tickets, medianFirstReplyMin}]. Platform reports: growth active_shoppers, cross_store_shoppers, registered_shoppers, week2_retention, cohorts[{week, shoppers, retained[weeks 1..n later]}]; conversion byNetwork[{network, sessions, paid, conversionRate}], byBrowser[{browser, …}]; revenue skipa_cost_kobo, pilot_sales_kobo, byChannel[{channel, receipts, salesKobo}]; product_health page_load_p75_ms, scan_p75_ms, payment_confirm_p75_ms, errors_per_100_sessions, pos_sync_success_rate; store_comparison stores[{organisationId, name, salesKobo, sessions, adoptionPct (null), conversionRate, averageRating, mismatchRate}]; loss lossWeekStart, categories[{storeName, branch, category, lossKobo, lossRateBps, allowedBps, status, …}], checkerAlerts[{checkerId, checkerName, organisationId, storeName, branchName, signal, raisedAt}], byStore[{organisationId, name, checks, flagged, randomRate, mismatchRate, medianSecondsToExit}].',
    }),
    definitions: z
      .looseObject({})
      .meta({ description: 'Metric dictionary entries (AN-08).' })
      .optional(),
    insights: z.array(ReportInsightSchema).optional(),
  }),
);

export const ShopperForStoreSchema = named(
  'ShopperForStore',
  z.strictObject({
    shopperRef: z.string(),
    name: z.string(),
    phoneMasked: z.string().optional(),
    visits: z.int(),
    stars: z.int(),
    lastVisitAt: z.iso.datetime(),
  }),
);

export const ExportCreateSchema = named(
  'ExportCreate',
  z.strictObject({
    dataset: z.enum([
      'receipts',
      'exit_checks',
      'refunds',
      'disputes',
      'support_tickets',
      'shoppers',
      'reconciliation',
      'audit_log',
      'transactions',
      'stores',
    ]),
    format: z.enum(['csv', 'xlsx']),
    filters: z.looseObject({}),
  }),
);

export const ExportSchema = named(
  'Export',
  z.strictObject({
    id: z.uuid(),
    status: z.enum(['queued', 'running', 'ready', 'failed', 'expired']),
    dataset: z.string(),
    format: z.string(),
    rowCount: z.int().nullable().optional(),
    downloadUrl: z.string().nullable().optional(),
    createdAt: z.iso.datetime(),
    filters: z.looseObject({}).optional().meta({ description: 'As asked: from, to, branchIds.' }),
    completedAt: z.iso.datetime().nullable().optional(),
    expiresAt: z.iso
      .datetime()
      .nullable()
      .optional()
      .meta({ description: 'The download link works until then (24 hours).' }),
    requestedByName: z.string().nullable().optional().meta({ description: 'Store list only.' }),
  }),
);

export const PageExportSchema = named(
  'PageExport',
  z.strictObject({
    data: z.array(ExportSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const AuditEntrySchema = named(
  'AuditEntry',
  z.strictObject({
    id: z.uuid(),
    occurredAt: z.iso.datetime(),
    actorName: z.string(),
    actorRole: z.string(),
    action: z.string(),
    targetType: z.string(),
    targetId: z.uuid().nullable().optional(),
    branchId: z.uuid().nullable().optional(),
    before: z.looseObject({}).nullable().optional(),
    after: z.looseObject({}).nullable().optional(),
    reason: z.string().nullable().optional(),
    organisationName: z.string().nullable().optional().meta({
      description: 'Super admin log only: the store, null for platform changes.',
    }),
    ip: z.string().nullable().optional().meta({
      description:
        'Super admin log only: the network the change came from, masked ("102.89.•.•"); null for jobs and entries before 8 Dec 2026.',
    }),
  }),
);

export const AdminAccessEntrySchema = named(
  'AdminAccessEntry',
  z.strictObject({
    id: z.uuid(),
    adminName: z.string(),
    subjectType: z.string().optional(),
    subjectLabel: z.string().nullable().optional().meta({
      description:
        'What was opened: a shopper (name if they consented to this store, else masked number), an order number, or "All shoppers".',
    }),
    reason: z.string(),
    grantedAt: z.iso.datetime(),
  }),
);

export const OrganisationSchema = named(
  'Organisation',
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    legalName: z.string().optional(),
    status: z.enum(['onboarding', 'pilot', 'live', 'paused', 'ended']),
    plan: z.enum(['pilot', 'paid']),
    pilotEndsOn: z.iso.date().nullable().optional(),
    platformFeeBps: z.int(),
    paystackSubaccountCode: z.string().nullable().optional(),
    posMode: z.enum(['api', 'file']).nullable().optional(),
    posConnector: z.string().nullable().optional(),
    branches: z.int().optional(),
    syncHealth: z.string().optional(),
    sales30dKobo: kobo.optional(),
    adoptionPct: z.number().nullable().optional(),
    city: z.string().nullable().optional().meta({ description: 'Where most of its branches are.' }),
    branchesLive: z.int().optional(),
    branchesOnboarding: z.int().optional(),
    syncFailures24h: z.int().optional().meta({
      description: 'POS sync runs and postings that failed in the last 24 hours (gap 78).',
    }),
  }),
);

export const AdminBranchSchema = named(
  'AdminBranch',
  z.strictObject({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    area: z.string(),
    city: z.string(),
    status: z.enum(['onboarding', 'live', 'paused', 'ended']),
    skipaStatus: z.enum(['on', 'off']),
    switchedOffAt: z.iso.datetime().nullable(),
    switchedOffReason: z.string().nullable(),
  }),
);

export const BankSchema = named(
  'Bank',
  z.strictObject({
    code: z.string().meta({ description: 'Paystack bank code, for SubaccountCreate.bankCode.' }),
    name: z.string(),
  }),
);

export const OrganisationCreateSchema = named(
  'OrganisationCreate',
  z.strictObject({
    name: z.string(),
    legalName: z.string(),
    plan: z.enum(['pilot', 'paid']),
    pilotEndsOn: z.iso.date().optional(),
    platformFeeBps: z.int().min(0).max(2000).optional(),
    headOfficeEmail: z.email(),
    headOfficeName: z.string().optional(),
  }),
);

export const OrganisationPatchSchema = named(
  'OrganisationPatch',
  z.strictObject({
    name: z.string().optional(),
    status: z.enum(['onboarding', 'pilot', 'live', 'paused', 'ended']).optional(),
    platformFeeBps: z.int().optional(),
    targetGoLiveOn: z.iso
      .date()
      .nullable()
      .optional()
      .meta({ description: 'Gap 79; null clears.' }),
    itContact: z
      .strictObject({
        name: z.string(),
        email: z.email().optional(),
        phone: z.string().optional().meta({ description: '+234… form.' }),
      })
      .nullable()
      .optional()
      .meta({ description: "The store's IT contact (gap 79); null clears." }),
    skipaLeadUserId: z.uuid().nullable().optional().meta({
      description: 'An active super admin or support agent leading the onboarding; null clears.',
    }),
    reason: z.string(),
  }),
);

export const PlanChangeSchema = named(
  'PlanChange',
  z.strictObject({
    plan: z.enum(['pilot', 'paid']),
    pilotEndsOn: z.iso.date().optional(),
    platformFeeBps: z.int().optional(),
    reason: z.string(),
  }),
);

export const SubaccountCreateSchema = named(
  'SubaccountCreate',
  z.strictObject({
    bankCode: z.string(),
    accountNumber: z.string().regex(new RegExp('^[0-9]{10}$')),
  }),
);

export const BranchCreateSchema = named(
  'BranchCreate',
  z.strictObject({
    code: z.string().regex(new RegExp('^[A-Z]{2,4}$')),
    name: z.string(),
    addressLine: z.string(),
    area: z.string(),
    city: z.string().optional(),
    latitude: z.number().optional(),
    longitude: z.number().optional(),
    phone: z.string().optional(),
    openingHours: z.looseObject({}).optional(),
  }),
);

export const OnboardingChecklistSchema = named(
  'OnboardingChecklist',
  z.strictObject({
    organisationId: z.uuid(),
    steps: z.array(
      z.strictObject({
        key: z.enum([
          'agreement_signed',
          'paystack_subaccount',
          'pos_connected',
          'catalogue_imported',
          'weights_complete',
          'baselines_collected',
          'staff_invited',
          'qr_printed',
          'go_live_approved',
        ]),
        label: z.string(),
        status: z.enum(['done', 'now', 'todo', 'not_applicable']),
        completedAt: z.iso.datetime().nullable().optional(),
        note: z.string().nullable().optional(),
        detail: z.string().nullable().optional().meta({
          description:
            'What Skipa sees behind the step, e.g. "3,920 products · 41 departments mapped" (gap 79).',
        }),
      }),
    ),
    targetGoLiveOn: z.iso.date().nullable().optional(),
    contacts: z
      .strictObject({
        headOffice: z.strictObject({ name: z.string(), email: z.string() }).nullable(),
        it: z
          .strictObject({
            name: z.string(),
            email: z.string().nullable(),
            phone: z.string().nullable(),
          })
          .nullable(),
        skipaLead: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
      })
      .optional(),
    stagingTest: z
      .strictObject({
        status: z.enum(['not_run', 'running', 'failed', 'catalogue_only', 'passed']).meta({
          description:
            'From the last POS catalogue sync and the first sale posted: catalogue_only means the catalogue synced but no sale has reached the POS yet (file mode passes on the sync alone).',
        }),
        lastSyncAt: z.iso.datetime().nullable(),
        productsSeen: z.int().nullable(),
        errorCode: z.string().nullable(),
        firstSalePostedAt: z.iso.datetime().nullable(),
      })
      .optional(),
  }),
);

export const OnboardingStepUpdateSchema = named(
  'OnboardingStepUpdate',
  z.strictObject({
    status: z.enum(['done', 'todo', 'not_applicable']),
    note: z.string().optional(),
  }),
);

export const PersonalDataAccessRequestSchema = named(
  'PersonalDataAccessRequest',
  z.strictObject({
    subjectType: z.enum(['shopper', 'organisation_shoppers', 'order']),
    subjectId: z.uuid().nullable().optional(),
    organisationId: z.uuid().nullable().optional(),
    reason: z.string().min(10),
  }),
);

export const PersonalDataAccessGrantSchema = named(
  'PersonalDataAccessGrant',
  z.strictObject({
    grantToken: z.string().meta({ description: 'Send as X-Skipa-Access-Grant.' }),
    expiresAt: z.iso.datetime(),
  }),
);

export const ShopperAdminSchema = named(
  'ShopperAdmin',
  z.strictObject({
    id: z.uuid(),
    name: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    phoneMasked: z.string(),
    email: z.string().nullable().optional(),
    status: z.enum(['active', 'suspended', 'deleted']),
    receipts: z.int(),
    stars: z.int(),
    storesVisited: z.int().optional(),
    createdAt: z.iso.datetime().optional(),
    lastVisitAt: z.iso.datetime().nullable().optional(),
    totalSpentKobo: kobo.optional().meta({ description: 'Paid orders, refunds not deducted.' }),
    openRefunds: z.int().optional(),
    devices: z.int().optional(),
    privacyNoticeVersion: z.string().nullable().optional(),
    stores: z
      .array(
        z.strictObject({
          organisationId: z.uuid(),
          name: z.string(),
          visits: z.int(),
          spentKobo: kobo,
          lastPaidAt: z.iso.datetime(),
          stars: z.int(),
          sharesProfile: z.boolean(),
        }),
      )
      .nullable()
      .optional()
      .meta({
        description:
          'Detail only, and only with a grant for this shopper (RB-05); null otherwise. Like the name and phone.',
      }),
  }),
);

export const SuspendShopperSchema = named(
  'SuspendShopper',
  z.strictObject({
    reason: z.string().min(10),
  }),
);

export const BillingStatementSchema = named(
  'BillingStatement',
  z.strictObject({
    organisationId: z.uuid(),
    storeName: z.string().optional(),
    month: z.iso.date(),
    settledSalesKobo: kobo,
    feeRateBps: z.int(),
    feeExpectedKobo: kobo,
    feeSplitByPaystackKobo: kobo,
    status: z.enum(['matched', 'mismatch', 'pilot_no_fee']),
  }),
);

export const ReserveSummarySchema = named(
  'ReserveSummary',
  z.strictObject({
    balanceKobo: z.int(),
    lowWaterMarkKobo: kobo,
    entries: z.array(
      z.strictObject({
        id: z.uuid(),
        entryType: z.string(),
        amountKobo: z.int(),
        note: z.string(),
        createdAt: z.iso.datetime(),
      }),
    ),
  }),
);

export const ReserveEntryCreateSchema = named(
  'ReserveEntryCreate',
  z.strictObject({
    entryType: z.enum(['top_up', 'recovery_credit', 'adjustment']),
    amountKobo: z.int(),
    note: z.string(),
  }),
);

export const ReceivableSchema = named(
  'Receivable',
  z.strictObject({
    organisationId: z.uuid(),
    storeName: z.string().optional(),
    balanceKobo: z.int(),
    openItems: z.int().optional(),
    items: z
      .array(
        z.strictObject({
          id: z.uuid(),
          kind: z.enum(['chargeback', 'payment']),
          amountKobo: z.int().meta({ description: 'Signed: + a lost chargeback, − a payment.' }),
          reason: z.string(),
          disputeId: z.uuid().nullable(),
          orderNumber: z.string().nullable(),
          createdAt: z.iso.datetime(),
          recordedByName: z.string().nullable(),
        }),
      )
      .optional()
      .meta({ description: 'The latest 20 chargebacks and payments behind the balance (gap 90).' }),
  }),
);

export const ReceivablePaymentRequestSchema = named(
  'ReceivablePaymentRequest',
  z.strictObject({
    amountKobo: kobo.meta({ description: 'What the store paid; no more than it owes.' }),
    reason: z.string().min(10).max(500).meta({
      description: 'How and when it paid, e.g. the bank transfer reference.',
    }),
  }),
);

export const ReconRunRequestSchema = named(
  'ReconRunRequest',
  z.strictObject({
    date: z.iso.date().meta({ description: 'A day that has ended (WAT).' }),
    organisationId: z.uuid().nullable().optional().meta({
      description: 'One store; otherwise every store with sales or a payout that day.',
    }),
  }),
);

export const ReconRunQueuedSchema = named(
  'ReconRunQueued',
  z.strictObject({
    date: z.iso.date(),
    queued: z.int().meta({ description: 'Stores whose match was queued.' }),
  }),
);

export const FeatureFlagSchema = named(
  'FeatureFlag',
  z.strictObject({
    key: z.string(),
    description: z.string(),
    enabled: z.boolean(),
    rollout: z.strictObject({
      organisationIds: z.array(z.uuid()).optional(),
      branchIds: z.array(z.uuid()).optional(),
      percent: z.int().min(0).max(100).optional(),
    }),
    updatedAt: z.iso.datetime().optional(),
    updatedByName: z.string().nullable().optional().meta({
      description: "Who changed it last; null for Skipa's own setup.",
    }),
  }),
);

export const FeatureFlagPatchSchema = named(
  'FeatureFlagPatch',
  z.strictObject({
    enabled: z.boolean().optional(),
    rollout: z.looseObject({}).optional(),
    reason: z.string(),
  }),
);

export const PlatformSettingsSchema = named(
  'PlatformSettings',
  z.strictObject({
    defaults: z
      .looseObject({
        priceThresholdKobo: kobo.optional(),
        largeBasketItems: z.int().optional(),
        randomCheckRatePct: z.int().optional().meta({ description: '1, 2, 5, 10, 15 or 20.' }),
        weightToleranceBps: z.int().optional(),
        stalePriceHours: z.int().optional(),
      })
      .optional()
      .meta({
        description:
          "What new branches start with (gap 99): any branch setting (these five and the others, e.g. cartMaxItems), each within that setting's own limits. Other keys are stored as numbers. Branches that exist keep their settings.",
      }),
    timeouts: z.looseObject({}).optional(),
    emailDailyReserve: z.int().optional(),
    chargebackReserveLowWaterKobo: kobo.optional(),
  }),
);

export const StandardCategorySchema = named(
  'StandardCategory',
  z.strictObject({
    id: z.uuid(),
    key: z.string(),
    name: z.string(),
    description: z.string().optional(),
    defaultCheckLevel: z.enum(['standard', 'extra']),
    active: z.boolean(),
  }),
);

export const StandardCategoryPatchSchema = named(
  'StandardCategoryPatch',
  z.strictObject({
    name: z.string().min(2).max(60).optional(),
    description: z.string().max(300).optional(),
    defaultCheckLevel: z.enum(['standard', 'extra']).optional(),
    active: z.boolean().optional().meta({
      description: 'false retires it: no new products go in it; those in it keep it.',
    }),
  }),
);

export const UserSummarySchema = named(
  'UserSummary',
  z.strictObject({
    all: z.int(),
    skipaTeam: z.int(),
    liveSessions: z.int().meta({ description: 'People signed in somewhere now.' }),
    pending: z.int(),
    suspended: z.int(),
  }),
);

export const SkipaTeamInviteSchema = named(
  'SkipaTeamInvite',
  z.strictObject({
    name: z.string().min(2).max(80),
    email: z.email().max(254),
    role: z.enum(['super_admin', 'support_agent']),
  }),
);

export const EndSessionsSchema = named(
  'EndSessions',
  z.strictObject({
    reason: z.string().min(10).max(500).meta({ description: 'Kept in the audit log.' }),
  }),
);

export const TemplateSchema = named(
  'Template',
  z.strictObject({
    key: z.string(),
    channel: z.enum(['email', 'sms', 'telegram', 'in_app']),
    version: z.int(),
    subject: z.string().nullable().optional(),
    body: z.string(),
    active: z.boolean(),
    updatedAt: z.iso.datetime().nullable().optional().meta({
      description: 'When this version was saved; null for the version built into Skipa.',
    }),
    updatedByName: z.string().nullable().optional(),
  }),
);

export const TemplateInputSchema = named(
  'TemplateInput',
  z.strictObject({
    subject: z.string().optional(),
    body: z.string(),
    activate: z.boolean().optional(),
  }),
);

export const LoyaltyRulesSchema = named(
  'LoyaltyRules',
  z.strictObject({
    version: z.int(),
    perVisit: z.int(),
    dailyCapPerStore: z.int(),
    bonuses: z.array(z.looseObject({})).optional(),
    tiersEnabled: z.boolean(),
    effectiveFrom: z.iso.datetime().optional(),
  }),
);

export const ErrorSummarySchema = named(
  'ErrorSummary',
  z.strictObject({
    code: z.string(),
    message: z.string(),
    severity: z.enum(['critical', 'high', 'medium', 'low']),
    count: z.int(),
    storeName: z.string().nullable().optional(),
    lastSeenAt: z.iso.datetime(),
    release: z.string().optional(),
    glitchtipUrl: z.string().nullable().optional(),
    organisationId: z.uuid().nullable().optional(),
    browser: z.string().nullable().optional().meta({ description: 'The most common browser.' }),
    resolution: z
      .strictObject({
        release: z.string(),
        resolvedAt: z.iso.datetime(),
        reopened: z.boolean().meta({
          description: 'Seen again after it was resolved, in another release.',
        }),
      })
      .nullable()
      .optional(),
  }),
);

export const ErrorsSummarySchema = named(
  'ErrorsSummary',
  z.strictObject({
    from: z.iso.datetime(),
    sessions: z.int().meta({ description: "Web app sessions (the SDK's session tracking)." }),
    sessionsWithError: z.int(),
    errorRatePct: z.number().nullable().meta({ description: 'Null without sessions.' }),
    errorRateAlertPct: z.number().meta({ description: 'ER-12: raise it above this.' }),
    uptime30dPct: z.number().nullable().meta({
      description: 'Null until the uptime monitor is set up (lead, 8 Dec 2026).',
    }),
    releases: z
      .array(
        z.strictObject({
          release: z.string(),
          firstSeenAt: z.iso.datetime(),
          sessions: z.int(),
          sessionsWithError: z.int(),
          errorRatePct: z.number().nullable(),
          events: z.int().meta({ description: 'Indexed error events in this release.' }),
        }),
      )
      .meta({ description: 'Newest first, at most 10: compare a release with the one before.' }),
    byBrowser: z.array(z.strictObject({ browser: z.string(), events: z.int() })),
  }),
);

export const ErrorEventSchema = named(
  'ErrorEvent',
  z.strictObject({
    id: z.uuid(),
    code: z.string(),
    message: z.string(),
    severity: z.enum(['critical', 'high', 'medium', 'low']),
    app: z.string(),
    release: z.string(),
    environment: z.string(),
    occurredAt: z.iso.datetime(),
    storeName: z.string().nullable(),
    branchName: z.string().nullable(),
    screen: z.string().nullable().meta({ description: 'Screen or API route, scrubbed.' }),
    browser: z.string().nullable(),
    device: z.string().nullable(),
    role: z.string().nullable(),
    requestId: z.string().nullable(),
    glitchtipUrl: z.string().nullable().meta({
      description: 'The event in GlitchTip, with the steps before it (breadcrumbs).',
    }),
    logsUrl: z.string().nullable().meta({ description: 'The request in the API logs (Grafana).' }),
    paystackLogsUrl: z.string().nullable().meta({
      description: "The request's Paystack calls in the API logs (Grafana).",
    }),
    resolution: z
      .strictObject({
        release: z.string(),
        note: z.string().nullable(),
        resolvedAt: z.iso.datetime(),
        resolvedByName: z.string().nullable(),
      })
      .nullable(),
  }),
);

export const ErrorResolveSchema = named(
  'ErrorResolve',
  z.strictObject({
    release: z.string().min(1).max(120).meta({ description: 'The release with the fix.' }),
    note: z.string().max(500).nullable().optional(),
  }),
);

export const SupportSummarySchema = named(
  'SupportSummary',
  z.strictObject({
    from: z.iso.datetime(),
    open: z.int(),
    escalated: z.int().meta({ description: 'Open and escalated to Skipa (HP-13).' }),
    medianFirstReplyMinutes: z.int().nullable(),
    questions: z.int().meta({ description: 'Help chat questions in 30 days.' }),
    chatbotSolvedPct: z.number().nullable().meta({
      description: 'Of those, the share whose answer the shopper said helped.',
    }),
  }),
);

export const AdminTicketDetailSchema = named(
  'AdminTicketDetail',
  z.strictObject({
    ticket: TicketSchema,
    messages: z.array(TicketMessageSchema).meta({ description: 'Internal notes included.' }),
  }),
);

export const ServiceHealthSchema = named(
  'ServiceHealth',
  z.strictObject({
    service: z.string(),
    status: z.enum(['ok', 'warn', 'bad']),
    detail: z.string().optional(),
  }),
);

export const ViewAsRequestSchema = named(
  'ViewAsRequest',
  z.strictObject({
    organisationId: z.uuid(),
    branchId: z.uuid().nullable().optional(),
    reason: z.string().min(10),
  }),
);

export const ViewAsGrantSchema = named(
  'ViewAsGrant',
  z.strictObject({
    token: z.string(),
    expiresAt: z.iso.datetime(),
  }),
);

export const PlatformSwitchSchema = named(
  'PlatformSwitch',
  z.strictObject({
    enabled: z.boolean(),
    reason: z.string().min(10),
    confirmation: z
      .string()
      .meta({ description: "Must equal 'SWITCH OFF SKIPA' to switch off (SA-05)." }),
  }),
);

export const UserAdminSchema = named(
  'UserAdmin',
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    role: z.enum([
      'exit_checker',
      'store_manager',
      'head_office_admin',
      'super_admin',
      'support_agent',
    ]),
    organisationName: z.string().nullable().optional(),
    status: z.string(),
    lastSignInAt: z.iso.datetime().nullable().optional(),
    activeSessions: z.int().optional(),
  }),
);

export const TotpEnrollmentSchema = named(
  'TotpEnrollment',
  z.strictObject({
    otpauthUrl: z.string(),
    secretBase32: z.string(),
  }),
);

export const TotpVerifySchema = named(
  'TotpVerify',
  z.strictObject({
    code: z.string().regex(new RegExp('^[0-9]{6}$')),
  }),
);

export const InviteInfoSchema = named(
  'InviteInfo',
  z.strictObject({
    email: z.string(),
    role: z.enum([
      'exit_checker',
      'store_manager',
      'head_office_admin',
      'super_admin',
      'support_agent',
    ]),
    organisationName: z.string().nullable(),
    status: z.enum(['pending', 'accepted', 'cancelled', 'expired']),
  }),
);

export const SessionInfoSchema = named(
  'SessionInfo',
  z.strictObject({
    id: z.uuid(),
    surface: z.string(),
    createdAt: z.iso.datetime(),
    lastSeenAt: z.iso.datetime(),
    userAgent: z.string().nullable().optional(),
    current: z.boolean(),
  }),
);

export const RealtimeEventSchema = named(
  'RealtimeEvent',
  z.strictObject({
    id: z.string(),
    type: z.enum([
      'order.updated',
      'receipt.issued',
      'exit.check_recorded',
      'exit.device_status',
      'refund.updated',
      'ticket.message',
      'ticket.updated',
      'alert.raised',
      'live.counters',
      'branch.status',
      'catalogue.updated',
      'platform.switched',
    ]),
    at: z.iso.datetime(),
    data: z.looseObject({}),
  }),
);

export const HealthSchema = named(
  'Health',
  z.strictObject({
    status: z.enum(['ok', 'degraded', 'down']),
    checks: z.looseObject({}).optional(),
    release: z.string().optional(),
  }),
);

export const PageReceiptListItemSchema = named(
  'PageReceiptListItem',
  z.strictObject({
    data: z.array(ReceiptListItemSchema),
    nextCursor: z.string().nullable(),
    totals: z.strictObject({ count: z.int(), totalKobo: kobo }).optional().meta({
      description: 'Store list, first page only: every receipt the filters match (all pages).',
    }),
  }),
);

export const PageTicketSchema = named(
  'PageTicket',
  z.strictObject({
    data: z.array(TicketSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageAlertSchema = named(
  'PageAlert',
  z.strictObject({
    data: z.array(AlertSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageExitCheckSchema = named(
  'PageExitCheck',
  z.strictObject({
    data: z.array(ExitCheckSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageRefundSchema = named(
  'PageRefund',
  z.strictObject({
    data: z.array(RefundSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageDisputeSchema = named(
  'PageDispute',
  z.strictObject({
    data: z.array(DisputeSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageProductSchema = named(
  'PageProduct',
  z.strictObject({
    data: z.array(ProductSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageReconItemSchema = named(
  'PageReconItem',
  z.strictObject({
    data: z.array(ReconItemSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageShopperForStoreSchema = named(
  'PageShopperForStore',
  z.strictObject({
    data: z.array(ShopperForStoreSchema),
    nextCursor: z.string().nullable(),
    summary: z
      .strictObject({
        shoppers: z.int(),
        newThisWeek: z.int().meta({ description: 'First paid visit in the last 7 days.' }),
        repeat30dPct: z
          .int()
          .nullable()
          .meta({ description: 'Of shoppers seen in 30 days, the share who came back.' }),
        starsIssuedThisMonth: z.int(),
        avgVisits90d: z.number().nullable().meta({ description: 'One decimal place.' }),
        byStars: z.array(
          z.strictObject({
            range: z.string().meta({ description: 'Pass it as starRange to filter.' }),
            shoppers: z.int(),
          }),
        ),
      })
      .optional()
      .meta({ description: 'On the first page only (no cursor), for every shopper in view.' }),
  }),
);

export const PageAuditEntrySchema = named(
  'PageAuditEntry',
  z.strictObject({
    data: z.array(AuditEntrySchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageAdminAccessEntrySchema = named(
  'PageAdminAccessEntry',
  z.strictObject({
    data: z.array(AdminAccessEntrySchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageOrganisationSchema = named(
  'PageOrganisation',
  z.strictObject({
    data: z.array(OrganisationSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageShopperAdminSchema = named(
  'PageShopperAdmin',
  z.strictObject({
    data: z.array(ShopperAdminSchema),
    nextCursor: z.string().nullable(),
  }),
);

export const PageUserAdminSchema = named(
  'PageUserAdmin',
  z.strictObject({
    data: z.array(UserAdminSchema),
    nextCursor: z.string().nullable(),
  }),
);
