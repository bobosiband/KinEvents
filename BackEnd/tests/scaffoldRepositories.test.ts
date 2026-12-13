import { EventCommentRepository } from '../src/db/EventCommentRepository'
import { LedgerRepository } from '../src/db/LedgerRepository'
import { SharedListItemRepository, SharedListRepository } from '../src/db/SharedListRepository'
import { WishRepository } from '../src/db/WishRepository'

class EventCommentHarness extends EventCommentRepository {
  public static readonly ExposedIndexes = new EventCommentHarness(null as never).indexes
}
class WishHarness extends WishRepository {
  public static readonly ExposedIndexes = new WishHarness(null as never).indexes
}
class SharedListHarness extends SharedListRepository {
  public static readonly ExposedIndexes = new SharedListHarness(null as never).indexes
}
class SharedListItemHarness extends SharedListItemRepository {
  public static readonly ExposedIndexes = new SharedListItemHarness(null as never).indexes
}
class LedgerHarness extends LedgerRepository {
  public static readonly ExposedIndexes = new LedgerHarness(null as never).indexes
}

describe('scaffold repositories (feature-flag repos for the five Phase 4 features)', () => {
  it('EventCommentRepository indexes event+recent and soft-delete', () => {
    const idx = EventCommentHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ eventId: 1, createdAt: -1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ deletedAt: 1 }))).toBe(true)
  })

  it('WishRepository is unique on (recipient, year, author)', () => {
    const idx = WishHarness.ExposedIndexes
    const unique = idx.find((i) => i.options?.unique)
    expect(unique?.spec).toEqual({ recipientUserId: 1, year: 1, authorId: 1 })
  })

  it('SharedListRepository indexes by event', () => {
    const idx = SharedListHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ eventId: 1 }))).toBe(true)
  })

  it('SharedListItemRepository indexes by list+order and claimer', () => {
    const idx = SharedListItemHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ listId: 1, createdAt: 1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ claimedBy: 1 }))).toBe(true)
  })

  it('LedgerRepository exposes append-only indexes (no soft-delete index — rows are immutable)', () => {
    const idx = LedgerHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ postedAt: -1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ reversesEntryId: 1 }))).toBe(true)
  })

  it('LedgerRepository throws on updateOne / softDelete / restore', async () => {
    const repo = new LedgerHarness(null as never)
    await expect(repo.updateOne('x', {})).rejects.toThrow(/append-only/)
    await expect(repo.softDelete('x')).rejects.toThrow(/append-only/)
    await expect(repo.restore('x')).rejects.toThrow(/append-only/)
  })
})
