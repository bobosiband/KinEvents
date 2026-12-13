import { createHmac, randomUUID } from 'crypto'

import type { VercelRequest } from '@vercel/node'

import { env } from '../config/env'
import { readData, persistData } from '../config/db'
import { featureFlags } from '../config/FeatureFlags'
import { MongoConnection } from '../db/MongoConnection'
import { AuthAttemptRepository, type IAuthAttempt } from '../db/AuthAttemptRepository'
import type { AuthAuditAction, AuthFailureReason, IAuthAuditEntry } from '../interfaces/auth.interface'

export type AuthAttemptPrefix = 'login' | 'request_access'

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase()
}

export function maskEmail(email: string): string {
  const normalized = normalizeEmail(email)
  const atIndex = normalized.indexOf('@')
  if (atIndex <= 0 || atIndex === normalized.length - 1) return '•••'
  const local = normalized.slice(0, atIndex)
  const domain = normalized.slice(atIndex + 1)
  return `${local[0]}•••@${domain}`
}

function emailKeyFor(email: string): string {
  const secret = env.AUTH_THROTTLE_SECRET || env.JWT_SECRET
  return createHmac('sha256', secret).update(normalizeEmail(email)).digest('hex')
}

export function getClientIp(req: VercelRequest): string | undefined {
  const forwarded = req.headers['x-forwarded-for']
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded
  if (value) {
    const firstHop = value.split(',')[0]?.trim()
    if (firstHop) return firstHop
  }
  return req.socket?.remoteAddress ?? undefined
}

const AUTH_AUDIT_ACTIONS: ReadonlySet<AuthAuditAction> = new Set<AuthAuditAction>([
  'login.success',
  'login.failure',
  'login.blocked',
  'login.pin.challenge',
  'request_access.success',
  'request_access.blocked',
])

function isAuthAuditAction(action: string): action is AuthAuditAction {
  return AUTH_AUDIT_ACTIONS.has(action as AuthAuditAction)
}

function retentionWindowMs(): number {
  const configuredMs = env.AUTH_AUDIT_RETENTION_HOURS * 60 * 60 * 1000
  const minimumMs = env.LOGIN_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000
  return Math.max(configuredMs, minimumMs)
}

function pruneStaleAuthEntries(auditLogs: IAuthAuditEntry[]): IAuthAuditEntry[] {
  const cutoffMs = Date.now() - retentionWindowMs()
  return auditLogs.filter((entry) => {
    if (!isAuthAuditAction(entry.action)) return true
    const time = Date.parse(entry.timestamp)
    return Number.isFinite(time) && time >= cutoffMs
  })
}

interface RecordAuthAttemptInput {
  action: AuthAuditAction
  actorId: string | null
  email: string
  ip?: string
  reason?: AuthFailureReason
}

const PERSISTED_ACTIONS: ReadonlySet<AuthAuditAction> = new Set<AuthAuditAction>([
  'login.failure',
  'login.blocked',
  'request_access.success',
  'request_access.blocked',
])

const COUNTABLE_ACTIONS: Record<AuthAttemptPrefix, readonly AuthAuditAction[]> = {
  login: ['login.failure', 'login.blocked'],
  request_access: ['request_access.success', 'request_access.blocked'],
}

function isWithinWindow(timestamp: string, sinceMs: number): boolean {
  const time = Date.parse(timestamp)
  return Number.isFinite(time) && time >= sinceMs
}

/**
 * Sixth of ten data-split migrations. Auth throttle is now dual-mode:
 *
 * - `useCollections === false` → legacy path: appends to the shared
 *   `auditLogs` array in the single `datastore.appdata` document via
 *   `persistData`, with inline pruning.
 * - `useCollections === true` → v2 primary. Writes a single row to
 *   `kinevents_v2.authAttempts` via `AuthAttemptRepository`. The
 *   Mongo TTL index on `expireAt` prunes stale rows, so the
 *   in-service pruning pass only runs on the legacy mirror. Rows
 *   also go into legacy `auditLogs` via a reverse mirror so
 *   `useCollections=false` is a one-line rollback.
 */
