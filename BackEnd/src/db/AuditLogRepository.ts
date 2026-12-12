import type { AuditLogEntry } from '../config/db'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IAuditLogRow = AuditLogEntry & ISoftDeletable & { expiresAt?: string }

export class AuditLogRepository extends BaseRepository<IAuditLogRow> {
  protected readonly collectionName: string = 'auditLogs'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { timestamp: -1 }, options: { name: 'audit_recent' } },
    { spec: { action: 1, timestamp: -1 }, options: { name: 'audit_action_recent' } },
    { spec: { actorId: 1 }, options: { name: 'audit_actor' } },
    { spec: { expiresAt: 1 }, options: { name: 'audit_ttl', expireAfterSeconds: 0 } },
    { spec: { deletedAt: 1 }, options: { name: 'audit_deleted_at' } },
  ]
}
