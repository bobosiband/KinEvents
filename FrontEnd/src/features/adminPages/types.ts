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

export interface IAdminPagesResponse {
  readonly pages: readonly AdminPageId[]
}
