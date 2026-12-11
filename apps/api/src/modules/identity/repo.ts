// Only this file touches the identity tables (users, sessions, devices, codes, invites, pii.*).
import { and, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';

import {
  adminSignInsInAudit,
  auditLogInAudit,
  branches,
  consentsInPii,
  contactDetailsInPii,
  devices,
  exitDevices,
  featureFlags,
  knownAdminDevices,
  organisations,
  otpChallenges,
  sessions,
  shopperDevicesInPii,
  personalDataAccessInAudit,
  shoppersInPii,
  staffInvites,
  starLedger,
  userBranches,
  users,
} from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

// ---- devices -----------------------------------------------------------------------------------

export async function insertDevice(
  tx: Tx,
  row: { platform: string; appVersion: string; browser: string | null },
): Promise<string> {
  const [inserted] = await tx.insert(devices).values(row).returning({ id: devices.id });
  if (!inserted) throw new Error('device insert returned no row');
  return inserted.id;
}

export async function deviceExists(tx: Tx, id: string): Promise<boolean> {
  const [row] = await tx.select({ id: devices.id }).from(devices).where(eq(devices.id, id));
  return row !== undefined;
}

// ---- one-time codes ----------------------------------------------------------------------------

export interface NewChallenge {
  id: string;
  channel: 'sms' | 'email';
  purpose: 'shopper_register' | 'shopper_sign_in' | 'staff_sign_in' | 'admin_sign_in';
  destinationHmac: Buffer;
  destinationMasked: string;
  destinationEnc: Buffer | null;
  codeHash: Buffer;
  expiresAt: Date;
  deviceId: string;
  ipHash: Buffer;
  inviteId: string | null;
  userId: string | null;
}

export async function insertChallenge(tx: Tx, row: NewChallenge) {
  await tx.insert(otpChallenges).values(row);
}

export async function lockChallenge(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      id: otpChallenges.id,
      purpose: otpChallenges.purpose,
      destinationHmac: otpChallenges.destinationHmac,
      destinationEnc: otpChallenges.destinationEnc,
      codeHash: otpChallenges.codeHash,
      attempts: otpChallenges.attempts,
      maxAttempts: otpChallenges.maxAttempts,
      expiresAt: otpChallenges.expiresAt,
      consumedAt: otpChallenges.consumedAt,
      deviceId: otpChallenges.deviceId,
      inviteId: otpChallenges.inviteId,
      userId: otpChallenges.userId,
    })
    .from(otpChallenges)
    .where(eq(otpChallenges.id, id))
    .for('update');
  return row;
}

export async function recordWrongCode(tx: Tx, id: string) {
  await tx
    .update(otpChallenges)
    .set({ attempts: sql`${otpChallenges.attempts} + 1` })
    .where(eq(otpChallenges.id, id));
}

export async function consumeChallenge(tx: Tx, id: string, now: Date) {
  await tx
    .update(otpChallenges)
    .set({
      attempts: sql`${otpChallenges.attempts} + 1`,
      consumedAt: now,
      destinationEnc: null,
    })
    .where(eq(otpChallenges.id, id));
}

// ---- staff users -------------------------------------------------------------------------------

const userColumns = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
  status: users.status,
  organisationId: users.organisationId,
  totpEnrolledAt: users.totpEnrolledAt,
};

export async function findUserByEmail(tx: Tx, email: string) {
  const [row] = await tx.select(userColumns).from(users).where(eq(users.email, email));
  return row;
}

export async function findUser(tx: Tx, id: string) {
  const [row] = await tx.select(userColumns).from(users).where(eq(users.id, id));
  return row;
}

export async function userBranchIds(tx: Tx, userId: string): Promise<string[]> {
  const rows = await tx
    .select({ branchId: userBranches.branchId })
    .from(userBranches)
    .where(eq(userBranches.userId, userId))
    .orderBy(userBranches.branchId);
  return rows.map((r) => r.branchId);
}

export async function organisationSummary(tx: Tx, id: string) {
  const [row] = await tx
    .select({ name: organisations.name, plan: organisations.plan })
    .from(organisations)
    .where(eq(organisations.id, id));
  return row;
}

/** Names and codes of a staff member's branches (StaffMe.branches), in the order given. */
export async function branchLabels(tx: Tx, ids: readonly string[]) {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ id: branches.id, name: branches.name, code: branches.code })
    .from(branches)
    .where(inArray(branches.id, [...ids]));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

export async function recordStaffSignIn(tx: Tx, userId: string, now: Date) {
  await tx.update(users).set({ lastSignInAt: now, updatedAt: now }).where(eq(users.id, userId));
}

export async function activateUser(tx: Tx, userId: string, now: Date) {
  await tx
    .update(users)
    .set({ status: 'active', activatedAt: now, updatedAt: now })
    .where(and(eq(users.id, userId), eq(users.status, 'pending')));
}

export async function totpSecret(tx: Tx, userId: string) {
  const [row] = await tx
    .select({ secret: users.totpSecretEnc, enrolledAt: users.totpEnrolledAt })
    .from(users)
    .where(eq(users.id, userId));
  return row;
}

