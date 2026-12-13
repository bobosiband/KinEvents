import type { IIndexSpec, ISoftDeletable } from './BaseRepository'
import { BaseRepository } from './BaseRepository'

/**
 * Admin / manager trusted devices. `deviceFingerprintHash` is an HMAC
 * of the raw fingerprint; the raw value is never stored. `expireAt` is
 * the Mongo TTL field (Date type) — the collection drops the row
 * automatically when the 30-day trust window passes.
 */
export interface ITrustedDeviceRow extends ISoftDeletable {
  id: string
  userId: string
  deviceFingerprintHash: string
  label: string
  firstSeenAt: string
  lastSeenAt: string
  expiresAt: string
  expireAt: Date
  revokedAt?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export class TrustedDeviceRepository extends BaseRepository<ITrustedDeviceRow> {
  protected readonly collectionName: string = 'trustedDevices'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { userId: 1, deviceFingerprintHash: 1 }, options: { name: 'device_user_fp' } },
    { spec: { userId: 1 }, options: { name: 'device_user' } },
    { spec: { expireAt: 1 }, options: { name: 'device_ttl', expireAfterSeconds: 0 } },
    { spec: { deletedAt: 1 }, options: { name: 'device_deleted_at' } },
  ]
}
