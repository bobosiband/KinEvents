import type { VercelResponse } from '@vercel/node'

import { featureFlags } from '../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../src/middleware/withAuth'
import { PollValidationError, pollService } from '../../src/services/poll.service'

async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (!featureFlags.polls) {
    res.status(404).json({ success: false, message: 'Polls are disabled' })
    return
  }
  const user = req.user
  if (!user) {
    res.status(401).json({ success: false, message: 'Not authenticated' })
    return
  }
  const params = (req as unknown as { params?: Record<string, string> }).params ?? {}
  const pollId = params.id ?? (typeof req.query?.id === 'string' ? req.query.id : '')
  if (!pollId) {
    res.status(400).json({ success: false, message: 'Missing poll id' })
    return
  }

  if (req.method === 'GET') {
    const poll = await pollService.getById(pollId)
    if (!poll) {
      res.status(404).json({ success: false, message: 'Poll not found' })
      return
    }
    res.status(200).json({ success: true, data: poll })
    return
  }

  if (req.method === 'DELETE') {
    try {
      const ok = await pollService.softDelete(pollId, user.role)
      if (!ok) {
        res.status(404).json({ success: false, message: 'Poll not found' })
        return
      }
      res.status(200).json({ success: true, data: { id: pollId, deletedAt: new Date().toISOString() } })
    } catch (error) {
      if (error instanceof PollValidationError) {
        res.status(403).json({ success: false, message: error.message })
        return
      }
      res.status(500).json({ success: false, message: (error as Error).message })
    }
    return
  }

  res.status(405).json({ success: false, message: 'Method not allowed' })
}

export default withAuth(handler)
