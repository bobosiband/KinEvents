import type { VercelResponse } from '@vercel/node'

import { featureFlags } from '../../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { deviceTrustService } from '../../../src/auth/DeviceTrustService'

async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  if (!featureFlags.adminPin) {
    res.status(404).json({ success: false, message: 'Admin PIN login is disabled' })
    return
  }
  const user = req.user
  if (!user) {
    res.status(401).json({ success: false, message: 'Unauthorized' })
    return
  }
  const devices = deviceTrustService.listFor(user.id)
  res.status(200).json({ success: true, data: devices })
}

export default withAuth(handler, ['admin', 'manager'])
