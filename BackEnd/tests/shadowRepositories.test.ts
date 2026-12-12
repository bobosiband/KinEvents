import { AccessRequestRepository } from '../src/db/AccessRequestRepository'
import { AuditLogRepository } from '../src/db/AuditLogRepository'
import { ContentRepository } from '../src/db/ContentRepository'
import { GiftContributionRepository } from '../src/db/GiftContributionRepository'
import { GiftPoolRepository } from '../src/db/GiftPoolRepository'
import { MessageRepository } from '../src/db/MessageRepository'
import { NotificationRepository } from '../src/db/NotificationRepository'
import { ShadowSync } from '../src/db/ShadowSync'

class NotificationHarness extends NotificationRepository {
  public static readonly ExposedIndexes = new NotificationHarness(null as never).indexes
}
class MessageHarness extends MessageRepository {
  public static readonly ExposedIndexes = new MessageHarness(null as never).indexes
}
class GiftPoolHarness extends GiftPoolRepository {
  public static readonly ExposedIndexes = new GiftPoolHarness(null as never).indexes
}
class GiftContributionHarness extends GiftContributionRepository {
  public static readonly ExposedIndexes = new GiftContributionHarness(null as never).indexes
}
class AuditHarness extends AuditLogRepository {
  public static readonly ExposedIndexes = new AuditHarness(null as never).indexes
}
class ContentHarness extends ContentRepository {
  public static readonly ExposedIndexes = new ContentHarness(null as never).indexes
}
class AccessRequestHarness extends AccessRequestRepository {
  public static readonly ExposedIndexes = new AccessRequestHarness(null as never).indexes
}

describe('shadow-write repositories', () => {
  it('NotificationRepository declares recipient+recent, type, deletedAt indexes', () => {
    const idx = NotificationHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ recipientId: 1, createdAt: -1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ type: 1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ deletedAt: 1 }))).toBe(true)
  })

  it('MessageRepository declares createdAt-desc, from, deletedAt indexes', () => {
    const idx = MessageHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ createdAt: -1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ from: 1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ deletedAt: 1 }))).toBe(true)
  })

  it('GiftPoolRepository is unique per eventId', () => {
    const idx = GiftPoolHarness.ExposedIndexes
    const unique = idx.find((i) => i.options?.unique)
    expect(unique?.spec).toEqual({ eventId: 1 })
  })

  it('GiftContributionRepository indexes pool + recent and status', () => {
    const idx = GiftContributionHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ poolId: 1, createdAt: -1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ status: 1 }))).toBe(true)
  })

  it('AuditLogRepository ships a TTL on expiresAt', () => {
    const idx = AuditHarness.ExposedIndexes
    const ttl = idx.find((i) => i.options?.expireAfterSeconds === 0)
    expect(ttl?.spec).toEqual({ expiresAt: 1 })
  })

  it('ContentRepository has unique id + unique key', () => {
    const idx = ContentHarness.ExposedIndexes
    const uniques = idx.filter((i) => i.options?.unique).map((i) => Object.keys(i.spec)[0])
    expect(uniques.sort()).toEqual(['id', 'key'])
  })

  it('AccessRequestRepository indexes email + status+recent', () => {
    const idx = AccessRequestHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ email: 1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ status: 1, requestedAt: -1 }))).toBe(true)
  })

  it('ShadowSync.collectionNames covers every mirrored entity', () => {
    const names = ShadowSync.collectionNames()
    expect(names).toContain('users')
    expect(names).toContain('events')
    expect(names).toContain('notifications')
    expect(names).toContain('messages')
    expect(names).toContain('giftPools')
    expect(names).toContain('giftContributions')
    expect(names).toContain('auditLogs')
    expect(names).toContain('content')
    expect(names).toContain('accessRequests')
  })
})
