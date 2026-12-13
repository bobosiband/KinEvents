import type { IIndexSpec } from './BaseRepository'
import { BaseRepository } from './BaseRepository'

import type { AuthAuditAction, AuthFailureReason } from '../interfaces/auth.interface'

export type AuthAttemptResult = 'success' | 'failed' | 'locked'

export interface IAuthAttempt {
  id: string
  // Mongo TTL field (Date) — row is dropped after the retention window.
  expireAt: Date
  // ISO string mirror for convenient display / tests.
  expiresAt: string
  // One-way HMAC over the normalised email — the throttle match key.
  emailKey: string
  // Display-only masked email for human-readable logs.
  emailHint: string
  // Which endpoint this attempt belongs to.
  action: AuthAuditAction
  reason?: AuthFailureReason
  ipAddress?: string
  actorId?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
  // Legacy coarse-grained result; kept for back-compat with any consumer
  // still reading the pre-migration shape.
  result?: AuthAttemptResult
  email?: string
}

/**
 * Auth throttle collection. One row per persisted auth attempt
 * (failure/blocked). Mongo TTL on `expireAt` prunes stale rows; the
 * sliding-window rate limiter reads rows inside the retention window.
 *
 * `emailKey` is HMAC-SHA256 over the normalised email so the same
 * address matches across requests without the row carrying the raw
 * address.
 */
export class AuthAttemptRepository extends BaseRepository<IAuthAttempt> {
  protected readonly collectionName: string = 'authAttempts'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { emailKey: 1, createdAt: -1 }, options: { name: 'authattempt_emailkey_recent' } },
    { spec: { ipAddress: 1, createdAt: -1 }, options: { name: 'authattempt_ip_recent' } },
    { spec: { email: 1, createdAt: -1 }, options: { name: 'authattempt_email_recent' } },
    { spec: { expireAt: 1 }, options: { name: 'authattempt_ttl', expireAfterSeconds: 0 } },
  ]
}