export async function setTotpSecret(tx: Tx, userId: string, secretEnc: Buffer, now: Date) {
  await tx
    .update(users)
    .set({ totpSecretEnc: secretEnc, totpEnrolledAt: null, updatedAt: now })
    .where(eq(users.id, userId));
}

export async function markTotpEnrolled(tx: Tx, userId: string, now: Date) {
  await tx
    .update(users)
    .set({ totpEnrolledAt: now, updatedAt: now })
    .where(and(eq(users.id, userId), isNull(users.totpEnrolledAt)));
}

// ---- invites -----------------------------------------------------------------------------------

const inviteColumns = {
  id: staffInvites.id,
  userId: staffInvites.userId,
  email: staffInvites.email,
  status: staffInvites.status,
  expiresAt: staffInvites.expiresAt,
  organisationId: staffInvites.organisationId,
};

export async function findInviteByTokenHash(tx: Tx, tokenHash: Buffer) {
  const [row] = await tx
    .select({ ...inviteColumns, role: users.role, organisationName: organisations.name })
    .from(staffInvites)
    .innerJoin(users, eq(users.id, staffInvites.userId))
    .leftJoin(organisations, eq(organisations.id, staffInvites.organisationId))
    .where(eq(staffInvites.tokenHash, tokenHash));
  return row;
}

export async function lockInvite(tx: Tx, id: string) {
  const [row] = await tx
    .select(inviteColumns)
    .from(staffInvites)
    .where(eq(staffInvites.id, id))
    .for('update');
  return row;
}

export async function acceptInvite(tx: Tx, id: string, now: Date) {
  await tx
    .update(staffInvites)
    .set({ status: 'accepted', acceptedAt: now })
    .where(and(eq(staffInvites.id, id), eq(staffInvites.status, 'pending')));
}

// ---- sessions ----------------------------------------------------------------------------------

export interface NewSession {
  tokenHash: Buffer;
  subjectType: 'shopper' | 'user';
  subjectId: string;
  surface: 'shopper' | 'exit' | 'store' | 'admin';
  deviceId: string | null;
  branchId: string | null;
  exitDeviceId: string | null;
  secondStepPassed: boolean;
  idleTimeoutSeconds: number;
  absoluteExpiresAt: Date;
  ipHash: Buffer | null;
  userAgent: string | null;
  /** "View as store" (SA-03): the organisation a read-only admin session acts for. */
  viewAsOrganisationId?: string | null;
}

export async function insertSession(tx: Tx, row: NewSession): Promise<string> {
  const [inserted] = await tx.insert(sessions).values(row).returning({ id: sessions.id });
  if (!inserted) throw new Error('session insert returned no row');
  return inserted.id;
}

const sessionColumns = {
  id: sessions.id,
  subjectType: sessions.subjectType,
  subjectId: sessions.subjectId,
  surface: sessions.surface,
  deviceId: sessions.deviceId,
  branchId: sessions.branchId,
  exitDeviceId: sessions.exitDeviceId,
  secondStepPassed: sessions.secondStepPassed,
  idleTimeoutSeconds: sessions.idleTimeoutSeconds,
  absoluteExpiresAt: sessions.absoluteExpiresAt,
  createdAt: sessions.createdAt,
  lastSeenAt: sessions.lastSeenAt,
  userAgent: sessions.userAgent,
  revokedAt: sessions.revokedAt,
  viewAsOrganisationId: sessions.viewAsOrganisationId,
};

export async function findSessionByTokenHash(tx: Tx, tokenHash: Buffer) {
  const [row] = await tx
    .select(sessionColumns)
    .from(sessions)
    .where(eq(sessions.tokenHash, tokenHash));
  return row;
}

/** Sliding idle timeout: write last_seen_at at most once a minute (AD §6.3). */
export async function touchSession(tx: Tx, id: string, now: Date) {
  await tx
    .update(sessions)
    .set({ lastSeenAt: now })
    .where(
      and(
        eq(sessions.id, id),
        sql`${sessions.lastSeenAt} < ${now.toISOString()}::timestamptz - interval '1 minute'`,
      ),
    );
}

/** Revokes a live session; returns its exit phone, if it was a checker's session on one. */
export async function revokeSession(tx: Tx, id: string, reason: string, now: Date) {
  const [row] = await tx
    .update(sessions)
    .set({ revokedAt: now, revokedReason: reason })
    .where(and(eq(sessions.id, id), isNull(sessions.revokedAt)))
    .returning({
      surface: sessions.surface,
      exitDeviceId: sessions.exitDeviceId,
      deviceId: sessions.deviceId,
    });
  if (row?.surface !== 'exit') return null;
  if (row.exitDeviceId !== null) return row.exitDeviceId;
  if (row.deviceId === null) return null;
  // A phone not named at sign-in is registered by its device token on the first heartbeat.
  const [phone] = await tx
    .select({ id: exitDevices.id })
    .from(exitDevices)
    .where(eq(exitDevices.deviceId, row.deviceId));
  return phone?.id ?? null;
}

export async function setSecondStepPassed(tx: Tx, id: string) {
  await tx.update(sessions).set({ secondStepPassed: true }).where(eq(sessions.id, id));
}

