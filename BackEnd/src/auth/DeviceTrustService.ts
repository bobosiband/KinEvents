import { createHash, randomUUID } from 'crypto'

export interface ITrustedDevice {
  readonly id: string
  readonly userId: string
  readonly deviceFingerprint: string
  readonly label: string
  readonly firstSeenAt: string
  readonly lastSeenAt: string
  readonly expiresAt: string
  readonly revokedAt?: string
  readonly deletedAt?: string | null
}

/**
 * Tracks the admin/manager devices we've seen before. A device is a hash
 * of userAgent + extra entropy; first login on a new device sends an
 * alert email. A trusted device skips the PIN challenge for 30 days.
 *
 * Backed by an in-memory Map while featureFlags.useCollections is off;
 * swapped for a Mongo-backed repository when the flag flips.
 */
export class DeviceTrustService {
  private static readonly TrustWindowMs: number = 30 * 24 * 60 * 60 * 1000
  private readonly byUser: Map<string, ITrustedDevice[]> = new Map()

  public fingerprintFor(userAgent: string, salt: string): string {
    return createHash('sha256').update(`${userAgent}|${salt}`).digest('hex')
  }

  public find(userId: string, fingerprint: string, now: Date = new Date()): ITrustedDevice | null {
    const devices = this.byUser.get(userId) ?? []
    const nowMs = now.getTime()
    for (const device of devices) {
      if (device.deletedAt || device.revokedAt) continue
      if (device.deviceFingerprint !== fingerprint) continue
      if (new Date(device.expiresAt).getTime() <= nowMs) continue
      return device
    }
    return null
  }

  public listFor(userId: string, now: Date = new Date()): readonly ITrustedDevice[] {
    const devices = this.byUser.get(userId) ?? []
    const nowMs = now.getTime()
    return devices.filter(
      (d) => !d.deletedAt && !d.revokedAt && new Date(d.expiresAt).getTime() > nowMs,
    )
  }

  public touchOrAdd(userId: string, fingerprint: string, label: string, now: Date = new Date()): { readonly device: ITrustedDevice; readonly isNewDevice: boolean } {
    const devices = this.byUser.get(userId) ?? []
    const existing = devices.find((d) => d.deviceFingerprint === fingerprint && !d.deletedAt && !d.revokedAt)
    const expiresAt = new Date(now.getTime() + DeviceTrustService.TrustWindowMs).toISOString()

    if (existing) {
      const updated: ITrustedDevice = {
        ...existing,
        lastSeenAt: now.toISOString(),
        expiresAt,
      }
      this.replace(userId, existing.id, updated)
      return { device: updated, isNewDevice: false }
    }

    const device: ITrustedDevice = {
      id: randomUUID(),
      userId,
      deviceFingerprint: fingerprint,
      label,
      firstSeenAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
      expiresAt,
    }
    this.byUser.set(userId, [...devices, device])
    return { device, isNewDevice: true }
  }

  public revoke(userId: string, deviceId: string, now: Date = new Date()): boolean {
    const devices = this.byUser.get(userId) ?? []
    const existing = devices.find((d) => d.id === deviceId)
    if (!existing) return false
    this.replace(userId, deviceId, { ...existing, revokedAt: now.toISOString() })
    return true
  }

  public clearForTesting(): void {
    this.byUser.clear()
  }

  private replace(userId: string, deviceId: string, next: ITrustedDevice): void {
    const devices = this.byUser.get(userId) ?? []
    this.byUser.set(
      userId,
      devices.map((d) => (d.id === deviceId ? next : d)),
    )
  }
}

export const deviceTrustService: DeviceTrustService = new DeviceTrustService()
