import type { VercelResponse } from '@vercel/node'
import { z } from 'zod'

import { featureFlags } from '../../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { readData } from '../../../src/config/db'
import { wishlistService } from '../../../src/services/wishlist.service'

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  url: z.string().trim().max(500).optional(),
  imagePath: z.string().trim().max(500).optional(),
  priceHint: z.string().trim().max(100).optional(),
})

/**
 * GET  /api/events/:eventId/wishlist — list active wishlist items for
 *   the event. Hidden items are filtered out except for admins.
 * POST /api/events/:eventId/wishlist — the birthday person adds an item
 *   to their own wishlist. Admins can add on anyone's behalf (used for
 *   managed-member lists once that ships).
 */
async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (!featureFlags.wishlists) {
    res.status(404).json({ success: false, message: 'Wishlists are disabled' })
    return
  }
  const params = (req as unknown as { params?: Record<string, string> }).params ?? {}
  const eventId = params.eventId ?? (typeof req.query?.eventId === 'string' ? req.query.eventId : '')
  if (!eventId) {
    res.status(400).json({ success: false, message: 'Missing eventId' })
    return
  }
  const user = req.user
  if (!user) {
    res.status(401).json({ success: false, message: 'Not authenticated' })
    return
  }

  const db = await readData()
  const event = db.events.find((e) => e.id === eventId)
  if (!event) {
    res.status(404).json({ success: false, message: 'Event not found' })
    return
  }

  const isAdmin = user.role === 'admin' || user.role === 'manager'

  if (req.method === 'GET') {
    const items = await wishlistService.listForEvent(eventId, { includeHidden: isAdmin })
    res.status(200).json({ success: true, data: items })
    return
  }

  if (req.method === 'POST') {
    const parsed = createSchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      res.status(400).json({ success: false, message: 'Validation failed', details: parsed.error.flatten() })
      return
    }
    const birthdayUserId = event.birthdayUserId
    const canAddForSelf = birthdayUserId === user.id
    if (!canAddForSelf && !isAdmin) {
      res.status(403).json({ success: false, message: 'Only the birthday person can add to their own list' })
      return
    }
    try {
      const item = await wishlistService.create({
        userId: birthdayUserId ?? user.id,
        eventId,
        title: parsed.data.title,
        url: parsed.data.url,
        imagePath: parsed.data.imagePath,
        priceHint: parsed.data.priceHint,
      })
      res.status(201).json({ success: true, data: item })
    } catch (error) {
      res.status(400).json({ success: false, message: (error as Error).message })
    }
    return
  }

  res.status(405).json({ success: false, message: 'Method not allowed' })
}

export default withAuth(handler)
