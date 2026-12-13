import { randomUUID } from 'crypto'
import bcrypt from 'bcryptjs'

import { PinAuthService } from '../src/auth/PinAuthService'
import { PinSetupCodeService } from '../src/auth/PinSetupCodeService'
import { PinChallengeTokenService } from '../src/auth/PinChallengeTokenService'
import { DeviceTrustService } from '../src/auth/DeviceTrustService'
import { PinSetupCodeRepository, type IPinSetupCodeRow } from '../src/db/PinSetupCodeRepository'
import { TrustedDeviceRepository, type ITrustedDeviceRow } from '../src/db/TrustedDeviceRepository'

class InMemoryPinSetupCodeRepository extends PinSetupCodeRepository {
  private readonly rows: Map<string, IPinSetupCodeRow> = new Map()

  public constructor() {
    super(null as never)
  }

  public async insertOne(entity: IPinSetupCodeRow): Promise<void> {
    this.rows.set(entity.id, { ...entity })
  }

  public async findOne(filter: Record<string, unknown>): Promise<IPinSetupCodeRow | null> {
    for (const row of this.rows.values()) {
      if (this.matches(row, filter)) return row
    }
    return null
  }

  public async findMany(filter: Record<string, unknown>): Promise<readonly IPinSetupCodeRow[]> {
    return [...this.rows.values()].filter((row) => this.matches(row, filter))
  }

  public async findById(id: string): Promise<IPinSetupCodeRow | null> {
    return this.rows.get(id) ?? null
  }

  public async updateOne(id: string, update: { $set?: Partial<IPinSetupCodeRow> }): Promise<void> {
    const row = this.rows.get(id)
    if (!row) return
    this.rows.set(id, { ...row, ...(update.$set ?? {}) })
  }

  private matches(row: IPinSetupCodeRow, filter: Record<string, unknown>): boolean {
    for (const [k, v] of Object.entries(filter)) {
      if (k === 'consumedAt' && typeof v === 'object' && v !== null && '$in' in v) {
        const allowed = (v as { $in: unknown[] }).$in
        if (!allowed.some((candidate) => (candidate ?? null) === (row.consumedAt ?? null))) return false
        continue
      }
      if ((row as unknown as Record<string, unknown>)[k] !== v) return false
    }
    return true
  }
}

class InMemoryTrustedDeviceRepository extends TrustedDeviceRepository {
  private readonly rows: Map<string, ITrustedDeviceRow> = new Map()

  public constructor() {
    super(null as never)
  }

  public async insertOne(entity: ITrustedDeviceRow): Promise<void> {
    this.rows.set(entity.id, { ...entity })
  }

  public async findOne(filter: Record<string, unknown>): Promise<ITrustedDeviceRow | null> {
    for (const row of this.rows.values()) {
      if (this.matches(row, filter)) return row
    }
    return null
  }

  public async findMany(filter: Record<string, unknown>): Promise<readonly ITrustedDeviceRow[]> {
    return [...this.rows.values()].filter((row) => this.matches(row, filter))
  }

  public async findById(id: string): Promise<ITrustedDeviceRow | null> {
    return this.rows.get(id) ?? null
  }

  public async updateOne(id: string, update: { $set?: Partial<ITrustedDeviceRow> }): Promise<void> {
    const row = this.rows.get(id)
    if (!row) return
    this.rows.set(id, { ...row, ...(update.$set ?? {}) })
  }

  private matches(row: ITrustedDeviceRow, filter: Record<string, unknown>): boolean {
    for (const [k, v] of Object.entries(filter)) {
      if (k === 'revokedAt' && typeof v === 'object' && v !== null && '$in' in v) {
        const allowed = (v as { $in: unknown[] }).$in
        if (!allowed.some((candidate) => (candidate ?? null) === (row.revokedAt ?? null))) return false
        continue
      }
      if ((row as unknown as Record<string, unknown>)[k] !== v) return false
    }
    return true
  }
}

