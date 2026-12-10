// Roles and permissions (AD §6.3). The single source: the API's requirePermission() checks these
// strings and the dashboards use the same map to hide what a role cannot do. Scope (which
// organisations and branches) is separate: a store manager's `live.read` covers assigned branches,
// a head office admin's covers every branch of the organisation.

export const ROLES = [
  'exit_checker',
  'store_manager',
  'head_office_admin',
  'super_admin',
  'support_agent',
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'exit.check',
  'live.read',
  'receipts.read',
  'exit_log.read',
  'exit_log.resolve',
  'refunds.approve',
  'refunds.decline',
  'refunds.approve_head_office',
  'refunds.record_payment',
  'support.reply',
  'support.escalate',
  'branch.switch',
  'branch.details.update',
  'staff.invite',
  'settings.flagging.update',
  'settings.limits.update',
  'settings.channels.update',
  'catalogue.update',
  'branding.publish',
  'faqs.update',
  'recon.read',
  'recon.resolve',
  'payouts.read',
  'exports.create',
  'audit.read',
  'data_requests.read',
  // Super admin areas (admin.*); support agents get admin.read only (GET, masked).
  'admin.read',
  'admin.stores',
  'admin.billing',
  'admin.flags',
  'admin.config',
  'admin.users',
  'admin.view_as',
  'admin.platform_switch',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const STORE_MANAGER: readonly Permission[] = [
  'live.read',
  'receipts.read',
  'exit_log.read',
  'exit_log.resolve',
  'refunds.approve',
  'refunds.decline',
  'refunds.record_payment',
  'support.reply',
  'support.escalate',
  'branch.switch',
  'branch.details.update',
  'staff.invite',
  'recon.read',
  'payouts.read',
  'exports.create',
];

const HEAD_OFFICE: readonly Permission[] = [
  ...STORE_MANAGER,
  'refunds.approve_head_office',
  'settings.flagging.update',
  'settings.limits.update',
  'settings.channels.update',
  'catalogue.update',
  'branding.publish',
  'faqs.update',
  'recon.resolve',
  'audit.read',
  'data_requests.read',
];

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  exit_checker: ['exit.check'],
  store_manager: STORE_MANAGER,
  head_office_admin: HEAD_OFFICE,
  // Refund decisions and payments stay with the store (AD-07); the checker role is store staff.
  super_admin: PERMISSIONS.filter(
    (p) =>
      p !== 'exit.check' &&
      p !== 'exit_log.resolve' &&
      p !== 'refunds.approve' &&
      p !== 'refunds.decline' &&
      p !== 'refunds.approve_head_office' &&
      p !== 'refunds.record_payment',
  ),
  support_agent: [
    'live.read',
    'receipts.read',
    'exit_log.read',
    'recon.read',
    'payouts.read',
    'admin.read',
  ],
};

export function permissionsFor(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Which roles each role may invite (AD §6.3 staff.invite). */
export const INVITABLE_ROLES: Readonly<Record<Role, readonly Role[]>> = {
  exit_checker: [],
  store_manager: ['exit_checker', 'store_manager'],
  head_office_admin: ['exit_checker', 'store_manager', 'head_office_admin'],
  super_admin: ROLES,
  support_agent: [],
};

export function canInvite(inviter: Role, invitee: Role): boolean {
  return INVITABLE_ROLES[inviter].includes(invitee);
}

/** Skipa team roles have no organisation (users_check in schema.sql). */
export function isPlatformRole(role: Role): boolean {
  return role === 'super_admin' || role === 'support_agent';
}

export type StaffSurface = 'exit' | 'store' | 'admin';

/** The app each role signs in to. */
export function surfaceForRole(role: Role): StaffSurface {
  if (role === 'exit_checker') return 'exit';
  return isPlatformRole(role) ? 'admin' : 'store';
}
