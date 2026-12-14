// Wires modules from configuration. server.ts uses it with the real config; integration tests use
// it with a test config, so both run the same object graph.
import type { FastifyInstance } from 'fastify';

import { analyticsRoutes } from './modules/analytics/routes.ts';
import { reportRoutes } from './modules/reports/routes.ts';
import { StoreAdmin } from './modules/tenancy/admin.ts';
import { auditRoutes } from './modules/audit/routes.ts';
import { transactionRoutes } from './modules/transactions/routes.ts';
import { exportRoutes } from './modules/exports/routes.ts';
import { ExportsService } from './modules/exports/service.ts';
import { brandingRoutes } from './modules/branding/routes.ts';
import { BrandingService } from './modules/branding/service.ts';
import { LocalAssetStore } from './integrations/storage/local.ts';
import type { AssetStore } from './integrations/storage/types.ts';
import { monitoringRoutes } from './modules/monitoring/routes.ts';
import { MonitoringService, type Forward } from './modules/monitoring/service.ts';
import { privacyRoutes } from './modules/privacy/routes.ts';
import { PrivacyService } from './modules/privacy/service.ts';
import { TransactionsService } from './modules/transactions/service.ts';
import { AuditService } from './modules/audit/service.ts';
import { PeopleAdmin } from './modules/identity/admin.ts';
import { peopleAdminRoutes } from './modules/identity/admin-routes.ts';
import { storeAdminRoutes } from './modules/tenancy/admin-routes.ts';
import { ReportsService } from './modules/reports/service.ts';
import { AnalyticsService, ServerAnalytics } from './modules/analytics/service.ts';
import { identityRoutes } from './modules/identity/routes.ts';
import { staffRoutes } from './modules/identity/staff-routes.ts';
import { StaffService } from './modules/identity/staff-service.ts';
import { IdentityService, type RegistrationClaims } from './modules/identity/service.ts';
import { catalogueRoutes } from './modules/catalogue/routes.ts';
import { CatalogueService } from './modules/catalogue/service.ts';
import { stagingProductRoutes } from './modules/catalogue/staging-products.ts';
import { paymentsRoutes, paystackWebhookRoutes } from './modules/payments/routes.ts';
import { PaymentsService } from './modules/payments/service.ts';
import { exitRoutes } from './modules/exit/routes.ts';
import { ExitService } from './modules/exit/service.ts';
import { posPushRoutes, posRoutes } from './modules/pos/routes.ts';
import { disputeRoutes } from './modules/disputes/routes.ts';
import { DisputesService } from './modules/disputes/service.ts';
import { refundRoutes } from './modules/refunds/routes.ts';
import { RefundsService } from './modules/refunds/service.ts';
import { starsRoutes } from './modules/stars/routes.ts';
import { StarsService } from './modules/stars/service.ts';
import { supportRoutes } from './modules/support/routes.ts';
import { SupportService } from './modules/support/service.ts';
import { receiptRoutes } from './modules/receipts/routes.ts';
import { ReceiptsService } from './modules/receipts/service.ts';
import { streamRoutes, type StreamTicketClaims } from './modules/realtime/routes.ts';
import { PosService } from './modules/pos/service.ts';
import { reconRoutes } from './modules/recon/routes.ts';
import { ReconService } from './modules/recon/service.ts';
import { DeliveryReports } from './modules/notifications/reports.ts';
import { NotificationsService } from './modules/notifications/service.ts';
import { emailAssetRoutes, emailAssetsUrl } from './modules/notifications/email-assets.ts';
import { notificationRoutes } from './modules/notifications/routes.ts';
import { DailySummary } from './modules/notifications/summary.ts';
import { shoppingRoutes } from './modules/shopping/routes.ts';
import { ShoppingService } from './modules/shopping/service.ts';
import { tourRoutes } from './modules/tours/routes.ts';
import { ToursService } from './modules/tours/service.ts';
import { tenancyRoutes } from './modules/tenancy/routes.ts';
import { TenancyService } from './modules/tenancy/service.ts';
import { deliveryWebhookRoutes } from './modules/notifications/webhooks.ts';
import { FakePaystack } from './integrations/paystack/fake.ts';
import { PaystackHttp } from './integrations/paystack/http.ts';
import type { PaystackApi } from './integrations/paystack/types.ts';
import { createRegistry, type ConnectorRegistry } from './integrations/pos/registry.ts';
import type { AuthDeps } from './platform/auth.ts';
import type { Config } from './platform/config.ts';
import { PiiCrypto } from './platform/crypto.ts';
import type { Database } from './platform/db.ts';
import type { Logger } from './platform/logger.ts';
import type { Enqueuer } from './platform/queue.ts';
import { ExitTokens } from './platform/exit-tokens.ts';
import type { ErrorIndex } from './platform/error-index.ts';
import { Counters } from './platform/rate-limit.ts';
import type { RealtimeHub } from './platform/realtime.ts';
import { DeviceTokens, SignedTokens } from './platform/tokens.ts';

