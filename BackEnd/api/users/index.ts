import type { VercelResponse } from '@vercel/node'

import { authService } from '../../src/services/auth.service'
import { withAuth, type RequestWithUser } from '../../src/middleware/withAuth'

/**
 * Lists approved users. For admins/managers only, each row carries a
 * `pinSet` boolean derived from `pinHash`. The hash itself is never
 * sent to the client.
 */
async function handler(req: RequestWithUser, res: VercelResponse) {
  if (req.method === 'GET') {
    const users = await authService.listApprovedUsers()
    const canSeePinStatus = req.user?.role === 'admin' || req.user?.role === 'manager'
    const shaped = users.map((user) => {
      const { pinHash, ...rest } = user as typeof user & { pinHash?: string | null }
      const base = rest as typeof user
      if (!canSeePinStatus) return base
      return { ...base, pinSet: Boolean(pinHash) }
    })
    res.status(200).json({ success: true, data: shaped })
  } else {
    res.status(405).json({ success: false, message: 'Method not allowed' })
  }
}

export default withAuth(handler)
