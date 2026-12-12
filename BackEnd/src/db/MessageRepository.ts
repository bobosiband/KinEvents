import type { IMessage } from '../interfaces/message.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IMessageRow = IMessage & ISoftDeletable

export class MessageRepository extends BaseRepository<IMessageRow> {
  protected readonly collectionName: string = 'messages'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { createdAt: -1 }, options: { name: 'message_recent' } },
    { spec: { from: 1 }, options: { name: 'message_from' } },
    { spec: { deletedAt: 1 }, options: { name: 'message_deleted_at' } },
  ]
}
