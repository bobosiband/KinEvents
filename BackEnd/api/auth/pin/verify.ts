import type { VercelRequest, VercelResponse } from '@vercel/node'
import jwt from 'jsonwebtoken'
import { z } from 'zod'

import { featureFlags } from '../../../src/config/FeatureFlags'
import { readData, persistData } from '../../../src/config/db'
import { PinAuthService } from '../../../src/auth/PinAuthService'
import { pinChallengeTokenService } from '../../../src/auth/PinChallengeTokenService'
import { deviceTrustService } from '../../../src/auth/DeviceTrustService'
import { emailService } from '../../../src/services/email.service'

const pinAuth = new PinAuthService()

const bodySchema = z.object({
  challengeToken: z.string().min(1),
  pin: z.string().regex(/^\d{6}$/, 'PIN must be 6 digits'),
  deviceFingerprint: z.string().min(1).max(256),
  deviceLabel: z.string().min(1).max(80),
})

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, message: 'Method not allowed' })
    return
  }
  if (!featureFlags.adminPin) {
    res.status(404).json({ success: false, message: 'Admin PIN login is disabled' })
    return
  }

  const parsed = bodySchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Invalid body', details: parsed.error.flatten() })
    return
  }

  const userId = pinChallengeTokenService.verify(parsed.data.challengeToken)
  if (!userId) {
    res.status(401).json({ success: false, message: 'Challenge token invalid or expired' })
    return
  }

  const db = await readData()
  const target = db.users.find((u) => u.id === userId)
  if (!target || (target.role !== 'admin' && target.role !== 'manager')) {
    res.status(401).json({ success: false, message: 'Unknown admin' })
    return
  }

  const verification = await pinAuth.verify(parsed.data.pin, {
    pinHash: target.pinHash ?? undefined,
    failedPinAttempts: target.failedPinAttempts,
    firstFailedPinAttemptAt: target.firstFailedPinAttemptAt ?? undefined,
    lockedUntil: target.lockedUntil ?? undefined,
  })

  const next = verification.nextState
  target.failedPinAttempts = next.failedPinAttempts
  target.firstFailedPinAttemptAt = next.firstFailedPinAttemptAt ?? null
  target.lockedUntil = next.lockedUntil ?? null
  target.updatedAt = new Date().toISOString()
  await persistData()

  if (!verification.accepted) {
    const message = verification.reason === 'locked'
      ? 'Account temporarily locked. Try again later.'
      : verification.reason === 'not-set'
        ? 'No PIN is set for this account.'
        : 'PIN is incorrect'
    res.status(401).json({ success: false, message })
    return
  }

  const { isNewDevice } = await deviceTrustService.touchOrAdd(target.id, parsed.data.deviceFingerprint, parsed.data.deviceLabel)
  if (isNewDevice) {
    try {
      await emailService.sendTemplate(
        'new-device-alert',
        {
          recipientName: target.name,
          deviceSummary: parsed.data.deviceLabel,
          loginAt: new Date().toISOString(),
          ipAddress: (req.headers['x-forwarded-for'] as string | undefined) ?? 'unknown',
        },
        { name: target.name, email: target.email },
        target.id,
      )
    } catch (error) {
      console.error('[PIN verify] new-device-alert dispatch failed:', error)
    }
  }

  const token = jwt.sign(
    {
      id: target.id,
      email: target.email,
      role: target.role,
      tokenVersion: target.tokenVersion ?? 0,
    },
    process.env.JWT_SECRET ?? '',
    { expiresIn: '7d' },
  )

  const { pinHash: _pinHash, ...safeUser } = target as typeof target & { pinHash?: string | null }
  void _pinHash
  res.status(200).json({ success: true, data: { token, user: safeUser } })
}
