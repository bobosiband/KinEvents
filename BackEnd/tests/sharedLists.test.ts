import { SharedListsStore } from '../src/services/sharedListsStore'
import {
  SharedListItemRepository,
  SharedListRepository,
  type ISharedListItemRow,
  type ISharedListRow,
} from '../src/db/SharedListRepository'

class InMemorySharedListRepository extends SharedListRepository {
  private readonly rows: Map<string, ISharedListRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: ISharedListRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<ISharedListRow | null> { return this.rows.get(id) ?? null }
  public async findMany(filter: Record<string, unknown>): Promise<readonly ISharedListRow[]> {
    return [...this.rows.values()].filter((row) =>
      Object.entries(filter).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v),
    )
  }
}

class InMemorySharedListItemRepository extends SharedListItemRepository {
  private readonly rows: Map<string, ISharedListItemRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: ISharedListItemRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<ISharedListItemRow | null> { return this.rows.get(id) ?? null }
  public async findMany(filter: Record<string, unknown>): Promise<readonly ISharedListItemRow[]> {
    return [...this.rows.values()].filter((row) =>
      Object.entries(filter).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const row = this.rows.get(id)
    if (!row) return
    const u = update as { $set?: Partial<ISharedListItemRow>; $unset?: Record<string, unknown> }
    const next = { ...row, ...(u.$set ?? {}) } as ISharedListItemRow
    if (u.$unset) {
      for (const key of Object.keys(u.$unset)) {
        delete (next as unknown as Record<string, unknown>)[key]
      }
    }
    this.rows.set(id, next)
  }
}

function makeStore(): SharedListsStore {
  return new SharedListsStore(new InMemorySharedListRepository(), new InMemorySharedListItemRepository())
}

describe('SharedListsStore (Mongo-backed via in-memory fakes)', () => {
  it('createList then addItem is reflected in itemsForList', async () => {
    const store = makeStore()
    const list = await store.createList({ eventId: 'e1', title: 'Potluck', createdBy: 'u1' })
    const item = await store.addItem({ listId: list.id, name: 'Salad', quantity: 2 })
    expect(item).not.toBeNull()
    expect((await store.itemsForList(list.id)).length).toBe(1)
  })

  it('claim is first-come-first-served', async () => {
    const store = makeStore()
    const list = await store.createList({ eventId: 'e1', title: 'Potluck', createdBy: 'u1' })
    const item = (await store.addItem({ listId: list.id, name: 'Salad' }))!
    const first = await store.claim(item.id, 'alice')
    const second = await store.claim(item.id, 'bob')
    expect(first?.claimedBy).toBe('alice')
    expect(second).toBeNull()
  })

  it('release only works for the claimant', async () => {
    const store = makeStore()
    const list = await store.createList({ eventId: 'e1', title: 'Potluck', createdBy: 'u1' })
    const item = (await store.addItem({ listId: list.id, name: 'Salad' }))!
    await store.claim(item.id, 'alice')
    expect(await store.release(item.id, 'bob')).toBeNull()
    const released = await store.release(item.id, 'alice')
    expect(released?.claimedBy).toBeUndefined()
  })
})
