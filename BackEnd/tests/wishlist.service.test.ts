import { randomUUID } from 'crypto'

import { WishlistService } from '../src/services/wishlist.service'
import { WishlistItemRepository, type IWishlistItemRow } from '../src/db/WishlistItemRepository'

class InMemoryWishlistItemRepository extends WishlistItemRepository {
  public readonly rows: Map<string, IWishlistItemRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IWishlistItemRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<IWishlistItemRow | null> {
    const r = this.rows.get(id)
    return r && !r.deletedAt ? r : null
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IWishlistItemRow[]> {
    return [...this.rows.values()].filter((r) =>
      !r.deletedAt && Object.entries(filter ?? {}).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    const u = update as { $set?: Partial<IWishlistItemRow> }
    this.rows.set(id, { ...r, ...(u.$set ?? {}) })
  }
  public async softDelete(id: string): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    this.rows.set(id, { ...r, deletedAt: new Date().toISOString() })
  }
}

function makeService(): { service: WishlistService; repo: InMemoryWishlistItemRepository } {
  const repo = new InMemoryWishlistItemRepository()
  const service = new WishlistService({ repository: repo })
  return { service, repo }
}

describe('WishlistService', () => {
  it('create inserts a visible item with trimmed fields', async () => {
    const { service } = makeService()
    const item = await service.create({
      userId: randomUUID(),
      eventId: randomUUID(),
      title: '  Noise-cancelling headphones  ',
      url: 'https://example.com/headphones',
      priceHint: '$200',
    })
    expect(item.title).toBe('Noise-cancelling headphones')
    expect(item.url).toBe('https://example.com/headphones')
    expect(item.hidden).toBe(false)
    expect(item.priceHint).toBe('$200')
  })

  it('create rejects empty titles', async () => {
    const { service } = makeService()
    await expect(service.create({ userId: randomUUID(), eventId: randomUUID(), title: '   ' }))
      .rejects.toThrow('Title is required')
  })

  it('create rejects bad URL schemes', async () => {
    const { service } = makeService()
    await expect(service.create({
      userId: randomUUID(), eventId: randomUUID(), title: 'x', url: 'javascript:alert(1)',
    })).rejects.toThrow('URL must start with http:// or https://')
  })

  it('listForEvent returns items in creation order and filters hidden by default', async () => {
    const { service } = makeService()
    const eventId = randomUUID()
    const userId = randomUUID()
    const a = await service.create({ userId, eventId, title: 'Book' })
    const b = await service.create({ userId, eventId, title: 'Game' })
    await service.update(b.id, { hidden: true, hiddenBy: randomUUID() })
    const items = await service.listForEvent(eventId)
    expect(items.map((i) => i.id)).toEqual([a.id])
    const admin = await service.listForEvent(eventId, { includeHidden: true })
    expect(admin.map((i) => i.id).sort()).toEqual([a.id, b.id].sort())
  })

  it('update applies targeted $set and clears hidden fields when unhiding', async () => {
    const { service, repo } = makeService()
    const userId = randomUUID()
    const eventId = randomUUID()
    const item = await service.create({ userId, eventId, title: 'Book' })
    await service.update(item.id, { hidden: true, hiddenBy: 'admin-1', hiddenReason: 'bad link' })
    expect(repo.rows.get(item.id)?.hidden).toBe(true)
    expect(repo.rows.get(item.id)?.hiddenBy).toBe('admin-1')
    await service.update(item.id, { hidden: false })
    expect(repo.rows.get(item.id)?.hidden).toBe(false)
    expect(repo.rows.get(item.id)?.hiddenBy).toBeUndefined()
  })

  it('softDelete removes the item from subsequent lists', async () => {
    const { service } = makeService()
    const eventId = randomUUID()
    const item = await service.create({ userId: randomUUID(), eventId, title: 'Book' })
    expect(await service.softDelete(item.id)).toBe(true)
    expect(await service.listForEvent(eventId)).toHaveLength(0)
  })

  it('countActiveForEvent excludes hidden items', async () => {
    const { service } = makeService()
    const eventId = randomUUID()
    const userId = randomUUID()
    await service.create({ userId, eventId, title: 'A' })
    const b = await service.create({ userId, eventId, title: 'B' })
    await service.update(b.id, { hidden: true, hiddenBy: 'admin-1' })
    expect(await service.countActiveForEvent(eventId)).toBe(1)
  })
})