describe('PinAuthService', () => {
  const service = new PinAuthService()

  it('hashes and verifies a 6-digit PIN', async () => {
    const hash = await service.hashPin('123456')
    const ok = await service.verify('123456', { pinHash: hash })
    expect(ok.accepted).toBe(true)
  })

  it('locks after 5 wrong tries within 15 minutes', async () => {
    const hash = await bcrypt.hash('123456', 10)
    let state: { pinHash: string; failedPinAttempts?: number; firstFailedPinAttemptAt?: string; lockedUntil?: string } = { pinHash: hash }
    const now = new Date('2026-06-01T00:00:00Z')
    for (let i = 0; i < 5; i += 1) {
      const result = await service.verify('000000', state, new Date(now.getTime() + i * 1000))
      state = { pinHash: hash, ...result.nextState }
    }
    expect(service.isLocked(state, new Date(now.getTime() + 6000))).toBe(true)
  })

  it('resets the counter on a successful entry', async () => {
    const hash = await service.hashPin('123456')
    let state: { pinHash: string; failedPinAttempts?: number } = { pinHash: hash }
    const r1 = await service.verify('000000', state)
    state = { pinHash: hash, ...r1.nextState }
    expect(state.failedPinAttempts).toBe(1)
    const r2 = await service.verify('123456', state)
    expect(r2.accepted).toBe(true)
    expect(r2.nextState.failedPinAttempts).toBe(0)
  })
})

describe('PinSetupCodeService (Mongo-backed via in-memory fake)', () => {
  let repository: InMemoryPinSetupCodeRepository
  let service: PinSetupCodeService

  beforeEach(() => {
    repository = new InMemoryPinSetupCodeRepository()
    service = new PinSetupCodeService(repository)
  })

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

  it('accepts either code when two unconsumed codes coexist for the same user', async () => {
    const userId = randomUUID()
    const start = new Date('2026-06-01T00:00:00Z')
    const first = await service.issue(userId, start)
    const second = await service.issue(userId, new Date(start.getTime() + 1000))
    const checkAt = new Date(start.getTime() + 60 * 1000)
    expect(await service.verifyAndConsume(userId, second.code, checkAt)).toBe(true)
    expect(await service.verifyAndConsume(userId, first.code, checkAt)).toBe(true)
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

describe('DeviceTrustService (Mongo-backed via in-memory fake)', () => {
  let repository: InMemoryTrustedDeviceRepository
  let service: DeviceTrustService

  beforeEach(() => {
    repository = new InMemoryTrustedDeviceRepository()
    service = new DeviceTrustService(repository)
  })

  it('reports a brand-new device, then recognises it on the second login', async () => {
    const userId = randomUUID()
    const first = await service.touchOrAdd(userId, 'fp-1', 'Chrome on macOS')
    expect(first.isNewDevice).toBe(true)
    const second = await service.touchOrAdd(userId, 'fp-1', 'Chrome on macOS')
    expect(second.isNewDevice).toBe(false)
    expect(await service.find(userId, 'fp-1')).not.toBeNull()
  })

  it('revoked devices are no longer trusted', async () => {
    const userId = randomUUID()
    const { device } = await service.touchOrAdd(userId, 'fp-1', 'Chrome on macOS')
    await service.revoke(userId, device.id)
    expect(await service.find(userId, 'fp-1')).toBeNull()
  })

  it('a device past its 30-day window is not trusted', async () => {
    const userId = randomUUID()
    const start = new Date('2026-06-01T00:00:00Z')
    await service.touchOrAdd(userId, 'fp-1', 'Chrome on macOS', start)
    const laterWithinWindow = new Date(start.getTime() + 29 * 24 * 60 * 60 * 1000)
    const laterPastWindow = new Date(start.getTime() + 31 * 24 * 60 * 60 * 1000)
    expect(await service.find(userId, 'fp-1', laterWithinWindow)).not.toBeNull()
    expect(await service.find(userId, 'fp-1', laterPastWindow)).toBeNull()
  })

  it('revokeAllFor sweeps every active trust for the user', async () => {
    const userId = randomUUID()
    await service.touchOrAdd(userId, 'fp-1', 'Device 1')
    await service.touchOrAdd(userId, 'fp-2', 'Device 2')
    const revoked = await service.revokeAllFor(userId)
    expect(revoked).toBe(2)
    expect(await service.countActiveFor(userId)).toBe(0)
  })

  it('does not reveal raw fingerprints to the caller', async () => {
    const userId = randomUUID()
    const { device } = await service.touchOrAdd(userId, 'raw-fingerprint-abc', 'Browser X')
    expect(device.deviceFingerprint).not.toContain('raw-fingerprint-abc')
    expect(device.deviceFingerprint).toMatch(/^[0-9a-f]{64}$/)
  })
})
