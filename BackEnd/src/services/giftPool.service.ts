import { randomUUID } from 'crypto'

import { readData, persistData } from '../config/db'
import { featureFlags } from '../config/FeatureFlags'
import { MongoConnection } from '../db/MongoConnection'
import { GiftPoolRepository, type IGiftPoolRow } from '../db/GiftPoolRepository'
import { GiftContributionRepository, type IGiftContributionRow } from '../db/GiftContributionRepository'
import type { IGiftPool, IGiftContribution } from '../interfaces/gift.interface'
import type { INotification } from '../interfaces/notification.interface'
import type { IUser } from '../interfaces/user.interface'
import { notificationService } from './notification.service'

export interface GiftPoolStatus {
  pool: IGiftPool
  contributions: IGiftContribution[]
  totalRaised: number
  contributorIds: string[]
  nonContributors: IUser[]
}

export interface IGiftPoolServiceOptions {
  readonly poolRepository?: GiftPoolRepository
  readonly contributionRepository?: GiftContributionRepository
  readonly useCollectionsOverride?: boolean
}

/**
 * Gift pool service. Third of ten data-split migrations.
 *
 * - `useCollections === false` → legacy path via `readData`/`persistData`
 *   against `datastore.appdata`, unchanged.
 * - `useCollections === true` → v2 primary. Pool writes go to
 *   `kinevents_v2.giftPools`, contribution writes go to
 *   `kinevents_v2.giftContributions`. Each write is a single
 *   `insertOne`/`$set` instead of a whole-document rewrite. The
 *   legacy document is reverse-mirrored via `persistData` so flipping
 *   the flag off still rolls back.
 *
 * Contributions were a top data-loss risk per the brief — losing one
 * costs real money. The write path is now one atomic insert per
 * contribution row into its own collection.
 */
export class GiftPoolService {
  private readonly poolRepository: GiftPoolRepository
  private readonly contributionRepository: GiftContributionRepository
  private readonly useCollectionsOverride: boolean | undefined

  public constructor(options: IGiftPoolServiceOptions = {}) {
    const conn = MongoConnection.get
    this.poolRepository = options.poolRepository ?? new GiftPoolRepository(conn())
    this.contributionRepository = options.contributionRepository ?? new GiftContributionRepository(conn())
    this.useCollectionsOverride = options.useCollectionsOverride
  }

  private useCollections(): boolean {
    return this.useCollectionsOverride ?? featureFlags.useCollections
  }

  public async createPool(input: {
    eventId: string
    birthdayUserId: string
    targetAmount?: number
    currency?: string
    createdBy: string
  }): Promise<IGiftPool> {
    if (this.useCollections()) {
      const existing = await this.poolRepository.findOne({ eventId: input.eventId } as never)
      if (existing) throw new Error('A gift pool already exists for this event')
    } else {
      const db = await readData()
      const existing = db.giftPools.find((p) => p.eventId === input.eventId)
      if (existing) throw new Error('A gift pool already exists for this event')
    }

    const now = new Date().toISOString()
    const pool: IGiftPool = {
      id: randomUUID(),
      eventId: input.eventId,
      birthdayUserId: input.birthdayUserId,
      targetAmount: input.targetAmount,
      currency: input.currency || 'AUD',
      status: 'open',
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    }

    if (this.useCollections()) {
      const row = { ...pool, deletedAt: null } as IGiftPoolRow
      await this.poolRepository.insertOne(row)
      await this.mirrorPoolToLegacy(pool)
    } else {
      const db = await readData()
      db.giftPools.push(pool)
      await persistData()
    }
    return pool
  }

  public async getPoolByEvent(eventId: string): Promise<IGiftPool | null> {
    if (this.useCollections()) {
      return this.poolRepository.findOne({ eventId } as never)
    }
    const db = await readData()
    return db.giftPools.find((p) => p.eventId === eventId) ?? null
  }

  public async getPoolById(poolId: string): Promise<IGiftPool | null> {
    if (this.useCollections()) {
      return this.poolRepository.findById(poolId)
    }
    const db = await readData()
    return db.giftPools.find((p) => p.id === poolId) ?? null
  }

