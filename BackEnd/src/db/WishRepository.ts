import type { IWish } from '../interfaces/wish.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IWishRow = IWish & ISoftDeletable

export class WishRepository extends BaseRepository<IWishRow> {
  protected readonly collectionName: string = 'wishes'
  protected readonly indexes: readonly IIndexSpec[] = [
    {
      spec: { recipientUserId: 1, year: 1, authorId: 1 },
      options: { unique: true, name: 'wish_recipient_year_author_unique' },
    },
    { spec: { eventId: 1, createdAt: -1 }, options: { name: 'wish_event_recent' } },
    { spec: { status: 1 }, options: { name: 'wish_status' } },
    { spec: { deletedAt: 1 }, options: { name: 'wish_deleted_at' } },
  ]
}
