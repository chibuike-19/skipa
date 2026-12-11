// Identity (AD §6.3): devices, one-time codes, shopper registration, sessions, the super admin
// second step and the shopper profile. Codes go by SMS to shoppers and by email to every staff
// role (AD-03, AD-04). All identity reads run on the platform role: they happen before the
// caller's organisation scope is known, and none of these tables is organisation-scoped by RLS.
import { createHash, randomBytes } from 'node:crypto';

import {
  isPlatformRole,
  permissionsFor,
  surfaceForRole,
  type Role,
  type StaffSurface,
} from '@skipa/domain/rbac';
import { formatWatDate, formatWatTime } from '@skipa/domain/time';

import type { ResolvedSession, StaffIdentity, Surface } from '../../platform/auth.ts';
import {
  maskEmail,
  maskPhone,
  normaliseNigerianPhone,
  type PiiCrypto,
} from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { uuidv7 } from '../../platform/ids.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Counters } from '../../platform/rate-limit.ts';
import {
  hashOtp,
  hashToken,
  newOtpCode,
  newSessionToken,
  sameHash,
  type DeviceTokens,
  type SignedTokens,
} from '../../platform/tokens.ts';
import { newTotpSecret, otpauthUrl, base32Encode, verifyTotp } from '../../platform/totp.ts';
import type { ServerAnalytics } from '../analytics/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import * as repo from './repo.ts';
import { shopperLabel } from './shopper-label.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Idle and absolute session lifetimes per app (AD §6.3, SA-01, RB-06). */
export const SESSION_POLICY: Record<Surface, { idleMs: number; absoluteMs: number }> = {
  shopper: { idleMs: 90 * DAY, absoluteMs: 365 * DAY },
  exit: { idleMs: 12 * HOUR, absoluteMs: 24 * HOUR },
  store: { idleMs: 8 * HOUR, absoluteMs: 7 * DAY },
  admin: { idleMs: 30 * MINUTE, absoluteMs: 12 * HOUR },
};

export const OTP_POLICY = {
  ttlMs: 10 * MINUTE,
  resendAfterMs: 30_000,
  sendsPerDestination: 5,
  sendWindowMs: 15 * MINUTE,
  sendsPerIp: 20,
  ipWindowMs: HOUR,
  wrongCodesBeforeLock: 5,
  lockMs: 15 * MINUTE,
  registrationTtlMs: 15 * MINUTE,
} as const;

export const SECOND_STEP_FLAG = 'superadmin_second_step';

export interface RegistrationClaims {
  /** Phone, AES-256-GCM (context "registration"), base64. */
  p: string;
  /** Device the code was verified on. */
  d: string;
}

export interface ClientInfo {
  surface?: Surface | undefined;
  version?: string | undefined;
  deviceId?: string | undefined;
  ip: string;
  userAgent: string | null;
}

export interface IssuedSession {
  token: string;
  expiresAt: Date;
  /** Cookie lifetime: the absolute expiry (the idle window slides). */
  cookieExpiresAt: Date;
  surface: Surface;
  secondStepRequired?: boolean;
}

export type VerifyResult =
  | { kind: 'session'; session: IssuedSession }
  | { kind: 'registration'; token: string; expiresAt: Date };

export interface IdentityDeps {
  db: Database;
  crypto: PiiCrypto;
  /** AES-256-GCM with TOTP_ENCRYPTION_KEY, for second-step secrets. */
  totpCrypto: PiiCrypto;
  notifications: NotificationsService;
  analytics: ServerAnalytics;
  counters: Counters;
  deviceTokens: DeviceTokens;
  registrationTokens: SignedTokens<RegistrationClaims>;
  otpPepper: Buffer;
  /** Local development only (config refuses it elsewhere). */
  devFixedCode?: string | undefined;
  /** Staging only (config refuses it elsewhere): the code for test destinations, see below. */
  testCode?: string | undefined;
  logger: Logger;
  now?: () => Date;
}

type Purpose = 'shopper_register' | 'shopper_sign_in' | 'staff_sign_in' | 'admin_sign_in';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The seeded accounts, which no real person can own: emails under the reserved `.test` top-level
 * domain (RFC 2606) and the seed's fictional +234 809 999 0xxx shopper numbers. On staging they
 * take OTP_TEST_CODE, and nothing is sent to them, so automated journeys can sign in.
 */
export function isTestDestination(destination: string): boolean {
  return /\.test$/.test(destination) || /^\+2348099990\d{3}$/.test(destination);
}

function b64(buffer: Buffer) {
  return buffer.toString('base64url');
}

export class IdentityService {
  /** Guest stars claimed at registration (ST-07); attached once the stars module exists. */
  stars:
    | { claimGuestIn(tx: Tx, shopperId: string, deviceId: string, now: Date): Promise<number> }
    | undefined;

  private readonly deps: IdentityDeps;
  private readonly now: () => Date;