  public async addContribution(input: {
    poolId: string
    paidBy: string
    onBehalfOf: string[]
    amount: number
    paymentMethod?: string
    reference?: string
    note?: string
    wishlistItemId?: string
  }): Promise<IGiftContribution> {
    const pool = await this.requirePool(input.poolId)
    if (pool.status === 'closed') throw new Error('This gift pool is closed')
    if (input.amount <= 0) throw new Error('Amount must be greater than zero')
    if (input.onBehalfOf.includes(pool.birthdayUserId) || input.paidBy === pool.birthdayUserId) {
      throw new Error('The birthday person cannot contribute to their own pool')
    }

    const onBehalfOf = [...new Set([input.paidBy, ...input.onBehalfOf])]
    const now = new Date().toISOString()
    const contribution: IGiftContribution = {
      id: randomUUID(),
      poolId: input.poolId,
      paidBy: input.paidBy,
      onBehalfOf,
      amount: input.amount,
      paymentMethod: input.paymentMethod as IGiftContribution['paymentMethod'],
      reference: input.reference,
      note: input.note,
      createdAt: now,
      status: 'PENDING_VERIFICATION',
      submittedAt: now,
      wishlistItemId: input.wishlistItemId,
    }

    await this.insertContribution(contribution)
    await this.touchPool(input.poolId, now)
    return contribution
  }

  public async recordContribution(input: {
    poolId: string
    paidBy: string
    recordedBy: string
    onBehalfOf?: string[]
    amount: number
    paymentMethod?: string
    reference?: string
    note?: string
    wishlistItemId?: string
  }): Promise<IGiftContribution> {
    const pool = await this.requirePool(input.poolId)
    if (pool.status === 'closed') throw new Error('This gift pool is closed')
    if (input.amount <= 0) throw new Error('Amount must be greater than zero')

    const db = await readData()
    const payer = db.users.find((u) => u.id === input.paidBy)
    if (!payer || payer.accessStatus !== 'approved') {
      throw new Error('Payer must be an approved family member')
    }

    const onBehalfOf = [...new Set([input.paidBy, ...(input.onBehalfOf ?? [])])]
    if (input.paidBy === pool.birthdayUserId || onBehalfOf.includes(pool.birthdayUserId)) {
      throw new Error('The birthday person cannot contribute to their own pool')
    }

    const now = new Date().toISOString()
    const contribution: IGiftContribution = {
      id: randomUUID(),
      poolId: input.poolId,
      paidBy: input.paidBy,
      onBehalfOf,
      amount: input.amount,
      paymentMethod: input.paymentMethod as IGiftContribution['paymentMethod'],
      reference: input.reference,
      note: input.note,
      createdAt: now,
      status: 'CONFIRMED',
      submittedAt: now,
      recordedBy: input.recordedBy,
      verifiedBy: input.recordedBy,
      verifiedAt: now,
      wishlistItemId: input.wishlistItemId,
    }

    await this.insertContribution(contribution)
    await this.touchPool(input.poolId, now)
    await this.pushAuditLog({
      action: 'contribution.recorded',
      actorId: input.recordedBy,
      contributionId: contribution.id,
      poolId: contribution.poolId,
      timestamp: now,
    })

    try {
      await notificationService.createNotification({
        type: 'contribution_verified',
        recipientId: contribution.paidBy,
        payload: { amount: String(contribution.amount), poolId: contribution.poolId },
      })
    } catch (err) {
      // ignore notify failures
    }

    return contribution
  }

  public async getPoolStatus(poolId: string): Promise<GiftPoolStatus> {
    const pool = await this.requirePool(poolId)
    const contributions = await this.contributionsForPool(poolId)
    const contributorIds = [...new Set(contributions.flatMap((c) => c.onBehalfOf))]
    const totalRaised = contributions
      .filter((c) => c.status === 'CONFIRMED')
      .reduce((sum, c) => sum + c.amount, 0)
    const db = await readData()
    const nonContributors = db.users.filter(
      (u) => u.accessStatus === 'approved' && u.id !== pool.birthdayUserId && !contributorIds.includes(u.id),
    )
    return { pool, contributions, totalRaised, contributorIds, nonContributors }
  }

