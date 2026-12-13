import { v4 as uuid } from 'uuid'

import { atomicDeleteMessage, atomicMarkRead, atomicPushMessage, readData } from '../config/db'
import { featureFlags } from '../config/FeatureFlags'
import { MongoConnection } from '../db/MongoConnection'
import { MessageRepository, type IMessageRow } from '../db/MessageRepository'
import type { IMessage } from '../interfaces/message.interface'

export interface IMessageServiceOptions {
  readonly repository?: MessageRepository
  readonly useCollectionsOverride?: boolean
}

/**
 * Chat message service. Dual-mode while the data-split rollout is in
 * flight — same pattern as `EventService`:
 *
 * - `useCollections === false` → legacy path via `atomicPush/Mark/Delete`
 *   against the single `datastore.appdata` document, exactly as today.
 *   Shadow writes keep v2 warm.
 * - `useCollections === true` → v2 primary. Reads + writes go to
 *   `kinevents_v2.messages` via `MessageRepository`. Every write is
 *   reverse-mirrored into the legacy document so flipping the flag
 *   off rolls back cleanly.
 *
 * Messages already used atomic Mongo ops on the legacy document (no
 * whole-document rewrite), so RSVP-style data loss was never the
 * failure mode here — the migration is about getting messages into
 * their own collection so per-message writes don't touch the giant
 * `appdata` document at all.
 */
export class MessageService {
  private static readonly MaxLimit: number = 50
  private static readonly DefaultLimit: number = 30
  private readonly repository: MessageRepository
  private readonly useCollectionsOverride: boolean | undefined
  private lastCreatedAtMs: number = 0

  public constructor(options: IMessageServiceOptions = {}) {
    this.repository = options.repository ?? new MessageRepository(MongoConnection.get())
    this.useCollectionsOverride = options.useCollectionsOverride
  }

  private useCollections(): boolean {
    return this.useCollectionsOverride ?? featureFlags.useCollections
  }

  private nextCreatedAt(): string {
    const now = Date.now()
    const next = Math.max(now, this.lastCreatedAtMs + 1)
    this.lastCreatedAtMs = next
    return new Date(next).toISOString()
  }

  public async listMessages(options: {
    limit?: number
    cursor?: string
    direction?: 'before' | 'after'
  }): Promise<{ messages: IMessage[]; hasMore: boolean }> {
    const { limit = MessageService.DefaultLimit, cursor, direction = 'before' } = options || {}
    const safeLimit = Number.isFinite(limit) ? limit : MessageService.DefaultLimit
    const capped = Math.min(MessageService.MaxLimit, Math.max(1, Math.floor(safeLimit)))

    let all: IMessage[]
    if (this.useCollections()) {
      const rows = await this.repository.findMany({} as never)
      all = rows.map((row) => this.stripDeletedAt(row))
    } else {
      const db = await readData()
      all = (db.messages ?? []).filter((m) => !m.deletedAt)
    }

    const getTime = (value: string): number | null => {
      const parsed = Date.parse(value)
      return Number.isFinite(parsed) ? parsed : null
    }

    const cursorTime = cursor ? getTime(cursor) : null
    const indexMap = new Map<string, number>(all.map((m, i) => [m.id, i]))
    const tieBreak = (a: IMessage, b: IMessage): number => (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0)

    const compareAscending = (left: IMessage, right: IMessage): number => {
      const leftTime = getTime(left.createdAt)
      const rightTime = getTime(right.createdAt)
      if (leftTime === null && rightTime === null) return 0
      if (leftTime === null) return 1
      if (rightTime === null) return -1
      return leftTime - rightTime
    }

    const compareDescending = (left: IMessage, right: IMessage): number => -compareAscending(left, right)

    if (direction === 'after') {
      let items = all
      if (cursorTime !== null) {
        items = items.filter((m) => {
          const messageTime = getTime(m.createdAt)
          return messageTime !== null && messageTime > cursorTime
        })
      }
      items = items.sort((a, b) => {
        const d = compareAscending(a, b)
        return d !== 0 ? d : tieBreak(a, b)
      })
      const slice = items.slice(0, capped)
      const hasMore = items.length > slice.length
      return { messages: slice, hasMore }
    }

    let items = all
    if (cursorTime !== null) {
      items = items.filter((m) => {
        const messageTime = getTime(m.createdAt)
        return messageTime !== null && messageTime < cursorTime
      })
    }
    items = items.sort((a, b) => {
      const d = compareDescending(a, b)
      return d !== 0 ? d : tieBreak(b, a)
    })
    const page = items.slice(0, capped)
    const hasMore = items.length > page.length
    const slice = page.reverse()
    return { messages: slice, hasMore }
  }

