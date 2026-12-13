import { readData } from '../config/db'
import { featureFlags } from '../config/FeatureFlags'
import { MongoConnection } from '../db/MongoConnection'
import { UserRepository } from '../db/UserRepository'
import { EventRepository } from '../db/EventRepository'
import { EVENT_TYPES } from '../constants/events'
import type { IEvent } from '../interfaces/event.interface'
import type { IUser } from '../interfaces/user.interface'
import { notificationService } from './notification.service'
import { eventService } from './event.service'
import type { INotification } from '../interfaces/notification.interface'
import { FamilyClock, familyClock } from '../utils/FamilyClock'

export interface BirthdayPreview {
  user: IUser
  birthdayThisYear: string
}

export interface BirthdayGenerationResult {
  events: IEvent[]
  skipped: number
}

export interface IBirthdayServiceOptions {
  readonly clock?: FamilyClock
  readonly userRepository?: UserRepository
  readonly eventRepository?: EventRepository
  readonly useCollectionsOverride?: boolean
}

function extractMonthDay(birthday: string): { month: string; day: string } | null {
  const parts = birthday.split('-')
  if (parts.length === 3) {
    const [, month, day] = parts
    return { month, day }
  }
  if (parts.length === 2) {
    const [month, day] = parts
    return { month, day }
  }
  return null
}

/**
 * Seventh of ten data-split migrations. `BirthdayService` is a
 * read-only service that composes `eventService.createEvent` +
 * `notificationService.createNotification`, both of which are
 * already repository-backed. The migration drops the direct
 * `readData` dependency and reads users + existing events through
 * repositories when `useCollections=true` — the legacy path stays
 * as a fallback.
 */
export class BirthdayService {
  private readonly clock: FamilyClock
  private readonly userRepository: UserRepository
  private readonly eventRepository: EventRepository
  private readonly useCollectionsOverride: boolean | undefined

  public constructor(options: IBirthdayServiceOptions = {}) {
    const conn = MongoConnection.get
    this.clock = options.clock ?? familyClock
    this.userRepository = options.userRepository ?? new UserRepository(conn())
    this.eventRepository = options.eventRepository ?? new EventRepository(conn())
    this.useCollectionsOverride = options.useCollectionsOverride
  }

  private useCollections(): boolean {
    return this.useCollectionsOverride ?? featureFlags.useCollections
  }

  private async listUsers(): Promise<readonly IUser[]> {
    if (this.useCollections()) {
      const rows = await this.userRepository.findMany({} as never)
      return rows as readonly IUser[]
    }
    const db = await readData()
    return db.users
  }

  private async listEvents(): Promise<readonly IEvent[]> {
    if (this.useCollections()) {
      const rows = await this.eventRepository.findMany({} as never)
      return rows as readonly IEvent[]
    }
    const db = await readData()
    return db.events
  }

  public async getUpcomingBirthdays(referenceDate: Date = this.clock.now(), limit: number = 10): Promise<BirthdayPreview[]> {
    const users = await this.listUsers()
    const todayIso = this.clock.toIsoDate(referenceDate)
    const currentYear = Number(todayIso.slice(0, 4))

    return users
      .filter((user) => Boolean(user.birthday))
      .map((user) => {
        const parts = extractMonthDay(user.birthday ?? '')
        if (!parts) return null
        let birthdayThisYear = `${currentYear}-${parts.month}-${parts.day}`
        if (birthdayThisYear < todayIso) {
          birthdayThisYear = `${currentYear + 1}-${parts.month}-${parts.day}`
        }
        return { user, birthdayThisYear }
      })
      .filter((item): item is BirthdayPreview => item !== null)
      .sort((a, b) => a.birthdayThisYear.localeCompare(b.birthdayThisYear))
      .slice(0, limit)
  }

  public async generateUpcomingBirthdayEvents(
    withinDays: number = 30,
    referenceDate: Date = this.clock.now(),
  ): Promise<BirthdayGenerationResult> {
    const todayIso = this.clock.toIsoDate(referenceDate)
    const currentYear = Number(todayIso.slice(0, 4))
    const thisYear = await this.generateBirthdayEvents(currentYear, referenceDate, withinDays)
    const horizonDate = new Date(new Date(`${todayIso}T00:00:00Z`).getTime() + withinDays * 24 * 60 * 60 * 1000)
    const horizonYear = Number(this.clock.toIsoDate(horizonDate).slice(0, 4))
    if (horizonYear === currentYear) return thisYear
    const nextYear = await this.generateBirthdayEvents(horizonYear, referenceDate, withinDays)
    return {
      events: [...thisYear.events, ...nextYear.events],
      skipped: thisYear.skipped + nextYear.skipped,
    }
  }

