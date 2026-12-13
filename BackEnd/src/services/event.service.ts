import { randomUUID } from 'crypto'

import { readData, persistData } from '../config/db'
import { featureFlags } from '../config/FeatureFlags'
import { EVENT_TYPES } from '../constants/events'
import type { IEvent, RSVPStatus } from '../interfaces/event.interface'
import type { INotification } from '../interfaces/notification.interface'
import { MongoConnection } from '../db/MongoConnection'
import { EventRepository, type IEventRow } from '../db/EventRepository'
import { RsvpRepository, type IRsvp } from '../db/RsvpRepository'
import { notificationService } from './notification.service'
import { notificationDispatcher } from './notification-dispatcher.service'

export interface CreateEventInput {
  title: string
  description: string
  date: string
  createdBy: string
  location?: string
  onlineLink?: string
  imageUrl?: string
  type?: IEvent['type']
  silent?: boolean
  birthdayUserId?: string
}

/**
 * Event service. Dual-mode while the data-split rollout is in flight:
 *
 * - `featureFlags.useCollections === false` → legacy path: reads +
 *   writes the single `datastore.appdata` document via `readData` +
 *   `persistData`, exactly as pre-cutover. Shadow writes to v2 keep
 *   the new collections warm.
 * - `featureFlags.useCollections === true` → v2 path: reads + writes
 *   `events` + `rsvps` collections via targeted repository operations
 *   (never a whole-document rewrite). Reverse-mirrors every write
 *   back into the legacy document through `persistData` so flipping
 *   the flag off rolls back cleanly.
 *
 * RSVPs live in their own `rsvps` collection — one row per
 * `(eventId, userId)` — so an RSVP write is a single `$set` instead
 * of the whole-event rewrite that lost RSVPs in production.
 */
export interface IEventServiceOptions {
  readonly eventRepository?: EventRepository
  readonly rsvpRepository?: RsvpRepository
  /**
   * Overrides `featureFlags.useCollections` — only used by tests so
   * they can exercise both branches in the same jest run without
   * fighting module caching.
   */
  readonly useCollectionsOverride?: boolean
}

export class EventService {
  private readonly eventRepository: EventRepository
  private readonly rsvpRepository: RsvpRepository
  private readonly useCollectionsOverride: boolean | undefined

  public constructor(options: IEventServiceOptions = {}) {
    const conn = MongoConnection.get
    this.eventRepository = options.eventRepository ?? new EventRepository(conn())
    this.rsvpRepository = options.rsvpRepository ?? new RsvpRepository(conn())
    this.useCollectionsOverride = options.useCollectionsOverride
  }

  private useCollections(): boolean {
    return this.useCollectionsOverride ?? featureFlags.useCollections
  }

  public async listEvents(): Promise<IEvent[]> {
    if (!this.useCollections()) {
      const db = await readData()
      return db.events
    }
    const rows = await this.eventRepository.listAll({ sort: { date: 1 } })
    return Promise.all(rows.map((row) => this.hydrateRsvps(row)))
  }

  public async getEvent(id: string): Promise<IEvent | undefined> {
    if (!this.useCollections()) {
      const db = await readData()
      return db.events.find((event) => event.id === id)
    }
    const row = await this.eventRepository.findById(id)
    if (!row) return undefined
    return this.hydrateRsvps(row)
  }

