import { AuthThrottleService } from '../src/services/authThrottle.service'
import { AuthAttemptRepository, type IAuthAttempt } from '../src/db/AuthAttemptRepository'
import { resetDb } from './helpers/db.helper'
import { getData } from '../src/config/db'

class InMemoryAuthAttemptRepository extends AuthAttemptRepository {
  public readonly rows: Map<string, IAuthAttempt> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IAuthAttempt): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IAuthAttempt[]> {
    const all = [...this.rows.values()]
    const actionIn = (filter as { action?: { $in?: string[] } }).action?.$in
    const sinceGte = (filter as { createdAt?: { $gte?: string } }).createdAt?.$gte
    const orClauses = (filter as { $or?: Array<Record<string, unknown>> }).$or
    return all.filter((row) => {
      if (actionIn && !actionIn.includes(row.action)) return false
      if (sinceGte && row.createdAt < sinceGte) return false
      if (orClauses?.length) {
        const match = orClauses.some((clause) =>
          Object.entries(clause).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v),
        )
        if (!match) return false
      }
      return true
    })
  }
}

function makeService(useCollections: boolean): { service: AuthThrottleService; repo: InMemoryAuthAttemptRepository } {
  const repo = new InMemoryAuthAttemptRepository()
  const service = new AuthThrottleService({ repository: repo, useCollectionsOverride: useCollections })
  return { service, repo }
}

describe('AuthThrottleService — useCollections=true (v2 primary, legacy audit log mirrored)', () => {
  beforeEach(() => resetDb())

  it('record() inserts one authAttempts row and mirrors to legacy auditLogs', async () => {
    const { service, repo } = makeService(true)
    await service.record({
      action: 'login.failure',
      actorId: null,
      email: 'alice@example.com',
      ip: '127.0.0.1',
    })
    expect(repo.rows.size).toBe(1)
    const row = [...repo.rows.values()][0]
    expect(row.action).toBe('login.failure')
    expect(row.emailKey).toMatch(/^[0-9a-f]{64}$/)
    expect(row.email).toBeUndefined() // never stores raw email
    expect(getData().auditLogs.find((e) => e.id === row.id)).toBeTruthy()
  })

  it('record() skips non-persisted actions', async () => {
    const { service, repo } = makeService(true)
    await service.record({
      action: 'login.success',
      actorId: null,
      email: 'alice@example.com',
    })
    expect(repo.rows.size).toBe(0)
  })

  it('isRateLimited matches on emailKey within the window', async () => {
    const { service } = makeService(true)
    // Record 10 failed attempts — default LOGIN_RATE_LIMIT_MAX is 10
    for (let i = 0; i < 10; i++) {
      await service.record({ action: 'login.failure', actorId: null, email: 'alice@example.com' })
    }
    const limited = await service.isRateLimited({ prefix: 'login', email: 'alice@example.com' })
    expect(limited).toBe(true)
  })

  it('isRateLimited isolates addresses — alice does not throttle bob', async () => {
    const { service } = makeService(true)
    for (let i = 0; i < 10; i++) {
      await service.record({ action: 'login.failure', actorId: null, email: 'alice@example.com' })
    }
    const bobLimited = await service.isRateLimited({ prefix: 'login', email: 'bob@example.com' })
    expect(bobLimited).toBe(false)
  })
})

describe('AuthThrottleService — useCollections=false (legacy path unchanged)', () => {
  beforeEach(() => resetDb())

  it('record() appends to legacy auditLogs', async () => {
    const service = new AuthThrottleService({ useCollectionsOverride: false })
    await service.record({
      action: 'login.failure',
      actorId: null,
      email: 'alice@example.com',
    })
    expect(getData().auditLogs.filter((e) => e.action === 'login.failure')).toHaveLength(1)
  })
})
