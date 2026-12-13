import { randomUUID } from 'crypto'

import { BirthdayService } from '../src/services/birthday.service'
import { UserRepository, type IUserRow } from '../src/db/UserRepository'
import { EventRepository, type IEventRow } from '../src/db/EventRepository'
import { FamilyClock } from '../src/utils/FamilyClock'
import { resetDb, seedDb } from './helpers/db.helper'

class InMemoryUserRepository extends UserRepository {
  public readonly rows: Map<string, IUserRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IUserRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IUserRow[]> {
    return [...this.rows.values()].filter((r) =>
      Object.entries(filter ?? {}).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v),
    )
  }
}

class InMemoryEventRepository extends EventRepository {
  public readonly rows: Map<string, IEventRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IEventRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findMany(): Promise<readonly IEventRow[]> {
    return [...this.rows.values()]
  }
}

function makeClock(): FamilyClock {
  return new FamilyClock(() => new Date('2026-06-01T00:00:00+10:00'))
}

describe('BirthdayService — useCollections=true reads from v2 repositories', () => {
  beforeEach(() => resetDb())

  it('getUpcomingBirthdays reads users from v2', async () => {
    const userRepo = new InMemoryUserRepository()
    const alice: IUserRow = {
      id: randomUUID(), name: 'Alice', email: 'a@x.com',
      role: 'member', accessStatus: 'approved', capabilities: [],
      notificationPrefs: { level: 'all', channels: ['email'] },
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      birthday: '1990-07-15', deletedAt: null,
    }
    await userRepo.insertOne(alice)
    const service = new BirthdayService({
      clock: makeClock(), userRepository: userRepo, eventRepository: new InMemoryEventRepository(),
      useCollectionsOverride: true,
    })
    const upcoming = await service.getUpcomingBirthdays()
    expect(upcoming).toHaveLength(1)
    expect(upcoming[0].user.name).toBe('Alice')
    expect(upcoming[0].birthdayThisYear).toBe('2026-07-15')
  })

  it('skips birthdays that have already passed this year', async () => {
    const userRepo = new InMemoryUserRepository()
    await userRepo.insertOne({
      id: randomUUID(), name: 'Bob', email: 'b@x.com',
      role: 'member', accessStatus: 'approved', capabilities: [],
      notificationPrefs: { level: 'all', channels: ['email'] },
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      birthday: '1990-01-05', deletedAt: null,
    } as never)
    const service = new BirthdayService({
      clock: makeClock(), userRepository: userRepo, eventRepository: new InMemoryEventRepository(),
      useCollectionsOverride: true,
    })
    const upcoming = await service.getUpcomingBirthdays()
    expect(upcoming[0].birthdayThisYear).toBe('2027-01-05')
  })
})

describe('BirthdayService — useCollections=false still reads from legacy document', () => {
  beforeEach(() => resetDb())

  it('getUpcomingBirthdays reads users from the legacy array', async () => {
    seedDb({
      users: [
        {
          id: randomUUID(), name: 'Carol', email: 'c@x.com',
          role: 'member', accessStatus: 'approved', capabilities: [],
          notificationPrefs: { level: 'all', channels: ['email'] },
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          birthday: '1990-08-20',
        },
      ],
    })
    const service = new BirthdayService({ clock: makeClock(), useCollectionsOverride: false })
    const upcoming = await service.getUpcomingBirthdays()
    expect(upcoming[0].user.name).toBe('Carol')
  })
})
