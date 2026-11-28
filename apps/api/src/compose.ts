// Wires modules from configuration. server.ts uses it with the real config; integration tests use
// it with a test config, so both run the same object graph.
import type { FastifyInstance } from 'fastify';

import { ServerAnalytics } from './modules/analytics/service.ts';
import { identityRoutes } from './modules/identity/routes.ts';
import { IdentityService, type RegistrationClaims } from './modules/identity/service.ts';
import { NotificationsService } from './modules/notifications/service.ts';
import type { AuthDeps } from './platform/auth.ts';
import type { Config } from './platform/config.ts';
import { PiiCrypto } from './platform/crypto.ts';
import type { Database } from './platform/db.ts';
import type { Logger } from './platform/logger.ts';
import type { Enqueuer } from './platform/queue.ts';
import { Counters } from './platform/rate-limit.ts';
import { DeviceTokens, SignedTokens } from './platform/tokens.ts';

export type ModuleConfig = Pick<
  Config,
  | 'RELEASE'
  | 'OTP_PEPPER'
  | 'OTP_DEV_FIXED_CODE'
  | 'DEVICE_TOKEN_SECRET'
  | 'REGISTRATION_TOKEN_SECRET'
  | 'PII_ENCRYPTION_KEY'
  | 'PII_HMAC_KEY'
  | 'TOTP_ENCRYPTION_KEY'
>;

export interface Modules {
  auth: AuthDeps;
  identity: IdentityService;
  notifications: NotificationsService;
  routes: (app: FastifyInstance) => Promise<void>;
}

export function composeModules(deps: {
  config: ModuleConfig;
  db: Database;
  queue: Enqueuer;
  logger: Logger;
  now?: () => Date;
}): Modules {
  const { config, db, logger } = deps;
  const crypto = new PiiCrypto(config.PII_ENCRYPTION_KEY, config.PII_HMAC_KEY);
  const notifications = new NotificationsService({ queue: deps.queue, crypto });
  const analytics = new ServerAnalytics({ logger, release: config.RELEASE });
  const deviceTokens = new DeviceTokens(config.DEVICE_TOKEN_SECRET);
  const identity = new IdentityService({
    db,
    crypto,
    totpCrypto: new PiiCrypto(config.TOTP_ENCRYPTION_KEY, config.PII_HMAC_KEY),
    notifications,
    analytics,
    counters: new Counters(db.platform, Buffer.from(config.PII_HMAC_KEY, 'base64')),
    deviceTokens,
    registrationTokens: new SignedTokens<RegistrationClaims>(
      config.REGISTRATION_TOKEN_SECRET,
      'shopper-registration',
    ),
    otpPepper: Buffer.from(config.OTP_PEPPER, 'base64'),
    devFixedCode: config.OTP_DEV_FIXED_CODE,
    logger,
    ...(deps.now && { now: deps.now }),
  });

  return {
    auth: { devices: deviceTokens, sessions: { resolve: (hash) => identity.resolveSession(hash) } },
    identity,
    notifications,
    routes: async (app) => {
      await app.register(identityRoutes(identity));
    },
  };
}
