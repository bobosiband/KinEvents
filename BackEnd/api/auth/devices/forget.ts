import type { VercelResponse } from '@vercel/node'
import { z } from 'zod'

import { featureFlags } from '../../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { deviceTrustService } from '../../../src/auth/DeviceTrustService'

const bodySchema = z.object({
  deviceId: z.string().min(1),
})

async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  if (!featureFlags.adminPin) {
    res.status(404).json({ success: false, message: 'Admin PIN login is disabled' })
    return
  }

  const parsed = bodySchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Invalid body' })
    return
  }
  const user = req.user
  if (!user) {
    res.status(401).json({ success: false, message: 'Unauthorized' })
    return
  }
  const revoked = deviceTrustService.revoke(user.id, parsed.data.deviceId)
  if (!revoked) {
    res.status(404).json({ success: false, message: 'Device not found' })
    return
  }
  res.status(200).json({ success: true, data: { message: 'Device revoked' } })
}

export default withAuth(handler, ['admin', 'manager'])
