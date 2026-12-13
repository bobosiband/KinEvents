import type { IIndexSpec, ISoftDeletable } from './BaseRepository'
import { BaseRepository } from './BaseRepository'

/**
 * One-time PIN setup codes. `codeHash` is a bcrypt hash of the 6-digit
 * code the admin receives by email. The row is deleted by Mongo TTL
 * 10 minutes after `expireAt` (Date). `consumedAt` is set the moment a
 * code is used so a second confirm fails even if the TTL hasn't fired.
 */
export interface IPinSetupCodeRow extends ISoftDeletable {
  id: string
  userId: string
  codeHash: string
  expiresAt: string
  expireAt: Date
  consumedAt?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export class PinSetupCodeRepository extends BaseRepository<IPinSetupCodeRow> {
  protected readonly collectionName: string = 'pinSetupCodes'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { userId: 1, consumedAt: 1 }, options: { name: 'pinsetup_user_consumed' } },
    { spec: { expireAt: 1 }, options: { name: 'pinsetup_ttl', expireAfterSeconds: 0 } },
    { spec: { deletedAt: 1 }, options: { name: 'pinsetup_deleted_at' } },
  ]
}
