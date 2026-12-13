import { randomUUID } from 'crypto'

import { NotificationService } from '../src/services/notification.service'
import { NotificationRepository, type INotificationRow } from '../src/db/NotificationRepository'
import { resetDb } from './helpers/db.helper'
import { getData } from '../src/config/db'

class InMemoryNotificationRepository extends NotificationRepository {
  public readonly rows: Map<string, INotificationRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: INotificationRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<INotificationRow | null> {
    const r = this.rows.get(id)
    return r && !r.deletedAt ? r : null
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly INotificationRow[]> {
    return [...this.rows.values()].filter((r) =>
      !r.deletedAt && Object.entries(filter ?? {}).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    const u = update as { $set?: Partial<INotificationRow>; $addToSet?: { readBy?: string } }
    const next = { ...r, ...(u.$set ?? {}) } as INotificationRow
    if (u.$addToSet?.readBy) {
      next.readBy = Array.from(new Set([...(next.readBy ?? []), u.$addToSet.readBy]))
    }
    this.rows.set(id, next)
  }
}

function makeService(useCollections: boolean): { service: NotificationService; repo: InMemoryNotificationRepository } {
  const repo = new InMemoryNotificationRepository()
  const service = new NotificationService({ repository: repo, useCollectionsOverride: useCollections })
  return { service, repo }
}

describe('NotificationService — useCollections=true (v2 primary, legacy mirrored)', () => {
  beforeEach(() => resetDb())

  it('createNotification inserts into v2 and reverse-mirrors to legacy', async () => {
    const { service, repo } = makeService(true)
    const n = await service.createNotification({
      type: 'event_created' as never,
      recipientId: randomUUID(),
      payload: { eventId: randomUUID(), title: 'x', date: new Date().toISOString() },
      status: 'queued' as never,
    })
    expect(repo.rows.get(n.id)?.recipientId).toBe(n.recipientId)
    expect(getData().notifications.find((x) => x.id === n.id)?.recipientId).toBe(n.recipientId)
  })

  it('markAsReadByUser adds via $addToSet — no whole-row rewrite', async () => {
    const { service, repo } = makeService(true)
    const recipient = randomUUID()
    const n = await service.createNotification({
      type: 'event_updated' as never,
      recipientId: recipient,
      payload: { eventId: randomUUID(), title: 'y', date: new Date().toISOString() },
      status: 'queued' as never,
    })
    const result = await service.markAsReadByUser(n.id, recipient)
    expect(result?.readBy).toContain(recipient)
    expect(result?.readAt).toBeTruthy()
    const stored = repo.rows.get(n.id)
    expect(stored?.readBy).toContain(recipient)
    expect(stored?.readAt).toBeTruthy()
  })

  it('markAsReadByUser is idempotent — re-marking does not duplicate the user', async () => {
    const { service, repo } = makeService(true)
    const recipient = randomUUID()
    const n = await service.createNotification({
      type: 'rsvp_received' as never,
      recipientId: recipient,
      payload: { eventId: randomUUID(), title: 'z', userId: recipient, status: 'yes' },
      status: 'queued' as never,
    })
    await service.markAsReadByUser(n.id, recipient)
    await service.markAsReadByUser(n.id, recipient)
    const stored = repo.rows.get(n.id)
    expect(stored?.readBy?.filter((u) => u === recipient)).toHaveLength(1)
  })

  it('markAsSent + markAsFailed patch the status field via $set', async () => {
    const { service, repo } = makeService(true)
    const n = await service.createNotification({
      type: 'contribution_verified' as never,
      recipientId: randomUUID(),
      payload: { amount: '25', poolId: randomUUID() },
      status: 'queued' as never,
    })
    await service.markAsSent(n.id)
    expect(repo.rows.get(n.id)?.status).toBe('sent')
    expect(repo.rows.get(n.id)?.sentAt).toBeTruthy()
    await service.markAsFailed(n.id)
    expect(repo.rows.get(n.id)?.status).toBe('failed')
  })
})

describe('NotificationService — useCollections=false (legacy unchanged)', () => {
  beforeEach(() => resetDb())

  it('createNotification writes to the legacy document', async () => {
    const service = new NotificationService({ useCollectionsOverride: false })
    const n = await service.createNotification({
      type: 'event_created' as never,
      recipientId: randomUUID(),
      payload: { eventId: randomUUID(), title: 'legacy', date: new Date().toISOString() },
      status: 'queued' as never,
    })
    expect(getData().notifications.find((x) => x.id === n.id)?.recipientId).toBe(n.recipientId)
  })
})
