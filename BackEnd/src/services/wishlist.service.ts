import { randomUUID } from 'crypto'

import { MongoConnection } from '../db/MongoConnection'
import { WishlistItemRepository, type IWishlistItemRow } from '../db/WishlistItemRepository'
import type { IWishlistItem } from '../interfaces/wishlistItem.interface'

export interface ICreateWishlistItemInput {
  readonly userId: string
  readonly eventId: string
  readonly title: string
  readonly url?: string
  readonly imagePath?: string
  readonly priceHint?: string
}

export interface IUpdateWishlistItemInput {
  readonly title?: string
  readonly url?: string
  readonly imagePath?: string
  readonly priceHint?: string
  readonly hidden?: boolean
  readonly hiddenBy?: string
  readonly hiddenReason?: string
}

export interface IWishlistServiceOptions {
  readonly repository?: WishlistItemRepository
}

/**
 * Birthday wishlists linked to gift pools. One collection
 * (`wishlistItems`) — append-only writes, soft-deletes for removal,
 * `hidden` flag for admin moderation.
 *
 * Birthday-person privacy: this service never carries contributor
 * data; callers in the gift-pool widget stay inside the
 * `GiftPoolViewPolicy` boundaries so the celebrant never sees who
 * contributed towards which item or how much.
 */
export class WishlistService {
  private readonly repository: WishlistItemRepository

  public constructor(options: IWishlistServiceOptions = {}) {
    this.repository = options.repository ?? new WishlistItemRepository(MongoConnection.get())
  }

  public async listForEvent(eventId: string, options: { includeHidden?: boolean } = {}): Promise<IWishlistItem[]> {
    const rows = await this.repository.findMany(
      { eventId } as never,
      { sort: { createdAt: 1 } },
    )
    const items = options.includeHidden ? rows : rows.filter((r) => !r.hidden)
    return items.map((row) => this.toItem(row))
  }

  public async getById(id: string): Promise<IWishlistItem | null> {
    const row = await this.repository.findById(id)
    return row ? this.toItem(row) : null
  }

  public async create(input: ICreateWishlistItemInput): Promise<IWishlistItem> {
    const title = input.title.trim()
    if (!title) throw new Error('Title is required')
    if (title.length > 200) throw new Error('Title is too long (max 200)')
    const url = input.url?.trim() || undefined
    const priceHint = input.priceHint?.trim() || undefined
    if (url && !/^https?:\/\//i.test(url)) throw new Error('URL must start with http:// or https://')
    const now = new Date().toISOString()
    const row: IWishlistItemRow = {
      id: randomUUID(),
      userId: input.userId,
      eventId: input.eventId,
      title,
      url,
      imagePath: input.imagePath?.trim() || undefined,
      priceHint,
      hidden: false,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    await this.repository.insertOne(row)
    return this.toItem(row)
  }

  public async update(id: string, patch: IUpdateWishlistItemInput): Promise<IWishlistItem | null> {
    const existing = await this.repository.findById(id)
    if (!existing) return null
    const set: Record<string, unknown> = { updatedAt: new Date().toISOString() }
    if (patch.title !== undefined) {
      const title = patch.title.trim()
      if (!title) throw new Error('Title cannot be empty')
      if (title.length > 200) throw new Error('Title is too long (max 200)')
      set.title = title
    }
    if (patch.url !== undefined) {
      const url = patch.url.trim()
      if (url && !/^https?:\/\//i.test(url)) throw new Error('URL must start with http:// or https://')
      set.url = url || undefined
    }
    if (patch.imagePath !== undefined) set.imagePath = patch.imagePath.trim() || undefined
    if (patch.priceHint !== undefined) set.priceHint = patch.priceHint.trim() || undefined
    if (patch.hidden !== undefined) {
      set.hidden = patch.hidden
      if (patch.hidden) {
        if (patch.hiddenBy) set.hiddenBy = patch.hiddenBy
        if (patch.hiddenReason) set.hiddenReason = patch.hiddenReason
      } else {
        set.hiddenBy = undefined
        set.hiddenReason = undefined
      }
    }
    await this.repository.updateOne(id, { $set: set } as never)
    const refreshed = await this.repository.findById(id)
    return refreshed ? this.toItem(refreshed) : null
  }

  public async softDelete(id: string): Promise<boolean> {
    const existing = await this.repository.findById(id)
    if (!existing) return false
    await this.repository.softDelete(id)
    return true
  }

  public async countActiveForEvent(eventId: string): Promise<number> {
    const rows = await this.repository.findMany({ eventId } as never)
    return rows.filter((r) => !r.hidden).length
  }

  private toItem(row: IWishlistItemRow): IWishlistItem {
    const { deletedAt: _deletedAt, ...rest } = row
    void _deletedAt
    return rest as IWishlistItem
  }
}

export const wishlistService: WishlistService = new WishlistService()
