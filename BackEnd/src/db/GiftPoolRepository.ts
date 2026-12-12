import type { IGiftPool } from '../interfaces/gift.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IGiftPoolRow = IGiftPool & ISoftDeletable

export class GiftPoolRepository extends BaseRepository<IGiftPoolRow> {
  protected readonly collectionName: string = 'giftPools'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { eventId: 1 }, options: { unique: true, name: 'giftpool_event_unique' } },
    { spec: { birthdayUserId: 1 }, options: { name: 'giftpool_birthday_user' } },
    { spec: { status: 1 }, options: { name: 'giftpool_status' } },
    { spec: { deletedAt: 1 }, options: { name: 'giftpool_deleted_at' } },
  ]
}