  public async getContributionById(contributionId: string): Promise<IGiftContribution | null> {
    if (this.useCollections()) {
      return this.contributionRepository.findById(contributionId)
    }
    const db = await readData()
    return db.giftContributions.find((c) => c.id === contributionId) ?? null
  }

  public async listPendingContributions(poolId?: string): Promise<IGiftContribution[]> {
    if (this.useCollections()) {
      const filter: Record<string, unknown> = { status: 'PENDING_VERIFICATION' }
      if (poolId && poolId.trim().length > 0) filter.poolId = poolId
      const rows = await this.contributionRepository.findMany(filter as never)
      return rows.map((row) => this.stripDeletedAt(row))
    }
    const db = await readData()
    let items = db.giftContributions.filter((c) => c.status === 'PENDING_VERIFICATION')
    if (poolId && poolId.trim().length > 0) items = items.filter((c) => c.poolId === poolId)
    return items
  }

  public async approveContribution(contributionId: string, adminUserId: string): Promise<IGiftContribution> {
    const now = new Date().toISOString()
    const contribution = await this.requireContribution(contributionId)
    if (contribution.status === 'CONFIRMED') throw new Error('Contribution already confirmed')

    const updated: IGiftContribution = {
      ...contribution,
      status: 'CONFIRMED',
      verifiedBy: adminUserId,
      verifiedAt: now,
    }
    await this.updateContribution(contributionId, {
      status: 'CONFIRMED',
      verifiedBy: adminUserId,
      verifiedAt: now,
    })
    await this.touchPool(contribution.poolId, now)
    await this.pushAuditLog({
      action: 'contribution.approved',
      actorId: adminUserId,
      contributionId,
      poolId: contribution.poolId,
      timestamp: now,
    })

    try {
      await notificationService.createNotification({
        type: 'contribution_verified',
        recipientId: contribution.paidBy,
        payload: { amount: String(contribution.amount), poolId: contribution.poolId },
      })
    } catch (err) {
      // ignore
    }
    return updated
  }

  public async rejectContribution(
    contributionId: string,
    adminUserId: string,
    reason?: string,
  ): Promise<IGiftContribution> {
    const now = new Date().toISOString()
    const contribution = await this.requireContribution(contributionId)
    if (contribution.status === 'REJECTED') throw new Error('Contribution already rejected')

    const trimmedReason = reason?.trim() || undefined
    const updated: IGiftContribution = {
      ...contribution,
      status: 'REJECTED',
      rejectedBy: adminUserId,
      rejectedAt: now,
      rejectionReason: trimmedReason,
    }
    await this.updateContribution(contributionId, {
      status: 'REJECTED',
      rejectedBy: adminUserId,
      rejectedAt: now,
      rejectionReason: trimmedReason,
    })
    await this.touchPool(contribution.poolId, now)
    await this.pushAuditLog({
      action: 'contribution.rejected',
      actorId: adminUserId,
      contributionId,
      poolId: contribution.poolId,
      reason: trimmedReason,
      timestamp: now,
    })

    try {
      await notificationService.createNotification({
        type: 'contribution_rejected',
        recipientId: contribution.paidBy,
        payload: {
          amount: String(contribution.amount),
          poolId: contribution.poolId,
          reason: trimmedReason ?? '',
        },
      })
    } catch (err) {
      // ignore
    }
    return updated
  }

  public async closePool(poolId: string, closedBy?: string): Promise<IGiftPool> {
    const pool = await this.requirePool(poolId)
    const now = new Date().toISOString()
    const patch: Record<string, unknown> = { status: 'closed', closedAt: now, updatedAt: now }
    if (closedBy) patch.closedBy = closedBy
    await this.updatePool(poolId, patch)
    await this.pushAuditLog({
      action: 'gift_pool.closed',
      actorId: closedBy ?? null,
      poolId,
      timestamp: now,
    })
    return { ...pool, ...patch } as IGiftPool
  }