export class AuthThrottleService {
  private readonly repository: AuthAttemptRepository
  private readonly useCollectionsOverride: boolean | undefined

  public constructor(options: { repository?: AuthAttemptRepository; useCollectionsOverride?: boolean } = {}) {
    this.repository = options.repository ?? new AuthAttemptRepository(MongoConnection.get())
    this.useCollectionsOverride = options.useCollectionsOverride
  }

  private useCollections(): boolean {
    return this.useCollectionsOverride ?? featureFlags.useCollections
  }

  public async record(input: RecordAuthAttemptInput): Promise<void> {
    if (!PERSISTED_ACTIONS.has(input.action)) return

    const now = new Date()
    const expireAt = new Date(now.getTime() + retentionWindowMs())
    const emailKey = emailKeyFor(input.email)
    const emailHint = maskEmail(input.email)
    const timestamp = now.toISOString()

    const entry: IAuthAuditEntry = {
      id: randomUUID(),
      action: input.action,
      actorId: input.actorId,
      emailHint,
      emailKey,
      ip: input.ip,
      reason: input.reason,
      timestamp,
    }

    if (this.useCollections()) {
      const attempt: IAuthAttempt = {
        id: entry.id,
        action: input.action,
        reason: input.reason,
        actorId: input.actorId,
        emailKey,
        emailHint,
        ipAddress: input.ip,
        createdAt: timestamp,
        updatedAt: timestamp,
        expiresAt: expireAt.toISOString(),
        expireAt,
      }
      await this.repository.insertOne(attempt)
      await this.mirrorAttemptToLegacy(entry)
      return
    }

    const db = await readData()
    db.auditLogs = db.auditLogs ?? []
    db.auditLogs = pruneStaleAuthEntries(db.auditLogs as IAuthAuditEntry[])
    db.auditLogs.push(entry)
    await persistData()
  }

  public async isRateLimited(input: { prefix: AuthAttemptPrefix; email: string; ip?: string }): Promise<boolean> {
    const sinceMs = Date.now() - env.LOGIN_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000
    const sinceIso = new Date(sinceMs).toISOString()
    const countableActions = COUNTABLE_ACTIONS[input.prefix]
    const emailKey = emailKeyFor(input.email)

    if (this.useCollections()) {
      const orClauses: Array<Record<string, unknown>> = [{ emailKey }]
      if (input.ip) orClauses.push({ ipAddress: input.ip })
      const rows = await this.repository.findMany({
        action: { $in: countableActions },
        createdAt: { $gte: sinceIso },
        $or: orClauses,
      } as never)
      return rows.length >= env.LOGIN_RATE_LIMIT_MAX
    }

    const db = await readData()
    const auditLogs = db.auditLogs ?? []
    const matches = (auditLogs as IAuthAuditEntry[]).filter((entry) => {
      if (!countableActions.includes(entry.action)) return false
      if (!isWithinWindow(entry.timestamp, sinceMs)) return false
      const matchesKey = Boolean(entry.emailKey) && entry.emailKey === emailKey
      const matchesIp = Boolean(input.ip) && entry.ip === input.ip
      return matchesKey || matchesIp
    })
    return matches.length >= env.LOGIN_RATE_LIMIT_MAX
  }

  private async mirrorAttemptToLegacy(entry: IAuthAuditEntry): Promise<void> {
    try {
      const db = await readData()
      db.auditLogs = db.auditLogs ?? []
      db.auditLogs = pruneStaleAuthEntries(db.auditLogs as IAuthAuditEntry[])
      db.auditLogs.push(entry)
      await persistData()
    } catch (error) {
      console.error('[AuthThrottle] Reverse mirror of attempt failed:', error)
    }
  }
}

const authThrottleService: AuthThrottleService = new AuthThrottleService()

// Backwards-compatible function exports — handlers call these today.
export async function recordAuthAttempt(input: RecordAuthAttemptInput): Promise<void> {
  return authThrottleService.record(input)
}

export async function isRateLimited(input: { prefix: AuthAttemptPrefix; email: string; ip?: string }): Promise<boolean> {
  return authThrottleService.isRateLimited(input)
}

export { authThrottleService }
