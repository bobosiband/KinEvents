import type { UserRole } from '../interfaces/user.interface'

/**
 * Declarative admin-page registry. The frontend's AdminRoute + admin menu
 * query `/api/config/admin-pages` so the backend is the single source of
 * truth for who sees which admin surface. Members never land here; managers
 * land on gift-pool / records pages only.
 */
export type AdminPageId =
  | 'admin-home'
  | 'manage-users'
  | 'manage-events'
  | 'access-requests'
  | 'pending-contributions'
  | 'site-settings'
  | 'feature-flags'
  | 'emails-today'
  | 'payments-ledger'

const ALLOWED_ROLES: Readonly<Record<AdminPageId, readonly UserRole[]>> = {
  'admin-home': ['admin', 'manager'],
  'manage-users': ['admin'],
  'manage-events': ['admin'],
  'access-requests': ['admin'],
  'pending-contributions': ['admin', 'manager'],
  'site-settings': ['admin'],
  'feature-flags': ['admin'],
  'emails-today': ['admin'],
  'payments-ledger': ['admin', 'manager'],
}

export class AdminPagePolicy {
  public static pagesFor(role: UserRole | undefined): readonly AdminPageId[] {
    if (!role) return []
    return (Object.entries(ALLOWED_ROLES) as readonly [AdminPageId, readonly UserRole[]][])
      .filter(([, roles]) => roles.includes(role))
      .map(([id]) => id)
  }

  public static canAccess(role: UserRole | undefined, page: AdminPageId): boolean {
    if (!role) return false
    return ALLOWED_ROLES[page].includes(role)
  }
}