  public async reopenPool(poolId: string, reopenedBy: string, reason?: string): Promise<IGiftPool> {
    const pool = await this.requirePool(poolId)
    if (pool.status !== 'closed') throw new Error('Pool is already open')
    const now = new Date().toISOString()
    const patch: Record<string, unknown> = {
      status: 'open',
      reopenedAt: now,
      reopenedBy,
      updatedAt: now,
    }
    const trimmedReason = reason?.trim()
    if (trimmedReason) patch.reopenReason = trimmedReason
    await this.updatePool(poolId, patch)
    await this.pushAuditLog({
      action: 'gift_pool.reopened',
      actorId: reopenedBy,
      poolId,
      reason: trimmedReason,
      timestamp: now,
    })
    return { ...pool, ...patch } as IGiftPool
  }

  public async generateGiftPoolReminders(poolId: string): Promise<INotification[]> {
    const pool = await this.requirePool(poolId)
    const db = await readData()
    const birthdayUser = db.users.find((u) => u.id === pool.birthdayUserId)
    if (!birthdayUser) throw new Error('Birthday user not found')

    const contributions = await this.contributionsForPool(poolId)
    const contributorIds = [...new Set(contributions.flatMap((c) => c.onBehalfOf))]
    const nonContributors = db.users.filter(
      (u) => u.accessStatus === 'approved' && u.id !== pool.birthdayUserId && !contributorIds.includes(u.id),
    )

    const notifications: INotification[] = []
    for (const recipient of nonContributors) {
      try {
        const notification = await notificationService.createNotification({
          type: 'gift_pool_reminder',
          recipientId: recipient.id,
          payload: {
            poolId: pool.id,
            birthdayUserId: birthdayUser.id,
            name: birthdayUser.name,
            birthdayPersonName: birthdayUser.name,
          },
        })
        notifications.push(notification)
      } catch (error) {
        console.error(`[GiftPoolService] Gift pool reminder failed for ${recipient.id}:`, error)
      }
    }
    return notifications
  }

  public async confirmReceived(
    poolId: string,
    confirmedBy: string,
    giftDescription?: string,
  ): Promise<IGiftPool> {
    const pool = await this.requirePool(poolId)
    if (pool.receivedAt) throw new Error('Gift receipt already confirmed')
    const now = new Date().toISOString()
    const patch: Record<string, unknown> = {
      receivedAt: now,
      confirmedBy,
      status: 'closed',
      closedAt: now,
      closedBy: confirmedBy,
      updatedAt: now,
    }
    const trimmedDescription = giftDescription?.trim()
    if (trimmedDescription) patch.giftDescription = trimmedDescription
    await this.updatePool(poolId, patch)
    await this.pushAuditLog({
      action: 'gift_pool.confirm_received',
      actorId: confirmedBy,
      poolId,
      timestamp: now,
    })
    return { ...pool, ...patch } as IGiftPool
  }

  public async listPools(): Promise<IGiftPool[]> {
    if (this.useCollections()) {
      const rows = await this.poolRepository.findMany({} as never)
      return rows.map((row) => this.stripDeletedAt(row) as IGiftPool)
    }
    const db = await readData()
    return db.giftPools
  }

  public async deleteContribution(
    contributionId: string,
    requestingUserId: string,
    isAdmin: boolean,
  ): Promise<boolean> {
    const contribution = await this.getContributionById(contributionId)
    if (!contribution) return false
    if (!isAdmin && contribution.paidBy !== requestingUserId) {
      throw new Error('Forbidden')
    }

    if (this.useCollections()) {
      await this.contributionRepository.softDelete(contributionId)
      // reverse mirror: remove from legacy array
      try {
        const db = await readData()
        const idx = db.giftContributions.findIndex((c) => c.id === contributionId)
        if (idx >= 0) {
          db.giftContributions.splice(idx, 1)
          await persistData()
        }
      } catch (error) {
        console.error('[GiftPoolService] Mirror of contribution deletion failed:', error)
      }
      return true
    }
    const db = await readData()
    const idx = db.giftContributions.findIndex((c) => c.id === contributionId)
    if (idx < 0) return false
    db.giftContributions.splice(idx, 1)
    await persistData()
    return true
  }

  private async requirePool(poolId: string): Promise<IGiftPool> {
    const pool = await this.getPoolById(poolId)
    if (!pool) throw new Error('Gift pool not found')
    return pool
  }