  public async createMessage(input: { from: string; content: string }): Promise<IMessage> {
    const content = (input.content ?? '').trim()
    if (!content) throw new Error('Content is required')
    if (content.length > 2000) throw new Error('Content exceeds maximum length')

    const now = this.nextCreatedAt()
    const msg: IMessage = {
      id: uuid(),
      from: input.from,
      content,
      createdAt: now,
      updatedAt: now,
      readBy: [input.from],
      type: 'text',
    }

    if (this.useCollections()) {
      const row = { ...msg, deletedAt: null } as unknown as IMessageRow
      await this.repository.insertOne(row)
      await this.mirrorInsertToLegacy(msg)
    } else {
      await atomicPushMessage(msg)
    }
    return msg
  }

  public async markAsRead(messageIds: string[], userId: string): Promise<number> {
    if (!Array.isArray(messageIds) || messageIds.length === 0) return 0

    const validIds = Array.from(
      new Set(
        messageIds
          .filter((messageId): messageId is string => typeof messageId === 'string')
          .map((messageId) => messageId.trim())
          .filter((messageId) => messageId.length > 0 && !messageId.startsWith('temp-')),
      ),
    )

    if (!validIds.length) return 0

    if (this.useCollections()) {
      let updated = 0
      for (const id of validIds) {
        const row = await this.repository.findById(id)
        if (!row) continue
        if (row.readBy?.includes(userId)) continue
        await this.repository.updateOne(id, {
          $addToSet: { readBy: userId },
          $set: { updatedAt: new Date().toISOString() },
        } as never)
        updated += 1
      }
      // Reverse-mirror using the existing atomic op so both collections match
      if (updated > 0) await atomicMarkRead(validIds, userId).catch(() => 0)
      return updated
    }

    return atomicMarkRead(validIds, userId)
  }

  public async deleteMessage(
    messageId: string,
    requestingUserId: string,
    requestingUserRole: string,
  ): Promise<IMessage | null> {
    if (this.useCollections()) {
      const row = await this.repository.findById(messageId)
      if (!row || row.deletedAt) return null
      const isAdmin = requestingUserRole === 'admin'
      const isOwner = requestingUserId === row.from
      if (!isAdmin && !isOwner) throw new Error('Forbidden')
      const now = new Date().toISOString()
      await this.repository.updateOne(messageId, {
        $set: { deletedAt: now, updatedAt: now },
      } as never)
      // Reverse-mirror
      await atomicDeleteMessage(messageId, requestingUserId, requestingUserRole).catch(() => null)
      return { ...row, deletedAt: now, updatedAt: now }
    }
    return atomicDeleteMessage(messageId, requestingUserId, requestingUserRole)
  }

  public async getUnreadCount(userId: string): Promise<number> {
    if (this.useCollections()) {
      const rows = await this.repository.findMany({} as never)
      return rows.filter((m) => !m.deletedAt && !(m.readBy ?? []).includes(userId)).length
    }
    const db = await readData()
    const all = (db.messages ?? []).filter((m) => !m.deletedAt)
    return all.filter((m) => !(m.readBy ?? []).includes(userId)).length
  }

  private stripDeletedAt(row: IMessageRow): IMessage {
    if (row.deletedAt) {
      // soft-deleted rows are filtered by BaseRepository's default soft-delete
      // filter; this is a defensive strip if any sneak through.
      return { ...(row as IMessage), deletedAt: row.deletedAt ?? undefined }
    }
    const { deletedAt: _deletedAt, ...rest } = row as IMessageRow
    void _deletedAt
    return rest as IMessage
  }

  /**
   * Reverse shadow write. Keeps the legacy `datastore.appdata` document
   * in step with the v2 write so `useCollections=false` is a one-line
   * rollback. Uses the existing `atomicPushMessage` so the write is a
   * $push on a single field, not a whole-document rewrite.
   */
  private async mirrorInsertToLegacy(message: IMessage): Promise<void> {
    try {
      await atomicPushMessage(message)
    } catch (error) {
      console.error('[MessageService] Reverse mirror to legacy failed (v2 write still succeeded):', error)
    }
  }
}

export const messageService: MessageService = new MessageService()
