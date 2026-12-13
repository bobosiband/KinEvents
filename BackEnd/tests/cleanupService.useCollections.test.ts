import { randomUUID } from 'crypto'

import { CleanupService } from '../src/services/cleanup.service'
import { NotificationRepository, type INotificationRow } from '../src/db/NotificationRepository'
import { resetDb, seedDb } from './helpers/db.helper'
import { getData } from '../src/config/db'

class InMemoryNotificationRepository extends NotificationRepository {
  public readonly rows: Map<string, INotificationRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: INotificationRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findMany(_filter?: unknown): Promise<readonly INotificationRow[]> {
    return [...this.rows.values()].filter((r) => !r.deletedAt)
  }
  public async softDelete(id: string): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    this.rows.set(id, { ...r, deletedAt: new Date().toISOString() })
  }
}

describe('CleanupService — useCollections=true (v2 primary)', () => {
  beforeEach(() => resetDb())

  it('deleteOldReadNotifications soft-deletes stale read rows via per-row $set', async () => {
    const repo = new InMemoryNotificationRepository()
    const staleRead = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString()
    const freshRead = new Date().toISOString()

    await repo.insertOne({
      id: randomUUID(), type: 'event_updated' as never, recipientId: randomUUID(),
      payload: {}, status: 'sent', createdAt: staleRead, readBy: ['u1'],
      deletedAt: null,
    } as never)
    await repo.insertOne({
      id: randomUUID(), type: 'event_updated' as never, recipientId: randomUUID(),
      payload: {}, status: 'sent', createdAt: staleRead, readBy: [],
      deletedAt: null,
    } as never)
    await repo.insertOne({
      id: randomUUID(), type: 'event_updated' as never, recipientId: randomUUID(),
      payload: {}, status: 'sent', createdAt: freshRead, readBy: ['u1'],
      deletedAt: null,
    } as never)

    const service = new CleanupService({ notificationRepository: repo, useCollectionsOverride: true })
    const deleted = await service.deleteOldReadNotifications()
    expect(deleted).toBe(1) // only the stale read one
    const remaining = (await repo.findMany({} as never)).map((r) => r)
    expect(remaining).toHaveLength(2) // stale-unread + fresh-read still there
  })
})

describe('CleanupService — useCollections=false (legacy unchanged)', () => {
  beforeEach(() => resetDb())

  it('legacy cleanup still drops stale read notifications from the datastore array', async () => {
    const staleRead = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString()
    seedDb({
      notifications: [
        { id: randomUUID(), type: 'event_updated', recipientId: randomUUID(), payload: {}, status: 'sent', createdAt: staleRead, readBy: ['u1'] } as never,
        { id: randomUUID(), type: 'event_updated', recipientId: randomUUID(), payload: {}, status: 'sent', createdAt: staleRead, readBy: [] } as never,
      ],
    })
    const service = new CleanupService({ useCollectionsOverride: false })
    const deleted = await service.deleteOldReadNotifications()
    expect(deleted).toBe(1)
    expect(getData().notifications).toHaveLength(1)
  })
})