  private async requireContribution(contributionId: string): Promise<IGiftContribution> {
    const contribution = await this.getContributionById(contributionId)
    if (!contribution) throw new Error('Contribution not found')
    return contribution
  }

  private async contributionsForPool(poolId: string): Promise<IGiftContribution[]> {
    if (this.useCollections()) {
      const rows = await this.contributionRepository.findMany({ poolId } as never)
      return rows.map((row) => this.stripDeletedAt(row))
    }
    const db = await readData()
    return db.giftContributions.filter((c) => c.poolId === poolId)
  }

  private async insertContribution(contribution: IGiftContribution): Promise<void> {
    if (this.useCollections()) {
      const row = { ...contribution, deletedAt: null } as unknown as IGiftContributionRow
      await this.contributionRepository.insertOne(row)
      await this.mirrorContributionToLegacy(contribution)
      return
    }
    const db = await readData()
    db.giftContributions.push(contribution)
    await persistData()
  }

  private async updateContribution(
    contributionId: string,
    patch: Record<string, unknown>,
  ): Promise<void> {
    if (this.useCollections()) {
      await this.contributionRepository.updateOne(contributionId, { $set: patch } as never)
      try {
        const db = await readData()
        const row = db.giftContributions.find((c) => c.id === contributionId)
        if (row) {
          Object.assign(row, patch)
          await persistData()
        }
      } catch (error) {
        console.error('[GiftPoolService] Mirror of contribution update failed:', error)
      }
      return
    }
    const db = await readData()
    const row = db.giftContributions.find((c) => c.id === contributionId)
    if (!row) throw new Error('Contribution not found')
    Object.assign(row, patch)
    await persistData()
  }

  private async updatePool(poolId: string, patch: Record<string, unknown>): Promise<void> {
    if (this.useCollections()) {
      await this.poolRepository.updateOne(poolId, { $set: patch } as never)
      try {
        const db = await readData()
        const pool = db.giftPools.find((p) => p.id === poolId)
        if (pool) {
          Object.assign(pool, patch)
          await persistData()
        }
      } catch (error) {
        console.error('[GiftPoolService] Mirror of pool update failed:', error)
      }
      return
    }
    const db = await readData()
    const pool = db.giftPools.find((p) => p.id === poolId)
    if (!pool) throw new Error('Gift pool not found')
    Object.assign(pool, patch)
    await persistData()
  }

  private async touchPool(poolId: string, now: string): Promise<void> {
    await this.updatePool(poolId, { updatedAt: now })
  }

  private async pushAuditLog(entry: {
    action: string
    actorId: string | null
    poolId?: string
    contributionId?: string
    reason?: string
    timestamp: string
  }): Promise<void> {
    try {
      const db = await readData()
      db.auditLogs.push({ id: randomUUID(), ...entry } as never)
      await persistData()
    } catch (error) {
      console.error('[GiftPoolService] Audit log persist failed:', error)
    }
  }

  private async mirrorPoolToLegacy(pool: IGiftPool): Promise<void> {
    try {
      const db = await readData()
      const idx = db.giftPools.findIndex((p) => p.id === pool.id)
      if (idx >= 0) db.giftPools[idx] = { ...db.giftPools[idx], ...pool }
      else db.giftPools.push(pool)
      await persistData()
    } catch (error) {
      console.error('[GiftPoolService] Reverse mirror of pool failed:', error)
    }
  }

  private async mirrorContributionToLegacy(contribution: IGiftContribution): Promise<void> {
    try {
      const db = await readData()
      const idx = db.giftContributions.findIndex((c) => c.id === contribution.id)
      if (idx >= 0) db.giftContributions[idx] = { ...db.giftContributions[idx], ...contribution }
      else db.giftContributions.push(contribution)
      await persistData()
    } catch (error) {
      console.error('[GiftPoolService] Reverse mirror of contribution failed:', error)
    }
  }

  private stripDeletedAt<T extends { deletedAt?: string | null }>(row: T): T {
    if (!row.deletedAt) return row
    const { deletedAt: _deletedAt, ...rest } = row
    void _deletedAt
    return rest as T
  }
}

export const giftPoolService: GiftPoolService = new GiftPoolService()
