import { randomUUID } from 'crypto'

import type { ILedgerEntry, LedgerEntryType } from '../interfaces/ledger.interface'
import { MongoConnection } from '../db/MongoConnection'
import { LedgerRepository, type ILedgerEntryRow } from '../db/LedgerRepository'

export interface IPostEntryInput {
  readonly entryType: LedgerEntryType
  readonly amountCents: number
  readonly currency: string
  readonly memo: string
  readonly postedBy: string
  readonly sourceId?: string
  readonly giftPoolId?: string
  readonly eventId?: string
  readonly payerId?: string
  readonly payeeId?: string
  readonly reversesEntryId?: string
}

/**
 * Append-only ledger service backed by the `ledgerEntries` Mongo
 * collection. Corrections post a new row whose `reversesEntryId`
 * points at the original — nothing is ever updated or deleted.
 */
export class LedgerStore {
  private readonly repository: LedgerRepository

  public constructor(repository?: LedgerRepository) {
    this.repository = repository ?? new LedgerRepository(MongoConnection.get())
  }

  public async post(input: IPostEntryInput): Promise<ILedgerEntry> {
    const now = new Date().toISOString()
    const entry: ILedgerEntryRow = {
      id: randomUUID(),
      entryType: input.entryType,
      sourceId: input.sourceId,
      giftPoolId: input.giftPoolId,
      eventId: input.eventId,
      payerId: input.payerId,
      payeeId: input.payeeId,
      amountCents: input.amountCents,
      currency: input.currency,
      memo: input.memo,
      postedAt: now,
      postedBy: input.postedBy,
      reversesEntryId: input.reversesEntryId,
      createdAt: now,
      deletedAt: null,
    }
    await this.repository.insertOne(entry)
    return entry
  }

  public async listForUser(userId: string): Promise<readonly ILedgerEntry[]> {
    return this.repository.findMany({ $or: [{ payerId: userId }, { payeeId: userId }] } as never, {
      sort: { postedAt: -1 },
    })
  }

  public async listAll(): Promise<readonly ILedgerEntry[]> {
    return this.repository.findMany({} as never, { sort: { postedAt: -1 } })
  }
}

export const ledgerStore: LedgerStore = new LedgerStore()
