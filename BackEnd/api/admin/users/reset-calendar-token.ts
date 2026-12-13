import { randomUUID } from 'crypto'
import type { VercelResponse } from '@vercel/node'
import { z } from 'zod'

import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { readData, persistData } from '../../../src/config/db'
import { featureFlags } from '../../../src/config/FeatureFlags'

const bodySchema = z.object({
  userId: z.string().min(1),
})

/**
 * POST /api/admin/users/reset-calendar-token — admin rotates another
 * user's ICS feed token. Use when a shared link leaks. Writes an
 * `admin.calendar_token.reset` audit entry. Returns 404 if the feature
 * flag is off so the admin UI knows to hide the control.
 */
async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  if (!featureFlags.calendarSync) {
    res.status(404).json({ success: false, message: 'Calendar sync is disabled' })
    return
  }
  const actor = req.user
  if (!actor) {
    res.status(401).json({ success: false, message: 'Unauthorized' })
    return
  }
  const parsed = bodySchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Invalid body' })
    return
  }
  const db = await readData()
  const target = db.users.find((u) => u.id === parsed.data.userId)
  if (!target) {
    res.status(404).json({ success: false, message: 'User not found' })
    return
  }
  const token = randomUUID().replace(/-/g, '')
  const now = new Date().toISOString()
  ;(target as unknown as { icsToken?: string }).icsToken = token
  target.updatedAt = now
  db.auditLogs.push({
    id: randomUUID(),
    action: 'admin.calendar_token.reset',
    actorId: actor.id,
    reason: `Reset ICS token for ${target.email}`,
    timestamp: now,
  } as never)
  await persistData()
  res.status(200).json({ success: true, data: { message: 'Token reset' } })
}

export default withAuth(handler, 'admin')
