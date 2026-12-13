import { randomUUID } from 'crypto'

import jwt from 'jsonwebtoken'

import { env } from '../config/env'
import { readData, persistData } from '../config/db'
import { featureFlags } from '../config/FeatureFlags'
import { ROLE_CAPABILITIES, USER_ROLES } from '../constants/roles'
import { MongoConnection } from '../db/MongoConnection'
import { AccessRequestRepository, type IAccessRequestRow } from '../db/AccessRequestRepository'
import { UserRepository, type IUserRow } from '../db/UserRepository'
import type { IAccessRequest } from '../interfaces/auth.interface'
import type { IUser } from '../interfaces/user.interface'
import { notificationDispatcher } from './notification-dispatcher.service'
import { notificationService } from './notification.service'
import { OwnerPolicy } from '../auth/OwnerPolicy'

export interface RequestAccessInput {
  name: string
  email: string
  message?: string
}

export interface IAuthServiceOptions {
  readonly userRepository?: UserRepository
  readonly accessRequestRepository?: AccessRequestRepository
  readonly useCollectionsOverride?: boolean
}

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase()
}

/**
 * Increments a user's `tokenVersion`, invalidating every previously
 * issued token for them on the next `withAuth` check. Caller is
 * responsible for persisting after mutating the user record.
 */
export function bumpTokenVersion(user: IUser): void {
  user.tokenVersion = (user.tokenVersion ?? 0) + 1
}

/**
 * Auth service. Fifth of ten data-split migrations. Dual-mode while
 * the rollout is in flight:
 *
 * - `useCollections === false` → legacy path unchanged. Writes to
 *   `datastore.appdata.users` and `.accessRequests` via `readData` +
 *   `persistData`.
 * - `useCollections === true` → v2 primary. Users land in
 *   `kinevents_v2.users` via `UserRepository`, access requests in
 *   `kinevents_v2.accessRequests` via `AccessRequestRepository`.
 *   Each write is a targeted `insertOne` / `$set` on one row — never
 *   a whole-document rewrite. Legacy is reverse-mirrored so flag
 *   rollback stays a one-liner.
 */
export class AuthService {
  private readonly userRepository: UserRepository
  private readonly accessRequestRepository: AccessRequestRepository
  private readonly useCollectionsOverride: boolean | undefined

  public constructor(options: IAuthServiceOptions = {}) {
    const conn = MongoConnection.get
    this.userRepository = options.userRepository ?? new UserRepository(conn())
    this.accessRequestRepository = options.accessRequestRepository ?? new AccessRequestRepository(conn())
    this.useCollectionsOverride = options.useCollectionsOverride
  }

  private useCollections(): boolean {
    return this.useCollectionsOverride ?? featureFlags.useCollections
  }

  public issueToken(user: IUser): string {
    return jwt.sign({ id: user.id, tokenVersion: user.tokenVersion ?? 0 }, env.JWT_SECRET, { expiresIn: '7d' })
  }

  public async getApprovedUser(email: string): Promise<IUser | null> {
    const normalized = normalizeEmail(email)
    if (this.useCollections()) {
      const row = await this.userRepository.findOne({ email: normalized, accessStatus: 'approved' } as never)
      if (row) return this.stripDeletedAt(row)
      // Fall back to legacy for emails that haven't yet been mirrored — defensive.
    }
    const db = await readData()
    return db.users.find(
      (user) => normalizeEmail(user.email) === normalized && user.accessStatus === 'approved',
    ) ?? null
  }

  public async requestAccess(input: RequestAccessInput): Promise<IAccessRequest> {
    const normalized = normalizeEmail(input.email)
    const now = new Date().toISOString()

    if (this.useCollections()) {
      const existing = await this.accessRequestRepository.findOne({
        email: normalized,
        status: 'pending',
      } as never)
      if (existing) return this.stripDeletedAt(existing)
    } else {
      const db = await readData()
      const existing = db.accessRequests.find(
        (request) => normalizeEmail(request.email) === normalized && request.status === 'pending',
      )
      if (existing) return existing
    }

    const request: IAccessRequest = {
      id: randomUUID(),
      name: input.name,
      email: input.email,
      message: input.message,
      status: 'pending',
      requestedAt: now,
    }

    if (this.useCollections()) {
      const row = { ...request, deletedAt: null } as unknown as IAccessRequestRow
      await this.accessRequestRepository.insertOne(row)
      await this.mirrorAccessRequestToLegacy(request)
    } else {
      const db = await readData()
      db.accessRequests.push(request)
      await persistData()
    }

    await notificationDispatcher.onAccessRequested(request)
    return request
  }