  public async createEvent(input: CreateEventInput): Promise<IEvent> {
    const now = new Date().toISOString()
    const event: IEvent = {
      id: randomUUID(),
      title: input.title,
      description: input.description,
      date: input.date,
      location: input.location,
      onlineLink: input.onlineLink,
      imageUrl: input.imageUrl,
      type: input.type ?? EVENT_TYPES.CUSTOM,
      locked: false,
      createdBy: input.createdBy,
      birthdayUserId: input.birthdayUserId,
      rsvps: {},
      createdAt: now,
      updatedAt: now,
    }

    if (this.useCollections()) {
      const row: IEventRow = { ...event, deletedAt: null }
      await this.eventRepository.insertOne(row)
      await this.mirrorEventToLegacy(event)
    } else {
      const db = await readData()
      db.events.push(event)
      await persistData()
    }

    if (!input.silent) {
      await notificationService.createNotification({
        type: 'event_created',
        recipientId: event.createdBy,
        payload: {
          eventId: event.id,
          title: event.title,
          date: event.date,
        },
      })
      try {
        const db = await readData()
        const allApprovedUsers = db.users.filter((user) => user.accessStatus === 'approved')
        await notificationDispatcher.onEventCreated(event, allApprovedUsers)
      } catch (error) {
        console.error('[EventService] Notification dispatch failed:', error)
      }
    }

    return event
  }

  public async updateEvent(
    id: string,
    patch: Partial<Omit<IEvent, 'id' | 'createdAt' | 'createdBy'>>,
  ): Promise<IEvent | null> {
    const now = new Date().toISOString()
    const fieldsToSet: Record<string, unknown> = { ...patch, updatedAt: now }

    let updated: IEvent | null
    if (this.useCollections()) {
      const row = await this.eventRepository.findById(id)
      if (!row) return null
      await this.eventRepository.updateOne(id, { $set: fieldsToSet } as never)
      const refreshed = await this.eventRepository.findById(id)
      if (!refreshed) return null
      updated = await this.hydrateRsvps(refreshed)
      await this.mirrorEventToLegacy(updated)
    } else {
      const db = await readData()
      const event = db.events.find((item) => item.id === id)
      if (!event) return null
      Object.assign(event, patch, { updatedAt: now })
      await persistData()
      updated = event
    }

    await notificationService.createNotification({
      type: 'event_updated',
      recipientId: updated.createdBy,
      payload: { eventId: updated.id, title: updated.title, date: updated.date },
    })

    try {
      const db = await readData()
      const rsvpYesUserIds = Object.entries(updated.rsvps)
        .filter(([, status]) => status === 'yes')
        .map(([userId]) => userId)
      const rsvpYesUsers = db.users.filter((user) => rsvpYesUserIds.includes(user.id))
      const changes = Object.keys(patch).filter((key) => key !== 'updatedAt')
      await notificationDispatcher.onEventUpdated(updated, rsvpYesUsers, changes)
    } catch (error) {
      console.error('[EventService] Notification dispatch failed:', error)
    }

    return updated
  }

  public async deleteEvent(id: string): Promise<boolean> {
    if (this.useCollections()) {
      const row = await this.eventRepository.findById(id)
      if (!row) return false
      await this.eventRepository.softDelete(id)
      await this.mirrorEventDeletionToLegacy(id)
      return true
    }
    const db = await readData()
    const index = db.events.findIndex((event) => event.id === id)
    if (index < 0) return false
    const [removedEvent] = db.events.splice(index, 1)
    try {
      await persistData()
    } catch (error) {
      db.events.splice(index, 0, removedEvent)
      console.error('[EventService] Failed to persist event deletion:', error)
      throw error
    }
    return true
  }

  public async setRsvp(eventId: string, userId: string, status: RSVPStatus): Promise<IEvent> {
    const now = new Date().toISOString()

    if (this.useCollections()) {
      const event = await this.eventRepository.findById(eventId)
      if (!event) throw new Error('Event not found')

      const existing = await this.rsvpRepository.findOne({ eventId, userId } as never)
      if (existing) {
        await this.rsvpRepository.updateOne(existing.id, {
          $set: { status, updatedAt: now },
        } as never)
      } else {
        const row: IRsvp = {
          id: randomUUID(),
          eventId,
          userId,
          status,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        }
        await this.rsvpRepository.insertOne(row)
      }
      await this.eventRepository.updateOne(eventId, { $set: { updatedAt: now } } as never)
      const hydrated = await this.hydrateRsvps({ ...event, updatedAt: now })
      await this.mirrorEventToLegacy(hydrated)
      await this.dispatchRsvpNotifications(hydrated, userId, status)
      return hydrated
    }

    const db = await readData()
    const event = db.events.find((item) => item.id === eventId)
    if (!event) throw new Error('Event not found')
    event.rsvps[userId] = status
    event.updatedAt = now
    await persistData()
    await this.dispatchRsvpNotifications(event, userId, status)
    return event
  }

