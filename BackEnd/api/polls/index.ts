import type { VercelResponse } from '@vercel/node'
import { z } from 'zod'

import { featureFlags } from '../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../src/middleware/withAuth'
import { PollValidationError, pollService } from '../../src/services/poll.service'
import { notificationService } from '../../src/services/notification.service'
import { readData } from '../../src/config/db'

const createSchema = z.object({
  question: z.string().trim().min(1).max(240),
  options: z.array(z.string().trim().min(1).max(120)).min(2).max(6),
  closesAt: z.string().min(1),
  eventId: z.string().uuid().optional(),
})

/**
 * GET  /api/polls — list open polls (most recent first).
 * POST /api/polls — any approved member can create a poll; fans out
 *   an in-app `poll_opened` notification to every other approved
 *   family member so they see it on their next load.
 */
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

  if (req.method === 'GET') {
    const includeClosed = String(req.query?.includeClosed ?? '').toLowerCase() === 'true'
    const polls = await pollService.listAll({ includeClosed })
    res.status(200).json({ success: true, data: polls })
    return
  }

  if (req.method === 'POST') {
    const parsed = createSchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      res.status(400).json({ success: false, message: 'Validation failed', details: parsed.error.flatten() })
      return
    }
    try {
      const poll = await pollService.create({
        question: parsed.data.question,
        options: parsed.data.options,
        closesAt: parsed.data.closesAt,
        eventId: parsed.data.eventId,
        createdBy: user.id,
      })
      try {
        const db = await readData()
        const otherApproved = db.users.filter((u) => u.id !== user.id && u.accessStatus === 'approved')
        for (const recipient of otherApproved) {
          await notificationService.createNotification({
            type: 'poll_opened' as never,
            recipientId: recipient.id,
            payload: { pollId: poll.id, question: poll.question },
          })
        }
      } catch (error) {
        console.error('[Polls] poll_opened fan-out failed:', error)
      }
      res.status(201).json({ success: true, data: poll })
    } catch (error) {
      if (error instanceof PollValidationError) {
        res.status(400).json({ success: false, message: error.message })
        return
      }
      res.status(500).json({ success: false, message: (error as Error).message })
    }
    return
  }

  res.status(405).json({ success: false, message: 'Method not allowed' })
}

export default withAuth(handler)
