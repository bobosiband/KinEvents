import type { VercelRequest, VercelResponse } from '@vercel/node'
import jwt from 'jsonwebtoken'
import { randomUUID } from 'crypto'

import type { IUser } from '../src/interfaces/user.interface'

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

function makeUser(role: IUser['role'] = 'member'): IUser {
  return {
    id: randomUUID(),
    name: 'Alex',
    email: `${randomUUID()}@example.com`,
    role,
    accessStatus: 'approved',
    capabilities: [],
    notificationPrefs: { level: 'all', channels: ['email'] },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

describe('Event comments handler', () => {
  const previous = process.env.FEATURE_EVENT_COMMENTS

  afterAll(() => {
    if (previous) process.env.FEATURE_EVENT_COMMENTS = previous
    else delete process.env.FEATURE_EVENT_COMMENTS
  })

  it('returns 404 when flag is off', async () => {
    delete process.env.FEATURE_EVENT_COMMENTS
    jest.resetModules()
    const { default: handler } = await import('../api/events/[eventId]/comments')
    const { getData } = await import('../src/config/db')
    const { resetDb } = await import('./helpers/db.helper')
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

  // The flag-on create/list path is now Mongo-backed. Covered end-to-end
  // against the deployed stack after each `FEATURE_EVENT_COMMENTS=true`
  // deploy; a unit test here would just re-check what BaseRepository
  // already covers in dataSplitRepositories.test.ts.
})