export type ModuleConfig = Pick<
  Config,
  | 'RELEASE'
  | 'PUBLIC_API_URL'
  | 'APP_ENV'
  | 'OTP_PEPPER'
  | 'OTP_DEV_FIXED_CODE'
  | 'OTP_TEST_CODE'
  | 'DEVICE_TOKEN_SECRET'
  | 'REGISTRATION_TOKEN_SECRET'
  | 'PII_ENCRYPTION_KEY'
  | 'PII_HMAC_KEY'
  | 'TOTP_ENCRYPTION_KEY'
  | 'RESEND_WEBHOOK_SECRET'
  | 'SMS_WEBHOOK_SECRET'
  | 'SHOPPER_APP_URL'
  | 'R2_PUBLIC_BASE_URL'
  | 'STORE_APP_URL'
  | 'EXIT_APP_URL'
  | 'ADMIN_APP_URL'
  | 'FILES_DIR'
  | 'PAYSTACK_SECRET_KEY'
  | 'PAYSTACK_PUBLIC_KEY'
  | 'PAYSTACK_BASE_URL'
  | 'PAYSTACK_CALLBACK_URL'
  | 'PAYMENT_EMAIL_DOMAIN'
  | 'EXIT_TOKEN_SIGNING_KEYS'
>;

export interface Modules {
  auth: AuthDeps;
  identity: IdentityService;
  staff: StaffService;
  tenancy: TenancyService;
  catalogue: CatalogueService;
  pos: PosService;
  recon: ReconService;
  insights: AnalyticsService;
  reporting: ReportsService;
  storeAdmin: StoreAdmin;
  exports: ExportsService;
  privacy: PrivacyService;
  monitoring: MonitoringService;
  branding: BrandingService;
  shopping: ShoppingService;
  payments: PaymentsService;
  receipts: ReceiptsService;
  refunds: RefundsService;
  disputes: DisputesService;
  support: SupportService;
  stars: StarsService;
  exit: ExitService;
  tours: ToursService;
  notifications: NotificationsService;
  summary: DailySummary;
  routes: (app: FastifyInstance) => Promise<void>;
}

