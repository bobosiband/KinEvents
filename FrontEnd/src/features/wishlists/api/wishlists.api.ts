import { apiClient } from '@/services/api/apiClient'
import { unwrapResponse } from '@/services/api/interceptors'

export interface WishlistItem {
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
}

export interface CreateWishlistItemPayload {
  title: string
  url?: string
  imagePath?: string
  priceHint?: string
}

export interface UpdateWishlistItemPayload {
  title?: string
  url?: string
  imagePath?: string
  priceHint?: string
  hidden?: boolean
  hiddenReason?: string
}

export async function listWishlist(eventId: string): Promise<WishlistItem[]> {
  const response = await apiClient.get(`/api/events/${eventId}/wishlist`)
  return unwrapResponse<WishlistItem[]>(response)
}

export async function createWishlistItem(eventId: string, payload: CreateWishlistItemPayload): Promise<WishlistItem> {
  const response = await apiClient.post(`/api/events/${eventId}/wishlist`, payload)
  return unwrapResponse<WishlistItem>(response)
}

export async function updateWishlistItem(id: string, payload: UpdateWishlistItemPayload): Promise<WishlistItem> {
  const response = await apiClient.patch(`/api/wishlist/${id}`, payload)
  return unwrapResponse<WishlistItem>(response)
}

export async function deleteWishlistItem(id: string): Promise<void> {
  await apiClient.delete(`/api/wishlist/${id}`)
}
