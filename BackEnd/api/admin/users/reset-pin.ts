import type { VercelResponse } from '@vercel/node'
import { z } from 'zod'

import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { readData, persistData } from '../../../src/config/db'
import { deviceTrustService } from '../../../src/auth/DeviceTrustService'
import { OwnerPolicy, OwnerProtectedError } from '../../../src/auth/OwnerPolicy'
import { bumpTokenVersion } from '../../../src/services/auth.service'

const bodySchema = z.object({
  userId: z.string().min(1),
})

/**
 * POST /api/admin/users/reset-pin — admin-only reset of another
 * admin's or manager's PIN. Clears pinHash + any lockout, revokes every
 * trusted device, bumps tokenVersion so existing sessions fall back to
 * `/pin-challenge`, and writes an audit log row. The owner account can
 * only be reset by the owner themselves.
 */
async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  const actor = req.user
  if (!actor) {
    res.status(401).json({ success: false, message: 'Unauthorized' })
    return
  }
  const parsed = bodySchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Invalid body', details: parsed.error.flatten() })
    return
  }

  const db = await readData()
  const target = db.users.find((u) => u.id === parsed.data.userId)
  if (!target) {
    res.status(404).json({ success: false, message: 'User not found' })
    return
  }
  if (target.role !== 'admin' && target.role !== 'manager') {
    res.status(400).json({ success: false, message: 'Only admins and managers have a PIN' })
    return
  }
  if (OwnerPolicy.isOwner(target) && !OwnerPolicy.isOwner(actor)) {
    try {
      OwnerPolicy.enforceNotTargetingOwner(target, 'revoke')
    } catch (error) {
      if (error instanceof OwnerProtectedError) {
        res.status(error.statusCode).json({ success: false, message: 'Only the owner can reset the owner PIN' })
        return
      }
      throw error
    }
  }

  target.pinHash = null
  target.failedPinAttempts = 0
  target.firstFailedPinAttemptAt = null
  target.lockedUntil = null
  target.updatedAt = new Date().toISOString()
  bumpTokenVersion(target)
  db.auditLogs.push({
    id: crypto.randomUUID(),
    action: 'admin.pin.reset',
    actorId: actor.id,
    reason: `Reset PIN for ${target.email}`,
    timestamp: new Date().toISOString(),
  } as never)
  await persistData()

  const revoked = await deviceTrustService.revokeAllFor(target.id)
  res.status(200).json({ success: true, data: { message: 'PIN reset', trustedDevicesRevoked: revoked } })
}

export default withAuth(handler, 'admin')
