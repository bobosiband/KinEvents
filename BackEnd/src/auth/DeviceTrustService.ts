import { createHash, createHmac, randomUUID } from 'crypto'

import { MongoConnection } from '../db/MongoConnection'
import { TrustedDeviceRepository, type ITrustedDeviceRow } from '../db/TrustedDeviceRepository'
import { env } from '../config/env'

export interface ITrustedDevice {
  readonly id: string
  readonly userId: string
  readonly deviceFingerprint: string
  readonly label: string
  readonly firstSeenAt: string
  readonly lastSeenAt: string
  readonly expiresAt: string
  readonly revokedAt?: string | null
}

/**
 * Tracks the admin/manager devices we've seen before, backed by the
 * `trustedDevices` Mongo collection (TTL index on `expireAt`). The raw
 * device fingerprint is never stored — we keep an HMAC keyed by
 * JWT_SECRET so a DB leak can't match a stolen fingerprint to a user.
 */
export class DeviceTrustService {
  private static readonly TrustWindowMs: number = 30 * 24 * 60 * 60 * 1000
  private readonly repository: TrustedDeviceRepository

  public constructor(repository?: TrustedDeviceRepository) {
    this.repository = repository ?? new TrustedDeviceRepository(MongoConnection.get())
  }

  public fingerprintFor(userAgent: string, salt: string): string {
    return createHash('sha256').update(`${userAgent}|${salt}`).digest('hex')
  }

  public async find(userId: string, fingerprint: string, now: Date = new Date()): Promise<ITrustedDevice | null> {
    const fingerprintHash = this.hashFingerprint(fingerprint)
    const row = await this.repository.findOne({
      userId,
      deviceFingerprintHash: fingerprintHash,
      revokedAt: { $in: [null, undefined] },
    } as unknown as Record<string, unknown> as never)
    if (!row) return null
    if (new Date(row.expiresAt).getTime() <= now.getTime()) return null
    return DeviceTrustService.toDevice(row)
  }

  public async listFor(userId: string, now: Date = new Date()): Promise<readonly ITrustedDevice[]> {
    const rows = await this.repository.findMany({
      userId,
      revokedAt: { $in: [null, undefined] },
    } as unknown as Record<string, unknown> as never)
    return rows
      .filter((r) => new Date(r.expiresAt).getTime() > now.getTime())
      .map(DeviceTrustService.toDevice)
  }

  public async touchOrAdd(
    userId: string,
    fingerprint: string,
    label: string,
    now: Date = new Date(),
  ): Promise<{ readonly device: ITrustedDevice; readonly isNewDevice: boolean }> {
    const fingerprintHash = this.hashFingerprint(fingerprint)
    const expireAt = new Date(now.getTime() + DeviceTrustService.TrustWindowMs)
    const expiresAtIso = expireAt.toISOString()
    const existing = await this.repository.findOne({
      userId,
      deviceFingerprintHash: fingerprintHash,
    } as unknown as Record<string, unknown> as never)

    if (existing) {
      await this.repository.updateOne(existing.id, {
        $set: {
          lastSeenAt: now.toISOString(),
          expiresAt: expiresAtIso,
          expireAt,
          revokedAt: null,
          updatedAt: now.toISOString(),
          deletedAt: null,
        },
      } as never)
      const wasActive = !existing.revokedAt && new Date(existing.expiresAt).getTime() > now.getTime()
      const refreshed = { ...existing, lastSeenAt: now.toISOString(), expiresAt: expiresAtIso, revokedAt: null }
      return { device: DeviceTrustService.toDevice(refreshed), isNewDevice: !wasActive }
    }

    const row: ITrustedDeviceRow = {
      id: randomUUID(),
      userId,
      deviceFingerprintHash: fingerprintHash,
      label,
      firstSeenAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
      expiresAt: expiresAtIso,
      expireAt,
      revokedAt: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      deletedAt: null,
    }
    await this.repository.insertOne(row)
    return { device: DeviceTrustService.toDevice(row), isNewDevice: true }
  }

  public async revoke(userId: string, deviceId: string, now: Date = new Date()): Promise<boolean> {
    const row = await this.repository.findById(deviceId)
    if (!row || row.userId !== userId) return false
    await this.repository.updateOne(deviceId, {
      $set: { revokedAt: now.toISOString(), updatedAt: now.toISOString() },
    } as never)
    return true
  }

  public async revokeAllFor(userId: string, now: Date = new Date()): Promise<number> {
    const rows = await this.repository.findMany({
      userId,
      revokedAt: { $in: [null, undefined] },
    } as unknown as Record<string, unknown> as never)
    for (const row of rows) {
      await this.repository.updateOne(row.id, {
        $set: { revokedAt: now.toISOString(), updatedAt: now.toISOString() },
      } as never)
    }
    return rows.length
  }

  public async countActiveFor(userId: string, now: Date = new Date()): Promise<number> {
    const list = await this.listFor(userId, now)
    return list.length
  }

  private hashFingerprint(raw: string): string {
    const salt = env.JWT_SECRET || 'kinevents-fingerprint-fallback'
    return createHmac('sha256', salt).update(raw).digest('hex')
  }

  private static toDevice(row: ITrustedDeviceRow): ITrustedDevice {
    return {
      id: row.id,
      userId: row.userId,
      deviceFingerprint: row.deviceFingerprintHash,
      label: row.label,
      firstSeenAt: row.firstSeenAt,
      lastSeenAt: row.lastSeenAt,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt ?? null,
    }
  }
}

export const deviceTrustService: DeviceTrustService = new DeviceTrustService()
