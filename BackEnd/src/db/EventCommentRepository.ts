import type { IEventComment } from '../interfaces/eventComment.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IEventCommentRow = IEventComment & ISoftDeletable

export class EventCommentRepository extends BaseRepository<IEventCommentRow> {
  protected readonly collectionName: string = 'eventComments'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { eventId: 1, createdAt: -1 }, options: { name: 'comment_event_recent' } },
    { spec: { authorId: 1 }, options: { name: 'comment_author' } },
    { spec: { parentCommentId: 1 }, options: { name: 'comment_parent' } },
    { spec: { deletedAt: 1 }, options: { name: 'comment_deleted_at' } },
  ]
}
