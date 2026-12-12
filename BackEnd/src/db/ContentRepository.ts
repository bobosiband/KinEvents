import type { IContentBlock } from '../interfaces/content.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

/**
 * Content blocks key off `key` not `id`. BaseRepository keys on `id`, so we
 * store `id = key` on every row to keep the base contract simple. Reads
 * through `findById(key)` work transparently.
 */
export type IContentBlockRow = IContentBlock & ISoftDeletable & { id: string }

export class ContentRepository extends BaseRepository<IContentBlockRow> {
  protected readonly collectionName: string = 'content'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { id: 1 }, options: { unique: true, name: 'content_id_unique' } },
    { spec: { key: 1 }, options: { unique: true, name: 'content_key_unique' } },
    { spec: { deletedAt: 1 }, options: { name: 'content_deleted_at' } },
  ]
}
