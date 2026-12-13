import type { VercelResponse } from '@vercel/node'

import { featureFlags } from '../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../src/middleware/withAuth'
import { readData } from '../../src/config/db'

/**
 * GET /api/me/calendar-feed — returns the signed-in user's current
 * ICS feed URL without rotating it. The URL is `…/api/ics/feed?token=<token>`
 * and `null` if the user hasn't minted one yet (the frontend shows the
 * "Create my calendar link" button in that case).
 */
async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  if (!featureFlags.calendarSync) {
    res.status(404).json({ success: false, message: 'Calendar sync is disabled' })
    return
  }
  const user = req.user
  if (!user) {
    res.status(401).json({ success: false, message: 'Not authenticated' })
    return
  }
  const db = await readData()
  const stored = db.users.find((u) => u.id === user.id)
  const token = (stored as unknown as { icsToken?: string | null })?.icsToken ?? null
  res.status(200).json({ success: true, data: { token } })
}

export default withAuth(handler)
