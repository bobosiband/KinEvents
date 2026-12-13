import type { Filter, UpdateFilter } from 'mongodb'
import type { ILedgerEntry } from '../interfaces/ledger.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type ILedgerEntryRow = ILedgerEntry & ISoftDeletable

/**
 * Append-only ledger. The base repository exposes updateOne/softDelete/restore,
 * but the ledger never calls them — a correction is a new entry whose
 * `reversesEntryId` points at the original row. The overrides below throw so
 * accidental use fails loud at runtime instead of silently mutating history.
 */
export class LedgerRepository extends BaseRepository<ILedgerEntryRow> {
  protected readonly collectionName: string = 'ledgerEntries'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { postedAt: -1 }, options: { name: 'ledger_recent' } },
    { spec: { giftPoolId: 1, postedAt: -1 }, options: { name: 'ledger_pool_recent' } },
    { spec: { eventId: 1 }, options: { name: 'ledger_event' } },
    { spec: { payerId: 1 }, options: { name: 'ledger_payer' } },
    { spec: { reversesEntryId: 1 }, options: { name: 'ledger_reverses' } },
  ]

  public async updateOne(_id: string, _update: UpdateFilter<ILedgerEntryRow>): Promise<void> {
    throw new Error('LedgerRepository is append-only — use insertOne with reversesEntryId to correct an entry')
  }

  public async softDelete(_id: string): Promise<void> {
    throw new Error('LedgerRepository is append-only — use insertOne with reversesEntryId to correct an entry')
  }

  public async restore(_id: string): Promise<void> {
    throw new Error('LedgerRepository is append-only — nothing to restore')
  }

  public async findByPool(giftPoolId: string): Promise<readonly ILedgerEntryRow[]> {
    return this.findMany({ giftPoolId } as Filter<ILedgerEntryRow>, { sort: { postedAt: -1 } })
  }
}
