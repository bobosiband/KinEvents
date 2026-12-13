import { randomUUID } from 'crypto'

import { readData, persistData } from '../config/db'
import { featureFlags } from '../config/FeatureFlags'
import { MongoConnection } from '../db/MongoConnection'
import { ContentRepository, type IContentBlockRow } from '../db/ContentRepository'
import type { ContentBlockKey, IContentBlock } from '../interfaces/content.interface'

export interface IContentServiceOptions {
  readonly repository?: ContentRepository
  readonly useCollectionsOverride?: boolean
}

/**
 * Content blocks. Eighth of ten data-split migrations.
 *
 * - `useCollections === false` → legacy: writes `datastore.appdata.content`.
 * - `useCollections === true` → v2 primary. Reads + writes go to
 *   `kinevents_v2.content` via `ContentRepository`. The row is keyed
 *   both on `id` (= the content key) and on `key` with a compound
 *   unique index, so upsert is a single targeted `$set` on one row.
 *   Legacy mirror keeps rollback as a one-line flag flip.
 */
export class ContentService {
  private readonly repository: ContentRepository
  private readonly useCollectionsOverride: boolean | undefined

  public constructor(options: IContentServiceOptions = {}) {
    this.repository = options.repository ?? new ContentRepository(MongoConnection.get())
    this.useCollectionsOverride = options.useCollectionsOverride
  }

  private useCollections(): boolean {
    return this.useCollectionsOverride ?? featureFlags.useCollections
  }

  public async listContent(): Promise<IContentBlock[]> {
    if (this.useCollections()) {
      const rows = await this.repository.findMany({} as never)
      return rows.map((row) => this.toContentBlock(row))
    }
    const db = await readData()
    return db.content
  }

  public async getContent(key: ContentBlockKey): Promise<IContentBlock | undefined> {
    if (this.useCollections()) {
      const row = await this.repository.findOne({ key } as never)
      return row ? this.toContentBlock(row) : undefined
    }
    const db = await readData()
    return db.content.find((contentBlock) => contentBlock.key === key)
  }

  public async upsertContent(key: ContentBlockKey, value: string, updatedBy: string): Promise<IContentBlock> {
    const now = new Date().toISOString()
    const resolvedUpdatedBy = updatedBy || randomUUID()
    const block: IContentBlock = {
      key,
      value,
      updatedAt: now,
      updatedBy: resolvedUpdatedBy,
    }

    if (this.useCollections()) {
      const existing = await this.repository.findOne({ key } as never)
      if (existing) {
        await this.repository.updateOne(existing.id, {
          $set: { value, updatedAt: now, updatedBy: resolvedUpdatedBy },
        } as never)
      } else {
        const row: IContentBlockRow = { id: key, ...block, deletedAt: null }
        await this.repository.insertOne(row)
      }
      await this.mirrorToLegacy(block)
      return block
    }

    const db = await readData()
    const existing = db.content.find((contentBlock) => contentBlock.key === key)
    if (existing) {
      Object.assign(existing, block)
    } else {
      db.content.push(block)
    }
    await persistData()
    return block
  }

  private toContentBlock(row: IContentBlockRow): IContentBlock {
    const { id: _id, deletedAt: _deletedAt, ...rest } = row
    void _id
    void _deletedAt
    return rest as IContentBlock
  }

  private async mirrorToLegacy(block: IContentBlock): Promise<void> {
    try {
      const db = await readData()
      const existing = db.content.find((contentBlock) => contentBlock.key === block.key)
      if (existing) Object.assign(existing, block)
      else db.content.push(block)
      await persistData()
    } catch (error) {
      console.error('[ContentService] Reverse mirror of content failed:', error)
    }
  }
}

export const contentService: ContentService = new ContentService()