export function composeModules(deps: {
  config: ModuleConfig;
  db: Database;
  queue: Enqueuer;
  logger: Logger;
  now?: () => Date;
  /** Tests may pass their own connectors; otherwise the built-in ones (AD §6.7). */
  connectors?: ConnectorRegistry;
  /** Tests pass a FakePaystack they control. */
  paystack?: PaystackApi;
  /** The API process's real-time hub; without it /v1/stream answers 500. */
  hub?: RealtimeHub;
  /** Where brand images go (BR-05): R2 in staging and production; local disk otherwise. */
  assets?: AssetStore;
  /** Errors screen and Sentry tunnel settings (ER-01, ER-11); tests pass their own forward. */
  monitoring?: {
    frontendDsns?: readonly string[];
    glitchtipUrl?: string | undefined;
    grafanaUrl?: string | undefined;
    errorIndex?: ErrorIndex | undefined;
    forward?: Forward;
  };
}): Modules {
  const { config, db, logger } = deps;
  const crypto = new PiiCrypto(config.PII_ENCRYPTION_KEY, config.PII_HMAC_KEY);
  const notifications = new NotificationsService({
    queue: deps.queue,
    crypto,
    db,
    emailAssetsUrl: emailAssetsUrl(config.PUBLIC_API_URL),
    ...(deps.now && { now: deps.now }),
  });
  const analytics = new ServerAnalytics({ logger, release: config.RELEASE });
  const deviceTokens = new DeviceTokens(config.DEVICE_TOKEN_SECRET);
  const counters = new Counters(db.platform, Buffer.from(config.PII_HMAC_KEY, 'base64'));
  const identity = new IdentityService({
    db,
    crypto,
    totpCrypto: new PiiCrypto(config.TOTP_ENCRYPTION_KEY, config.PII_HMAC_KEY),
    notifications,
    analytics,
    counters,
    deviceTokens,
    registrationTokens: new SignedTokens<RegistrationClaims>(
      config.REGISTRATION_TOKEN_SECRET,
      'shopper-registration',
    ),
    otpPepper: Buffer.from(config.OTP_PEPPER, 'base64'),
    devFixedCode: config.OTP_DEV_FIXED_CODE,
    testCode: config.OTP_TEST_CODE,
    logger,
    ...(deps.now && { now: deps.now }),
  });

  const staff = new StaffService({
    db,
    crypto,
    notifications,
    analytics,
    counters,
    logger,
    storeAppUrl: config.STORE_APP_URL,
    exitAppUrl: config.EXIT_APP_URL,
    adminAppUrl: config.ADMIN_APP_URL,
    ...(deps.now && { now: deps.now }),
  });
  const tenancy = new TenancyService({
    db,
    crypto,
    analytics,
    shopperAppUrl: config.SHOPPER_APP_URL,
    assetsBaseUrl: config.R2_PUBLIC_BASE_URL,
    ...(deps.now && { now: deps.now }),
  });
  const catalogue = new CatalogueService({
    db,
    queue: deps.queue,
    crypto,
    logger,
    filesDir: config.FILES_DIR,
    ...(deps.now && { now: deps.now }),
  });
  const pos = new PosService({
    db,
    queue: deps.queue,
    crypto,
    logger,
    catalogue,
    notifications,
    identity,
    connectors: deps.connectors ?? createRegistry({ includeMock: config.APP_ENV !== 'production' }),
    filesDir: config.FILES_DIR,
    storeAppUrl: config.STORE_APP_URL,
    ...(deps.now && { now: deps.now }),
  });
  const shopping = new ShoppingService({
    db,
    tenancy,
    catalogue,
    analytics,
    logger,
    ...(deps.now && { now: deps.now }),
  });
  const exitTokens = new ExitTokens(config.EXIT_TOKEN_SIGNING_KEYS);
  const receipts = new ReceiptsService({
    db,
    tenancy,
    identity,
    notifications,
    exitTokens,
    shopperAppUrl: config.SHOPPER_APP_URL,
    ...(deps.now && { now: deps.now }),
  });
  const exit = new ExitService({
    db,
    tenancy,
    receipts,
    notifications,
    analytics,
    exitTokens,
    identity,
    logger,
    ...(deps.now && { now: deps.now }),
  });
  const paystack = deps.paystack ?? paystackFor(config, logger);
  const payments = new PaymentsService({
    db,
    tenancy,
    catalogue,
    shopping,
    analytics,
    queue: deps.queue,
    receipts,
    exit,
    pos,
    notifications,
    paystack,
    logger,
    callbackUrl: config.PAYSTACK_CALLBACK_URL,
    paymentEmailDomain: config.PAYMENT_EMAIL_DOMAIN,
    ...(deps.now && { now: deps.now }),
  });
  exit.orders = payments;
  const refunds = new RefundsService({
    db,
    tenancy,
    identity,
    receipts,
    payments,
    pos,
    notifications,
    analytics,
    logger,
    storeAppUrl: config.STORE_APP_URL,
    shopperAppUrl: config.SHOPPER_APP_URL,
    ...(deps.now && { now: deps.now }),
  });
  receipts.refunds = refunds;
  const disputes = new DisputesService({
    db,
    payments,
    receipts,
    exit,
    refunds,
    tenancy,
    identity,
    notifications,
    pos,
    paystack,
    queue: deps.queue,
    logger,
    filesDir: config.FILES_DIR,
    storeAppUrl: config.STORE_APP_URL,
    paymentEmailDomain: config.PAYMENT_EMAIL_DOMAIN,
    ...(deps.now && { now: deps.now }),
  });
  payments.disputes = disputes;
  const stars = new StarsService({
    db,
    payments,
    exit,
    identity,
    analytics,
    queue: deps.queue,
    logger,
    ...(deps.now && { now: deps.now }),
  });
  exit.stars = stars;
  refunds.stars = stars;
  disputes.stars = stars;
  identity.stars = stars;
  const support = new SupportService({
    db,
    tenancy,
    identity,
    payments,
    receipts,
    refunds,
    notifications,
    analytics,
    logger,
    storeAppUrl: config.STORE_APP_URL,
    shopperAppUrl: config.SHOPPER_APP_URL,
    ...(deps.now && { now: deps.now }),
  });
  const recon = new ReconService({
    db,
    queue: deps.queue,
    paystack,
    notifications,
    identity,
    pos,
    crypto,
    logger,
    storeAppUrl: config.STORE_APP_URL,
    ...(deps.now && { now: deps.now }),
  });
  const exports = new ExportsService({
    db,
    queue: deps.queue,
    crypto,
    logger,
    filesDir: config.FILES_DIR,
    now: deps.now,
  });
  const assets = deps.assets ?? new LocalAssetStore(config.FILES_DIR);
  const branding = new BrandingService({
    db,
    crypto,
    logger,
    assets,
    assetsBaseUrl: config.R2_PUBLIC_BASE_URL,
    analytics,
    identity,
    notifications,
    storeAppUrl: config.STORE_APP_URL,
    now: deps.now,
  });
  const monitoring = new MonitoringService({
    db,
    logger,
    release: config.RELEASE,
    breaker: payments.availability,
    frontendDsns: deps.monitoring?.frontendDsns ?? [],
    glitchtipUrl: deps.monitoring?.glitchtipUrl,
    grafanaUrl: deps.monitoring?.grafanaUrl,
    errorIndex: deps.monitoring?.errorIndex,
    ...(deps.monitoring?.forward && { forward: deps.monitoring.forward }),
    alerts: notifications,
    now: deps.now,
  });
  const privacy = new PrivacyService({
    db,
    crypto,
    logger,
    filesDir: config.FILES_DIR,
    alerts: notifications,
    exports,
    labels: identity,
    now: deps.now,
  });
  const storeAdmin = new StoreAdmin({
    db,
    paystack,
    staff,
    pos,
    tenancy,
    queue: deps.queue,
    logger,
    now: deps.now,
  });
  const reporting = new ReportsService({
    db,
    queue: deps.queue,
    notifications,
    identity,
    logger,
    storeAppUrl: config.STORE_APP_URL,
    now: deps.now,
  });
  const insights = new AnalyticsService({
    db,
    logger,
    now: deps.now,
    platform: tenancy,
    identity,
  });
  const tours = new ToursService({ db, ...(deps.now && { now: deps.now }) });
  const reports = new DeliveryReports({
    db,
    crypto,
    logger,
    // Africa's Talking is the primary SMS provider whenever a real provider is used (AD §6.9).
    primarySms: 'africastalking',
    ...(deps.now && { now: deps.now }),
  });

  return {
    auth: { devices: deviceTokens, sessions: { resolve: (hash) => identity.resolveSession(hash) } },
    identity,
    staff,
    tenancy,
    catalogue,
    pos,
    recon,
    insights,
    reporting,
    storeAdmin,
    exports,
    privacy,
    monitoring,
    branding,
    shopping,
    payments,
    receipts,
    refunds,
    disputes,
    support,
    stars,
    exit,
    tours,
    notifications,
    summary: new DailySummary({
      db,
      queue: deps.queue,
      notifications,
      identity,
      logger,
      storeAppUrl: config.STORE_APP_URL,
      now: deps.now,
    }),
    routes: async (app) => {
      await app.register(identityRoutes(identity));
      await app.register(staffRoutes(staff));
      await app.register(tenancyRoutes(tenancy));
      await app.register(catalogueRoutes(catalogue));
      // TEMPORARY: products for people testing on staging. The route does not exist in production.
      if (config.APP_ENV !== 'production') await app.register(stagingProductRoutes(catalogue));
      await app.register(posRoutes(pos));
      await app.register(reconRoutes(recon));
      await app.register(analyticsRoutes(insights));
      await app.register(reportRoutes(reporting));
      await app.register(storeAdminRoutes({ admin: storeAdmin, catalogue, staff }));
      await app.register(peopleAdminRoutes(new PeopleAdmin({ db, crypto, logger, now: deps.now })));
      await app.register(auditRoutes(new AuditService({ db, labels: identity })));
      await app.register(exportRoutes(exports));
      await app.register(privacyRoutes(privacy));
      await app.register(monitoringRoutes(monitoring));
      await app.register(
        brandingRoutes(
          branding,
          // Local development serves uploaded images itself; staging and production use R2.
          assets instanceof LocalAssetStore && config.APP_ENV !== 'production' ? assets : undefined,
        ),
      );
      await app.register(
        transactionRoutes(
          new TransactionsService({
            db,
            receipts,
            payments,
            exit,
            refunds,
            disputes,
            identity,
            tenancy,
            now: deps.now,
          }),
        ),
      );
      await app.register(notificationRoutes(notifications));
      await app.register(emailAssetRoutes);
      await app.register(shoppingRoutes(shopping));
      await app.register(paymentsRoutes(payments, config.SHOPPER_APP_URL));
      await app.register(paystackWebhookRoutes(payments));
      await app.register(posPushRoutes(pos));
      await app.register(receiptRoutes(receipts));
      await app.register(refundRoutes(refunds));
      await app.register(disputeRoutes(disputes));
      await app.register(supportRoutes(support));
      await app.register(starsRoutes(stars));
      await app.register(exitRoutes(exit));
      await app.register(
        streamRoutes({
          hub: deps.hub,
          payments,
          shopping,
          tenancy,
          tickets: new SignedTokens<StreamTicketClaims>(
            config.DEVICE_TOKEN_SECRET,
            'stream-ticket',
          ),
          ...(deps.now && { now: deps.now }),
        }),
      );
      await app.register(tourRoutes(tours));
      await app.register(
        deliveryWebhookRoutes(reports, {
          resend: config.RESEND_WEBHOOK_SECRET,
          sms: config.SMS_WEBHOOK_SECRET,
        }),
      );
    },
  };
}

/**
 * Paystack with the configured keys. Without keys (local and test only: config refuses to start a
 * deployed environment without them) an in-memory fake stands in.
 */
function paystackFor(config: ModuleConfig, logger: Logger): PaystackApi {
  if (config.PAYSTACK_SECRET_KEY !== undefined && config.PAYSTACK_PUBLIC_KEY !== undefined)
    return new PaystackHttp({
      secretKey: config.PAYSTACK_SECRET_KEY,
      publicKey: config.PAYSTACK_PUBLIC_KEY,
      baseUrl: config.PAYSTACK_BASE_URL,
      logger,
    });
  if (config.APP_ENV === 'staging' || config.APP_ENV === 'production')
    throw new Error('Paystack keys are required when deployed');
  return new FakePaystack();
}
