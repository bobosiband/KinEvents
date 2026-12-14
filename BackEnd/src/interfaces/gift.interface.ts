export interface IGiftPool {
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

export interface IGiftContribution {
  id: string
  poolId: string
  paidBy: string
  onBehalfOf: string[]
  amount: number
  paymentMethod?: 'bank_transfer' | 'cash' | 'paypal' | 'other'
  reference?: string
  note?: string
  createdAt: string
  // Verification workflow
  status?: 'PENDING' | 'PENDING_VERIFICATION' | 'CONFIRMED' | 'REJECTED'
  submittedAt?: string
  verifiedBy?: string
  verifiedAt?: string
  rejectedBy?: string
  rejectedAt?: string
  rejectionReason?: string
  recordedBy?: string // admin userId, set when an admin logs the payment on someone's behalf
  coveredByPayerId?: string // populated only on the member view when another user covered them
  wishlistItemId?: string // optional link to a wishlist item; set when the contributor picked a "towards:"
}
