import type { EmailDedupClaim, IEmailDedupRepository } from './IEmailDedupRepository'

export class InMemoryEmailDedupRepository implements IEmailDedupRepository {
  private readonly claimed: Set<string> = new Set()

  public async tryClaim(claim: EmailDedupClaim): Promise<boolean> {
    if (this.claimed.has(claim.dedupKey)) return false
    this.claimed.add(claim.dedupKey)
    return true
  }

  public clear(): void {
    this.claimed.clear()
  }
}
