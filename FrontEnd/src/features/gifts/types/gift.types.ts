import type { User } from '@/features/auth/types/auth.types'

export type PaymentMethod = 'bank_transfer' | 'cash' | 'paypal' | 'other'

export interface GiftPool {
  id: string
  eventId: string
  birthdayUserId: string
  targetAmount?: number
  currency: string
  status: 'open' | 'closed'
  createdBy: string
  createdAt: string
  updatedAt: string
  receivedAt?: string
  confirmedBy?: string
  giftDescription?: string
  closedAt?: string
  closedBy?: string
  reopenedAt?: string
  reopenedBy?: string
  reopenReason?: string
}

export interface ReopenPoolPayload {
  reason?: string
  notifyNonContributors?: boolean
}

export interface GiftContribution {
  id: string
  poolId: string
  paidBy: string
  onBehalfOf: string[]
  amount: number
  paymentMethod?: PaymentMethod
  reference?: string
  note?: string
  createdAt: string
  status?: 'PENDING' | 'PENDING_VERIFICATION' | 'CONFIRMED' | 'REJECTED'
  submittedAt?: string
  verifiedBy?: string
  verifiedAt?: string
  rejectedBy?: string
  rejectedAt?: string
  rejectionReason?: string
  recordedBy?: string
  coveredByPayerId?: string
  wishlistItemId?: string
}

export interface FullGiftPoolView {
  scope: 'full'
  pool: GiftPool
  contributions: GiftContribution[]
  contributorIds: string[]
  nonContributors: User[]
  totalRaised: number
}

export interface MemberGiftPoolView {
  scope: 'member'
  pool: Pick<
    GiftPool,
    'id' | 'eventId' | 'birthdayUserId' | 'currency' | 'status' | 'receivedAt' | 'giftDescription' | 'reopenedAt'
  >
  contributions: GiftContribution[]
  yourTotal: number
}

export type GiftPoolView = FullGiftPoolView | MemberGiftPoolView

/**
 * Legacy alias kept for the handful of callers that haven't been migrated
 * to the view union yet. Equivalent to `FullGiftPoolView` — the member
 * view carries additional fields so only admins/managers should rely on
 * this shape.
 */
export interface GiftPoolStatus {
  pool: GiftPool
  contributions: GiftContribution[]
  totalRaised: number
  contributorIds: string[]
  nonContributors: User[]
}

export interface ContributePayload {
  onBehalfOf: string[]
  amount: number
  paymentMethod?: PaymentMethod
  reference?: string
  note?: string
  wishlistItemId?: string
}

export interface ConfirmReceivedPayload {
  giftDescription?: string
}

export interface RecordContributionPayload {
  paidBy: string
  onBehalfOf: string[]
  amount: number
  paymentMethod?: PaymentMethod
  reference?: string
  note?: string
  wishlistItemId?: string
}
