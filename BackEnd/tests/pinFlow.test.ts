import { randomUUID } from 'crypto'
import bcrypt from 'bcryptjs'

import { PinAuthService } from '../src/auth/PinAuthService'
import { PinSetupCodeService } from '../src/auth/PinSetupCodeService'
import { PinChallengeTokenService } from '../src/auth/PinChallengeTokenService'
import { DeviceTrustService } from '../src/auth/DeviceTrustService'

describe('PinAuthService', () => {
  const service = new PinAuthService()

  it('hashes and verifies a 6-digit PIN', async () => {
    const hash = await service.hashPin('123456')
    const ok = await service.verify('123456', { pinHash: hash })
    expect(ok.accepted).toBe(true)
  })

  it('locks after 5 wrong tries within 15 minutes', async () => {
    const hash = await bcrypt.hash('123456', 10)
    let state: any = { pinHash: hash }
    const now = new Date('2026-06-01T00:00:00Z')
    for (let i = 0; i < 5; i += 1) {
      const result = await service.verify('000000', state, new Date(now.getTime() + i * 1000))
      state = result.nextState
    }
    expect(service.isLocked(state, new Date(now.getTime() + 6000))).toBe(true)
  })

  it('resets the counter on a successful entry', async () => {
    const hash = await service.hashPin('123456')
    let state: any = { pinHash: hash }
    const r1 = await service.verify('000000', state)
    state = r1.nextState
    expect(state.failedPinAttempts).toBe(1)
    const r2 = await service.verify('123456', state)
    expect(r2.accepted).toBe(true)
    expect(r2.nextState.failedPinAttempts).toBe(0)
  })
})

describe('PinSetupCodeService', () => {
  const service = new PinSetupCodeService()

  beforeEach(() => service.clearForTesting())

  it('issues a 6-digit code and consumes it once', async () => {
    const userId = randomUUID()
    const { code } = await service.issue(userId)
    expect(code).toMatch(/^\d{6}$/)
    expect(await service.verifyAndConsume(userId, code)).toBe(true)
    expect(await service.verifyAndConsume(userId, code)).toBe(false)
  })

  it('rejects an expired code', async () => {
    const userId = randomUUID()
    const start = new Date('2026-06-01T00:00:00Z')
    const { code } = await service.issue(userId, start)
    const afterTtl = new Date(start.getTime() + 11 * 60 * 1000)
    expect(await service.verifyAndConsume(userId, code, afterTtl)).toBe(false)
  })
})

describe('PinChallengeTokenService', () => {
  const service = new PinChallengeTokenService(() => 'test-secret')

  it('round-trips and returns the user id', () => {
    const userId = randomUUID()
    const token = service.issue(userId)
    expect(service.verify(token)).toBe(userId)
  })

  it('rejects a tampered token', () => {
    const userId = randomUUID()
    const token = service.issue(userId)
    const tampered = token.replace(/\.[^.]+$/, '.' + 'a'.repeat(64))
    expect(service.verify(tampered)).toBeNull()
  })

  it('rejects an expired token', () => {
    const userId = randomUUID()
    const start = new Date('2026-06-01T00:00:00Z')
    const token = service.issue(userId, start)
    expect(service.verify(token, new Date(start.getTime() + 6 * 60 * 1000))).toBeNull()
  })
})

describe('DeviceTrustService', () => {
  const service = new DeviceTrustService()

  beforeEach(() => service.clearForTesting())

  it('reports a brand-new device, then recognises it on the second login', () => {
    const userId = randomUUID()
    const first = service.touchOrAdd(userId, 'fp-1', 'Chrome on macOS')
    expect(first.isNewDevice).toBe(true)
    const second = service.touchOrAdd(userId, 'fp-1', 'Chrome on macOS')
    expect(second.isNewDevice).toBe(false)
    expect(service.find(userId, 'fp-1')).not.toBeNull()
  })

  it('revoked devices are no longer trusted', () => {
    const userId = randomUUID()
    const { device } = service.touchOrAdd(userId, 'fp-1', 'Chrome on macOS')
    service.revoke(userId, device.id)
    expect(service.find(userId, 'fp-1')).toBeNull()
  })

  it('a device past its 30-day window is not trusted', () => {
    const userId = randomUUID()
    const start = new Date('2026-06-01T00:00:00Z')
    service.touchOrAdd(userId, 'fp-1', 'Chrome on macOS', start)
    const laterWithinWindow = new Date(start.getTime() + 29 * 24 * 60 * 60 * 1000)
    const laterPastWindow = new Date(start.getTime() + 31 * 24 * 60 * 60 * 1000)
    expect(service.find(userId, 'fp-1', laterWithinWindow)).not.toBeNull()
    expect(service.find(userId, 'fp-1', laterPastWindow)).toBeNull()
  })
})