  constructor(deps: IdentityDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  private ipHash(ip: string) {
    return this.deps.crypto.lookupKey('ip', ip);
  }

  // ---- devices ---------------------------------------------------------------------------------

  async registerDevice(input: {
    platform: 'web' | 'ios' | 'android';
    appVersion: string;
    browser?: string | undefined;
  }) {
    const deviceId = await this.deps.db.withPlatformTx((tx) =>
      repo.insertDevice(tx, {
        platform: input.platform,
        appVersion: input.appVersion.slice(0, 64),
        browser: input.browser?.slice(0, 64) ?? null,
      }),
    );
    return { deviceId, deviceToken: this.deps.deviceTokens.issue(deviceId) };
  }

  // ---- one-time codes --------------------------------------------------------------------------

  async requestCode(
    input: {
      destination: string;
      purpose: Purpose;
      surface?: StaffSurface | undefined;
      inviteToken?: string | undefined;
    },
    client: ClientInfo,
  ) {
    const deviceId = client.deviceId;
    if (deviceId === undefined)
      throw new AppError('AUTH-001', { message: 'device token required' });
    const now = this.now();
    const { counters } = this.deps;

    const ipCount = await counters.hit(`otp-ip|${client.ip}`, OTP_POLICY.ipWindowMs);
    if (ipCount > OTP_POLICY.sendsPerIp)
      throw new AppError('SYS-429', { message: 'code requests per IP exceeded' });

    const shopper = input.purpose === 'shopper_register' || input.purpose === 'shopper_sign_in';
    let destination: string;
    let destinationHmac: Buffer;
    let destinationMasked: string;
    if (shopper) {
      const phone = normaliseNigerianPhone(input.destination);
      if (phone === undefined)
        throw new AppError('SYS-400', {
          message: 'destination must be a Nigerian mobile number (+234)',
        });
      destination = phone;
      destinationHmac = this.deps.crypto.lookupKey('phone', phone);
      destinationMasked = maskPhone(phone);
    } else {
      const email = input.destination.trim().toLowerCase();
      if (!EMAIL.test(email) || email.length > 254)
        throw new AppError('SYS-400', { message: 'destination must be an email address' });
      destination = email;
      destinationHmac = this.deps.crypto.lookupKey('email', email);
      destinationMasked = maskEmail(email);
    }

    const destKey = b64(destinationHmac);
    if ((await counters.peek(`otp-wrong|${destKey}`)) >= OTP_POLICY.wrongCodesBeforeLock)
      throw new AppError('AUTH-004', { message: 'destination locked after wrong codes' });
    const sends = await counters.hit(`otp-send|${destKey}`, OTP_POLICY.sendWindowMs);
    if (sends > OTP_POLICY.sendsPerDestination)
      throw new AppError('SYS-429', { message: 'code requests per destination exceeded' });

    const id = uuidv7(now.getTime());
    const testCode =
      this.deps.testCode !== undefined && isTestDestination(destination)
        ? this.deps.testCode
        : undefined;
    const code = this.deps.devFixedCode ?? testCode ?? newOtpCode();

    await this.deps.db.withPlatformTx(async (tx) => {
      let userId: string | null = null;
      let inviteId: string | null = null;
      let send = shopper;
      if (!shopper) {
        const target = await this.staffTarget(tx, destination, input, now);
        if (target) {
          userId = target.userId;
          inviteId = target.inviteId;
          send = true;
        }
      }
      // Unknown staff emails get the same answer and a challenge no code can pass, so the
      // response does not reveal who has an account.
      const codeHash = hashOtp(this.deps.otpPepper, id, send ? code : b64(randomBytes(16)));
      await repo.insertChallenge(tx, {
        id,
        channel: shopper ? 'sms' : 'email',
        purpose: input.purpose,
        destinationHmac,
        destinationMasked,
        destinationEnc:
          input.purpose === 'shopper_register'
            ? this.deps.crypto.encrypt(destination, `otp:${id}`)
            : null,
        codeHash,
        expiresAt: new Date(now.getTime() + OTP_POLICY.ttlMs),
        deviceId,
        ipHash: this.ipHash(client.ip),
        inviteId,
        userId,
      });
      if (!send) return;
      if (testCode !== undefined) {
        this.deps.logger.info(
          { event: 'otp.test_code', purpose: input.purpose, destinationMasked },
          'test destination: code not sent (OTP_TEST_CODE)',
        );
        return;
      }
      const common = {
        to: destination,
        destinationMasked,
        params: { code },
        related: { type: 'otp_challenge', id },
      };
      if (shopper) {
        await this.deps.notifications.sendSms(tx, {
          ...common,
          templateKey: 'shopper_code',
          recipient: { type: 'guest', id: null },
        });
      } else {
        await this.deps.notifications.sendEmail(tx, {
          ...common,
          templateKey: input.purpose === 'admin_sign_in' ? 'admin_code' : 'staff_code',
          recipient: { type: 'user', id: userId },
          priority: 'critical',
        });
      }
    });

    return {
      challengeId: id,
      destinationMasked,
      expiresAt: new Date(now.getTime() + OTP_POLICY.ttlMs),
      resendAfter: new Date(now.getTime() + OTP_POLICY.resendAfterMs),
    };
  }

  /** Which staff user a sign-in code may go to, or undefined (no email is sent). */
  private async staffTarget(
    tx: Tx,
    email: string,
    input: {
      purpose: Purpose;
      surface?: StaffSurface | undefined;
      inviteToken?: string | undefined;
    },
    now: Date,
  ): Promise<{ userId: string; inviteId: string | null } | undefined> {
    const user = await repo.findUserByEmail(tx, email);
    if (!user) return undefined;
    const role = user.role as Role;
    const platform = isPlatformRole(role);
    if ((input.purpose === 'admin_sign_in') !== platform) return undefined;
    if (input.surface !== undefined && input.surface !== surfaceForRole(role)) return undefined;
    if (user.status === 'suspended') throw new AppError('AUTH-006');
    if (user.status === 'removed') return undefined;

    let inviteId: string | null = null;
    if (input.inviteToken !== undefined) {
      const invite = await repo.findInviteByTokenHash(tx, hashToken(input.inviteToken));
      if (!invite || invite.userId !== user.id) throw new AppError('AUTH-007');
      if (invite.status !== 'pending' || invite.expiresAt <= now) throw new AppError('AUTH-007');
      inviteId = invite.id;
    }
    if (user.status === 'pending' && inviteId === null) return undefined;
    return { userId: user.id, inviteId };
  }

  async verifyCode(
    input: { challengeId: string; code: string; exitDeviceLabel?: string | undefined },
    client: ClientInfo,
  ): Promise<VerifyResult> {
    const now = this.now();
    const { counters } = this.deps;
    // A wrong code must be recorded even though the request fails, so the transaction returns
    // the outcome and the error is thrown after it commits.
    const outcome = await this.deps.db.withPlatformTx(
      async (tx): Promise<{ error: AppError } | { result: VerifyResult }> => {
        const challenge = await repo.lockChallenge(tx, input.challengeId);
        if (!challenge || challenge.deviceId !== client.deviceId)
          return { error: new AppError('AUTH-003', { message: 'unknown challenge' }) };
        if (challenge.consumedAt !== null || challenge.expiresAt <= now)
          return { error: new AppError('AUTH-003') };
        const lockKey = `otp-wrong|${b64(challenge.destinationHmac)}`;
        if (
          challenge.attempts >= challenge.maxAttempts ||
          (await counters.peek(lockKey)) >= OTP_POLICY.wrongCodesBeforeLock
        )
          return { error: new AppError('AUTH-004') };

        const expected = hashOtp(this.deps.otpPepper, challenge.id, input.code);
        if (!sameHash(expected, challenge.codeHash)) {
          await repo.recordWrongCode(tx, challenge.id);
          const wrong = await counters.hit(lockKey, OTP_POLICY.lockMs);
          const locked =
            wrong >= OTP_POLICY.wrongCodesBeforeLock ||
            challenge.attempts + 1 >= challenge.maxAttempts;
          if (locked) return { error: new AppError('AUTH-004') };
          const attemptsLeft = Math.min(
            OTP_POLICY.wrongCodesBeforeLock - wrong,
            challenge.maxAttempts - (challenge.attempts + 1),
          );
          return { error: new AppError('AUTH-002', { details: { attemptsLeft } }) };
        }
        await repo.consumeChallenge(tx, challenge.id, now);
        await counters.clear(lockKey);

        const purpose = challenge.purpose as Purpose;
        const deviceId = challenge.deviceId;
        if (purpose === 'shopper_register') {
          if (challenge.destinationEnc === null) throw new Error('register challenge has no phone');
          const phone = this.deps.crypto.decrypt(challenge.destinationEnc, `otp:${challenge.id}`);
          const expiresAt = new Date(now.getTime() + OTP_POLICY.registrationTtlMs);
          const token = this.deps.registrationTokens.issue(
            {
              p: this.deps.crypto.encrypt(phone, 'registration').toString('base64'),
              d: deviceId,
            },
            expiresAt,
          );
          return { result: { kind: 'registration', token, expiresAt } };
        }
        if (purpose === 'shopper_sign_in') {
          const shopper = await repo.findShopperByPhoneHmac(tx, challenge.destinationHmac);
          if (!shopper)
            return {
              error: new AppError('SYS-404', { message: 'no Skipa account for this phone number' }),
            };
          if (shopper.status !== 'active') return { error: new AppError('AUTH-006') };
          await repo.linkShopperDevice(tx, shopper.id, deviceId);
          const session = await this.createShopperSession(tx, shopper.id, client, now);
          await this.deps.analytics.track(tx, 'returning_sign_in_completed', {
            app: 'shopper',
            appVersion: client.version,
            deviceId,
            shopperId: shopper.id,
            sessionId: session.id,
          });
          return { result: { kind: 'session', session: session.issued } };
        }
        if (challenge.userId === null) return { error: new AppError('AUTH-002') };
        return this.staffSignIn(tx, challenge.userId, challenge.inviteId, input, client, now);
      },
    );
    if ('error' in outcome) throw outcome.error;
    return outcome.result;
  }

  private async staffSignIn(
    tx: Tx,
    userId: string,
    inviteId: string | null,
    input: { exitDeviceLabel?: string | undefined },
    client: ClientInfo,
    now: Date,
  ): Promise<{ error: AppError } | { result: VerifyResult }> {
    const user = await repo.findUser(tx, userId);
    if (!user || user.status === 'removed') return { error: new AppError('AUTH-002') };
    if (user.status === 'suspended') return { error: new AppError('AUTH-006') };
    const role = user.role as Role;

    if (inviteId !== null) {
      const invite = await repo.lockInvite(tx, inviteId);
      if (
        !invite ||
        invite.status !== 'pending' ||
        invite.expiresAt <= now ||
        invite.userId !== user.id
      )
        return { error: new AppError('AUTH-007') };
      await repo.acceptInvite(tx, invite.id, now);
      await repo.activateUser(tx, user.id, now);
      await this.deps.analytics.track(
        tx,
        'staff_invite_accepted',
        {
          app: surfaceForRole(role),
          appVersion: client.version,
          userId: user.id,
          organisationId: user.organisationId,
        },
        { role, channel: 'email' },
      );
    } else if (user.status !== 'active') {
      return { error: new AppError('AUTH-007') };
    }

    const surface = surfaceForRole(role);
    let branchId: string | null = null;
    let exitDeviceId: string | null = null;
    if (surface === 'exit') {
      // Exit sessions are bound to the checker's branch (AD §6.5).
      const [first] = await repo.userBranchIds(tx, user.id);
      if (first === undefined || user.organisationId === null)
        return { error: new AppError('AUTH-005', { message: 'exit checker has no branch' }) };
      branchId = first;
      const deviceId = client.deviceId;
      if (input.exitDeviceLabel !== undefined && deviceId !== undefined) {
        exitDeviceId = await repo.upsertExitDevice(tx, {
          organisationId: user.organisationId,
          branchId,
          deviceId,
          label: input.exitDeviceLabel.trim().slice(0, 60) || null,
        });
      }
    }

    let secondStepRequired = false;
    if (role === 'super_admin') {
      secondStepRequired = await repo.isFlagEnabled(tx, SECOND_STEP_FLAG);
      await this.recordAdminSignIn(tx, user.id, user.email, client, now);
    }

    await repo.recordStaffSignIn(tx, user.id, now);
    const token = newSessionToken();
    const policy = SESSION_POLICY[surface];
    const absolute = new Date(now.getTime() + policy.absoluteMs);
    await repo.insertSession(tx, {
      tokenHash: hashToken(token),
      subjectType: 'user',
      subjectId: user.id,
      surface,
      deviceId: client.deviceId ?? null,
      branchId,
      exitDeviceId,
      secondStepPassed: !secondStepRequired,
      idleTimeoutSeconds: policy.idleMs / 1000,
      absoluteExpiresAt: absolute,
      ipHash: this.ipHash(client.ip),
      userAgent: client.userAgent?.slice(0, 300) ?? null,
    });
    return {
      result: {
        kind: 'session',
        session: {
          token,
          surface,
          expiresAt: new Date(Math.min(now.getTime() + policy.idleMs, absolute.getTime())),
          cookieExpiresAt: absolute,
          ...(role === 'super_admin' && { secondStepRequired }),
        },
      },
    };
  }

  /** NF-27: every super admin sign-in is logged; a new device gets an email notice. */
  private async recordAdminSignIn(
    tx: Tx,
    userId: string,
    email: string,
    client: ClientInfo,
    now: Date,
  ) {
    const deviceKey = createHash('sha256')
      .update(`admin-device:${client.deviceId ?? client.userAgent ?? 'unknown'}`)
      .digest();
    const known = await repo.isKnownAdminDevice(tx, userId, deviceKey);
    await repo.insertAdminSignIn(tx, {
      userId,
      ipAddress: client.ip,
      userAgent: client.userAgent?.slice(0, 300) ?? 'unknown',
      newDevice: !known,
      succeeded: true,
    });
    await repo.rememberAdminDevice(tx, userId, deviceKey, now);
    if (!known) {
      await this.deps.notifications.sendEmail(tx, {
        to: email,
        destinationMasked: maskEmail(email),
        templateKey: 'admin_new_device',
        params: {
          when: `${formatWatDate(now)} ${formatWatTime(now)}`,
          browser: client.userAgent?.slice(0, 120) ?? 'unknown',
        },
        recipient: { type: 'user', id: userId },
        priority: 'critical',
      });
      this.deps.logger.warn(
        { event: 'admin.new_device', user_id: userId },
        'super admin signed in from a new device',
      );
    }
  }

  private async createShopperSession(tx: Tx, shopperId: string, client: ClientInfo, now: Date) {
    const token = newSessionToken();
    const policy = SESSION_POLICY.shopper;
    const absolute = new Date(now.getTime() + policy.absoluteMs);
    const id = await repo.insertSession(tx, {
      tokenHash: hashToken(token),
      subjectType: 'shopper',
      subjectId: shopperId,
      surface: 'shopper',
      deviceId: client.deviceId ?? null,
      branchId: null,
      exitDeviceId: null,
      secondStepPassed: true,
      idleTimeoutSeconds: policy.idleMs / 1000,
      absoluteExpiresAt: absolute,
      ipHash: this.ipHash(client.ip),
      userAgent: client.userAgent?.slice(0, 300) ?? null,
    });
    const issued: IssuedSession = {
      token,
      surface: 'shopper',
      expiresAt: new Date(Math.min(now.getTime() + policy.idleMs, absolute.getTime())),
      cookieExpiresAt: absolute,
    };
    return { id, issued };
  }

  // ---- registration (SH-06, SH-07) -------------------------------------------------------------

  async register(
    input: {
      registrationToken: string;
      name: string;
      email?: string | undefined;
      privacyNoticeVersion: string;
      marketingConsent: boolean;
      emailReceipts?: boolean | undefined;
      claimGuestStars?: boolean | undefined;
    },
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const now = this.now();
    const claims = this.deps.registrationTokens.verify(input.registrationToken, now);
    if (!claims || claims.d !== client.deviceId)
      throw new AppError('AUTH-003', { message: 'registration token invalid or expired' });
    const deviceId = claims.d;
    const phone = this.deps.crypto.decrypt(Buffer.from(claims.p, 'base64'), 'registration');
    const phoneHmac = this.deps.crypto.lookupKey('phone', phone);
    const name = input.name.trim();
    if (name.length < 2) throw new AppError('SYS-400', { message: 'name is too short' });

    return this.deps.db.withPlatformTx(async (tx) => {
      // Already registered (another device or a repeated request): sign in, never a duplicate.
      const existing = await repo.findShopperByPhoneHmac(tx, phoneHmac);
      if (existing) {
        if (existing.status !== 'active') throw new AppError('AUTH-006');
        await repo.linkShopperDevice(tx, existing.id, deviceId);
        const session = await this.createShopperSession(tx, existing.id, client, now);
        await this.deps.analytics.track(tx, 'returning_sign_in_completed', {
          app: 'shopper',
          appVersion: client.version,
          deviceId,
          shopperId: existing.id,
          sessionId: session.id,
        });
        return session.issued;
      }

      const email = input.email?.trim().toLowerCase();
      const shopperId = await repo.insertShopper(tx, {
        phoneHmac,
        phoneEnc: this.deps.crypto.encrypt(phone, 'pii.shoppers.phone'),
        phoneMasked: maskPhone(phone),
        name,
        emailEnc:
          email === undefined ? null : this.deps.crypto.encrypt(email, 'pii.shoppers.email'),
        emailHmac: email === undefined ? null : this.deps.crypto.lookupKey('email', email),
        emailReceipts: email !== undefined && input.emailReceipts === true,
      });
      // Consents are separate records; marketing defaults to off (SH-07, NF-15).
      await repo.insertConsent(tx, {
        shopperId,
        kind: 'privacy_notice',
        noticeVersion: input.privacyNoticeVersion,
        granted: true,
        deviceId,
      });
      await repo.insertConsent(tx, {
        shopperId,
        kind: 'marketing',
        noticeVersion: input.privacyNoticeVersion,
        granted: input.marketingConsent,
        deviceId,
      });
      await repo.linkShopperDevice(tx, shopperId, deviceId);
      // ST-07: visits this phone made as a guest in the last 30 days, if the shopper asks.
      if (input.claimGuestStars === true)
        await this.stars?.claimGuestIn(tx, shopperId, deviceId, now);
      const session = await this.createShopperSession(tx, shopperId, client, now);
      await this.deps.analytics.track(
        tx,
        'registration_completed',
        { app: 'shopper', appVersion: client.version, deviceId, shopperId, sessionId: session.id },
        { marketing_consent: input.marketingConsent, email_given: email !== undefined },
      );
      return session.issued;
    });
  }

  // ---- sessions --------------------------------------------------------------------------------

  /** Used by the auth hook on every request that carries a session token. */
  async resolveSession(tokenHash: Buffer): Promise<ResolvedSession | undefined> {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const s = await repo.findSessionByTokenHash(tx, tokenHash);
      if (!s || s.revokedAt !== null) return undefined;
      const idleEnd = s.lastSeenAt.getTime() + s.idleTimeoutSeconds * 1000;
      if (idleEnd <= now.getTime() || s.absoluteExpiresAt <= now) {
        await this.revokeIn(tx, s.id, 'expired', now);
        return { error: 'AUTH-001' };
      }
      const session = {
        id: s.id,
        surface: s.surface as Surface,
        subjectType: s.subjectType as 'shopper' | 'user',
        subjectId: s.subjectId,
        branchId: s.branchId,
        exitDeviceId: s.exitDeviceId,
        startedAt: s.createdAt,
        secondStepPassed: s.secondStepPassed,
        expiresAt: new Date(
          Math.min(now.getTime() + s.idleTimeoutSeconds * 1000, s.absoluteExpiresAt.getTime()),
        ),
      };

      if (s.subjectType === 'shopper') {
        const status = await repo.shopperStatus(tx, s.subjectId);
        if (status !== 'active') {
          await repo.revokeSession(tx, s.id, 'shopper_not_active', now);
          return { error: status === 'suspended' ? 'AUTH-006' : 'AUTH-001' };
        }
        await repo.touchSession(tx, s.id, now);
        return { session, shopperId: s.subjectId };
      }

      const user = await repo.findUser(tx, s.subjectId);
      if (!user || user.status !== 'active') {
        await repo.revokeSession(tx, s.id, 'user_not_active', now);
        return { error: user?.status === 'suspended' ? 'AUTH-006' : 'AUTH-001' };
      }
      const role = user.role as Role;
      // SA-03: a Skipa team member viewing a store acts as its head office, read-only.
      if (s.viewAsOrganisationId !== null) {
        if (role !== 'super_admin' && role !== 'support_agent') {
          await repo.revokeSession(tx, s.id, 'view_as_not_admin', now);
          return { error: 'AUTH-001' };
        }
        await repo.touchSession(tx, s.id, now);
        return {
          session,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: 'head_office_admin',
            organisationId: s.viewAsOrganisationId,
            branchIds:
              s.branchId !== null
                ? [s.branchId]
                : await repo.organisationBranchIds(tx, s.viewAsOrganisationId),
            permissions: permissionsFor('head_office_admin'),
          },
          viewAs: true,
        };
      }
      const staff: StaffIdentity = {
        id: user.id,
        name: user.name,
        email: user.email,
        role,
        organisationId: user.organisationId,
        branchIds:
          s.branchId !== null
            ? [s.branchId]
            : role === 'head_office_admin' && user.organisationId !== null
              ? // Head office covers every branch, so none are stored for them (staff-service).
                await repo.organisationBranchIds(tx, user.organisationId)
              : await repo.userBranchIds(tx, user.id),
        permissions: permissionsFor(role),
      };
      const secondStepPending =
        role === 'super_admin' &&
        !s.secondStepPassed &&
        (await repo.isFlagEnabled(tx, SECOND_STEP_FLAG));
      await repo.touchSession(tx, s.id, now);
      return { session, user: staff, ...(secondStepPending && { secondStepPending }) };
    });
  }

  /**
   * GET /v1/auth/session. A super admin also learns whether this session still has the second
   * step to pass and whether they have set up an authenticator (SA-01).
   */
  async staffMe(user: StaffIdentity, secondStepPending = false) {
    const { organisation, branches, secondStep } = await this.deps.db.withPlatformTx(
      async (tx) => ({
        organisation:
          user.organisationId === null
            ? undefined
            : await repo.organisationSummary(tx, user.organisationId),
        branches: await repo.branchLabels(tx, user.branchIds),
        secondStep:
          user.role === 'super_admin'
            ? {
                required: await repo.isFlagEnabled(tx, SECOND_STEP_FLAG),
                enrolled: ((await repo.totpSecret(tx, user.id))?.enrolledAt ?? null) !== null,
              }
            : undefined,
      }),
    );
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      organisationId: user.organisationId,
      branchIds: [...user.branchIds],
      branches,
      permissions: [...user.permissions],
      ...(organisation && { plan: organisation.plan as 'pilot' | 'paid' }),
      organisationName: organisation?.name ?? null,
      ...(secondStep && {
        secondStep: !secondStep.required
          ? ('not_required' as const)
          : secondStepPending
            ? ('pending' as const)
            : ('passed' as const),
        secondStepEnrolled: secondStep.enrolled,
      }),
    };
  }

  async revoke(sessionId: string, reason: 'sign_out' | 'hand_over' | 'revoked_by_user') {
    const now = this.now();
    await this.deps.db.withPlatformTx((tx) => this.revokeIn(tx, sessionId, reason, now));
  }

  /** Ends a session; a checker leaving an exit phone also closes that phone's offline alert. */
  private async revokeIn(tx: Tx, sessionId: string, reason: string, now: Date) {
    const exitDeviceId = await repo.revokeSession(tx, sessionId, reason, now);
    if (exitDeviceId !== null)
      await this.deps.notifications.resolveAlertIn(tx, `EXIT-004:${exitDeviceId}`, now);
  }

  async listSessions(userId: string, currentSessionId: string) {
    const now = this.now();
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.activeUserSessions(tx, userId, now),
    );
    return rows.map((r) => ({
      id: r.id,
      surface: r.surface,
      createdAt: r.createdAt.toISOString(),
      lastSeenAt: r.lastSeenAt.toISOString(),
      userAgent: r.userAgent,
      current: r.id === currentSessionId,
    }));
  }

  async revokeOwnSession(userId: string, sessionId: string) {
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const sessions = await repo.activeUserSessions(tx, userId, now);
      if (!sessions.some((s) => s.id === sessionId))
        throw new AppError('SYS-404', { message: 'no such session' });
      await this.revokeIn(tx, sessionId, 'revoked_by_user', now);
    });
  }

  // ---- super admin second step (SA-01, D-23) ---------------------------------------------------

  async enrolSecondStep(user: StaffIdentity, sessionSecondStepPassed: boolean) {
    if (user.role !== 'super_admin')
      throw new AppError('AUTH-005', { message: 'super admins only' });
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      if (!(await repo.isFlagEnabled(tx, SECOND_STEP_FLAG)))
        throw new AppError('AUTH-009', {
          message: 'second step is switched off',
          details: { reason: 'off' },
        });
      const current = await repo.totpSecret(tx, user.id);
      // Once enrolled, only a session that has passed the second step may replace the secret.
      if (current !== undefined && current.enrolledAt !== null && !sessionSecondStepPassed)
        throw new AppError('AUTH-009', {
          message: 'already enrolled; pass the second step first',
          details: { reason: 'already_enrolled' },
        });
      const secret = newTotpSecret();
      await repo.setTotpSecret(
        tx,
        user.id,
        this.deps.totpCrypto.encrypt(secret.toString('hex'), `totp:${user.id}`),
        now,
      );
      return { otpauthUrl: otpauthUrl(secret, user.email), secretBase32: base32Encode(secret) };
    });
  }

  async verifySecondStep(
    user: StaffIdentity,
    session: { id: string; token: string; expiresAt: Date },
    code: string,
  ) {
    if (user.role !== 'super_admin')
      throw new AppError('AUTH-005', { message: 'super admins only' });
    const now = this.now();
    const lockKey = `totp-wrong|${user.id}`;
    if ((await this.deps.counters.peek(lockKey)) >= OTP_POLICY.wrongCodesBeforeLock)
      throw new AppError('AUTH-004');
    const ok = await this.deps.db.withPlatformTx(async (tx) => {
      const stored = await repo.totpSecret(tx, user.id);
      if (!stored?.secret)
        throw new AppError('AUTH-009', {
          message: 'not enrolled',
          details: { reason: 'not_enrolled' },
        });
      const secret = Buffer.from(
        this.deps.totpCrypto.decrypt(stored.secret, `totp:${user.id}`),
        'hex',
      );
      if (!verifyTotp(secret, code, now)) return false;
      await repo.markTotpEnrolled(tx, user.id, now);
      await repo.setSecondStepPassed(tx, session.id);
      return true;
    });
    if (!ok) {
      const wrong = await this.deps.counters.hit(lockKey, OTP_POLICY.lockMs);
      if (wrong >= OTP_POLICY.wrongCodesBeforeLock) throw new AppError('AUTH-004');
      throw new AppError('AUTH-009', {
        message: 'wrong authenticator code',
        details: { reason: 'wrong_code', attemptsLeft: OTP_POLICY.wrongCodesBeforeLock - wrong },
      });
    }
    await this.deps.counters.clear(lockKey);
    return {
      token: session.token,
      expiresAt: session.expiresAt,
      surface: 'admin' as const,
      secondStepRequired: false,
    };
  }

  // ---- invites (read before sign-in; creating them is SKP-10) ----------------------------------

  async inviteInfo(token: string) {
    const now = this.now();
    const invite = await this.deps.db.withPlatformTx((tx) =>
      repo.findInviteByTokenHash(tx, hashToken(token)),
    );
    if (!invite) throw new AppError('SYS-404', { message: 'no such invite' });
    const status =
      invite.status === 'pending' && invite.expiresAt <= now ? 'expired' : invite.status;
    return {
      email: invite.email,
      role: invite.role as Role,
      organisationName: invite.organisationName,
      status: status as 'pending' | 'accepted' | 'cancelled' | 'expired',
    };
  }

  // ---- shopper profile (GET/PATCH /v1/me) ------------------------------------------------------

  async shopperProfile(shopperId: string) {
    return this.deps.db.withPlatformTx((tx) => this.profileIn(tx, shopperId));
  }

  private async profileIn(tx: Tx, shopperId: string) {
    const row = await repo.shopperProfile(tx, shopperId);
    if (!row) throw new AppError('AUTH-001', { message: 'shopper not found' });
    const marketing = await repo.latestConsent(tx, shopperId, 'marketing');
    return {
      id: row.id,
      name: row.name,
      phoneMasked: row.phoneMasked,
      email:
        row.emailEnc === null ? null : this.deps.crypto.decrypt(row.emailEnc, 'pii.shoppers.email'),
      avatar: row.avatar as 'tomi' | 'mimi' | 'ata' | 'lubo' | 'sardi',
      emailReceipts: row.emailReceipts,
      starsTotal: await repo.starsTotal(tx, shopperId),
      marketingConsent: marketing?.granted ?? false,
    };
  }

  /** How many shoppers have a Skipa account (platform growth report, gap 91). */
  registeredShopperCountIn(tx: Tx) {
    return repo.registeredShopperCount(tx);
  }

  /** Head office admins of an organisation: refunds above the threshold, 48 h reminders. */
  async headOfficeAdminsIn(tx: Tx, organisationId: string) {
    return repo.headOfficeAdmins(tx, organisationId);
  }

  /**
   * How a store sees its registered shoppers (ST-09): first name and last initial, nothing else
   * personal. Deleted shoppers show as "Former shopper".
   */
  async shopperLabelsIn(tx: Tx, ids: readonly string[]) {
    const rows = await repo.shopperNames(tx, ids);
    return new Map(
      rows.map((r) => {
        if (r.status === 'deleted') return [r.id, 'Former shopper'] as const;
        const [first = '', ...rest] = r.name.trim().split(/\s+/);
        const last = rest.at(-1);
        return [r.id, last ? `${first} ${last.slice(0, 1)}.` : first] as const;
      }),
    );
  }

  /** Managers (with their branches) and head office of an organisation (daily summary). */
  async summaryRecipientsIn(tx: Tx, organisationId: string) {
    return repo.summaryRecipients(tx, organisationId);
  }

  /** Staff names by id (who recorded a refund, who decided). */
  async userNamesIn(tx: Tx, ids: readonly string[]) {
    return new Map((await repo.userNames(tx, ids)).map((u) => [u.id, u.name]));
  }

  /**
   * A guest's email for one purpose (AD-10): encrypted, masked copy for display, removed by the
   * retention purge after `expiresAt` (AD §7.6). Returns its id for the caller to keep.
   */
  async saveContactEmailIn(
    tx: Tx,
    input: {
      email: string;
      deviceId: string | null;
      purpose: 'support_reply' | 'receipt' | 'refund_update';
      expiresAt: Date;
    },
    now: Date,
  ) {
    const email = input.email.trim().toLowerCase();
    const id = await repo.insertContactDetail(tx, {
      deviceId: input.deviceId,
      emailEnc: this.deps.crypto.encrypt(email, 'pii.contact_details.email'),
      emailMasked: maskEmail(email),
      purpose: input.purpose,
      expiresAt: input.expiresAt,
      now,
    });
    return id;
  }

  /** The email behind a contact detail, while it is kept. */
  async contactEmailIn(tx: Tx, id: string, now: Date) {
    const row = await repo.contactDetail(tx, id);
    if (!row || row.expiresAt < now) return null;
    return this.deps.crypto.decrypt(row.emailEnc, 'pii.contact_details.email');
  }

  /** Keep a guest's contact until `expiresAt` (e.g. 90 days after their refund is resolved). */
  async setContactExpiryIn(tx: Tx, id: string, expiresAt: Date) {
    await repo.setContactExpiry(tx, id, expiresAt);
  }

  /** Suspended or deleted shoppers earn nothing (ST-01). */
  async shopperIsActiveIn(tx: Tx, shopperId: string) {
    return (await repo.shopperProfile(tx, shopperId))?.status === 'active';
  }

  /** Who gets a branch's store alerts by email: its active managers. */
  async branchManagersIn(tx: Tx, branchId: string) {
    return repo.branchManagers(tx, branchId);
  }

  /** Where a shopper's receipts may be emailed (SH-21), inside the caller's transaction. */
  /**
   * Labels for store staff (refunds, tickets, receipts): a function from shopper id (null for a
   * guest) to "Ngozi A.", "Shopper · 803 *** 1180" or "Guest". See shopper-label.ts.
   */
  async storeShopperLabelsIn(
    tx: Tx,
    organisationId: string,
    shopperIds: readonly (string | null)[],
  ): Promise<(shopperId: string | null) => string> {
    const ids = shopperIds.filter((id): id is string => id !== null);
    const sources = new Map(
      (await repo.labelSources(tx, organisationId, ids)).map((s) => [s.id, s]),
    );
    return (id) => shopperLabel(id === null ? undefined : sources.get(id));
  }

  async receiptEmailIn(tx: Tx, shopperId: string) {
    const row = await repo.shopperProfile(tx, shopperId);
    if (row?.status !== 'active') return undefined;
    return {
      email:
        row.emailEnc === null ? null : this.deps.crypto.decrypt(row.emailEnc, 'pii.shoppers.email'),
      emailReceipts: row.emailReceipts,
      /** For "Thanks, Sola." on their own emails (design EM-01). */
      firstName: row.name.trim().split(/\s+/)[0] ?? null,
    };
  }

  async updateShopperProfile(
    shopperId: string,
    patch: {
      name?: string | undefined;
      email?: string | null | undefined;
      avatar?: 'tomi' | 'mimi' | 'ata' | 'lubo' | 'sardi' | undefined;
      emailReceipts?: boolean | undefined;
      marketingConsent?: boolean | undefined;
    },
    deviceId: string | undefined,
  ) {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const current = await this.profileIn(tx, shopperId);
      const set: Parameters<typeof repo.updateShopper>[2] = {};
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (name.length < 2 || name.length > 80)
          throw new AppError('SYS-400', { message: 'name must be 2–80 characters' });
        set.name = name;
      }
      const email =
        patch.email === undefined
          ? current.email
          : patch.email === null
            ? null
            : patch.email.trim().toLowerCase();
      if (patch.email !== undefined) {
        set.emailEnc =
          email === null ? null : this.deps.crypto.encrypt(email, 'pii.shoppers.email');
        set.emailHmac = email === null ? null : this.deps.crypto.lookupKey('email', email);
      }
      if (patch.avatar !== undefined) set.avatar = patch.avatar;
      // Receipts by email need an address (SH-21).
      if (patch.emailReceipts !== undefined || email === null)
        set.emailReceipts = email !== null && (patch.emailReceipts ?? current.emailReceipts);
      if (Object.keys(set).length > 0) await repo.updateShopper(tx, shopperId, set, now);

      if (
        patch.marketingConsent !== undefined &&
        patch.marketingConsent !== current.marketingConsent
      ) {
        const last = await repo.latestConsent(tx, shopperId, 'marketing');
        await repo.insertConsent(tx, {
          shopperId,
          kind: 'marketing',
          noticeVersion: last?.noticeVersion ?? 'unknown',
          granted: patch.marketingConsent,
          deviceId: deviceId ?? null,
        });
      }
      return this.profileIn(tx, shopperId);
    });
  }
}
