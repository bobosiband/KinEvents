import { randomUUID } from 'crypto'

import { AuthService } from '../src/services/auth.service'
import { UserRepository, type IUserRow } from '../src/db/UserRepository'
import { AccessRequestRepository, type IAccessRequestRow } from '../src/db/AccessRequestRepository'
import { resetDb } from './helpers/db.helper'
import { getData } from '../src/config/db'

class InMemoryUserRepository extends UserRepository {
  public readonly rows: Map<string, IUserRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IUserRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<IUserRow | null> { return this.rows.get(id) ?? null }
  public async findOne(filter: Record<string, unknown>): Promise<IUserRow | null> {
    for (const r of this.rows.values()) {
      if (Object.entries(filter).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v)) return r
    }
    return null
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IUserRow[]> {
    return [...this.rows.values()].filter((r) =>
      Object.entries(filter ?? {}).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    const u = update as { $set?: Partial<IUserRow> }
    this.rows.set(id, { ...r, ...(u.$set ?? {}) })
  }
}

class InMemoryAccessRequestRepository extends AccessRequestRepository {
  public readonly rows: Map<string, IAccessRequestRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IAccessRequestRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<IAccessRequestRow | null> { return this.rows.get(id) ?? null }
  public async findOne(filter: Record<string, unknown>): Promise<IAccessRequestRow | null> {
    for (const r of this.rows.values()) {
      if (Object.entries(filter).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v)) return r
    }
    return null
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IAccessRequestRow[]> {
    return [...this.rows.values()].filter((r) =>
      Object.entries(filter ?? {}).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    const u = update as { $set?: Partial<IAccessRequestRow> }
    this.rows.set(id, { ...r, ...(u.$set ?? {}) })
  }
}

function makeService(useCollections: boolean): {
  service: AuthService
  userRepo: InMemoryUserRepository
  requestRepo: InMemoryAccessRequestRepository
} {
  const userRepo = new InMemoryUserRepository()
  const requestRepo = new InMemoryAccessRequestRepository()
  const service = new AuthService({
    userRepository: userRepo,
    accessRequestRepository: requestRepo,
    useCollectionsOverride: useCollections,
  })
  return { service, userRepo, requestRepo }
}

describe('AuthService — useCollections=true (v2 primary, legacy reverse-mirrored)', () => {
  beforeEach(() => resetDb())

  it('requestAccess inserts into accessRequests + reverse-mirrors to legacy', async () => {
    const { service, requestRepo } = makeService(true)
    const req = await service.requestAccess({ name: 'Alice', email: `${randomUUID()}@example.com` })
    expect(requestRepo.rows.get(req.id)?.name).toBe('Alice')
    expect(getData().accessRequests.find((r) => r.id === req.id)?.name).toBe('Alice')
  })

  it('requestAccess is idempotent on pending email', async () => {
    const { service, requestRepo } = makeService(true)
    const email = `${randomUUID()}@example.com`
    const first = await service.requestAccess({ name: 'Alice', email })
    const second = await service.requestAccess({ name: 'Alice2', email })
    expect(second.id).toBe(first.id)
    expect(requestRepo.rows.size).toBe(1)
  })

  it('approveAccess creates the user via $set / insertOne and mirrors to legacy', async () => {
    const { service, userRepo, requestRepo } = makeService(true)
    const email = `${randomUUID()}@example.com`
    const req = await service.requestAccess({ name: 'Bob', email })
    const { user } = await service.approveAccess(req.id, 'admin-1')
    expect(user.accessStatus).toBe('approved')
    expect(userRepo.rows.get(user.id)?.email).toBe(email)
    expect(getData().users.find((u) => u.id === user.id)?.email).toBe(email)
    // request moved out of pending in v2
    expect(requestRepo.rows.get(req.id)?.status).toBe('approved')
  })

  it('revokeAccess rejects a pending request via $set', async () => {
    const { service, requestRepo } = makeService(true)
    const email = `${randomUUID()}@example.com`
    const req = await service.requestAccess({ name: 'Carla', email })
    const result = await service.revokeAccess(req.id, 'admin-1')
    expect(result.status).toBe('rejected')
    expect(requestRepo.rows.get(req.id)?.status).toBe('rejected')
  })

  it('listApprovedUsers reads from v2', async () => {
    const { service } = makeService(true)
    const req1 = await service.requestAccess({ name: 'A', email: `${randomUUID()}@example.com` })
    await service.approveAccess(req1.id, 'admin-1')
    const approved = await service.listApprovedUsers()
    expect(approved.length).toBeGreaterThanOrEqual(1)
  })
})

describe('AuthService — useCollections=false (legacy unchanged)', () => {
  beforeEach(() => resetDb())

  it('requestAccess + approveAccess write to the legacy document', async () => {
    const service = new AuthService({ useCollectionsOverride: false })
    const email = `${randomUUID()}@example.com`
    const req = await service.requestAccess({ name: 'Legacy', email })
    const { user } = await service.approveAccess(req.id, 'admin-1')
    expect(getData().users.find((u) => u.id === user.id)?.email).toBe(email)
  })
})