export async function activeUserSessions(tx: Tx, userId: string, now: Date) {
  return tx
    .select(sessionColumns)
    .from(sessions)
    .where(
      and(
        eq(sessions.subjectType, 'user'),
        eq(sessions.subjectId, userId),
        isNull(sessions.revokedAt),
        gt(sessions.absoluteExpiresAt, now),
        sql`${sessions.lastSeenAt} + make_interval(secs => ${sessions.idleTimeoutSeconds}) > ${now.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(desc(sessions.lastSeenAt));
}

// ---- exit devices ------------------------------------------------------------------------------

/**
 * Registers the exit phone a checker signs in on. Without a name it keeps the one it has, or a new
 * phone gets the next "Exit phone N" at its branch.
 */
export async function upsertExitDevice(
  tx: Tx,
  row: { organisationId: string; branchId: string; deviceId: string; label: string | null },
): Promise<string> {
  const [count] =
    row.label === null
      ? await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(exitDevices)
          .where(eq(exitDevices.branchId, row.branchId))
      : [];
  const label = row.label ?? `Exit phone ${String((count?.n ?? 0) + 1)}`;
  const [result] = await tx
    .insert(exitDevices)
    .values({ ...row, label })
    .onConflictDoUpdate({
      target: exitDevices.deviceId,
      set: {
        organisationId: row.organisationId,
        branchId: row.branchId,
        ...(row.label !== null && { label: row.label }),
      },
    })
    .returning({ id: exitDevices.id });
  if (!result) throw new Error('exit device upsert returned no row');
  return result.id;
}

// ---- super admin sign-in log (NF-27) -----------------------------------------------------------

export async function isKnownAdminDevice(tx: Tx, userId: string, deviceKeyHash: Buffer) {
  const [row] = await tx
    .select({ userId: knownAdminDevices.userId })
    .from(knownAdminDevices)
    .where(
      and(eq(knownAdminDevices.userId, userId), eq(knownAdminDevices.deviceKeyHash, deviceKeyHash)),
    );
  return row !== undefined;
}

export async function rememberAdminDevice(
  tx: Tx,
  userId: string,
  deviceKeyHash: Buffer,
  now: Date,
) {
  await tx
    .insert(knownAdminDevices)
    .values({ userId, deviceKeyHash, firstSeenAt: now, lastSeenAt: now })
    .onConflictDoUpdate({
      target: [knownAdminDevices.userId, knownAdminDevices.deviceKeyHash],
      set: { lastSeenAt: now },
    });
}

export async function insertAdminSignIn(
  tx: Tx,
  row: {
    userId: string;
    ipAddress: string;
    userAgent: string;
    newDevice: boolean;
    succeeded: boolean;
  },
) {
  await tx.insert(adminSignInsInAudit).values(row);
}

export async function isFlagEnabled(tx: Tx, key: string): Promise<boolean> {
  const [row] = await tx
    .select({ enabled: featureFlags.enabled })
    .from(featureFlags)
    .where(eq(featureFlags.key, key));
  return row?.enabled ?? false;
}

// ---- shoppers (pii.*) --------------------------------------------------------------------------

export async function findShopperByPhoneHmac(tx: Tx, phoneHmac: Buffer) {
  const [row] = await tx
    .select({ id: shoppersInPii.id, status: shoppersInPii.status })
    .from(shoppersInPii)
    .where(eq(shoppersInPii.phoneHmac, phoneHmac));
  return row;
}

export async function shopperStatus(tx: Tx, id: string) {
  const [row] = await tx
    .select({ status: shoppersInPii.status })
    .from(shoppersInPii)
    .where(eq(shoppersInPii.id, id));
  return row?.status;
}

export async function insertShopper(
  tx: Tx,
  row: {
    phoneHmac: Buffer;
    phoneEnc: Buffer;
    phoneMasked: string;
    name: string;
    emailEnc: Buffer | null;
    emailHmac: Buffer | null;
    emailReceipts: boolean;
  },
): Promise<string> {
  const [inserted] = await tx.insert(shoppersInPii).values(row).returning({ id: shoppersInPii.id });
  if (!inserted) throw new Error('shopper insert returned no row');
  return inserted.id;
}

export async function insertConsent(
  tx: Tx,
  row: {
    shopperId: string;
    kind: 'privacy_notice' | 'marketing';
    noticeVersion: string;
    granted: boolean;
    deviceId: string | null;
  },
) {
  await tx.insert(consentsInPii).values(row);
}

export async function linkShopperDevice(tx: Tx, shopperId: string, deviceId: string) {
  await tx.insert(shopperDevicesInPii).values({ shopperId, deviceId }).onConflictDoNothing();
}

export async function shopperProfile(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      id: shoppersInPii.id,
      name: shoppersInPii.name,
      phoneMasked: shoppersInPii.phoneMasked,
      emailEnc: shoppersInPii.emailEnc,
      avatar: shoppersInPii.avatar,
      emailReceipts: shoppersInPii.emailReceipts,
      status: shoppersInPii.status,
    })
    .from(shoppersInPii)
    .where(eq(shoppersInPii.id, id));
  return row;
}

export async function updateShopper(
  tx: Tx,
  id: string,
  set: Partial<{
    name: string;
    emailEnc: Buffer | null;
    emailHmac: Buffer | null;
    avatar: string;
    emailReceipts: boolean;
  }>,
  now: Date,
) {
  await tx
    .update(shoppersInPii)
    .set({ ...set, updatedAt: now })
    .where(eq(shoppersInPii.id, id));
}

/** Latest recorded marketing choice (pii.consents is append-only). */
export async function latestConsent(tx: Tx, shopperId: string, kind: 'marketing') {
  const [row] = await tx
    .select({ granted: consentsInPii.granted, noticeVersion: consentsInPii.noticeVersion })
    .from(consentsInPii)
    .where(and(eq(consentsInPii.shopperId, shopperId), eq(consentsInPii.kind, kind)))
    .orderBy(desc(consentsInPii.recordedAt), desc(consentsInPii.id))
    .limit(1);
  return row;
}

export async function starsTotal(tx: Tx, shopperId: string): Promise<number> {
  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${starLedger.delta}), 0)` })
    .from(starLedger)
    .where(eq(starLedger.shopperId, shopperId));
  return Number(row?.total ?? 0);
}

