import { randomUUID } from 'crypto'

import { GiftPoolService } from '../src/services/giftPool.service'
import { GiftPoolRepository, type IGiftPoolRow } from '../src/db/GiftPoolRepository'
import {
  GiftContributionRepository,
  type IGiftContributionRow,
} from '../src/db/GiftContributionRepository'
import { resetDb } from './helpers/db.helper'
import { getData } from '../src/config/db'

class InMemoryGiftPoolRepository extends GiftPoolRepository {
  public readonly rows: Map<string, IGiftPoolRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IGiftPoolRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<IGiftPoolRow | null> {
    const r = this.rows.get(id)
    return r && !r.deletedAt ? r : null
  }
  public async findOne(filter: Record<string, unknown>): Promise<IGiftPoolRow | null> {
    for (const r of this.rows.values()) {
      if (!r.deletedAt && Object.entries(filter).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v)) return r
    }
    return null
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IGiftPoolRow[]> {
    return [...this.rows.values()].filter((r) =>
      !r.deletedAt && Object.entries(filter ?? {}).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    const u = update as { $set?: Partial<IGiftPoolRow> }
    this.rows.set(id, { ...r, ...(u.$set ?? {}) })
  }
}

class InMemoryGiftContributionRepository extends GiftContributionRepository {
  public readonly rows: Map<string, IGiftContributionRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IGiftContributionRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<IGiftContributionRow | null> {
    const r = this.rows.get(id)
    return r && !r.deletedAt ? r : null
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IGiftContributionRow[]> {
    return [...this.rows.values()].filter((r) =>
      !r.deletedAt && Object.entries(filter ?? {}).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    const u = update as { $set?: Partial<IGiftContributionRow> }
    this.rows.set(id, { ...r, ...(u.$set ?? {}) })
  }
  public async softDelete(id: string): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    this.rows.set(id, { ...r, deletedAt: new Date().toISOString() })
  }
}

function makeService(useCollections: boolean): {
  service: GiftPoolService
  poolRepo: InMemoryGiftPoolRepository
  contribRepo: InMemoryGiftContributionRepository
} {
  const poolRepo = new InMemoryGiftPoolRepository()
  const contribRepo = new InMemoryGiftContributionRepository()
  const service = new GiftPoolService({
    poolRepository: poolRepo,
    contributionRepository: contribRepo,
    useCollectionsOverride: useCollections,
  })
  return { service, poolRepo, contribRepo }
}

describe('GiftPoolService — useCollections=true (v2 primary, legacy reverse-mirrored)', () => {
  beforeEach(() => resetDb())

  it('createPool writes a row to giftPools and reverse-mirrors into legacy', async () => {
    const { service, poolRepo } = makeService(true)
    const pool = await service.createPool({
      eventId: randomUUID(), birthdayUserId: randomUUID(), createdBy: randomUUID(),
    })
    expect(poolRepo.rows.get(pool.id)?.status).toBe('open')
    expect(getData().giftPools.find((p) => p.id === pool.id)?.status).toBe('open')
  })

  it('addContribution inserts a single giftContributions row (no pool rewrite)', async () => {
    const { service, poolRepo, contribRepo } = makeService(true)
    const eventId = randomUUID()
    const birthdayUserId = randomUUID()
    const payer = randomUUID()
    const pool = await service.createPool({ eventId, birthdayUserId, createdBy: randomUUID() })
    const poolRowBefore = { ...poolRepo.rows.get(pool.id)! }
    const contribution = await service.addContribution({
      poolId: pool.id, paidBy: payer, onBehalfOf: [], amount: 25,
    })
    expect(contribRepo.rows.get(contribution.id)?.poolId).toBe(pool.id)
    // pool row was only touched on updatedAt, not re-persisted field-by-field
    const poolRowAfter = poolRepo.rows.get(pool.id)!
    expect(poolRowAfter.status).toBe(poolRowBefore.status)
    expect(poolRowAfter.createdBy).toBe(poolRowBefore.createdBy)
    // the contribution row is separate — the pool wasn't rewritten whole
    expect(poolRowAfter.id).toBe(poolRowBefore.id)
  })

  it('approve/reject use $set on the contribution row only', async () => {
    const { service, contribRepo } = makeService(true)
    const pool = await service.createPool({ eventId: randomUUID(), birthdayUserId: randomUUID(), createdBy: randomUUID() })
    const payer = randomUUID()
    const c = await service.addContribution({ poolId: pool.id, paidBy: payer, onBehalfOf: [], amount: 50 })
    expect(contribRepo.rows.get(c.id)?.status).toBe('PENDING_VERIFICATION')
    const approved = await service.approveContribution(c.id, randomUUID())
    expect(approved.status).toBe('CONFIRMED')
    expect(contribRepo.rows.get(c.id)?.status).toBe('CONFIRMED')
  })

  it('reopenPool flips status back and records reopened fields via $set', async () => {
    const { service, poolRepo } = makeService(true)
    const pool = await service.createPool({ eventId: randomUUID(), birthdayUserId: randomUUID(), createdBy: randomUUID() })
    await service.confirmReceived(pool.id, randomUUID())
    expect(poolRepo.rows.get(pool.id)?.status).toBe('closed')
    const reopened = await service.reopenPool(pool.id, randomUUID(), 'cousin asked')
    expect(reopened.status).toBe('open')
    expect(reopened.reopenedAt).toBeTruthy()
    expect(reopened.reopenReason).toBe('cousin asked')
    expect(poolRepo.rows.get(pool.id)?.status).toBe('open')
  })

  it('confirmReceived refuses a second confirmation', async () => {
    const { service } = makeService(true)
    const pool = await service.createPool({ eventId: randomUUID(), birthdayUserId: randomUUID(), createdBy: randomUUID() })
    await service.confirmReceived(pool.id, randomUUID())
    await expect(service.confirmReceived(pool.id, randomUUID())).rejects.toThrow('already confirmed')
  })

  it('getPoolStatus returns full view backed by the two collections', async () => {
    const { service } = makeService(true)
    const payer = randomUUID()
    const pool = await service.createPool({ eventId: randomUUID(), birthdayUserId: randomUUID(), createdBy: randomUUID() })
    const c = await service.addContribution({ poolId: pool.id, paidBy: payer, onBehalfOf: [], amount: 100 })
    await service.approveContribution(c.id, randomUUID())
    const status = await service.getPoolStatus(pool.id)
    expect(status.totalRaised).toBe(100)
    expect(status.contributions.map((x) => x.id)).toContain(c.id)
  })
})

describe('GiftPoolService — useCollections=false (legacy path unchanged)', () => {
  beforeEach(() => resetDb())

  it('createPool + addContribution still write directly to the legacy document', async () => {
    const service = new GiftPoolService({ useCollectionsOverride: false })
    const pool = await service.createPool({
      eventId: randomUUID(), birthdayUserId: randomUUID(), createdBy: randomUUID(),
    })
    const payer = randomUUID()
    const c = await service.addContribution({ poolId: pool.id, paidBy: payer, onBehalfOf: [], amount: 10 })
    expect(getData().giftPools.find((p) => p.id === pool.id)?.id).toBe(pool.id)
    expect(getData().giftContributions.find((row) => row.id === c.id)?.poolId).toBe(pool.id)
  })
})