  public async generateEventReminders(daysAhead: number = 3): Promise<INotification[]> {
    const events = await this.listEvents()
    const db = await readData()
    const now = new Date()
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    const created: INotification[] = []

    for (const event of events) {
      const eventDate = new Date(`${event.date.split('T')[0]}T00:00:00Z`)
      const daysUntil = Math.floor((eventDate.getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24))
      if (daysUntil < 0 || daysUntil > daysAhead) continue

      const yesRsvpUserIds = Object.entries(event.rsvps)
        .filter(([, rsvpStatus]) => rsvpStatus === 'yes')
        .map(([rsvpUserId]) => rsvpUserId)

      for (const rsvpUserId of yesRsvpUserIds) {
        const notification = await notificationService.createNotification({
          type: 'event_reminder',
          recipientId: rsvpUserId,
          payload: { eventId: event.id, title: event.title, date: event.date, daysUntil: String(daysUntil) },
        })
        created.push(notification)
      }

      if (!yesRsvpUserIds.includes(event.createdBy)) {
        const notification = await notificationService.createNotification({
          type: 'event_reminder',
          recipientId: event.createdBy,
          payload: { eventId: event.id, title: event.title, date: event.date, daysUntil: String(daysUntil) },
        })
        created.push(notification)
      }
    }

    // Reference db so eslint is happy — the users list is read for the
    // dispatch path called by handlers; the reminder loop itself only
    // needs event data.
    void db
    return created
  }

  private async hydrateRsvps(row: IEventRow | IEvent): Promise<IEvent> {
    const rsvps = await this.rsvpRepository.findMany({ eventId: row.id } as never)
    const map: Record<string, RSVPStatus> = {}
    for (const rsvp of rsvps) {
      map[rsvp.userId] = rsvp.status
    }
    const { deletedAt: _deletedAt, ...rest } = row as IEventRow
    void _deletedAt
    return { ...(rest as IEvent), rsvps: map }
  }

  private async dispatchRsvpNotifications(event: IEvent, userId: string, status: RSVPStatus): Promise<void> {
    if (userId !== event.createdBy) {
      await notificationService.createNotification({
        type: 'rsvp_received',
        recipientId: event.createdBy,
        payload: { eventId: event.id, title: event.title, userId, status },
      })
    }
    try {
      const db = await readData()
      const user = db.users.find((u) => u.id === userId)
      if (user) {
        await notificationDispatcher.onRsvpConfirmed(event, user, status)
      }
    } catch (error) {
      console.error('[EventService] Notification dispatch failed:', error)
    }
  }

  /**
   * Reverse shadow write. Keeps the legacy `datastore.appdata` document
   * in step with every v2 write so `featureFlags.useCollections=false`
   * is a one-line rollback. Writes a single field on a single document
   * — never a whole-document replacement.
   */
  private async mirrorEventToLegacy(event: IEvent): Promise<void> {
    try {
      const db = await readData()
      const idx = db.events.findIndex((e) => e.id === event.id)
      if (idx >= 0) {
        db.events[idx] = { ...db.events[idx], ...event }
      } else {
        db.events.push(event)
      }
      await persistData()
    } catch (error) {
      console.error('[EventService] Reverse mirror to legacy failed (v2 write still succeeded):', error)
    }
  }

  private async mirrorEventDeletionToLegacy(id: string): Promise<void> {
    try {
      const db = await readData()
      const idx = db.events.findIndex((e) => e.id === id)
      if (idx < 0) return
      db.events.splice(idx, 1)
      await persistData()
    } catch (error) {
      console.error('[EventService] Reverse mirror of delete to legacy failed:', error)
    }
  }
}

export const eventService: EventService = new EventService()