// ---- staff management (SKP-10) -----------------------------------------------------------------

export interface StaffRow {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  invitedAt: Date | null;
  lastSignInAt: Date | null;
  branchIds: string[];
  activeSessions: number;
}

/**
 * Store staff of an organisation. With `branchIds`, only people assigned to one of them (a
 * manager's view); without, everyone in the organisation (head office). Removed people are left out.
 */
export async function listStaff(
  tx: Tx,
  organisationId: string,
  branchIds: readonly string[] | null,
  now: Date,
): Promise<StaffRow[]> {
  const result = await tx.execute<{
    id: string;
    name: string;
    email: string;
    role: string;
    status: string;
    invited_at: Date | null;
    last_sign_in_at: Date | null;
    branch_ids: string[] | null;
    active_sessions: string;
  }>(sql`
    SELECT u.id, u.name, u.email, u.role, u.status, u.invited_at, u.last_sign_in_at,
           (SELECT array_agg(ub.branch_id ORDER BY ub.branch_id) FROM user_branches ub
             WHERE ub.user_id = u.id) AS branch_ids,
           (SELECT count(*) FROM sessions s
             WHERE s.subject_type = 'user' AND s.subject_id = u.id AND s.revoked_at IS NULL
               AND s.absolute_expires_at > ${now.toISOString()}::timestamptz
               AND s.last_seen_at + make_interval(secs => s.idle_timeout_seconds)
                   > ${now.toISOString()}::timestamptz) AS active_sessions
    FROM users u
    WHERE u.organisation_id = ${organisationId}
      AND u.status <> 'removed'
      AND (${branchIds === null}::boolean OR EXISTS (
            SELECT 1 FROM user_branches ub WHERE ub.user_id = u.id
              AND ub.branch_id = ANY(${`{${(branchIds ?? []).join(',')}}`}::uuid[])))
    ORDER BY u.name, u.id`);
  return result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    status: r.status,
    invitedAt: r.invited_at === null ? null : new Date(r.invited_at),
    lastSignInAt: r.last_sign_in_at === null ? null : new Date(r.last_sign_in_at),
    branchIds: r.branch_ids ?? [],
    activeSessions: Number(r.active_sessions),
  }));
}

export async function organisationBranchIds(tx: Tx, organisationId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.organisationId, organisationId))
    .orderBy(branches.id);
  return rows.map((r) => r.id);
}

export async function lockUser(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      status: users.status,
      organisationId: users.organisationId,
      invitedAt: users.invitedAt,
      lastSignInAt: users.lastSignInAt,
    })
    .from(users)
    .where(eq(users.id, id))
    .for('update');
  return row;
}

export async function insertStaffUser(
  tx: Tx,
  row: {
    organisationId: string | null;
    email: string;
    name: string;
    role: string;
    invitedBy: string;
    invitedAt: Date;
  },
): Promise<string> {
  const [inserted] = await tx
    .insert(users)
    .values({ ...row, status: 'pending' })
    .returning({ id: users.id });
  if (!inserted) throw new Error('user insert returned no row');
  return inserted.id;
}

export async function updateUser(
  tx: Tx,
  id: string,
  set: Partial<{
    name: string;
    role: string;
    status: string;
    invitedBy: string;
    invitedAt: Date;
    activatedAt: Date | null;
  }>,
  now: Date,
) {
  await tx
    .update(users)
    .set({ ...set, updatedAt: now })
    .where(eq(users.id, id));
}

export async function setUserBranches(
  tx: Tx,
  userId: string,
  organisationId: string,
  branchIds: readonly string[],
) {
  await tx.delete(userBranches).where(eq(userBranches.userId, userId));
  if (branchIds.length > 0) {
    await tx
      .insert(userBranches)
      .values(branchIds.map((branchId) => ({ userId, branchId, organisationId })));
  }
}

export async function insertInvite(
  tx: Tx,
  row: {
    organisationId: string | null;
    userId: string;
    email: string;
    tokenHash: Buffer;
    expiresAt: Date;
    invitedBy: string;
  },
): Promise<string> {
  const [inserted] = await tx.insert(staffInvites).values(row).returning({ id: staffInvites.id });
  if (!inserted) throw new Error('invite insert returned no row');
  return inserted.id;
}

