import { readData, persistData } from '../config/db'
import { featureFlags } from '../config/FeatureFlags'
import { MongoConnection } from '../db/MongoConnection'
import { NotificationRepository } from '../db/NotificationRepository'

export interface ICleanupServiceOptions {
  readonly notificationRepository?: NotificationRepository
  readonly useCollectionsOverride?: boolean
}

/**
 * Nightly cleanup sweeps. Ninth of ten data-split migrations.
 *
 * - `deleteOldReadNotifications`: when `useCollections=true`, soft-deletes
 *   stale read rows one at a time in the v2 `notifications` collection
 *   (targeted `$set` per row) — never a whole-document rewrite. Legacy
 *   mirror still drops the rows from the shared array so rollback stays
 *   a one-line flag flip.
 * - `deleteOldEmailLogs`, `deleteOldAccessRequestHistory`,
 *   `deleteOldAuditLogs` keep the legacy path — those arrays don't yet
 *   have v2 collections and aren't part of the data-split plan.
 * - `deleteOldEvents` / `deleteOldMessages` remain no-ops (history is
 *   kept forever).
 */
export class CleanupService {
  private static readonly ReadNotificationRetentionDays: number = 30
  private static readonly AccessRequestHistoryRetentionDays: number = 30
  private static readonly EmailLogRetentionDays: number = 30
  private static readonly AuditLogRetentionDays: number = 30
  private static readonly LoginSuccessRetentionDays: number = 7

  private readonly notificationRepository: NotificationRepository
  private readonly useCollectionsOverride: boolean | undefined

  public constructor(options: ICleanupServiceOptions = {}) {
    this.notificationRepository = options.notificationRepository ?? new NotificationRepository(MongoConnection.get())
    this.useCollectionsOverride = options.useCollectionsOverride
  }

  private useCollections(): boolean {
    return this.useCollectionsOverride ?? featureFlags.useCollections
  }

  public async deleteOldReadNotifications(): Promise<number> {
    const cutoff = new Date(Date.now() - CleanupService.ReadNotificationRetentionDays * 24 * 60 * 60 * 1000).toISOString()

    if (this.useCollections()) {
      const rows = await this.notificationRepository.findMany({} as never)
      let deleted = 0
      for (const row of rows) {
        const isRead = Array.isArray(row.readBy) && row.readBy.length > 0
        if (!isRead) continue
        if (row.createdAt > cutoff) continue
        await this.notificationRepository.softDelete(row.id)
        deleted += 1
      }
      if (deleted > 0) await this.mirrorDeletedFromLegacy(cutoff)
      return deleted
    }

    const db = await readData()
    const before = db.notifications.length
    const previousNotifications = [...db.notifications]

    db.notifications = db.notifications.filter((n) => {
      const isRead = Array.isArray(n.readBy) && n.readBy.length > 0
      if (!isRead) return true
      return n.createdAt > cutoff
    })

    const deleted = before - db.notifications.length
    if (deleted > 0) {
      try {
        await persistData()
      } catch (error) {
        db.notifications = previousNotifications
        throw error
      }
    }

    return deleted
  }

  public async deleteOldEvents(): Promise<number> {
    return 0
  }

  public async deleteOldMessages(): Promise<number> {
    return 0
  }

  public async deleteOldEmailLogs(): Promise<number> {
    const db = await readData()
    const cutoff = new Date(Date.now() - CleanupService.EmailLogRetentionDays * 24 * 60 * 60 * 1000).toISOString()
    const before = db.emailLogs.length
    const previousEmailLogs = [...db.emailLogs]

    db.emailLogs = db.emailLogs.filter((log) => log.createdAt > cutoff)

    const deleted = before - db.emailLogs.length
    if (deleted > 0) {
      try {
        await persistData()
      } catch (error) {
        db.emailLogs = previousEmailLogs
        throw error
      }
    }

    return deleted
  }

  public async deleteOldAccessRequestHistory(): Promise<number> {
    const db = await readData()
    const cutoff = new Date(Date.now() - CleanupService.AccessRequestHistoryRetentionDays * 24 * 60 * 60 * 1000).toISOString()
    const before = db.accessRequestHistory.length
    const previousAccessRequestHistory = [...db.accessRequestHistory]

    db.accessRequestHistory = db.accessRequestHistory.filter((entry) => {
      const timestamp = entry.resolvedAt ?? entry.requestedAt
      return timestamp > cutoff
    })

    const deleted = before - db.accessRequestHistory.length
    if (deleted > 0) {
      try {
        await persistData()
      } catch (error) {
        db.accessRequestHistory = previousAccessRequestHistory
        throw error
      }
    }

    return deleted
  }

  public async deleteOldAuditLogs(): Promise<number> {
    const db = await readData()
    const auditLogs = (db.auditLogs ?? []) as { readonly action?: string; readonly timestamp?: string }[]
    const now = Date.now()
    const successCutoff = new Date(now - CleanupService.LoginSuccessRetentionDays * 24 * 60 * 60 * 1000).toISOString()
    const generalCutoff = new Date(now - CleanupService.AuditLogRetentionDays * 24 * 60 * 60 * 1000).toISOString()

    const before = auditLogs.length
    const previous = [...auditLogs]

    const kept = auditLogs.filter((entry) => {
      const ts = entry.timestamp ?? ''
      if (entry.action === 'login.success') return ts > successCutoff
      return ts > generalCutoff
    })

    const deleted = before - kept.length
    if (deleted > 0) {
      db.auditLogs = kept as typeof db.auditLogs
      try {
        await persistData()
      } catch (error) {
        db.auditLogs = previous as typeof db.auditLogs
        throw error
      }
    }
    return deleted
  }

  private async mirrorDeletedFromLegacy(cutoff: string): Promise<void> {
    try {
      const db = await readData()
      db.notifications = db.notifications.filter((n) => {
        const isRead = Array.isArray(n.readBy) && n.readBy.length > 0
        if (!isRead) return true
        return n.createdAt > cutoff
      })
      await persistData()
    } catch (error) {
      console.error('[CleanupService] Mirror of notification cleanup failed:', error)
    }
  }
}

export const cleanupService: CleanupService = new CleanupService()
