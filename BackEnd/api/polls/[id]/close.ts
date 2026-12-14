import type { VercelResponse } from '@vercel/node'

import { featureFlags } from '../../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { PollValidationError, pollService } from '../../../src/services/poll.service'

async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (!featureFlags.polls) {
    res.status(404).json({ success: false, message: 'Polls are disabled' })
    return
  }
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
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
  try {
    const poll = await pollService.close(pollId, user.id, user.role)
    res.status(200).json({ success: true, data: poll })
  } catch (error) {
    if (error instanceof PollValidationError) {
      res.status(error.message.toLowerCase().includes('not found') ? 404 : 403)
        .json({ success: false, message: error.message })
      return
    }
    res.status(500).json({ success: false, message: (error as Error).message })
  }
}

export default withAuth(handler)
