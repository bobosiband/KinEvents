import { LedgerStore } from '../src/services/ledgerStore'
import { LedgerRepository, type ILedgerEntryRow } from '../src/db/LedgerRepository'

class InMemoryLedgerRepository extends LedgerRepository {
  private readonly rows: Map<string, ILedgerEntryRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: ILedgerEntryRow): Promise<void> {
    this.rows.set(entity.id, { ...entity })
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly ILedgerEntryRow[]> {
    const all = [...this.rows.values()]
    if ('$or' in filter) {
      const clauses = (filter as { $or: Array<Record<string, unknown>> }).$or
      return all.filter((row) => clauses.some((c) => {
        return Object.entries(c).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v)
      }))
    }
    return all
  }
}

describe('LedgerStore (Mongo-backed via in-memory fake)', () => {
  it('post() appends an entry and never mutates prior ones', async () => {
    const store = new LedgerStore(new InMemoryLedgerRepository())
    const first = await store.post({
      entryType: 'contribution', amountCents: 10000, currency: 'ZAR',
      memo: 'Alice contributes', postedBy: 'u1', payerId: 'u1', giftPoolId: 'g1',
    })
    const second = await store.post({
      entryType: 'adjustment', amountCents: -10000, currency: 'ZAR',
      memo: 'Correction', postedBy: 'u-admin', reversesEntryId: first.id,
    })
    const all = await store.listAll()
    expect(all).toHaveLength(2)
    expect(second.reversesEntryId).toBe(first.id)
    expect(second.amountCents).toBe(-10000)
  })

  it('listForUser scopes entries to payer or payee', async () => {
    const store = new LedgerStore(new InMemoryLedgerRepository())
    await store.post({ entryType: 'contribution', amountCents: 500, currency: 'ZAR', memo: 'a', postedBy: 'u1', payerId: 'u1' })
    await store.post({ entryType: 'contribution', amountCents: 500, currency: 'ZAR', memo: 'b', postedBy: 'u2', payerId: 'u2' })
    expect(await store.listForUser('u1')).toHaveLength(1)
    expect(await store.listForUser('u2')).toHaveLength(1)
    expect(await store.listAll()).toHaveLength(2)
  })
})
