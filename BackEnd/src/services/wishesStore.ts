import { randomUUID } from 'crypto'

import type { IWish, WishStatus } from '../interfaces/wish.interface'
import { MongoConnection } from '../db/MongoConnection'
import { WishRepository, type IWishRow } from '../db/WishRepository'

export interface IUpsertWishInput {
  readonly recipientUserId: string
  readonly eventId: string
  readonly year: number
  readonly authorId: string
  readonly authorName: string
  readonly message: string
}

/**
 * Service wrapper around the `wishes` Mongo collection via
 * `WishRepository`. Keeps the historic method surface
 * (`listApprovedFor`, `upsertOwn`, `moderate`) so the handlers don't
 * need to change when flipping `wishesWall` on.
 *
 * Invariant: at most one wish per (recipientUserId, year, authorId) —
 * re-submitting edits the existing entry (enforced by the compound
 * unique index on the repository).
 */
export class WishesStore {
  private readonly repository: WishRepository

  public constructor(repository?: WishRepository) {
    this.repository = repository ?? new WishRepository(MongoConnection.get())
  }

  public async listApprovedFor(eventId: string): Promise<readonly IWish[]> {
    const rows = await this.repository.findMany(
      { eventId, status: 'approved' } as never,
      { sort: { createdAt: -1 } },
    )
    return rows
  }

  public async findById(id: string): Promise<IWish | null> {
    const row = await this.repository.findById(id, { includeDeleted: true })
    return row ?? null
  }

  public async upsertOwn(input: IUpsertWishInput): Promise<IWish> {
    const existing = await this.repository.findOne({
      recipientUserId: input.recipientUserId,
      year: input.year,
      authorId: input.authorId,
    } as never)
    const now = new Date().toISOString()
    if (existing) {
      await this.repository.updateOne(existing.id, {
        $set: {
          message: input.message,
          authorName: input.authorName,
          updatedAt: now,
        },
      } as never)
      return { ...existing, message: input.message, authorName: input.authorName, updatedAt: now }
    }
    const wish: IWishRow = {
      id: randomUUID(),
      recipientUserId: input.recipientUserId,
      eventId: input.eventId,
      year: input.year,
      authorId: input.authorId,
      authorName: input.authorName,
      message: input.message,
      status: 'approved',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    await this.repository.insertOne(wish)
    return wish
  }

  public async moderate(id: string, status: WishStatus): Promise<IWish | null> {
    const row = await this.repository.findById(id, { includeDeleted: true })
    if (!row) return null
    const now = new Date().toISOString()
    await this.repository.updateOne(id, {
      $set: { status, moderatedAt: now, updatedAt: now },
    } as never)
    return { ...row, status, moderatedAt: now, updatedAt: now }
  }
}

export const wishesStore: WishesStore = new WishesStore()
