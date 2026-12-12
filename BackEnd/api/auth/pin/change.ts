import type { VercelResponse } from '@vercel/node'
import { z } from 'zod'

import { featureFlags } from '../../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { PinAuthService } from '../../../src/auth/PinAuthService'
import { readData, persistData } from '../../../src/config/db'

const pinAuth = new PinAuthService()

const bodySchema = z.object({
  currentPin: z.string().regex(/^\d{6}$/, 'Current PIN must be 6 digits'),
  newPin: z.string().regex(/^\d{6}$/, 'New PIN must be 6 digits'),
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
    res.status(403).json({ success: false, message: 'PIN change is admin/manager only' })
    return
  }

  const db = await readData()
  const target = db.users.find((u) => u.id === user.id)
  if (!target || !target.pinHash) {
    res.status(400).json({ success: false, message: 'No PIN is set; run setup first' })
    return
  }

  const verify = await pinAuth.verify(parsed.data.currentPin, {
    pinHash: target.pinHash ?? undefined,
    failedPinAttempts: target.failedPinAttempts,
    firstFailedPinAttemptAt: target.firstFailedPinAttemptAt ?? undefined,
    lockedUntil: target.lockedUntil ?? undefined,
  })
  const next = verify.nextState
  target.failedPinAttempts = next.failedPinAttempts
  target.firstFailedPinAttemptAt = next.firstFailedPinAttemptAt ?? null
  target.lockedUntil = next.lockedUntil ?? null
  target.updatedAt = new Date().toISOString()
  await persistData()

  if (!verify.accepted) {
    const reason = verify.reason === 'locked' ? 'Account temporarily locked. Try again later.' : 'Current PIN is incorrect'
    res.status(401).json({ success: false, message: reason })
    return
  }

  target.pinHash = await pinAuth.hashPin(parsed.data.newPin)
  target.updatedAt = new Date().toISOString()
  await persistData()

  res.status(200).json({ success: true, data: { message: 'PIN updated' } })
}

export default withAuth(handler, ['admin', 'manager'])
