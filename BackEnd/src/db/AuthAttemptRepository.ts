import type { IIndexSpec } from './BaseRepository'
import { BaseRepository } from './BaseRepository'

export type AuthAttemptResult = 'success' | 'failed' | 'locked'

export interface IAuthAttempt {
  id: string
  email: string
  result: AuthAttemptResult
  ipAddress?: string
  createdAt: string
  updatedAt: string
  expiresAt: string
  deletedAt?: string | null
}

/**
 * Rate-limiting row per login attempt. TTL on `expiresAt` so Mongo prunes
 * old attempts for us; the auth throttle only reads failed/locked rows
 * inside the sliding window.
 */
export class AuthAttemptRepository extends BaseRepository<IAuthAttempt> {
  protected readonly collectionName: string = 'authAttempts'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { email: 1, createdAt: -1 }, options: { name: 'authattempt_email_recent' } },
    { spec: { expiresAt: 1 }, options: { name: 'authattempt_ttl', expireAfterSeconds: 0 } },
  ]
}
