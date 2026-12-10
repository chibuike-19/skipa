// Store staff management (RB-01, RB-03, RB-04, NF-28; AD §6.3). Invites go by email to every
// role, exit checkers included (AD-04): a pending user, a single-use link valid for 7 days, and
// activation on the first sign-in with the link (IdentityService.verifyCode). Every change is
// written to audit.audit_log with before, after and reason, and ends the person's sessions where
// their access changed.
import { randomBytes } from 'node:crypto';

import { canInvite, isPlatformRole, ROLES, type Role } from '@skipa/domain/rbac';
import { formatWatDate } from '@skipa/domain/time';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { maskEmail, type PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Counters } from '../../platform/rate-limit.ts';
import { hashToken } from '../../platform/tokens.ts';
import type { ServerAnalytics } from '../analytics/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import * as repo from './repo.ts';
import { SECOND_STEP_FLAG } from './service.ts';

const DAY = 86_400_000;
export const INVITE_TTL_MS = 7 * DAY;
export const INVITES_PER_ORG_PER_HOUR = 30;

export type StoreRole = 'exit_checker' | 'store_manager' | 'head_office_admin';

const ROLE_LABEL: Record<Role, string> = {
  exit_checker: 'an exit checker',
  store_manager: 'a store manager',
  head_office_admin: 'a head office admin',
  super_admin: 'a super admin',
  support_agent: 'a support agent',
};

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: 'pending' | 'active' | 'suspended' | 'removed';
  branchIds: string[];
  invitedAt?: string | null;
  lastSignInAt?: string | null;
  activeSessions?: number;
}

export interface StaffDeps {
  db: Database;
  crypto: PiiCrypto;
  notifications: NotificationsService;
  analytics: ServerAnalytics;
  counters: Counters;
  logger: Logger;
  storeAppUrl: string;
  exitAppUrl: string;
  adminAppUrl?: string;
  now?: () => Date;
}

interface ActorContext {
  actor: StaffIdentity;
  ip: string;
}

function toMember(row: repo.StaffRow): StaffMember {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role as Role,
    status: row.status as StaffMember['status'],
    branchIds: row.branchIds,
    invitedAt: row.invitedAt?.toISOString() ?? null,
    lastSignInAt: row.lastSignInAt?.toISOString() ?? null,
    activeSessions: row.activeSessions,
  };
}

function invalid(field: string, reason: string, message: string): AppError {
  return new AppError('SYS-400', { message, details: { field, reason } });
}

export class StaffService {
  private readonly deps: StaffDeps;
  private readonly now: () => Date;

  constructor(deps: StaffDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  private organisationOf(actor: StaffIdentity): string {
    if (actor.organisationId === null)
      throw new AppError('AUTH-005', { message: 'store staff routes need an organisation' });
    return actor.organisationId;
  }

  private isHeadOffice(actor: StaffIdentity) {
    return actor.role === 'head_office_admin';
  }

  /** Branches the actor may manage staff for: all of the organisation's for head office. */
  private async manageableBranches(tx: Tx, actor: StaffIdentity, organisationId: string) {
    return this.isHeadOffice(actor)
      ? repo.organisationBranchIds(tx, organisationId)
      : [...actor.branchIds];
  }

  private scoped<T>(organisationId: string, fn: (tx: Tx) => Promise<T>) {
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, fn);
  }

  private async member(tx: Tx, organisationId: string, userId: string) {
    const rows = await repo.listStaff(tx, organisationId, null, this.now());
    const row = rows.find((r) => r.id === userId);
    if (!row) throw new Error('staff member vanished inside its transaction');
    return toMember(row);
  }

  /** The target must be store staff of the actor's organisation, within the actor's branches. */
  private async target(tx: Tx, actor: StaffIdentity, organisationId: string, userId: string) {
    const user = await repo.lockUser(tx, userId);
    if (!user || user.organisationId !== organisationId || user.status === 'removed')
      throw new AppError('SYS-404', { message: 'no such staff member' });
    const branchIds = await repo.userBranchIds(tx, user.id);
    if (!this.isHeadOffice(actor)) {
      // Managers manage exit checkers and managers sharing one of their branches.
      const shared = branchIds.some((b) => actor.branchIds.includes(b));
      if (!shared || !canInvite(actor.role, user.role as Role))
        throw new AppError('SYS-404', { message: 'no such staff member in your branches' });
    }
    return { ...user, role: user.role as Role, branchIds };
  }

