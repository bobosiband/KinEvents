import { createHmac, randomBytes } from 'crypto'

/**
 * Short-lived HMAC token issued to the client after email+password passes
 * but before the PIN clears. Stateless — the server validates by checking
 * the HMAC with JWT_SECRET. 5-minute TTL.
 */
export class PinChallengeTokenService {
  private static readonly TtlMs: number = 5 * 60 * 1000

  public constructor(private readonly secretProvider: () => string = () => process.env.JWT_SECRET ?? '') {}

  public issue(userId: string, now: Date = new Date()): string {
    const nonce = randomBytes(8).toString('hex')
    const expiresAt = now.getTime() + PinChallengeTokenService.TtlMs
    const payload = `${userId}.${expiresAt}.${nonce}`
    const signature = this.sign(payload)
    return `${payload}.${signature}`
  }

  public verify(token: string, now: Date = new Date()): string | null {
    const parts = token.split('.')
    if (parts.length !== 4) return null
    const [userId, expiresAtRaw, nonce, signature] = parts
    const expiresAt = Number(expiresAtRaw)
    if (!Number.isFinite(expiresAt)) return null
    if (expiresAt <= now.getTime()) return null
    const expectedSignature = this.sign(`${userId}.${expiresAt}.${nonce}`)
    if (signature.length !== expectedSignature.length) return null
    let diff = 0
    for (let i = 0; i < signature.length; i += 1) {
      diff |= signature.charCodeAt(i) ^ expectedSignature.charCodeAt(i)
    }
    if (diff !== 0) return null
    return userId
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.secretProvider()).update(payload).digest('hex')
  }
}

export const pinChallengeTokenService: PinChallengeTokenService = new PinChallengeTokenService()
