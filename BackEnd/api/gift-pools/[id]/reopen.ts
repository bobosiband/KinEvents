import { z } from 'zod'
import type { VercelResponse } from '@vercel/node'

import { giftPoolService } from '../../../src/services/giftPool.service'
import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'

const bodySchema = z.object({
  reason: z.string().trim().max(300).optional(),
  notifyNonContributors: z.boolean().optional(),
})

/**
 * POST /api/gift-pools/:id/reopen — admins and managers can re-open a
 * closed gift pool so family who missed the window can still chip in.
 * Preserves receivedAt, confirmedBy, giftDescription and every existing
 * contribution. Optionally fans out `gift_pool_reminder` to members who
 * haven't contributed yet (default off, caller opts in with
 * `notifyNonContributors: true`).
 */
async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  const user = req.user
  if (!user) {
    res.status(401).json({ success: false, message: 'Unauthorized' })
    return
  }
  const queryId = typeof req.query.id === 'string' ? req.query.id : undefined
  const paramsId = (req as unknown as { params?: Record<string, unknown> }).params?.id
  const poolId = queryId ?? (typeof paramsId === 'string' ? paramsId : undefined)
  if (!poolId) {
    res.status(400).json({ success: false, message: 'Missing pool id' })
    return
  }
  const parsed = bodySchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Validation failed', details: parsed.error.flatten() })
    return
  }

  try {
    const pool = await giftPoolService.reopenPool(poolId, user.id, parsed.data.reason)
    let notificationsSent = 0
    if (parsed.data.notifyNonContributors) {
      const notifications = await giftPoolService.generateGiftPoolReminders(pool.id)
      notificationsSent = notifications.length
    }
    res.status(200).json({ success: true, data: pool, meta: { notificationsSent }, message: 'Pool reopened' })
  } catch (error) {
    res.status(400).json({ success: false, message: (error as Error).message })
  }
}

export default withAuth(handler, ['admin', 'manager'])
