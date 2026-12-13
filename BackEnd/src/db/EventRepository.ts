import type { Sort } from 'mongodb'

import type { IEvent } from '../interfaces/event.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IEventRow = IEvent & ISoftDeletable

/**
 * Writable events collection, used by `EventService` when
 * `featureFlags.useCollections` is on. Mirrors every write back into
 * the legacy `datastore` document via a reverse shadow write so
 * flipping the flag off rolls back cleanly.
 */
export class EventRepository extends BaseRepository<IEventRow> {
  protected readonly collectionName: string = 'events'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { date: 1 }, options: { name: 'event_date' } },
    { spec: { type: 1 }, options: { name: 'event_type' } },
    { spec: { createdBy: 1 }, options: { name: 'event_creator' } },
    { spec: { deletedAt: 1 }, options: { name: 'event_deleted_at' } },
  ]

  public async listAll(options: { sort?: Sort } = {}): Promise<readonly IEventRow[]> {
    return this.findMany({}, options)
  }
}
