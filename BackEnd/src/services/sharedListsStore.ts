import { randomUUID } from 'crypto'

import type { ISharedList, ISharedListItem } from '../interfaces/sharedList.interface'
import { MongoConnection } from '../db/MongoConnection'
import {
  SharedListItemRepository,
  SharedListRepository,
  type ISharedListItemRow,
  type ISharedListRow,
} from '../db/SharedListRepository'

export interface ICreateListInput {
  readonly eventId: string
  readonly title: string
  readonly createdBy: string
}

export interface IAddItemInput {
  readonly listId: string
  readonly name: string
  readonly quantity?: number
  readonly notes?: string
}

/**
 * Service wrapper around the `sharedLists` + `sharedListItems` Mongo
 * collections. Keeps the historic method surface so handlers don't
 * need to change when flipping `sharedLists` on. All methods are
 * async now; callers must `await`.
 */
export class SharedListsStore {
  private readonly lists: SharedListRepository
  private readonly items: SharedListItemRepository

  public constructor(
    lists?: SharedListRepository,
    items?: SharedListItemRepository,
  ) {
    const conn = MongoConnection.get()
    this.lists = lists ?? new SharedListRepository(conn)
    this.items = items ?? new SharedListItemRepository(conn)
  }

  public async createList(input: ICreateListInput): Promise<ISharedList> {
    const now = new Date().toISOString()
    const list: ISharedListRow = {
      id: randomUUID(),
      eventId: input.eventId,
      title: input.title,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    await this.lists.insertOne(list)
    return list
  }

  public async listsForEvent(eventId: string): Promise<readonly ISharedList[]> {
    return this.lists.findMany({ eventId } as never, { sort: { createdAt: 1 } })
  }

  public async addItem(input: IAddItemInput): Promise<ISharedListItem | null> {
    const list = await this.lists.findById(input.listId)
    if (!list) return null
    const now = new Date().toISOString()
    const item: ISharedListItemRow = {
      id: randomUUID(),
      listId: input.listId,
      name: input.name,
      quantity: input.quantity ?? 1,
      notes: input.notes,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    await this.items.insertOne(item)
    return item
  }

  public async itemsForList(listId: string): Promise<readonly ISharedListItem[]> {
    return this.items.findMany({ listId } as never, { sort: { createdAt: 1 } })
  }

  public async claim(itemId: string, userId: string): Promise<ISharedListItem | null> {
    const item = await this.items.findById(itemId)
    if (!item) return null
    if (item.claimedBy && item.claimedBy !== userId) return null
    const now = new Date().toISOString()
    await this.items.updateOne(itemId, {
      $set: { claimedBy: userId, claimedAt: now, updatedAt: now },
    } as never)
    return { ...item, claimedBy: userId, claimedAt: now, updatedAt: now }
  }

  public async release(itemId: string, userId: string): Promise<ISharedListItem | null> {
    const item = await this.items.findById(itemId)
    if (!item) return null
    if (item.claimedBy !== userId) return null
    const now = new Date().toISOString()
    await this.items.updateOne(itemId, {
      $set: { updatedAt: now },
      $unset: { claimedBy: '', claimedAt: '' },
    } as never)
    const copy = { ...item, updatedAt: now } as ISharedListItemRow
    delete (copy as { claimedBy?: string }).claimedBy
    delete (copy as { claimedAt?: string }).claimedAt
    return copy
  }
}

export const sharedListsStore: SharedListsStore = new SharedListsStore()
