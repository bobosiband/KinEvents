import { randomUUID } from 'crypto'

import { ContentService } from '../src/services/content.service'
import { ContentRepository, type IContentBlockRow } from '../src/db/ContentRepository'
import { resetDb } from './helpers/db.helper'
import { getData } from '../src/config/db'

class InMemoryContentRepository extends ContentRepository {
  public readonly rows: Map<string, IContentBlockRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IContentBlockRow): Promise<void> { this.rows.set(entity.id, { ...entity }) }
  public async findById(id: string): Promise<IContentBlockRow | null> { return this.rows.get(id) ?? null }
  public async findOne(filter: Record<string, unknown>): Promise<IContentBlockRow | null> {
    for (const r of this.rows.values()) {
      if (Object.entries(filter).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v)) return r
    }
    return null
  }
  public async findMany(): Promise<readonly IContentBlockRow[]> {
    return [...this.rows.values()].filter((r) => !r.deletedAt)
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    const u = update as { $set?: Partial<IContentBlockRow> }
    this.rows.set(id, { ...r, ...(u.$set ?? {}) })
  }
}

describe('ContentService — useCollections=true (v2 primary, legacy mirrored)', () => {
  beforeEach(() => resetDb())

  it('upsertContent inserts into v2 and reverse-mirrors to legacy', async () => {
    const repo = new InMemoryContentRepository()
    const service = new ContentService({ repository: repo, useCollectionsOverride: true })
    const block = await service.upsertContent('homepage_title' as never, 'Hello family', randomUUID())
    expect(block.value).toBe('Hello family')
    expect(repo.rows.get('homepage_title')?.value).toBe('Hello family')
    expect(getData().content.find((c) => c.key === 'homepage_title')?.value).toBe('Hello family')
  })

  it('upsertContent updates existing via $set — no whole-row rewrite', async () => {
    const repo = new InMemoryContentRepository()
    const service = new ContentService({ repository: repo, useCollectionsOverride: true })
    await service.upsertContent('homepage_title' as never, 'v1', randomUUID())
    await service.upsertContent('homepage_title' as never, 'v2', randomUUID())
    expect(repo.rows.size).toBe(1)
    expect(repo.rows.get('homepage_title')?.value).toBe('v2')
  })

  it('listContent + getContent read from v2', async () => {
    const repo = new InMemoryContentRepository()
    const service = new ContentService({ repository: repo, useCollectionsOverride: true })
    await service.upsertContent('homepage_title' as never, '1', randomUUID())
    await service.upsertContent('homepage_subtitle' as never, '2', randomUUID())
    expect((await service.listContent()).length).toBe(2)
    expect((await service.getContent('homepage_title' as never))?.value).toBe('1')
  })
})

describe('ContentService — useCollections=false (legacy unchanged)', () => {
  beforeEach(() => resetDb())

  it('upsertContent writes to legacy document', async () => {
    const service = new ContentService({ useCollectionsOverride: false })
    await service.upsertContent('homepage_title' as never, 'legacy', randomUUID())
    expect(getData().content.find((c) => c.key === 'homepage_title')?.value).toBe('legacy')
  })
})