export async function lockPendingInvite(tx: Tx, userId: string) {
  const [row] = await tx
    .select({
      id: staffInvites.id,
      expiresAt: staffInvites.expiresAt,
      resendCount: staffInvites.resendCount,
    })
    .from(staffInvites)
    .where(and(eq(staffInvites.userId, userId), eq(staffInvites.status, 'pending')))
    .orderBy(desc(staffInvites.createdAt))
    .limit(1)
    .for('update');
  return row;
}

export async function renewInvite(tx: Tx, id: string, tokenHash: Buffer, expiresAt: Date) {
  await tx
    .update(staffInvites)
    .set({ tokenHash, expiresAt, resendCount: sql`${staffInvites.resendCount} + 1` })
    .where(eq(staffInvites.id, id));
}

/** Ends every pending invite of a user (cancel, remove, re-invite). */
export async function cancelPendingInvites(tx: Tx, userId: string) {
  await tx
    .update(staffInvites)
    .set({ status: 'cancelled' })
    .where(and(eq(staffInvites.userId, userId), eq(staffInvites.status, 'pending')));
}

/** invites.expire: pending invites past their 7 days (NF-28). */
export async function expireInvites(tx: Tx, now: Date): Promise<number> {
  const rows = await tx
    .update(staffInvites)
    .set({ status: 'expired' })
    .where(and(eq(staffInvites.status, 'pending'), lt(staffInvites.expiresAt, now)))
    .returning({ id: staffInvites.id });
  return rows.length;
}

export async function revokeUserSessions(tx: Tx, userId: string, reason: string, now: Date) {
  await tx
    .update(sessions)
    .set({ revokedAt: now, revokedReason: reason })
    .where(
      and(
        eq(sessions.subjectType, 'user'),
        eq(sessions.subjectId, userId),
        isNull(sessions.revokedAt),
      ),
    );
}

export async function countSuperAdmins(tx: Tx): Promise<number> {
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(eq(users.role, 'super_admin'), inArray(users.status, ['pending', 'active', 'suspended'])),
    );
  return rows.length;
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    before: unknown;
    after: unknown;
    reason: string | null;
    requestId: string | null;
    ipHash: Buffer | null;
  },
) {
  await tx.insert(auditLogInAudit).values({ actorType: 'user', ...row });
}

/** Active store managers assigned to a branch (store alerts by email, AD §6.9). */
/** Active head office admins of an organisation (refunds above the threshold, reminders). */
export async function headOfficeAdmins(tx: Tx, organisationId: string) {
  return tx
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(
      and(
        eq(users.organisationId, organisationId),
        eq(users.role, 'head_office_admin'),
        eq(users.status, 'active'),
      ),
    )
    .orderBy(users.id);
}

export async function userNames(tx: Tx, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return tx
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, [...ids]));
}

export async function insertContactDetail(
  tx: Tx,
  row: {
    deviceId: string | null;
    emailEnc: Buffer;
    emailMasked: string;
    purpose: 'support_reply' | 'receipt' | 'refund_update';
    expiresAt: Date;
    now: Date;
  },
) {
  const { now, ...values } = row;
  const [created] = await tx
    .insert(contactDetailsInPii)
    .values({ ...values, createdAt: now })
    .returning({ id: contactDetailsInPii.id });
  if (!created) throw new Error('contact detail not inserted');
  return created.id;
}

export async function contactDetail(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      id: contactDetailsInPii.id,
      emailEnc: contactDetailsInPii.emailEnc,
      emailMasked: contactDetailsInPii.emailMasked,
      expiresAt: contactDetailsInPii.expiresAt,
    })
    .from(contactDetailsInPii)
    .where(eq(contactDetailsInPii.id, id));
  return row;
}

export async function setContactExpiry(tx: Tx, id: string, expiresAt: Date) {
  await tx.update(contactDetailsInPii).set({ expiresAt }).where(eq(contactDetailsInPii.id, id));
}

export async function branchManagers(tx: Tx, branchId: string) {
  const result = await tx.execute<{ id: string; email: string; name: string }>(sql`
    SELECT u.id, u.email, u.name FROM users u
      JOIN user_branches ub ON ub.user_id = u.id
     WHERE ub.branch_id = ${branchId} AND u.role = 'store_manager' AND u.status = 'active'
     ORDER BY u.id`);
  return result.rows;
}

/** Active managers and head office of an organisation, with their branches (daily summary). */
export async function summaryRecipients(tx: Tx, organisationId: string) {
  const result = await tx.execute<{
    id: string;
    email: string;
    name: string;
    role: string;
    branch_ids: string[] | null;
  }>(sql`
    SELECT u.id, u.email, u.name, u.role,
           array_agg(ub.branch_id) FILTER (WHERE ub.branch_id IS NOT NULL) AS branch_ids
      FROM users u LEFT JOIN user_branches ub ON ub.user_id = u.id
     WHERE u.organisation_id = ${organisationId} AND u.status = 'active'
       AND u.role IN ('store_manager', 'head_office_admin')
     GROUP BY u.id ORDER BY u.id`);
  return result.rows.map((r) => ({
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role as 'store_manager' | 'head_office_admin',
    branchIds: r.branch_ids ?? [],
  }));
}

