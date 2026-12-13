import type { VercelResponse } from '@vercel/node'

import { giftPoolService } from '../../../src/services/giftPool.service'
import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { GiftPoolViewPolicy } from '../../../src/auth/policies/GiftPoolViewPolicy'

async function handler(req: RequestWithUser, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }

  const queryEventId = typeof req.query.eventId === 'string' ? req.query.eventId : undefined
  const paramsEventId = (req as unknown as { params?: Record<string, unknown> }).params?.eventId
  const eventId = queryEventId ?? (typeof paramsEventId === 'string' ? paramsEventId : undefined)
  if (!eventId) {
    res.status(400).json({ success: false, message: 'Missing eventId' })
    return
  }

  const pool = await giftPoolService.getPoolByEvent(eventId)
  if (!pool) {
    res.status(200).json({ success: true, data: null })
    return
  }

  try {
    const status = await giftPoolService.getPoolStatus(pool.id)
    const user = req.user!
    const view = GiftPoolViewPolicy.view({
      pool: status.pool,
      contributions: status.contributions,
      contributorIds: status.contributorIds,
      nonContributors: status.nonContributors,
      totalRaised: status.totalRaised,
      viewer: { id: user.id, role: user.role },
    })
    res.status(200).json({ success: true, data: view })
  } catch (error) {
    res.status(404).json({ success: false, message: (error as Error).message })
  }
}

export default withAuth(handler)
