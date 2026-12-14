import type { IWishlistItem } from '../interfaces/wishlistItem.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IWishlistItemRow = IWishlistItem & ISoftDeletable

/**
 * Per-user, per-event wishlist. Items are soft-deleted (admins can
 * restore, owners can delete). Hidden items stay in the collection
 * but are filtered out on the member/public read path.
 */
export class WishlistItemRepository extends BaseRepository<IWishlistItemRow> {
  protected readonly collectionName: string = 'wishlistItems'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { eventId: 1, createdAt: 1 }, options: { name: 'wishlist_event_order' } },
    { spec: { userId: 1, eventId: 1 }, options: { name: 'wishlist_user_event' } },
    { spec: { deletedAt: 1 }, options: { name: 'wishlist_deleted_at' } },
  ]
}
