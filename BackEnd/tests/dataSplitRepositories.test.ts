import { RsvpRepository } from '../src/db/RsvpRepository'
import { AuthAttemptRepository } from '../src/db/AuthAttemptRepository'

describe('data-split write repositories declare the right indexes', () => {
  it('RsvpRepository: unique (eventId, userId) + byUser + soft-delete indexes', () => {
    class Harness extends RsvpRepository {
      public static readonly ExposedIndexes = new Harness(null as never).indexes
    }
    const indexes = Harness.ExposedIndexes
    const unique = indexes.find((i) => i.options?.unique)
    expect(unique?.spec).toEqual({ eventId: 1, userId: 1 })
    expect(indexes.some((i) => JSON.stringify(i.spec) === JSON.stringify({ userId: 1 }))).toBe(true)
    expect(indexes.some((i) => JSON.stringify(i.spec) === JSON.stringify({ deletedAt: 1 }))).toBe(true)
  })

  it('AuthAttemptRepository: emailKey + ip + email compound indexes + TTL on expireAt', () => {
    class Harness extends AuthAttemptRepository {
      public static readonly ExposedIndexes = new Harness(null as never).indexes
    }
    const indexes = Harness.ExposedIndexes
    expect(indexes.some((i) => JSON.stringify(i.spec) === JSON.stringify({ emailKey: 1, createdAt: -1 }))).toBe(true)
    expect(indexes.some((i) => JSON.stringify(i.spec) === JSON.stringify({ ipAddress: 1, createdAt: -1 }))).toBe(true)
    expect(indexes.some((i) => JSON.stringify(i.spec) === JSON.stringify({ email: 1, createdAt: -1 }))).toBe(true)
    const ttl = indexes.find((i) => i.options?.expireAfterSeconds === 0)
    expect(ttl?.spec).toEqual({ expireAt: 1 })
  })
})
