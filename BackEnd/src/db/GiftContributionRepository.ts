import type { IGiftContribution } from '../interfaces/gift.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IGiftContributionRow = IGiftContribution & ISoftDeletable

export class GiftContributionRepository extends BaseRepository<IGiftContributionRow> {
  protected readonly collectionName: string = 'giftContributions'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { poolId: 1, createdAt: -1 }, options: { name: 'contribution_pool_recent' } },
    { spec: { paidBy: 1 }, options: { name: 'contribution_paid_by' } },
    { spec: { status: 1 }, options: { name: 'contribution_status' } },
    { spec: { deletedAt: 1 }, options: { name: 'contribution_deleted_at' } },
  ]
}
