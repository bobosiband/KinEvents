import type { ISharedList, ISharedListItem } from '../interfaces/sharedList.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type ISharedListRow = ISharedList & ISoftDeletable

export class SharedListRepository extends BaseRepository<ISharedListRow> {
  protected readonly collectionName: string = 'sharedLists'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { eventId: 1 }, options: { name: 'sharedlist_event' } },
    { spec: { createdBy: 1 }, options: { name: 'sharedlist_creator' } },
    { spec: { deletedAt: 1 }, options: { name: 'sharedlist_deleted_at' } },
  ]
}

export type ISharedListItemRow = ISharedListItem & ISoftDeletable

export class SharedListItemRepository extends BaseRepository<ISharedListItemRow> {
  protected readonly collectionName: string = 'sharedListItems'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { listId: 1, createdAt: 1 }, options: { name: 'sharedlistitem_list_order' } },
    { spec: { claimedBy: 1 }, options: { name: 'sharedlistitem_claimer' } },
    { spec: { deletedAt: 1 }, options: { name: 'sharedlistitem_deleted_at' } },
  ]
}
