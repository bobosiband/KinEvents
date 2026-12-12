export interface EmailDedupClaim {
  readonly dedupKey: string
  readonly templateName: string
  readonly recipientId: string
  readonly sydneyDate: string
  readonly createdAt: string
  readonly expiresAt: number
}

export interface IEmailDedupRepository {
  tryClaim(claim: EmailDedupClaim): Promise<boolean>
}