/** The super admin's list of every staff account (11.1): search by name or email, filter by role. */
export async function adminUsers(
  tx: Tx,
  filter: {
    q: string | null;
    role: string | null;
    scope?: 'skipa_team' | 'live_sessions' | null;
    before: string | null;
    limit: number;
    now: Date;
  },
) {
  const scope = filter.scope ?? null;
  const like = filter.q === null ? null : `%${filter.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const result = await tx.execute<{
    id: string;
    name: string;
    email: string;
    role: string;
    status: string;
    organisation_name: string | null;
    last_sign_in_at: Date | string | null;
    active_sessions: string;
  }>(sql`
    SELECT u.id, u.name, u.email::text AS email, u.role, u.status, o.name AS organisation_name,
           u.last_sign_in_at,
           (SELECT count(*) FROM sessions s
             WHERE s.subject_type = 'user' AND s.subject_id = u.id AND s.revoked_at IS NULL
               AND s.absolute_expires_at > ${filter.now.toISOString()}::timestamptz) AS active_sessions
      FROM users u LEFT JOIN organisations o ON o.id = u.organisation_id
     WHERE u.status <> 'removed'
       AND (${like}::text IS NULL OR u.name ILIKE ${like} OR u.email::text ILIKE ${like})
       AND (${filter.role}::text IS NULL OR u.role = ${filter.role})
       AND (${scope}::text IS DISTINCT FROM 'skipa_team' OR u.organisation_id IS NULL)
       AND (${scope}::text IS DISTINCT FROM 'live_sessions' OR EXISTS (
              SELECT 1 FROM sessions s
               WHERE s.subject_type = 'user' AND s.subject_id = u.id AND s.revoked_at IS NULL
                 AND s.absolute_expires_at > ${filter.now.toISOString()}::timestamptz))
       AND (${filter.before}::uuid IS NULL OR u.id < ${filter.before}::uuid)
     ORDER BY u.id DESC
     LIMIT ${filter.limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    status: r.status,
    organisationName: r.organisation_name,
    lastSignInAt: r.last_sign_in_at === null ? null : new Date(r.last_sign_in_at),
    activeSessions: Number(r.active_sessions),
  }));
}

// ---- super admin: shoppers and the reason gate (RB-05, RB-07, SA-03, 11.1) ------------------------

export interface ShopperAdminRow {
  id: string;
  name: string;
  phoneEnc: Buffer;
  phoneMasked: string;
  emailEnc: Buffer | null;
  status: 'active' | 'suspended' | 'deleted';
  receipts: number;
  stars: number;
  storesVisited: number;
  createdAt: Date;
}

const shopperAdminSelect = sql`
  SELECT s.id, s.name, s.phone_enc, s.phone_masked, s.email_enc, s.status, s.created_at,
         (SELECT count(*)::int FROM orders o WHERE o.shopper_id = s.id
            AND o.status NOT IN ('created', 'pending', 'failed')) AS receipts,
         (SELECT coalesce(sum(delta), 0)::int FROM star_ledger l WHERE l.shopper_id = s.id) AS stars,
         (SELECT count(DISTINCT organisation_id)::int FROM orders o WHERE o.shopper_id = s.id
            AND o.status NOT IN ('created', 'pending', 'failed')) AS stores_visited
    FROM pii.shoppers s`;

type RawShopperAdmin = {
  id: string;
  name: string;
  phone_enc: Buffer;
  phone_masked: string;
  email_enc: Buffer | null;
  status: ShopperAdminRow['status'];
  created_at: Date | string;
  receipts: number;
  stars: number;
  stores_visited: number;
};

const shopperAdminOut = (r: RawShopperAdmin): ShopperAdminRow => ({
  id: r.id,
  name: r.name,
  phoneEnc: r.phone_enc,
  phoneMasked: r.phone_masked,
  emailEnc: r.email_enc,
  status: r.status,
  receipts: r.receipts,
  stars: r.stars,
  storesVisited: r.stores_visited,
  createdAt: new Date(r.created_at),
});

/** By the phone's lookup key, or the receipt a shopper paid; newest first otherwise. */
export async function adminShoppers(
  tx: Tx,
  filter: {
    phoneHmac: Buffer | null;
    receiptNumber: string | null;
    before: string | null;
    limit: number;
  },
) {
  const result = await tx.execute<RawShopperAdmin>(sql`
    ${shopperAdminSelect}
     WHERE (${filter.phoneHmac}::bytea IS NULL OR s.phone_hmac = ${filter.phoneHmac}::bytea)
       AND (${filter.receiptNumber}::text IS NULL OR s.id IN (
              SELECT o.shopper_id FROM receipts r JOIN orders o ON o.id = r.order_id
               WHERE r.receipt_number = ${filter.receiptNumber}))
       AND (${filter.before}::uuid IS NULL OR s.id < ${filter.before}::uuid)
     ORDER BY s.id DESC
     LIMIT ${filter.limit}`);
  return result.rows.map(shopperAdminOut);
}

