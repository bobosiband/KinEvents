import { randomUUID } from 'crypto'

import { EventService } from '../src/services/event.service'
import { EventRepository, type IEventRow } from '../src/db/EventRepository'
import { RsvpRepository, type IRsvp } from '../src/db/RsvpRepository'
import { resetDb } from './helpers/db.helper'
import { getData } from '../src/config/db'

class InMemoryEventRepository extends EventRepository {
  public readonly rows: Map<string, IEventRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IEventRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<IEventRow | null> {
    const row = this.rows.get(id)
    if (!row) return null
    return row.deletedAt ? null : row
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IEventRow[]> {
    const all = [...this.rows.values()].filter((r) => !r.deletedAt)
    if (!filter || Object.keys(filter).length === 0) return all
    return all.filter((row) => Object.entries(filter).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v))
  }
  public async listAll(): Promise<readonly IEventRow[]> {
    return [...this.rows.values()].filter((r) => !r.deletedAt)
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const row = this.rows.get(id)
    if (!row) return
    const u = update as { $set?: Partial<IEventRow> }
    this.rows.set(id, { ...row, ...(u.$set ?? {}) })
  }
  public async softDelete(id: string): Promise<void> {
    const row = this.rows.get(id)
    if (!row) return
    this.rows.set(id, { ...row, deletedAt: new Date().toISOString() })
  }
}

class InMemoryRsvpRepository extends RsvpRepository {
  public readonly rows: Map<string, IRsvp> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IRsvp): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findOne(filter: Record<string, unknown>): Promise<IRsvp | null> {
    for (const row of this.rows.values()) {
      if (Object.entries(filter).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v)) return row
    }
    return null
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IRsvp[]> {
    return [...this.rows.values()].filter((row) =>
      Object.entries(filter).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const row = this.rows.get(id)
    if (!row) return
    const u = update as { $set?: Partial<IRsvp> }
    this.rows.set(id, { ...row, ...(u.$set ?? {}) })
  }
}

describe('EventService — useCollections=true (v2 primary, legacy reverse-mirrored)', () => {
  beforeEach(() => resetDb())

  function makeService(): { service: EventService; eventRepo: InMemoryEventRepository; rsvpRepo: InMemoryRsvpRepository } {
    const eventRepo = new InMemoryEventRepository()
    const rsvpRepo = new InMemoryRsvpRepository()
    const service = new EventService({ eventRepository: eventRepo, rsvpRepository: rsvpRepo, useCollectionsOverride: true })
    return { service, eventRepo, rsvpRepo }
  }

  it('createEvent writes to v2 and reverse-mirrors into legacy', async () => {
    const { service } = makeService()
    const event = await service.createEvent({
      title: 'Family Reunion', description: 'Annual', date: new Date().toISOString(), createdBy: randomUUID(),
      silent: true,
    })
    expect(event.id).toBeTruthy()
    const legacy = getData().events.find((e) => e.id === event.id)
    expect(legacy?.title).toBe('Family Reunion')
    const fetched = await service.getEvent(event.id)
    expect(fetched?.id).toBe(event.id)
  })

  it('setRsvp writes a single row to the rsvps collection and mirrors the map back to legacy', async () => {
    const { service, rsvpRepo } = makeService()
    const event = await service.createEvent({
      title: 'Picnic', description: 'Bring a plate', date: new Date().toISOString(),
      createdBy: randomUUID(), silent: true,
    })
    const alice = randomUUID()
    const bob = randomUUID()
    await service.setRsvp(event.id, alice, 'yes')
    await service.setRsvp(event.id, bob, 'maybe')

    expect(rsvpRepo.rows.size).toBe(2)

    const legacy = getData().events.find((e) => e.id === event.id)
    expect(legacy?.rsvps[alice]).toBe('yes')
    expect(legacy?.rsvps[bob]).toBe('maybe')
  })

  it('updating an existing RSVP uses $set on the same row — never a whole-document rewrite', async () => {
    const { service, rsvpRepo } = makeService()
    const event = await service.createEvent({
      title: 'Lunch', description: '', date: new Date().toISOString(),
      createdBy: randomUUID(), silent: true,
    })
    const user = randomUUID()
    await service.setRsvp(event.id, user, 'yes')
    const firstRows = [...rsvpRepo.rows.values()]
    expect(firstRows).toHaveLength(1)
    await service.setRsvp(event.id, user, 'no')
    const secondRows = [...rsvpRepo.rows.values()]
    expect(secondRows).toHaveLength(1)
    expect(secondRows[0].id).toBe(firstRows[0].id)
    expect(secondRows[0].status).toBe('no')
  })

  it('getEvent hydrates rsvps from the rsvps collection', async () => {
    const { service } = makeService()
    const event = await service.createEvent({
      title: 'Movie', description: '', date: new Date().toISOString(),
      createdBy: randomUUID(), silent: true,
    })
    const alice = randomUUID()
    await service.setRsvp(event.id, alice, 'yes')
    const fetched = await service.getEvent(event.id)
    expect(fetched?.rsvps[alice]).toBe('yes')
  })

  it('deleteEvent soft-deletes v2 and removes from legacy', async () => {
    const { service, eventRepo } = makeService()
    const event = await service.createEvent({
      title: 'Picnic', description: '', date: new Date().toISOString(),
      createdBy: randomUUID(), silent: true,
    })
    const deleted = await service.deleteEvent(event.id)
    expect(deleted).toBe(true)
    expect(eventRepo.rows.get(event.id)?.deletedAt).toBeTruthy()
    expect(getData().events.find((e) => e.id === event.id)).toBeUndefined()
  })
})

describe('EventService — useCollections=false (legacy path unchanged)', () => {
  beforeEach(() => resetDb())

  function makeService(): EventService {
    // Pass through repositories but force the legacy branch — proves
    // the dual-mode switch actually picks the legacy writes.
    return new EventService({
      eventRepository: new InMemoryEventRepository(),
      rsvpRepository: new InMemoryRsvpRepository(),
      useCollectionsOverride: false,
    })
  }

  it('createEvent writes directly to the legacy document', async () => {
    const service = makeService()
    const event = await service.createEvent({
      title: 'Legacy path', description: '', date: new Date().toISOString(),
      createdBy: randomUUID(), silent: true,
    })
    expect(getData().events.find((e) => e.id === event.id)?.title).toBe('Legacy path')
  })

  it('setRsvp mutates the embedded rsvps map on the legacy event', async () => {
    const service = makeService()
    const event = await service.createEvent({
      title: 'Legacy RSVP', description: '', date: new Date().toISOString(),
      createdBy: randomUUID(), silent: true,
    })
    const user = randomUUID()
    const result = await service.setRsvp(event.id, user, 'yes')
    expect(result.rsvps[user]).toBe('yes')
    expect(getData().events.find((e) => e.id === event.id)?.rsvps[user]).toBe('yes')
  })
})
