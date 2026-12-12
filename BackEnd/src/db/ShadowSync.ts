import type { Db } from 'mongodb'
import { MongoConnection } from './MongoConnection'
import type { DbSchema } from '../config/db'

/**
 * Mirrors the legacy DbSchema into the kinevents_v2 collections.
 *
 * Called from persistData() when featureFlags.shadowWrites is on. Each
 * row is upserted by `id` using a targeted $set — never replaceOne — so
 * rows that only exist in v2 (RSVPs, authAttempts) are left untouched.
 *
 * Content blocks are keyed by `key`; on write we materialize `id = key`
 * so the v2 shape matches ContentRepository.
 *
 * Any Mongo error is logged and swallowed. The legacy persist is the
 * source of truth; a transient failure in the shadow mirror must not
 * fail a user request.
 */
export class ShadowSync {
  private static readonly ShadowCollections: readonly string[] = [
    'users',
    'events',
    'accessRequests',
    'notifications',
    'auditLogs',
    'content',
    'messages',
    'giftPools',
    'giftContributions',
  ]

  public static async mirror(data: DbSchema): Promise<void> {
    try {
      const db = await MongoConnection.get().db()
      await Promise.all([
        ShadowSync.upsertByField(db, 'users', data.users, 'id'),
        ShadowSync.upsertByField(db, 'events', data.events, 'id'),
        ShadowSync.upsertByField(db, 'accessRequests', data.accessRequests, 'id'),
        ShadowSync.upsertByField(db, 'notifications', data.notifications, 'id'),
        ShadowSync.upsertByField(db, 'auditLogs', data.auditLogs, 'id'),
        ShadowSync.upsertContent(db, data.content),
        ShadowSync.upsertByField(db, 'messages', data.messages, 'id'),
        ShadowSync.upsertByField(db, 'giftPools', data.giftPools, 'id'),
        ShadowSync.upsertByField(db, 'giftContributions', data.giftContributions, 'id'),
      ])
    } catch (error) {
      console.error('[ShadowSync] mirror failed (legacy persist still succeeded):', error)
    }
  }

  public static collectionNames(): readonly string[] {
    return ShadowSync.ShadowCollections
  }

  private static async upsertByField<T extends { id: string }>(
    db: Db,
    collectionName: string,
    rows: readonly T[],
    keyField: 'id',
  ): Promise<void> {
    if (!rows.length) return
    const coll = db.collection(collectionName)
    const ops = rows
      .filter((row) => typeof row[keyField] === 'string' && row[keyField].length > 0)
      .map((row) => ({
        updateOne: {
          filter: { [keyField]: row[keyField] },
          update: { $set: row },
          upsert: true,
        },
      }))
    if (!ops.length) return
    await coll.bulkWrite(ops, { ordered: false })
  }

  private static async upsertContent(
    db: Db,
    rows: readonly { key: string }[],
  ): Promise<void> {
    if (!rows.length) return
    const coll = db.collection('content')
    const ops = rows
      .filter((row) => typeof row.key === 'string' && row.key.length > 0)
      .map((row) => ({
        updateOne: {
          filter: { key: row.key },
          update: { $set: { ...row, id: row.key } },
          upsert: true,
        },
      }))
    if (!ops.length) return
    await coll.bulkWrite(ops, { ordered: false })
  }
}
