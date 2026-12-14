export interface IWishlistItem {
  id: string
  userId: string
  eventId: string
  title: string
  url?: string
  imagePath?: string
  priceHint?: string
  hidden: boolean
  hiddenBy?: string
  hiddenReason?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}
