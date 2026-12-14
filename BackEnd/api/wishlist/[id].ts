import type { VercelResponse } from '@vercel/node'
import { z } from 'zod'

import { featureFlags } from '../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../src/middleware/withAuth'
import { wishlistService } from '../../src/services/wishlist.service'

const updateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  url: z.string().trim().max(500).optional(),
  imagePath: z.string().trim().max(500).optional(),
  priceHint: z.string().trim().max(100).optional(),
  hidden: z.boolean().optional(),
  hiddenReason: z.string().trim().max(300).optional(),
})

/**
 * PATCH  /api/wishlist/:id — update one of your own items; admins can
 *   edit any item (including the `hidden` moderation flag).
 * DELETE /api/wishlist/:id — soft-delete your own item; admins can
 *   delete any item.
 */
async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (!featureFlags.wishlists) {
    res.status(404).json({ success: false, message: 'Wishlists are disabled' })
    return
  }
  const params = (req as unknown as { params?: Record<string, string> }).params ?? {}
  const id = params.id ?? (typeof req.query?.id === 'string' ? req.query.id : '')
  if (!id) {
    res.status(400).json({ success: false, message: 'Missing id' })
    return
  }
  const user = req.user
  if (!user) {
    res.status(401).json({ success: false, message: 'Not authenticated' })
    return
  }

  const item = await wishlistService.getById(id)
  if (!item) {
    res.status(404).json({ success: false, message: 'Wishlist item not found' })
    return
  }
  const isAdmin = user.role === 'admin' || user.role === 'manager'
  const isOwner = item.userId === user.id

  if (req.method === 'PATCH') {
    const parsed = updateSchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      res.status(400).json({ success: false, message: 'Validation failed', details: parsed.error.flatten() })
      return
    }
    // Owners can edit their own fields but cannot toggle `hidden` — that's
    // a moderation action reserved for admins.
    if (parsed.data.hidden !== undefined && !isAdmin) {
      res.status(403).json({ success: false, message: 'Only admins can hide items' })
      return
    }
    if (!isOwner && !isAdmin) {
      res.status(403).json({ success: false, message: 'Only the owner or an admin can edit' })
      return
    }
    try {
      const updated = await wishlistService.update(id, {
        title: parsed.data.title,
        url: parsed.data.url,
        imagePath: parsed.data.imagePath,
        priceHint: parsed.data.priceHint,
        hidden: parsed.data.hidden,
        hiddenBy: parsed.data.hidden ? user.id : undefined,
        hiddenReason: parsed.data.hiddenReason,
      })
      res.status(200).json({ success: true, data: updated })
    } catch (error) {
      res.status(400).json({ success: false, message: (error as Error).message })
    }
    return
  }

  if (req.method === 'DELETE') {
    if (!isOwner && !isAdmin) {
      res.status(403).json({ success: false, message: 'Only the owner or an admin can delete' })
      return
    }
    const ok = await wishlistService.softDelete(id)
    if (!ok) {
      res.status(404).json({ success: false, message: 'Wishlist item not found' })
      return
    }
    res.status(200).json({ success: true, data: { id, deletedAt: new Date().toISOString() } })
    return
  }

  res.status(405).json({ success: false, message: 'Method not allowed' })
}

export default withAuth(handler)
