import bcrypt from 'bcryptjs'
import { randomInt, randomUUID } from 'crypto'

import { MongoConnection } from '../db/MongoConnection'
import { PinSetupCodeRepository, type IPinSetupCodeRow } from '../db/PinSetupCodeRepository'

export interface IPinSetupCodeIssue {
  readonly code: string
  readonly record: IPinSetupCodeRow
}

/**
 * Generates and verifies the one-time 6-digit code an admin or manager
 * emails to themselves before setting a PIN for the first time. Backed
 * by the `pinSetupCodes` Mongo collection with a TTL index of 10
 * minutes. Only the bcrypt hash of the code is persisted.
 */
export class PinSetupCodeService {
  private static readonly BcryptRounds: number = 10
  private static readonly CodeTtlMs: number = 10 * 60 * 1000
  private readonly repository: PinSetupCodeRepository

  public constructor(repository?: PinSetupCodeRepository) {
    this.repository = repository ?? new PinSetupCodeRepository(MongoConnection.get())
  }

  public async issue(userId: string, now: Date = new Date()): Promise<IPinSetupCodeIssue> {
    const code = this.generateCode()
    const codeHash = await bcrypt.hash(code, PinSetupCodeService.BcryptRounds)
    const expireAt = new Date(now.getTime() + PinSetupCodeService.CodeTtlMs)
    const record: IPinSetupCodeRow = {
      id: randomUUID(),
      userId,
      codeHash,
      expiresAt: expireAt.toISOString(),
      expireAt,
      consumedAt: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      deletedAt: null,
    }
    await this.repository.insertOne(record)
    return { code, record }
  }

  public async verifyAndConsume(userId: string, code: string, now: Date = new Date()): Promise<boolean> {
    const rows = await this.repository.findMany({
      userId,
      consumedAt: { $in: [null, undefined] },
    } as unknown as Record<string, unknown> as never)
    for (const row of [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      if (new Date(row.expiresAt).getTime() <= now.getTime()) continue
      const matches = await bcrypt.compare(code, row.codeHash)
      if (!matches) continue
      await this.repository.updateOne(row.id, {
        $set: { consumedAt: now.toISOString(), updatedAt: now.toISOString() },
      } as never)
      return true
    }
    return false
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
