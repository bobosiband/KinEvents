import type { AdminPageId } from './types'

export interface IAdminPagePath {
  readonly id: AdminPageId
  readonly path: string
  readonly label: string
}

export const ADMIN_PAGE_PATHS: readonly IAdminPagePath[] = [
  { id: 'admin-home', path: '/admin', label: 'Dashboard' },
  { id: 'manage-users', path: '/admin/users', label: 'User management' },
  { id: 'manage-events', path: '/admin/events', label: 'Events' },
  { id: 'access-requests', path: '/admin/access-requests', label: 'Access requests' },
  { id: 'pending-contributions', path: '/admin/pending-contributions', label: 'Pending contributions' },
  { id: 'site-settings', path: '/admin/settings', label: 'Settings' },
  { id: 'feature-flags', path: '/admin/feature-flags', label: 'Feature flags' },
  { id: 'emails-today', path: '/admin/emails-today', label: 'Emails today' },
  { id: 'payments-ledger', path: '/admin/ledger', label: 'Records' },
]