  private async checkBranches(
    tx: Tx,
    actor: StaffIdentity,
    organisationId: string,
    role: StoreRole,
    branchIds: readonly string[],
  ): Promise<string[]> {
    const unique = [...new Set(branchIds)];
    if (role === 'head_office_admin') {
      if (unique.length > 0)
        throw invalid('branchIds', 'not_allowed', 'head office admins cover every branch');
      return [];
    }
    if (role === 'exit_checker' && unique.length !== 1)
      throw invalid('branchIds', 'exactly_one', 'an exit checker works at exactly one branch');
    if (unique.length === 0) throw invalid('branchIds', 'required', 'choose at least one branch');
    const allowed = await this.manageableBranches(tx, actor, organisationId);
    if (unique.some((b) => !allowed.includes(b)))
      throw new AppError('AUTH-005', { message: 'branch outside your access' });
    return unique.sort();
  }

  private async audit(
    tx: Tx,
    context: ActorContext,
    organisationId: string | null,
    action: string,
    targetId: string,
    before: unknown,
    after: unknown,
    reason: string | null,
  ) {
    await repo.insertAudit(tx, {
      actorId: context.actor.id,
      actorRole: context.actor.role,
      organisationId,
      action,
      targetType: 'user',
      targetId,
      before,
      after,
      reason,
      requestId: currentRequestId() ?? null,
      ipHash: this.deps.crypto.lookupKey('ip', context.ip),
    });
  }

  private inviteLink(role: Role, token: string) {
    const base =
      role === 'exit_checker'
        ? this.deps.exitAppUrl
        : isPlatformRole(role)
          ? (this.deps.adminAppUrl ?? 'https://admin.skipa.ng')
          : this.deps.storeAppUrl;
    return `${base.replace(/\/$/, '')}/invite/${token}`;
  }

  private async sendInvite(
    tx: Tx,
    input: {
      userId: string;
      inviteId: string;
      email: string;
      name: string;
      role: Role;
      organisationId: string | null;
      organisationName: string;
      inviterName: string;
      token: string;
      expiresAt: Date;
    },
  ) {
    await this.deps.notifications.sendEmail(tx, {
      to: input.email,
      destinationMasked: maskEmail(input.email),
      templateKey: 'staff_invite',
      params: {
        name: input.name,
        inviterName: input.inviterName,
        organisationName: input.organisationName,
        roleLabel: ROLE_LABEL[input.role],
        link: this.inviteLink(input.role, input.token),
        expiresOn: formatWatDate(input.expiresAt),
      },
      recipient: { type: 'user', id: input.userId },
      organisationId: input.organisationId,
      related: { type: 'staff_invite', id: input.inviteId },
      priority: 'critical',
    });
  }

  // ---- read -----------------------------------------------------------------------------------

  async list(actor: StaffIdentity): Promise<StaffMember[]> {
    const organisationId = this.organisationOf(actor);
    const rows = await this.scoped(organisationId, (tx) =>
      repo.listStaff(
        tx,
        organisationId,
        this.isHeadOffice(actor) ? null : actor.branchIds,
        this.now(),
      ),
    );
    return rows.map(toMember);
  }

  // ---- invite ---------------------------------------------------------------------------------

  async invite(
    context: ActorContext,
    input: { name: string; email: string; role: StoreRole; branchIds: string[] },
  ): Promise<StaffMember> {
    const { actor } = context;
    const organisationId = this.organisationOf(actor);
    if (!canInvite(actor.role, input.role))
      throw new AppError('AUTH-005', { message: `${actor.role} cannot invite ${input.role}` });
    const name = input.name.trim();
    if (name.length < 2 || name.length > 80)
      throw invalid('name', 'length', 'name must be 2–80 characters');
    const email = input.email.trim().toLowerCase();

    // AD §6.2: 30 invites per hour per organisation.
    const count = await this.deps.counters.hit(`invite|${organisationId}`, 3_600_000);
    if (count > INVITES_PER_ORG_PER_HOUR)
      throw new AppError('SYS-429', { message: 'invites per organisation per hour exceeded' });

    const now = this.now();
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);

