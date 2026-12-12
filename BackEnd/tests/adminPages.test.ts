import { AdminPagePolicy } from '../src/auth/adminPages'

describe('AdminPagePolicy', () => {
  describe('pagesFor', () => {
    it('admin sees every admin page', () => {
      const pages = AdminPagePolicy.pagesFor('admin')
      expect(pages).toEqual(expect.arrayContaining([
        'admin-home',
        'manage-users',
        'manage-events',
        'access-requests',
        'pending-contributions',
        'site-settings',
        'feature-flags',
        'emails-today',
        'payments-ledger',
      ]))
    })

    it('manager sees admin-home, pending-contributions, and payments-ledger — and no user/event/access-request admin tools', () => {
      const pages = AdminPagePolicy.pagesFor('manager')
      expect(pages).toEqual(expect.arrayContaining(['admin-home', 'pending-contributions', 'payments-ledger']))
      expect(pages).not.toContain('manage-users')
      expect(pages).not.toContain('manage-events')
      expect(pages).not.toContain('access-requests')
      expect(pages).not.toContain('site-settings')
      expect(pages).not.toContain('feature-flags')
      expect(pages).not.toContain('emails-today')
    })

    it('member sees nothing', () => {
      expect(AdminPagePolicy.pagesFor('member')).toEqual([])
    })

    it('unknown role sees nothing', () => {
      expect(AdminPagePolicy.pagesFor(undefined)).toEqual([])
    })
  })

  describe('canAccess', () => {
    it('matches pagesFor()', () => {
      expect(AdminPagePolicy.canAccess('admin', 'manage-users')).toBe(true)
      expect(AdminPagePolicy.canAccess('manager', 'manage-users')).toBe(false)
      expect(AdminPagePolicy.canAccess('manager', 'pending-contributions')).toBe(true)
      expect(AdminPagePolicy.canAccess('member', 'admin-home')).toBe(false)
    })
  })
})