export async function adminShopper(tx: Tx, id: string) {
  const result = await tx.execute<RawShopperAdmin>(sql`${shopperAdminSelect} WHERE s.id = ${id}`);
  const r = result.rows[0];
  return r ? shopperAdminOut(r) : undefined;
}

export async function suspendShopper(tx: Tx, id: string, reason: string, now: Date) {
  const updated = await tx
    .update(shoppersInPii)
    .set({ status: 'suspended', suspendedReason: reason, updatedAt: now })
    .where(and(eq(shoppersInPii.id, id), eq(shoppersInPii.status, 'active')))
    .returning({ id: shoppersInPii.id });
  if (updated.length === 0) return false;
  await tx
    .update(sessions)
    .set({ revokedAt: now, revokedReason: 'shopper_suspended' })
    .where(
      and(
        eq(sessions.subjectType, 'shopper'),
        eq(sessions.subjectId, id),
        isNull(sessions.revokedAt),
      ),
    );
  return true;
}

export async function insertAccessGrant(
  tx: Tx,
  row: {
    adminUserId: string;
    organisationId: string | null;
    subjectType: 'shopper' | 'organisation_shoppers' | 'order';
    subjectId: string | null;
    reason: string;
    grantTokenHash: Buffer;
    grantedAt: Date;
    expiresAt: Date;
  },
) {
  await tx.insert(personalDataAccessInAudit).values(row);
}

/** A grant this admin holds and that has not expired. */
export async function accessGrant(tx: Tx, adminUserId: string, tokenHash: Buffer, now: Date) {
  const [row] = await tx
    .select({
      subjectType: personalDataAccessInAudit.subjectType,
      subjectId: personalDataAccessInAudit.subjectId,
      organisationId: personalDataAccessInAudit.organisationId,
    })
    .from(personalDataAccessInAudit)
    .where(
      and(
        eq(personalDataAccessInAudit.grantTokenHash, tokenHash),
        eq(personalDataAccessInAudit.adminUserId, adminUserId),
        sql`${personalDataAccessInAudit.expiresAt} > ${now.toISOString()}::timestamptz`,
      ),
    );
  return row;
}

/** Whether the organisation exists, and the branch (if given) is its own. */
export async function organisationAndBranch(
  tx: Tx,
  organisationId: string,
  branchId: string | null,
) {
  const result = await tx.execute<{ ok: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM organisations WHERE id = ${organisationId})
       AND (${branchId}::uuid IS NULL OR EXISTS (
              SELECT 1 FROM branches WHERE id = ${branchId}::uuid
                AND organisation_id = ${organisationId})) AS ok`);
  return result.rows[0]?.ok === true;
}

/** Names of shoppers (stores' shopper list, ST-09), by id. */
export async function shopperNames(tx: Tx, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return tx
    .select({ id: shoppersInPii.id, name: shoppersInPii.name, status: shoppersInPii.status })
    .from(shoppersInPii)
    .where(inArray(shoppersInPii.id, [...ids]));
}

/**
 * What store staff may know of these shoppers (see shopper-label.ts): name, masked number,
 * status, and whether their latest store_profile_sharing consent for this store is a yes (ST-09).
 */
/** Shoppers with an active or suspended account (the platform growth report, gap 91). */
export async function registeredShopperCount(tx: Tx) {
  const result = await tx.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM pii.shoppers WHERE status <> 'deleted'`,
  );
  return result.rows[0]?.n ?? 0;
}

export async function labelSources(tx: Tx, organisationId: string, shopperIds: readonly string[]) {
  if (shopperIds.length === 0) return [];
  const result = await tx.execute<{
    id: string;
    name: string;
    phone_masked: string;
    status: string;
    shared: boolean | null;
  }>(sql`
    SELECT s.id, s.name, s.phone_masked, s.status,
           (SELECT c.granted FROM pii.consents c
             WHERE c.shopper_id = s.id AND c.kind = 'store_profile_sharing'
               AND c.organisation_id = ${organisationId}::uuid
             ORDER BY c.recorded_at DESC LIMIT 1) AS shared
      FROM pii.shoppers s
     WHERE s.id = ANY(${`{${[...new Set(shopperIds)].join(',')}}`}::uuid[])`);
  return result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    phoneMasked: r.phone_masked,
    status: r.status,
    sharedWithStore: r.shared === true,
  }));
}

const PAID_ORDER = sql`o.status NOT IN ('created', 'pending', 'failed')`;

/** The shopper detail's figures (frontend gap 84): no names of stores, so no grant is needed. */
export async function adminShopperFigures(tx: Tx, id: string) {
  const result = await tx.execute<{
    last_visit_at: string | null;
    total_spent: string;
    open_refunds: number;
    devices: number;
    notice_version: string | null;
  }>(sql`
    SELECT
      (SELECT to_char(max(ss.started_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
         FROM shopping_sessions ss WHERE ss.shopper_id = ${id}) AS last_visit_at,
      (SELECT coalesce(sum(o.total_kobo), 0) FROM orders o
        WHERE o.shopper_id = ${id} AND ${PAID_ORDER}) AS total_spent,
      (SELECT count(*)::int FROM refunds r JOIN orders o ON o.id = r.order_id
        WHERE o.shopper_id = ${id}
          AND r.status IN ('requested', 'awaiting_head_office', 'approved')) AS open_refunds,
      (SELECT count(DISTINCT x.device_id)::int FROM (
          SELECT device_id FROM shopping_sessions WHERE shopper_id = ${id}
          UNION SELECT device_id FROM orders WHERE shopper_id = ${id}) x) AS devices,
      (SELECT c.notice_version FROM pii.consents c
        WHERE c.shopper_id = ${id} AND c.kind = 'privacy_notice' AND c.granted
        ORDER BY c.recorded_at DESC LIMIT 1) AS notice_version`);
  const r = result.rows[0];
  return {
    lastVisitAt: r?.last_visit_at ?? null,
    totalSpentKobo: Number(r?.total_spent ?? 0),
    openRefunds: r?.open_refunds ?? 0,
    devices: r?.devices ?? 0,
    privacyNoticeVersion: r?.notice_version ?? null,
  };
}