  public async approveAccess(accessRequestId: string, resolvedBy: string = 'system'): Promise<{ request: IAccessRequest; user: IUser }> {
    const now = new Date().toISOString()
    let request: IAccessRequest | null
    if (this.useCollections()) {
      request = await this.accessRequestRepository.findById(accessRequestId)
    } else {
      const db = await readData()
      request = db.accessRequests.find((item) => item.id === accessRequestId) ?? null
    }
    if (!request) throw new Error('Access request not found')

    const approved: IAccessRequest = {
      ...request,
      status: 'approved',
      resolvedAt: now,
      resolvedBy,
    }

    const normalized = normalizeEmail(approved.email)
    let user: IUser
    let isNewUser: boolean

    const db = await readData()
    let existingLegacyUser = db.users.find((u) => normalizeEmail(u.email) === normalized)
    let existingV2User: IUserRow | null = null
    if (this.useCollections()) {
      existingV2User = await this.userRepository.findOne({ email: normalized } as never)
    }
    const existingUser = existingV2User ?? existingLegacyUser ?? null
    isNewUser = !existingUser

    if (existingUser) {
      user = {
        ...existingUser,
        name: approved.name,
        accessStatus: 'approved',
        role: USER_ROLES.MEMBER,
        capabilities: [...ROLE_CAPABILITIES.member],
        updatedAt: now,
      }
      if (this.useCollections()) {
        await this.userRepository.updateOne(user.id, {
          $set: {
            name: user.name,
            accessStatus: 'approved',
            role: USER_ROLES.MEMBER,
            capabilities: user.capabilities,
            updatedAt: now,
          },
        } as never)
        await this.mirrorUserToLegacy(user)
      } else {
        // mutate the legacy array row in place
        existingLegacyUser = db.users.find((u) => normalizeEmail(u.email) === normalized)!
        Object.assign(existingLegacyUser, {
          name: approved.name,
          accessStatus: 'approved',
          role: USER_ROLES.MEMBER,
          capabilities: [...ROLE_CAPABILITIES.member],
          updatedAt: now,
        })
      }
    } else {
      user = {
        id: randomUUID(),
        name: approved.name,
        email: approved.email,
        role: USER_ROLES.MEMBER,
        accessStatus: 'approved',
        capabilities: [...ROLE_CAPABILITIES.member],
        notificationPrefs: { level: 'all', channels: ['email', 'whatsapp'] },
        createdAt: now,
        updatedAt: now,
      }
      if (this.useCollections()) {
        const row = { ...user, deletedAt: null } as unknown as IUserRow
        await this.userRepository.insertOne(row)
        await this.mirrorUserToLegacy(user)
      } else {
        db.users.push(user)
      }
    }

    if (this.useCollections()) {
      // Move the request to history: soft-delete on the live row, push a
      // mirror into legacy history (history still lives on `appdata`).
      await this.accessRequestRepository.updateOne(approved.id, {
        $set: { status: 'approved', resolvedAt: now, resolvedBy },
      } as never)
      await this.mirrorApprovalToLegacy(approved)
    } else {
      const requestIndex = db.accessRequests.findIndex((item) => item.id === accessRequestId)
      if (requestIndex >= 0) {
        db.accessRequests[requestIndex] = approved
        db.accessRequests.splice(requestIndex, 1)
      }
      db.accessRequestHistory.push(approved)
      await persistData()
    }

    try {
      notificationService.createNotification({
        type: 'access_approved',
        recipientId: user.id,
        status: 'sent',
        payload: { recipientName: user.name },
      }).catch((error: unknown) => console.error('[AuthService] access_approved notification failed:', error))

      notificationDispatcher.onAccessApproved(user).catch((error: unknown) => console.error('[AuthService] notificationDispatcher.onAccessApproved failed:', error))

      if (isNewUser) {
        notificationDispatcher.onWelcome(user).catch((error: unknown) => console.error('[AuthService] notificationDispatcher.onWelcome failed:', error))
      }
    } catch (error) {
      console.error('[AuthService] Notification dispatch failed:', error)
    }

    return { request: approved, user }
  }

