/** Who may do what. The API checks this; the database separately keeps businesses apart. */
export const ROLES = ['owner', 'manager', 'front_desk', 'staff'] as const;
export type Role = (typeof ROLES)[number];

const EVERYONE: readonly Role[] = ROLES;
const DESK: readonly Role[] = ['owner', 'manager', 'front_desk'];
const MANAGERS: readonly Role[] = ['owner', 'manager'];

const GRANTS = {
  'diary.own': EVERYONE,
  'diary.all': DESK,
  /** Arrived, started, finished. Staff only for their own clients. */
  'booking.progress': EVERYONE,
  'booking.manage': DESK,
  'booking.override': DESK,
  'client.contact': DESK,
  'client.notes': DESK,
  'catalogue.manage': MANAGERS,
  'team.manage': MANAGERS,
  'reports.view': MANAGERS,
  'business.manage': ['owner'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof GRANTS;

export const can = (role: Role, permission: Permission): boolean => (GRANTS[permission] as readonly Role[]).includes(role);

/** Section 12: owners sign in with a second factor. */
export const needsSecondFactor = (role: Role): boolean => role === 'owner';
