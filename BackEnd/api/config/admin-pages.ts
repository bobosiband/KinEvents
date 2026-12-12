import type { VercelResponse } from '@vercel/node'

import { AdminPagePolicy } from '../../src/auth/adminPages'
import { withAuth, type RequestWithUser } from '../../src/middleware/withAuth'

/**
 * GET /api/config/admin-pages — returns the list of admin page IDs the
 * caller is allowed to see. The frontend uses it to render the admin menu
 * and to gate `/admin/*` routes, so AdminPagePolicy is the one place where
 * "manager sees pending contributions but not users" lives.
 */
async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  const pages = AdminPagePolicy.pagesFor(req.user?.role)
  res.status(200).json({ success: true, data: { pages } })
}

export default withAuth(handler)
