import type { INotification } from '../interfaces/notification.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type INotificationRow = INotification & ISoftDeletable

export class NotificationRepository extends BaseRepository<INotificationRow> {
  protected readonly collectionName: string = 'notifications'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { recipientId: 1, createdAt: -1 }, options: { name: 'notification_recipient_recent' } },
    { spec: { type: 1 }, options: { name: 'notification_type' } },
    { spec: { deletedAt: 1 }, options: { name: 'notification_deleted_at' } },
  ]
}
