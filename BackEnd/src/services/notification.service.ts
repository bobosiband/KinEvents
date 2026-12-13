import { randomUUID } from 'crypto'

import { readData, persistData } from '../config/db'
import { featureFlags } from '../config/FeatureFlags'
import { MongoConnection } from '../db/MongoConnection'
import { NotificationRepository, type INotificationRow } from '../db/NotificationRepository'
import type { NotificationStatus, NotificationType, INotification } from '../interfaces/notification.interface'
import { notificationDispatcher } from './notification-dispatcher.service'

export interface CreateNotificationInput {
  type: NotificationType
  recipientId: string
  payload: Record<string, string>
  status?: NotificationStatus
}

export interface INotificationServiceOptions {
  readonly repository?: NotificationRepository
  readonly useCollectionsOverride?: boolean
}

/**
 * Notification service. Fourth of ten data-split migrations.
 *
 * - `useCollections === false` → legacy path: reads + writes
 *   `datastore.appdata.notifications` via `readData`/`persistData`.
 * - `useCollections === true` → v2 primary. Writes go to
 *   `kinevents_v2.notifications` via `NotificationRepository`.
 *   Each notification is a single `insertOne`; status / readBy
 *   updates are targeted `$set`/`$addToSet` on one row instead of
 *   rewriting the shared notifications array.
 *
 * Fan-out through `notificationDispatcher` is unchanged — it only
 * sees the created notification + the recipient `IUser`.
 */
export class NotificationService {
  private readonly repository: NotificationRepository
  private readonly useCollectionsOverride: boolean | undefined

  public constructor(options: INotificationServiceOptions = {}) {
    this.repository = options.repository ?? new NotificationRepository(MongoConnection.get())
    this.useCollectionsOverride = options.useCollectionsOverride
  }

  private useCollections(): boolean {
    return this.useCollectionsOverride ?? featureFlags.useCollections
  }

  public async listNotifications(userId?: string): Promise<Array<INotification & { isRead?: boolean }>> {
    let notifications: INotification[]
    if (this.useCollections()) {
      const rows = await this.repository.findMany({} as never)
      notifications = rows.map((row) => this.stripDeletedAt(row))
    } else {
      const db = await readData()
      notifications = db.notifications
    }

    if (!userId) return notifications
    return notifications.map((notification) => ({
      ...notification,
      isRead: notification.readBy?.includes(userId) ?? false,
    }))
  }

  public async createNotification(input: CreateNotificationInput): Promise<INotification> {
    const now = new Date().toISOString()
    const notification: INotification = {
      id: randomUUID(),
      type: input.type,
      recipientId: input.recipientId,
      payload: input.payload,
      status: input.status ?? 'pending',
      createdAt: now,
    }

    if (this.useCollections()) {
      const row = { ...notification, deletedAt: null } as unknown as INotificationRow
      await this.repository.insertOne(row)
      await this.mirrorInsertToLegacy(notification)
    } else {
      const db = await readData()
      db.notifications.push(notification)
      await persistData()
    }

    if (notification.status !== 'pending') return notification

    try {
      const db = await readData()
      const recipient = db.users.find((u) => u.id === input.recipientId)
      if (recipient) {
        await notificationDispatcher.dispatchNotification(notification, recipient)
        await this.markAsSent(notification.id)
      }
    } catch (err) {
      console.error('[NOTIFICATION] Dispatch error:', err)
      await this.markAsFailed(notification.id)
    }

    return notification
  }

  public async markAsReadByUser(notificationId: string, userId: string): Promise<INotification | null> {
    const now = new Date().toISOString()
    if (this.useCollections()) {
      const row = await this.repository.findById(notificationId)
      if (!row) return null
      if (row.readBy?.includes(userId)) return this.stripDeletedAt(row)
      const patch: Record<string, unknown> = {}
      if (!row.readAt) patch.readAt = now
      await this.repository.updateOne(notificationId, {
        $addToSet: { readBy: userId },
        ...(Object.keys(patch).length ? { $set: patch } : {}),
      } as never)
      await this.mirrorMarkReadToLegacy(notificationId, userId, now)
      return { ...this.stripDeletedAt(row), readBy: [...(row.readBy ?? []), userId], readAt: row.readAt ?? now }
    }

    const db = await readData()
    const notification = db.notifications.find((item) => item.id === notificationId)
    if (!notification) return null
    if (!notification.readBy) notification.readBy = []
    if (!notification.readBy.includes(userId)) {
      notification.readBy.push(userId)
      if (!notification.readAt) notification.readAt = now
      await persistData()
    }
    return notification
  }

  public async markAsSent(id: string): Promise<INotification | null> {
    const now = new Date().toISOString()
    if (this.useCollections()) {
      const row = await this.repository.findById(id)
      if (!row) return null
      await this.repository.updateOne(id, { $set: { status: 'sent', sentAt: now } } as never)
      await this.mirrorStatusToLegacy(id, 'sent', { sentAt: now })
      return { ...this.stripDeletedAt(row), status: 'sent', sentAt: now }
    }
    const db = await readData()
    const notification = db.notifications.find((item) => item.id === id)
    if (!notification) return null
    notification.status = 'sent'
    notification.sentAt = now
    await persistData()
    return notification
  }

  public async markAsFailed(id: string): Promise<INotification | null> {
    if (this.useCollections()) {
      const row = await this.repository.findById(id)
      if (!row) return null
      await this.repository.updateOne(id, { $set: { status: 'failed' } } as never)
      await this.mirrorStatusToLegacy(id, 'failed')
      return { ...this.stripDeletedAt(row), status: 'failed' }
    }
    const db = await readData()
    const notification = db.notifications.find((item) => item.id === id)
    if (!notification) return null
    notification.status = 'failed'
    await persistData()
    return notification
  }

  private stripDeletedAt<T extends { deletedAt?: string | null }>(row: T): T {
    if (!row.deletedAt) return row
    const { deletedAt: _deletedAt, ...rest } = row
    void _deletedAt
    return rest as T
  }

  private async mirrorInsertToLegacy(notification: INotification): Promise<void> {
    try {
      const db = await readData()
      const idx = db.notifications.findIndex((n) => n.id === notification.id)
      if (idx >= 0) db.notifications[idx] = { ...db.notifications[idx], ...notification }
      else db.notifications.push(notification)
      await persistData()
    } catch (error) {
      console.error('[NotificationService] Reverse mirror of insert failed:', error)
    }
  }

  private async mirrorMarkReadToLegacy(id: string, userId: string, now: string): Promise<void> {
    try {
      const db = await readData()
      const notification = db.notifications.find((n) => n.id === id)
      if (!notification) return
      if (!notification.readBy) notification.readBy = []
      if (!notification.readBy.includes(userId)) notification.readBy.push(userId)
      if (!notification.readAt) notification.readAt = now
      await persistData()
    } catch (error) {
      console.error('[NotificationService] Reverse mirror of mark-read failed:', error)
    }
  }

  private async mirrorStatusToLegacy(id: string, status: NotificationStatus, extras: Record<string, unknown> = {}): Promise<void> {
    try {
      const db = await readData()
      const notification = db.notifications.find((n) => n.id === id)
      if (!notification) return
      notification.status = status
      Object.assign(notification, extras)
      await persistData()
    } catch (error) {
      console.error('[NotificationService] Reverse mirror of status change failed:', error)
    }
  }
}

export const notificationService: NotificationService = new NotificationService()
