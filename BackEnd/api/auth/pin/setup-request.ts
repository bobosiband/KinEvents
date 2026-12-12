import type { VercelResponse } from '@vercel/node'
import { z } from 'zod'

import { featureFlags } from '../../../src/config/FeatureFlags'
import { withAuth, type RequestWithUser } from '../../../src/middleware/withAuth'
import { pinSetupCodeService } from '../../../src/auth/PinSetupCodeService'
import { emailService } from '../../../src/services/email.service'

const bodySchema = z.object({}).passthrough()

async function handler(req: RequestWithUser, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  if (!featureFlags.adminPin) {
    res.status(404).json({ success: false, message: 'Admin PIN login is disabled' })
    return
  }
  bodySchema.safeParse(req.body ?? {})

  const user = req.user
  if (!user || (user.role !== 'admin' && user.role !== 'manager')) {
    res.status(403).json({ success: false, message: 'PIN setup is admin/manager only' })
    return
  }

  const { code } = await pinSetupCodeService.issue(user.id)
  await emailService.sendTemplate(
    'login-pin',
    {
      recipientName: user.name,
      code,
      expiresInMinutes: String(pinSetupCodeService.ttlMinutes()),
    },
    { name: user.name, email: user.email },
    user.id,
  )
  res.status(200).json({ success: true, data: { message: 'Setup code sent to your email' } })
}

export default withAuth(handler, ['admin', 'manager'])
