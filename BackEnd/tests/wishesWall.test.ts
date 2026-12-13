import type { VercelRequest, VercelResponse } from '@vercel/node'
import jwt from 'jsonwebtoken'
import { randomUUID } from 'crypto'

import type { IUser } from '../src/interfaces/user.interface'
import { WishesStore } from '../src/services/wishesStore'
import { WishRepository, type IWishRow } from '../src/db/WishRepository'

function makeRes() {
  const res: Partial<VercelResponse> & { statusCode: number; body: unknown } = {
    statusCode: 0,
    body: null,
    status(code: number) {
      this.statusCode = code
      return this as VercelResponse
    },
    json(payload: unknown) {
      this.body = payload
      return this as VercelResponse
    },
  }
  return res as VercelResponse & { statusCode: number; body: any }
}

function tokenFor(user: IUser): string {
  return jwt.sign(user, process.env.JWT_SECRET || 'test-secret-key-for-testing-purposes-only')
}

function makeUser(): IUser {
  return {
    id: randomUUID(),
    name: 'Alex',
    email: `${randomUUID()}@example.com`,
    role: 'member',
    accessStatus: 'approved',
    capabilities: [],
    notificationPrefs: { level: 'all', channels: ['email'] },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

class InMemoryWishRepository extends WishRepository {
  private readonly rows: Map<string, IWishRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IWishRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<IWishRow | null> { return this.rows.get(id) ?? null }
  public async findOne(filter: Record<string, unknown>): Promise<IWishRow | null> {
    for (const row of this.rows.values()) {
      if (Object.entries(filter).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v)) {
        return row
      }
    }
    return null
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IWishRow[]> {
    return [...this.rows.values()].filter((row) =>
      Object.entries(filter).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: { $set?: Partial<IWishRow> }): Promise<void> {
    const row = this.rows.get(id)
    if (!row) return
    this.rows.set(id, { ...row, ...(update.$set ?? {}) })
  }
}

describe('Wishes wall', () => {
  const previous = process.env.FEATURE_WISHES_WALL

  afterAll(() => {
    if (previous) process.env.FEATURE_WISHES_WALL = previous
    else delete process.env.FEATURE_WISHES_WALL
  })

  it('celebration page returns 404 when flag is off', async () => {
    delete process.env.FEATURE_WISHES_WALL
    jest.resetModules()
    const { default: handler } = await import('../api/celebrate/[eventId]')
    const { resetDb } = await import('./helpers/db.helper')
    const { getData } = await import('../src/config/db')
    resetDb()
    const user = makeUser()
    getData().users.push(user)
    const req = {
      method: 'GET',
      headers: { authorization: `Bearer ${tokenFor(user)}` },
      query: { eventId: 'evt-1' },
    } as unknown as VercelRequest
    const res = makeRes()
    await handler(req, res)
    expect(res.statusCode).toBe(404)
  })

  it('upserting a wish is idempotent per (recipient, year, author)', async () => {
    const store = new WishesStore(new InMemoryWishRepository())
    const first = await store.upsertOwn({
      recipientUserId: 'r1', eventId: 'e1', year: 2026,
      authorId: 'a1', authorName: 'A', message: 'Happy birthday',
    })
    const second = await store.upsertOwn({
      recipientUserId: 'r1', eventId: 'e1', year: 2026,
      authorId: 'a1', authorName: 'A', message: 'Updated wish',
    })
    expect(first.id).toBe(second.id)
    expect(second.message).toBe('Updated wish')
    expect((await store.listApprovedFor('e1')).length).toBe(1)
  })

  it('moderate(id, "hidden") drops the wish from approved listing', async () => {
    const store = new WishesStore(new InMemoryWishRepository())
    const wish = await store.upsertOwn({
      recipientUserId: 'r1', eventId: 'e1', year: 2026,
      authorId: 'a1', authorName: 'A', message: 'hi',
    })
    await store.moderate(wish.id, 'hidden')
    expect((await store.listApprovedFor('e1')).length).toBe(0)
  })
})
