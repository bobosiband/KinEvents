import type { VercelResponse } from '@vercel/node'

import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { readData } from '../../../src/config/db'
import { featureFlags } from '../../../src/config/FeatureFlags'
import { deviceTrustService } from '../../../src/auth/DeviceTrustService'

/**
 * GET /api/auth/pin/status — current PIN status for the signed-in admin
 * or manager. Does NOT return the hash; only booleans + trusted-device
 * count. Setup is available whether or not `adminPin` is on; enforcement
 * only kicks in when the flag is on.
 */
async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  const user = req.user
  if (!user) {
    res.status(401).json({ success: false, message: 'Unauthorized' })
    return
  }

  const db = await readData()
  const target = db.users.find((u) => u.id === user.id)
  const pinSet = Boolean(target?.pinHash)
  const trustedDevices = await deviceTrustService.countActiveFor(user.id)

  res.status(200).json({
    success: true,
    data: {
      pinSet,
      enforced: Boolean(featureFlags.adminPin),
      trustedDevices,
      lockedUntil: target?.lockedUntil ?? null,
    },
  })
}

export default withAuth(handler, ['admin', 'manager'])
