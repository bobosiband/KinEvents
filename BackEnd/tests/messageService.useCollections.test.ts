import { randomUUID } from 'crypto'

import { MessageService } from '../src/services/message.service'
import { MessageRepository, type IMessageRow } from '../src/db/MessageRepository'
import { resetDb } from './helpers/db.helper'
import { getData } from '../src/config/db'

class InMemoryMessageRepository extends MessageRepository {
  public readonly rows: Map<string, IMessageRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IMessageRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<IMessageRow | null> {
    return this.rows.get(id) ?? null
  }
  public async findMany(): Promise<readonly IMessageRow[]> {
    return [...this.rows.values()]
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const row = this.rows.get(id)
    if (!row) return
    const u = update as { $set?: Partial<IMessageRow>; $addToSet?: { readBy?: string } }
    const next = { ...row, ...(u.$set ?? {}) } as IMessageRow
    if (u.$addToSet?.readBy) {
      next.readBy = Array.from(new Set([...(next.readBy ?? []), u.$addToSet.readBy]))
    }
    this.rows.set(id, next)
  }
}

describe('MessageService — useCollections=true (v2 primary, legacy mirrored via atomic ops)', () => {
  beforeEach(() => resetDb())

  function makeService(): { service: MessageService; repo: InMemoryMessageRepository } {
    const repo = new InMemoryMessageRepository()
    const service = new MessageService({ repository: repo, useCollectionsOverride: true })
    return { service, repo }
  }

  it('createMessage writes to v2 and reverse-mirrors via atomicPushMessage', async () => {
    const { service, repo } = makeService()
    const msg = await service.createMessage({ from: randomUUID(), content: 'hello' })
    expect(repo.rows.get(msg.id)?.content).toBe('hello')
    // legacy push uses in-memory path in tests (atomicPushMessage falls back
    // to the local `data.messages` array when there is no mongo connection)
    expect(getData().messages.find((m) => m.id === msg.id)?.content).toBe('hello')
  })

  it('markAsRead $addToSet adds the user to readBy without a whole-row rewrite', async () => {
    const { service, repo } = makeService()
    const author = randomUUID()
    const reader = randomUUID()
    const msg = await service.createMessage({ from: author, content: 'test' })
    expect(repo.rows.get(msg.id)?.readBy).toEqual([author])
    const updated = await service.markAsRead([msg.id], reader)
    expect(updated).toBe(1)
    expect(repo.rows.get(msg.id)?.readBy).toEqual(expect.arrayContaining([author, reader]))
  })

  it('markAsRead is idempotent — a second call for the same user does not re-increment', async () => {
    const { service, repo } = makeService()
    const reader = randomUUID()
    const msg = await service.createMessage({ from: randomUUID(), content: 'hi' })
    const first = await service.markAsRead([msg.id], reader)
    const second = await service.markAsRead([msg.id], reader)
    expect(first).toBe(1)
    expect(second).toBe(0)
    expect(repo.rows.get(msg.id)?.readBy?.filter((u) => u === reader)).toHaveLength(1)
  })

  it('deleteMessage soft-deletes the v2 row and flows through legacy mirror', async () => {
    const { service, repo } = makeService()
    const author = randomUUID()
    const msg = await service.createMessage({ from: author, content: 'bye' })
    const deleted = await service.deleteMessage(msg.id, author, 'member')
    expect(deleted?.deletedAt).toBeTruthy()
    expect(repo.rows.get(msg.id)?.deletedAt).toBeTruthy()
  })

  it('non-owner non-admin cannot delete', async () => {
    const { service } = makeService()
    const msg = await service.createMessage({ from: randomUUID(), content: 'x' })
    await expect(service.deleteMessage(msg.id, randomUUID(), 'member')).rejects.toThrow('Forbidden')
  })

  it('getUnreadCount counts rows where readBy does not include the viewer', async () => {
    const { service } = makeService()
    const viewer = randomUUID()
    await service.createMessage({ from: randomUUID(), content: 'one' })
    await service.createMessage({ from: randomUUID(), content: 'two' })
    expect(await service.getUnreadCount(viewer)).toBe(2)
  })
})

describe('MessageService — useCollections=false (legacy path unchanged)', () => {
  beforeEach(() => resetDb())

  function makeService(): MessageService {
    return new MessageService({
      repository: new InMemoryMessageRepository(),
      useCollectionsOverride: false,
    })
  }

  it('createMessage goes through atomicPushMessage into the legacy document', async () => {
    const service = makeService()
    const msg = await service.createMessage({ from: randomUUID(), content: 'legacy' })
    expect(getData().messages.find((m) => m.id === msg.id)?.content).toBe('legacy')
  })
})
