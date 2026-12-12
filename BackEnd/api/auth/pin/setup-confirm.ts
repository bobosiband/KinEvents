import type { VercelResponse } from '@vercel/node'
import { z } from 'zod'

import { featureFlags } from '../../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { pinSetupCodeService } from '../../../src/auth/PinSetupCodeService'
import { PinAuthService } from '../../../src/auth/PinAuthService'
import { readData, persistData } from '../../../src/config/db'

const pinAuth = new PinAuthService()

const bodySchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
  newPin: z.string().regex(/^\d{6}$/, 'PIN must be 6 digits'),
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
    res.status(400).json({ success: false, message: 'Invalid body', details: parsed.error.flatten() })
    return
  }

  const user = req.user
  if (!user || (user.role !== 'admin' && user.role !== 'manager')) {
    res.status(403).json({ success: false, message: 'PIN setup is admin/manager only' })
    return
  }

  const ok = await pinSetupCodeService.verifyAndConsume(user.id, parsed.data.code)
  if (!ok) {
    res.status(400).json({ success: false, message: 'Code is expired, already used, or incorrect' })
    return
  }

  const hash = await pinAuth.hashPin(parsed.data.newPin)
  const db = await readData()
  const target = db.users.find((u) => u.id === user.id)
  if (!target) {
    res.status(404).json({ success: false, message: 'User not found' })
    return
  }
  target.pinHash = hash
  target.failedPinAttempts = 0
  target.firstFailedPinAttemptAt = null
  target.lockedUntil = null
  target.updatedAt = new Date().toISOString()
  await persistData()

  res.status(200).json({ success: true, data: { message: 'PIN set' } })
}

export default withAuth(handler, ['admin', 'manager'])