  public async generateBirthdayEvents(
    year?: number,
    referenceDate: Date = this.clock.now(),
    withinDays?: number,
  ): Promise<BirthdayGenerationResult> {
    const users = await this.listUsers()
    const existingEvents = await this.listEvents()
    const todayIso = this.clock.toIsoDate(referenceDate)
    const resolvedYear = year ?? Number(todayIso.slice(0, 4))
    const targetYear = String(resolvedYear)
    const created: IEvent[] = []
    let skipped = 0

    for (const user of users) {
      if (!user.birthday) continue
      const parts = extractMonthDay(user.birthday)
      if (!parts) continue

      const title = `${user.name}'s Birthday`
      const eventIso = `${targetYear}-${parts.month}-${parts.day}`

      if (eventIso < todayIso) {
        skipped += 1
        continue
      }

      if (withinDays !== undefined) {
        const daysOut = this.clock.daysUntil(eventIso, referenceDate)
        if (daysOut > withinDays) {
          skipped += 1
          continue
        }
      }

      const duplicateExists = existingEvents.some(
        (event) => event.type === EVENT_TYPES.BIRTHDAY && event.title === title && event.date.startsWith(targetYear),
      )

      if (duplicateExists) {
        skipped += 1
        continue
      }

      // `eventService.createEvent` handles its own writes (v2 primary +
      // legacy reverse-mirror); no extra `persistData()` needed here.
      const createdEvent = await eventService.createEvent({
        title,
        description: `Birthday celebration for ${user.name}`,
        date: eventIso,
        type: EVENT_TYPES.BIRTHDAY,
        createdBy: user.id,
        silent: true,
        birthdayUserId: user.id,
      })
      created.push(createdEvent)
    }

    return { events: created, skipped }
  }

  public async generateBirthdayReminders(
    daysAhead: number = 7,
    referenceDate: Date = this.clock.now(),
  ): Promise<INotification[]> {
    const users = await this.listUsers()
    const created: INotification[] = []
    const todayIso = this.clock.toIsoDate(referenceDate)
    const currentYear = Number(todayIso.slice(0, 4))

    const usersWithBirthdays = users.filter((user) => Boolean(user.birthday))

    for (const user of usersWithBirthdays) {
      const parts = extractMonthDay(user.birthday ?? '')
      if (!parts) continue

      const birthdayThisYear = `${currentYear}-${parts.month}-${parts.day}`
      const daysUntilBirthday = this.clock.daysUntil(birthdayThisYear, referenceDate)

      if (daysUntilBirthday >= 0 && daysUntilBirthday <= daysAhead) {
        try {
          const otherApprovedUsers = users.filter(
            (u) => u.id !== user.id && u.accessStatus === 'approved',
          )
          const sharedPayload = {
            name: user.name,
            birthdayDate: birthdayThisYear,
            daysUntil: String(daysUntilBirthday),
          }

          if (daysUntilBirthday === 0) {
            if (user.accessStatus === 'approved') {
              const wish = await notificationService.createNotification({
                type: 'birthday_wish',
                recipientId: user.id,
                payload: sharedPayload,
              })
              created.push(wish)
            }
            for (const notifyUser of otherApprovedUsers) {
              const alert = await notificationService.createNotification({
                type: 'birthday_today',
                recipientId: notifyUser.id,
                payload: sharedPayload,
              })
              created.push(alert)
            }
          } else {
            const recipients = otherApprovedUsers.length > 0 ? otherApprovedUsers : [user]
            for (const notifyUser of recipients) {
              const notification = await notificationService.createNotification({
                type: 'birthday_reminder',
                recipientId: notifyUser.id,
                payload: sharedPayload,
              })
              created.push(notification)
            }
          }
        } catch (error) {
          console.error('[BirthdayService] Notification dispatch failed:', error)
        }
      }
    }

    return created
  }
}

export const birthdayService: BirthdayService = new BirthdayService()