    return this.scoped(organisationId, async (tx) => {
      const branchIds = await this.checkBranches(
        tx,
        actor,
        organisationId,
        input.role,
        input.branchIds,
      );
      const organisation = await repo.organisationSummary(tx, organisationId);

      // One account per email across Skipa (users.email is unique).
      const existing = await repo.findUserByEmail(tx, email);
      let userId: string;
      if (existing) {
        if (existing.organisationId !== organisationId || existing.status !== 'removed') {
          throw invalid(
            'email',
            existing.status === 'pending' && existing.organisationId === organisationId
              ? 'already_invited'
              : 'already_registered',
            'this email already has a Skipa account or a pending invite',
          );
        }
        // Someone removed earlier is invited back: same account, fresh role and branches.
        userId = existing.id;
        await repo.updateUser(
          tx,
          userId,
          {
            name,
            role: input.role,
            status: 'pending',
            invitedBy: actor.id,
            invitedAt: now,
            activatedAt: null,
          },
          now,
        );
      } else {
        userId = await repo.insertStaffUser(tx, {
          organisationId,
          email,
          name,
          role: input.role,
          invitedBy: actor.id,
          invitedAt: now,
        });
      }
      await repo.setUserBranches(tx, userId, organisationId, branchIds);
      await repo.cancelPendingInvites(tx, userId);
      const inviteId = await repo.insertInvite(tx, {
        organisationId,
        userId,
        email,
        tokenHash: hashToken(token),
        expiresAt,
        invitedBy: actor.id,
      });
      await this.sendInvite(tx, {
        userId,
        inviteId,
        email,
        name,
        role: input.role,
        organisationId,
        organisationName: organisation?.name ?? 'your store',
        inviterName: actor.name,
        token,
        expiresAt,
      });
      await this.audit(
        tx,
        context,
        organisationId,
        'staff.invite',
        userId,
        null,
        {
          role: input.role,
          branchIds,
        },
        null,
      );
      await this.deps.analytics.track(
        tx,
        'staff_invited',
        { app: 'store', userId: actor.id, organisationId },
        { role: input.role, channel: 'email' },
      );
      return this.member(tx, organisationId, userId);
    });
  }

  /**
   * The first head office admin of a new store, invited by a super admin as the organisation is
   * created (PRD 11.1), inside that transaction. The email must not already have a Skipa account.
   */
  async inviteFirstHeadOfficeIn(
    tx: Tx,
    context: ActorContext,
    input: { organisationId: string; organisationName: string; name: string; email: string },
  ): Promise<string> {
    const email = input.email.trim().toLowerCase();
    if (await repo.findUserByEmail(tx, email))
      throw new AppError('SYS-409', {
        message: 'this email already has a Skipa account',
        details: { field: 'headOfficeEmail' },
      });
    const now = this.now();
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
    const userId = await repo.insertStaffUser(tx, {
      organisationId: input.organisationId,
      email,
      name: input.name,
      role: 'head_office_admin',
      invitedBy: context.actor.id,
      invitedAt: now,
    });
    const inviteId = await repo.insertInvite(tx, {
      organisationId: input.organisationId,
      userId,
      email,
      tokenHash: hashToken(token),
      expiresAt,
      invitedBy: context.actor.id,
    });
    await this.sendInvite(tx, {
      userId,
      inviteId,
      email,
      name: input.name,
      role: 'head_office_admin',
      organisationId: input.organisationId,
      organisationName: input.organisationName,
      inviterName: 'Skipa',
      token,
      expiresAt,
    });
    await this.audit(
      tx,
      context,
      input.organisationId,
      'staff.invite',
      userId,
      null,
      { role: 'head_office_admin', firstHeadOffice: true },
      null,
    );
    return userId;
  }

  /** GET /v1/admin/users (11.1): everyone with a Skipa staff account, newest first. */
  async adminList(query: { q?: string; role?: string; scope?: string; cursor?: string }) {
    if (query.scope && query.scope !== 'skipa_team' && query.scope !== 'live_sessions')
      throw new AppError('SYS-400', {
        message: 'scope is skipa_team or live_sessions',
        details: { field: 'scope' },
      });
    const before = query.cursor ? Buffer.from(query.cursor, 'base64url').toString('utf8') : null;
    if (before !== null && !/^[0-9a-f-]{36}$/.test(before))
      throw new AppError('SYS-400', { message: 'bad cursor', details: { field: 'cursor' } });
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.adminUsers(tx, {
        q: query.q?.trim() || null,
        role: query.role?.trim() || null,
        scope: (query.scope || null) as 'skipa_team' | 'live_sessions' | null,
        before,
        limit: 51,
        now: this.now(),
      }),
    );
    const data = rows.slice(0, 50);
    const last = data.at(-1);
    return {
      data: data.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role as
          'exit_checker' | 'store_manager' | 'head_office_admin' | 'super_admin' | 'support_agent',
        organisationName: u.organisationName,
        status: u.status,
        lastSignInAt: u.lastSignInAt?.toISOString() ?? null,
        activeSessions: u.activeSessions,
      })),
      nextCursor: rows.length > 50 && last ? Buffer.from(last.id).toString('base64url') : null,
    };
  }

  /** A new link (the old one stops working) and a fresh 7 days. */
  async resendInvite(context: ActorContext, userId: string): Promise<void> {
    const { actor } = context;
    const organisationId = this.organisationOf(actor);
    const count = await this.deps.counters.hit(`invite|${organisationId}`, 3_600_000);
    if (count > INVITES_PER_ORG_PER_HOUR)
      throw new AppError('SYS-429', { message: 'invites per organisation per hour exceeded' });
    const now = this.now();
    await this.scoped(organisationId, async (tx) => {
      const user = await this.target(tx, actor, organisationId, userId);
      const invite =
        user.status === 'pending' ? await repo.lockPendingInvite(tx, user.id) : undefined;
      if (!invite) throw invalid('userId', 'no_pending_invite', 'no pending invite to resend');
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
      await repo.renewInvite(tx, invite.id, hashToken(token), expiresAt);
      const organisation = await repo.organisationSummary(tx, organisationId);
      await this.sendInvite(tx, {
        userId: user.id,
        inviteId: invite.id,
        email: user.email,
        name: user.name,
        role: user.role,
        organisationId,
        organisationName: organisation?.name ?? 'your store',
        inviterName: actor.name,
        token,
        expiresAt,
      });
      await this.audit(
        tx,
        context,
        organisationId,
        'staff.invite.resend',
        user.id,
        null,
        {
          resendCount: invite.resendCount + 1,
        },
        null,
      );
    });
  }

  async cancelInvite(
    context: ActorContext,
    userId: string,
    reason: string | null = null,
  ): Promise<void> {
    const { actor } = context;
    const organisationId = this.organisationOf(actor);
    const now = this.now();
    await this.scoped(organisationId, async (tx) => {
      const user = await this.target(tx, actor, organisationId, userId);
      const invite =
        user.status === 'pending' ? await repo.lockPendingInvite(tx, user.id) : undefined;
      if (!invite) throw invalid('userId', 'no_pending_invite', 'no pending invite to cancel');
      await repo.cancelPendingInvites(tx, user.id);
      await repo.updateUser(tx, user.id, { status: 'removed' }, now);
      await this.audit(
        tx,
        context,
        organisationId,
        'staff.invite.cancel',
        user.id,
        { status: 'pending' },
        { status: 'removed' },
        reason,
      );
    });
  }

  // ---- change and remove (RB-03, RB-04) ---------------------------------------------------------

  async update(
    context: ActorContext,
    userId: string,
    patch: {
      status?: 'active' | 'suspended' | undefined;
      role?: StoreRole | undefined;
      branchIds?: string[] | undefined;
      reason: string;
    },
  ): Promise<StaffMember> {
    const { actor } = context;
    const organisationId = this.organisationOf(actor);
    const reason = patch.reason.trim();
    if (reason.length < 3) throw invalid('reason', 'required', 'give a reason for the change');
    if (userId === actor.id)
      throw new AppError('AUTH-005', { message: 'you cannot change your own access' });
    const now = this.now();

    return this.scoped(organisationId, async (tx) => {
      const user = await this.target(tx, actor, organisationId, userId);
      const before = { status: user.status, role: user.role, branchIds: user.branchIds };
      const role = patch.role ?? (user.role as StoreRole);
      if (patch.role !== undefined && !canInvite(actor.role, patch.role))
        throw new AppError('AUTH-005', { message: `${actor.role} cannot assign ${patch.role}` });
      if (patch.status !== undefined && user.status === 'pending')
        throw invalid('status', 'pending', 'the invite has not been accepted yet');

      // A role change that keeps the branches still has to fit the new role.
      const wantedBranches =
        patch.branchIds ?? (role === 'head_office_admin' ? [] : user.branchIds);
      if (patch.branchIds !== undefined || patch.role !== undefined) {
        // Managers keep branches of other managers they cannot see; only change what they can.
        const branchIds = await this.checkBranches(tx, actor, organisationId, role, wantedBranches);
        await repo.setUserBranches(tx, user.id, organisationId, branchIds);
      }
      const set: Parameters<typeof repo.updateUser>[2] = {};
      if (patch.role !== undefined) set.role = patch.role;
      if (patch.status !== undefined) set.status = patch.status;
      if (Object.keys(set).length > 0) await repo.updateUser(tx, user.id, set, now);

      const after = await this.member(tx, organisationId, user.id);
      // Immediate effect: access changed → sessions end (an exit session is bound to a branch).
      const changed =
        after.status !== before.status ||
        after.role !== before.role ||
        after.branchIds.join() !== [...before.branchIds].sort().join();
      if (changed) await repo.revokeUserSessions(tx, user.id, 'access_changed', now);
      await this.audit(
        tx,
        context,
        organisationId,
        'staff.update',
        user.id,
        before,
        { status: after.status, role: after.role, branchIds: after.branchIds },
        reason,
      );
      return await this.member(tx, organisationId, user.id);
    });
  }

  async remove(context: ActorContext, userId: string, reason: string | null = null): Promise<void> {
    const { actor } = context;
    const organisationId = this.organisationOf(actor);
    if (userId === actor.id)
      throw new AppError('AUTH-005', { message: 'you cannot remove yourself' });
    const now = this.now();
    await this.scoped(organisationId, async (tx) => {
      const user = await this.target(tx, actor, organisationId, userId);
      await repo.cancelPendingInvites(tx, user.id);
      await repo.updateUser(tx, user.id, { status: 'removed' }, now);
      await repo.revokeUserSessions(tx, user.id, 'removed', now);
      await this.audit(
        tx,
        context,
        organisationId,
        'staff.remove',
        user.id,
        {
          status: user.status,
          role: user.role,
          branchIds: user.branchIds,
        },
        { status: 'removed' },
        reason,
      );
    });
  }

  // ---- sessions of someone you manage (RB-03, RB-04) ------------------------------------------

  /** GET /v1/store/staff/{userId}/sessions: their signed-in devices, newest activity first. */
  async sessionsOf(context: ActorContext, userId: string) {
    const { actor } = context;
    const organisationId = this.organisationOf(actor);
    const now = this.now();
    const rows = await this.scoped(organisationId, async (tx) => {
      const user = await this.target(tx, actor, organisationId, userId);
      return repo.activeUserSessions(tx, user.id, now);
    });
    return rows.map((r) => ({
      id: r.id,
      surface: r.surface,
      createdAt: r.createdAt.toISOString(),
      lastSeenAt: r.lastSeenAt.toISOString(),
      userAgent: r.userAgent,
      current: false,
    }));
  }

  /** DELETE /v1/store/staff/{userId}/sessions/{sessionId}: sign one device out, logged. */
  async endSession(
    context: ActorContext,
    userId: string,
    sessionId: string,
    reason: string | null,
  ): Promise<void> {
    const { actor } = context;
    const organisationId = this.organisationOf(actor);
    const now = this.now();
    await this.scoped(organisationId, async (tx) => {
      const user = await this.target(tx, actor, organisationId, userId);
      const session = (await repo.activeUserSessions(tx, user.id, now)).find(
        (s) => s.id === sessionId,
      );
      if (!session) throw new AppError('SYS-404', { message: 'no such session' });
      const exitDeviceId = await repo.revokeSession(tx, session.id, 'ended_by_manager', now);
      if (exitDeviceId !== null)
        await this.deps.notifications.resolveAlertIn(tx, `EXIT-004:${exitDeviceId}`, now);
      await this.audit(
        tx,
        context,
        organisationId,
        'staff.session.end',
        user.id,
        { sessionId: session.id, surface: session.surface },
        { revoked: true },
        reason,
      );
    });
  }

  // ---- Skipa team (used by the admin users screen in M6) ----------------------------------------

  /**
   * Guard for inviting a Skipa team member (AD §6.3, SA-01): a second super admin may only be
   * invited once the TOTP second step is switched on (AUTH-010).
   */
  async assertCanInviteSkipaTeam(tx: Tx, role: Role): Promise<void> {
    if (!isPlatformRole(role) || !ROLES.includes(role))
      throw invalid('role', 'not_platform_role', 'not a Skipa team role');
    if (role !== 'super_admin') return;
    const flagOn = await repo.isFlagEnabled(tx, SECOND_STEP_FLAG);
    if (!flagOn && (await repo.countSuperAdmins(tx)) >= 1) throw new AppError('AUTH-010');
  }

  /** GET /v1/admin/users/summary (gap 100): the counts on the users screen's tabs. */
  async adminSummary() {
    return this.deps.db.withPlatformTx((tx) => repo.adminUserCounts(tx, this.now()));
  }

  /**
   * POST /v1/admin/users (gap 100; lead, 8 Dec 2026): a super admin invites a Skipa team member.
   * The link opens the admin app; it is single-use and lasts 7 days. A second super admin waits
   * for the second sign-in step (AUTH-010).
   */
  async inviteSkipaTeam(
    context: ActorContext,
    input: { name: string; email: string; role: 'super_admin' | 'support_agent' },
  ) {
    const { actor } = context;
    const name = input.name.trim();
    if (name.length < 2 || name.length > 80)
      throw invalid('name', 'length', 'name must be 2–80 characters');
    const email = input.email.trim().toLowerCase();
    const count = await this.deps.counters.hit('invite|skipa', 3_600_000);
    if (count > INVITES_PER_ORG_PER_HOUR)
      throw new AppError('SYS-429', { message: 'invites per hour exceeded' });
    const now = this.now();
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
    return this.deps.db.withPlatformTx(async (tx) => {
      await this.assertCanInviteSkipaTeam(tx, input.role);
      const existing = await repo.findUserByEmail(tx, email);
      let userId: string;
      if (existing) {
        if (existing.organisationId !== null || existing.status !== 'removed')
          throw invalid(
            'email',
            existing.status === 'pending' ? 'already_invited' : 'already_registered',
            'this email already has a Skipa account or a pending invite',
          );
        userId = existing.id;
        await repo.updateUser(
          tx,
          userId,
          {
            name,
            role: input.role,
            status: 'pending',
            invitedBy: actor.id,
            invitedAt: now,
            activatedAt: null,
          },
          now,
        );
      } else {
        userId = await repo.insertStaffUser(tx, {
          organisationId: null,
          email,
          name,
          role: input.role,
          invitedBy: actor.id,
          invitedAt: now,
        });
      }
      await repo.cancelPendingInvites(tx, userId);
      const inviteId = await repo.insertInvite(tx, {
        organisationId: null,
        userId,
        email,
        tokenHash: hashToken(token),
        expiresAt,
        invitedBy: actor.id,
      });
      await this.sendInvite(tx, {
        userId,
        inviteId,
        email,
        name,
        role: input.role,
        organisationId: null,
        organisationName: 'Skipa',
        inviterName: actor.name,
        token,
        expiresAt,
      });
      await this.audit(tx, context, null, 'staff.invite', userId, null, { role: input.role }, null);
      return {
        id: userId,
        name,
        email,
        role: input.role,
        organisationName: null,
        status: 'pending' as const,
        lastSignInAt: null,
        activeSessions: 0,
      };
    });
  }

  /**
   * DELETE /v1/admin/users/{id}/sessions (gap 100; lead, 8 Dec 2026): a super admin signs someone
   * out everywhere, with a reason. Not their own account (they sign out). They can sign in again
   * unless suspended.
   */
  async endAllSessions(context: ActorContext, userId: string, reason: string) {
    const text = reason.trim();
    if (text.length < 10)
      throw invalid('reason', 'length', 'give a reason of at least 10 characters');
    if (userId === context.actor.id)
      throw new AppError('SYS-409', { message: 'sign out instead to end your own sessions' });
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const user = await repo.findUser(tx, userId);
      if (!user || user.status === 'removed')
        throw new AppError('SYS-404', { message: 'no such user' });
      const active = (await repo.activeUserSessions(tx, userId, now)).length;
      await repo.revokeUserSessions(tx, userId, 'ended_by_admin', now);
      await this.audit(
        tx,
        context,
        user.organisationId,
        'user.sessions.end',
        userId,
        { activeSessions: active },
        { activeSessions: 0 },
        text,
      );
    });
  }

  // ---- invites.expire (hourly) ------------------------------------------------------------------

  async expireInvites(): Promise<number> {
    const now = this.now();
    const expired = await this.deps.db.withPlatformTx((tx) => repo.expireInvites(tx, now));
    if (expired > 0)
      this.deps.logger.info({ event: 'invites.expired', count: expired }, 'invites expired');
    return expired;
  }
}
