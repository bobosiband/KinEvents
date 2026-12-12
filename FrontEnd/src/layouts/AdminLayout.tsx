import { useState } from 'react'
import { Outlet, Link } from 'react-router-dom'
import { LayoutDashboard, Users, Calendar, UserCheck, Settings, Bell, Shield, Menu, Cake, Flag, Gift, Mail, Receipt } from 'lucide-react'
import { Sidebar } from '@/components/shared/Sidebar'
import { useAdminDashboard } from '@/admin/hooks/useAdmin'
import { Avatar } from '@/components/ui/Avatar'
import { useAuth } from '@/hooks/useAuth'
import { useAdminPages } from '@/features/adminPages/useAdminPages'
import type { AdminPageId } from '@/features/adminPages/types'

export function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const { data } = useAdminDashboard()
  const { user } = useAuth()
  const pendingCount = data?.accessRequests.pending ?? 0
  const { pages } = useAdminPages()
  const can = (id: AdminPageId): boolean => pages.includes(id)

  // Admin pages are gated by AdminPagePolicy on the backend. Entries that the
  // current user cannot access are filtered out below.
  const ADMIN_NAV_ITEMS = [
    can('admin-home') && { icon: LayoutDashboard, label: 'Dashboard', path: '/admin' },
    can('manage-events') && { icon: Calendar, label: 'Events', path: '/admin/events' },
    { icon: Cake, label: 'Birthdays', path: '/birthdays' },
    { icon: Users, label: 'Family Members', path: '/family' },
    can('access-requests') && { icon: UserCheck, label: 'Access Requests', path: '/admin/access-requests', badge: pendingCount },
    can('manage-users') && { icon: Users, label: 'User Management', path: '/admin/users' },
    can('pending-contributions') && { icon: Gift, label: 'Pending Contributions', path: '/admin/pending-contributions' },
    can('payments-ledger') && { icon: Receipt, label: 'Records', path: '/admin/ledger' },
    { icon: Bell, label: 'Notifications', path: '/notifications' },
    can('site-settings') && { icon: Settings, label: 'Settings', path: '/admin/settings' },
    can('feature-flags') && { icon: Flag, label: 'Feature Flags', path: '/admin/feature-flags' },
    can('emails-today') && { icon: Mail, label: 'Emails today', path: '/admin/emails-today' },
  ].filter(Boolean) as { icon: typeof LayoutDashboard; label: string; path: string; badge?: number }[]

  return (
    <div className="min-h-screen bg-background">
      <Sidebar
        items={ADMIN_NAV_ITEMS}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="lg:pl-64 min-h-screen flex flex-col">
        <header className="sticky top-0 z-30 bg-card/95 backdrop-blur-md border-b border-border px-4 lg:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden w-11 h-11 flex items-center justify-center rounded-xl hover:bg-muted"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-primary flex items-center justify-center">
                <Shield className="w-4 h-4 text-white" />
              </div>
              <div>
                <span className="text-sm font-semibold">Admin Panel</span>
                {pendingCount > 0 && (
                  <span className="ml-2 text-xs px-1.5 py-0.5 bg-destructive/10 text-destructive rounded-full font-medium">
                    {pendingCount} pending
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/home"
              className="text-xs text-muted-foreground hover:text-foreground px-3 min-h-11 inline-flex items-center rounded-lg hover:bg-muted transition-colors"
            >
              ← User view
            </Link>
            <Link
              to="/profile"
              className="w-11 h-11 inline-flex items-center justify-center rounded-xl hover:bg-muted"
              aria-label="Profile"
            >
              <Avatar name={user?.name} size="sm" />
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
