import bcrypt from 'bcryptjs'
import { randomInt, randomUUID } from 'crypto'

export interface IPinSetupCodeRecord {
  readonly id: string
  readonly userId: string
  readonly codeHash: string
  readonly expiresAt: string
  readonly consumedAt?: string
}

/**
 * Generates and verifies the one-time setup code an admin/manager emails
 * to themselves before setting a PIN for the first time. In-memory only
 * while featureFlags.useCollections is off; a Mongo-backed repository
 * (`pinSetupCodes`) takes over once the flag flips.
 */
export class PinSetupCodeService {
  private static readonly BcryptRounds: number = 10
  private static readonly CodeTtlMs: number = 10 * 60 * 1000
  private readonly byUser: Map<string, IPinSetupCodeRecord> = new Map()

  public async issue(userId: string, now: Date = new Date()): Promise<{ readonly code: string; readonly record: IPinSetupCodeRecord }> {
    const code = this.generateCode()
    const codeHash = await bcrypt.hash(code, PinSetupCodeService.BcryptRounds)
    const record: IPinSetupCodeRecord = {
      id: randomUUID(),
      userId,
      codeHash,
      expiresAt: new Date(now.getTime() + PinSetupCodeService.CodeTtlMs).toISOString(),
    }
    this.byUser.set(userId, record)
    return { code, record }
  }

  public async verifyAndConsume(userId: string, code: string, now: Date = new Date()): Promise<boolean> {
    const record = this.byUser.get(userId)
    if (!record) return false
    if (record.consumedAt) return false
    if (new Date(record.expiresAt).getTime() <= now.getTime()) return false
    const matches = await bcrypt.compare(code, record.codeHash)
    if (!matches) return false
    this.byUser.set(userId, { ...record, consumedAt: now.toISOString() })
    return true
  }

  public clearForTesting(): void {
    this.byUser.clear()
  }

  public ttlMinutes(): number {
    return Math.round(PinSetupCodeService.CodeTtlMs / 60000)
  }

  private generateCode(): string {
    const value = randomInt(0, 1_000_000)
    return value.toString(10).padStart(6, '0')
  }
}

export const pinSetupCodeService: PinSetupCodeService = new PinSetupCodeService()