  public async revokeAccess(accessRequestId: string, resolvedBy: string = 'system'): Promise<IAccessRequest> {
    const now = new Date().toISOString()
    let request: IAccessRequest | null
    if (this.useCollections()) {
      request = await this.accessRequestRepository.findById(accessRequestId)
    } else {
      const db = await readData()
      request = db.accessRequests.find((item) => item.id === accessRequestId) ?? null
    }
    if (!request) throw new Error('Access request not found')

    OwnerPolicy.enforceNotTargetingOwner({ email: request.email }, 'revoke')

    const rejected: IAccessRequest = {
      ...request,
      status: 'rejected',
      resolvedAt: now,
      resolvedBy,
    }

    if (this.useCollections()) {
      await this.accessRequestRepository.updateOne(request.id, {
        $set: { status: 'rejected', resolvedAt: now, resolvedBy },
      } as never)
      await this.mirrorRejectionToLegacy(rejected)
    } else {
      const db = await readData()
      const requestIndex = db.accessRequests.findIndex((item) => item.id === accessRequestId)
      if (requestIndex < 0) throw new Error('Access request not found')
      db.accessRequests[requestIndex] = rejected
      db.accessRequests.splice(requestIndex, 1)
      db.accessRequestHistory.push(rejected)
      await persistData()
    }

    try {
      await notificationDispatcher.onAccessRejected(rejected)
    } catch (error) {
      console.error('[AuthService] Notification dispatch failed:', error)
    }

    return rejected
  }

  public async listAccessRequests(): Promise<IAccessRequest[]> {
    if (this.useCollections()) {
      const rows = await this.accessRequestRepository.findMany({ status: 'pending' } as never)
      return rows.map((row) => this.stripDeletedAt(row))
    }
    const db = await readData()
    return db.accessRequests.filter((request) => request.status === 'pending')
  }

  public async listAccessRequestHistory(): Promise<IAccessRequest[]> {
    const db = await readData()
    return db.accessRequestHistory
  }

  public async listApprovedUsers(): Promise<IUser[]> {
    if (this.useCollections()) {
      const rows = await this.userRepository.findMany({ accessStatus: 'approved' } as never)
      return rows.map((row) => this.stripDeletedAt(row))
    }
    const db = await readData()
    return db.users.filter((user) => user.accessStatus === 'approved')
  }

  private stripDeletedAt<T extends { deletedAt?: string | null }>(row: T): T {
    if (!row.deletedAt) return row
    const { deletedAt: _deletedAt, ...rest } = row
    void _deletedAt
    return rest as T
  }

  private async mirrorUserToLegacy(user: IUser): Promise<void> {
    try {
      const db = await readData()
      const idx = db.users.findIndex((u) => u.id === user.id)
      if (idx >= 0) db.users[idx] = { ...db.users[idx], ...user }
      else db.users.push(user)
      await persistData()
    } catch (error) {
      console.error('[AuthService] Reverse mirror of user failed:', error)
    }
  }

  private async mirrorAccessRequestToLegacy(request: IAccessRequest): Promise<void> {
    try {
      const db = await readData()
      const idx = db.accessRequests.findIndex((r) => r.id === request.id)
      if (idx >= 0) db.accessRequests[idx] = { ...db.accessRequests[idx], ...request }
      else db.accessRequests.push(request)
      await persistData()
    } catch (error) {
      console.error('[AuthService] Reverse mirror of access request failed:', error)
    }
  }

  private async mirrorApprovalToLegacy(request: IAccessRequest): Promise<void> {
    try {
      const db = await readData()
      const idx = db.accessRequests.findIndex((r) => r.id === request.id)
      if (idx >= 0) db.accessRequests.splice(idx, 1)
      if (!db.accessRequestHistory.find((r) => r.id === request.id)) {
        db.accessRequestHistory.push(request)
      }
      await persistData()
    } catch (error) {
      console.error('[AuthService] Reverse mirror of approval failed:', error)
    }
  }

  private async mirrorRejectionToLegacy(request: IAccessRequest): Promise<void> {
    try {
      const db = await readData()
      const idx = db.accessRequests.findIndex((r) => r.id === request.id)
      if (idx >= 0) db.accessRequests.splice(idx, 1)
      if (!db.accessRequestHistory.find((r) => r.id === request.id)) {
        db.accessRequestHistory.push(request)
      }
      await persistData()
    } catch (error) {
      console.error('[AuthService] Reverse mirror of rejection failed:', error)
    }
  }
}

export const authService: AuthService = new AuthService()
