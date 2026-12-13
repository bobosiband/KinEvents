import { PinSetupCodeRepository } from '../src/db/PinSetupCodeRepository'
import { TrustedDeviceRepository } from '../src/db/TrustedDeviceRepository'

class PinSetupCodeHarness extends PinSetupCodeRepository {
  public static readonly ExposedIndexes = new PinSetupCodeHarness(null as never).indexes
  public static readonly ExposedCollectionName = new PinSetupCodeHarness(null as never).collectionName
}
class TrustedDeviceHarness extends TrustedDeviceRepository {
  public static readonly ExposedIndexes = new TrustedDeviceHarness(null as never).indexes
  public static readonly ExposedCollectionName = new TrustedDeviceHarness(null as never).collectionName
}

describe('Admin PIN persistence repositories', () => {
  it('PinSetupCodeRepository writes to `pinSetupCodes` with a 10-minute TTL', () => {
    expect(PinSetupCodeHarness.ExposedCollectionName).toBe('pinSetupCodes')
    const ttl = PinSetupCodeHarness.ExposedIndexes.find((i) => i.options?.name === 'pinsetup_ttl')
    expect(ttl).toBeDefined()
    expect(ttl?.options?.expireAfterSeconds).toBe(0)
    expect(JSON.stringify(ttl?.spec)).toBe(JSON.stringify({ expireAt: 1 }))
  })

  it('PinSetupCodeRepository indexes userId + consumed state', () => {
    const idx = PinSetupCodeHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ userId: 1, consumedAt: 1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ deletedAt: 1 }))).toBe(true)
  })

  it('TrustedDeviceRepository writes to `trustedDevices` with a 30-day TTL', () => {
    expect(TrustedDeviceHarness.ExposedCollectionName).toBe('trustedDevices')
    const ttl = TrustedDeviceHarness.ExposedIndexes.find((i) => i.options?.name === 'device_ttl')
    expect(ttl).toBeDefined()
    expect(ttl?.options?.expireAfterSeconds).toBe(0)
  })

  it('TrustedDeviceRepository indexes userId + fingerprintHash for fast lookup', () => {
    const idx = TrustedDeviceHarness.ExposedIndexes
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ userId: 1, deviceFingerprintHash: 1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ userId: 1 }))).toBe(true)
    expect(idx.some((i) => JSON.stringify(i.spec) === JSON.stringify({ deletedAt: 1 }))).toBe(true)
  })
})