/** Each store the shopper paid at: visits, stars there, whether they share their profile (gap 84). */
export async function adminShopperStores(tx: Tx, id: string) {
  const result = await tx.execute<{
    organisation_id: string;
    name: string;
    visits: number;
    spent: string;
    last_paid_at: string;
    stars: number;
    shares: boolean | null;
  }>(sql`
    SELECT og.id AS organisation_id, og.name, count(*)::int AS visits, sum(o.total_kobo) AS spent,
           to_char(max(o.paid_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS last_paid_at,
           (SELECT coalesce(sum(l.delta), 0)::int FROM star_ledger l
             WHERE l.shopper_id = ${id} AND l.organisation_id = og.id) AS stars,
           (SELECT c.granted FROM pii.consents c
             WHERE c.shopper_id = ${id} AND c.kind = 'store_profile_sharing'
               AND c.organisation_id = og.id
             ORDER BY c.recorded_at DESC LIMIT 1) AS shares
      FROM orders o JOIN organisations og ON og.id = o.organisation_id
     WHERE o.shopper_id = ${id} AND ${PAID_ORDER}
     GROUP BY og.id, og.name ORDER BY max(o.paid_at) DESC`);
  return result.rows.map((r) => ({
    organisationId: r.organisation_id,
    name: r.name,
    visits: r.visits,
    spentKobo: Number(r.spent),
    lastPaidAt: r.last_paid_at,
    stars: r.stars,
    sharesProfile: r.shares === true,
  }));
}

/** A shopper's receipts across stores, newest first (gap 84; the service checks the grant). */
export async function adminShopperOrders(
  tx: Tx,
  id: string,
  before: { issuedAt: Date; id: string } | null,
  limit: number,
) {
  const result = await tx.execute<{
    id: string;
    order_id: string;
    receipt_number: string;
    store_name: string;
    branch_name: string;
    issued_at: Date | string;
    total_kobo: string;
    status: string;
    item_count: number;
    channel: string | null;
  }>(sql`
    SELECT r.id, o.id AS order_id, r.receipt_number, og.name AS store_name, b.name AS branch_name,
           r.issued_at, o.total_kobo, o.status, o.item_count,
           (SELECT coalesce(a.channel_paid, a.channel_requested) FROM payment_attempts a
             WHERE a.order_id = o.id AND a.status = 'success' LIMIT 1) AS channel
      FROM receipts r JOIN orders o ON o.id = r.order_id
      JOIN branches b ON b.id = r.branch_id JOIN organisations og ON og.id = r.organisation_id
     WHERE o.shopper_id = ${id}
       AND (${before === null}
            OR (r.issued_at, r.id) < (${before?.issuedAt.toISOString() ?? null}::timestamptz,
                                      ${before?.id ?? null}::uuid))
     ORDER BY r.issued_at DESC, r.id DESC LIMIT ${limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    receiptNumber: r.receipt_number,
    storeName: r.store_name,
    branchName: r.branch_name,
    issuedAt: new Date(r.issued_at),
    totalKobo: Number(r.total_kobo),
    status: r.status,
    itemCount: r.item_count,
    channel: r.channel,
  }));
}

/** The users screen's tabs (gap 100): everyone not removed, the Skipa team, and who is signed in. */
export async function adminUserCounts(tx: Tx, now: Date) {
  const result = await tx.execute<{
    all: number;
    skipa_team: number;
    live_sessions: number;
    pending: number;
    suspended: number;
  }>(sql`
    SELECT count(*)::int AS all,
           (count(*) FILTER (WHERE u.organisation_id IS NULL))::int AS skipa_team,
           (count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM sessions s
               WHERE s.subject_type = 'user' AND s.subject_id = u.id AND s.revoked_at IS NULL
                 AND s.absolute_expires_at > ${now.toISOString()}::timestamptz)))::int AS live_sessions,
           (count(*) FILTER (WHERE u.status = 'pending'))::int AS pending,
           (count(*) FILTER (WHERE u.status = 'suspended'))::int AS suspended
      FROM users u WHERE u.status <> 'removed'`);
  const r = result.rows[0];
  return {
    all: r?.all ?? 0,
    skipaTeam: r?.skipa_team ?? 0,
    liveSessions: r?.live_sessions ?? 0,
    pending: r?.pending ?? 0,
    suspended: r?.suspended ?? 0,
  };
}
