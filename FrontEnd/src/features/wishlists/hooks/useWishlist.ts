import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  createWishlistItem,
  deleteWishlistItem,
  listWishlist,
  updateWishlistItem,
  type CreateWishlistItemPayload,
  type UpdateWishlistItemPayload,
  type WishlistItem,
} from '../api/wishlists.api'
import { useFeatureFlags } from '@/features/featureFlags'

export function useWishlist(eventId: string): ReturnType<typeof useQuery<WishlistItem[]>> {
  const flags = useFeatureFlags()
  return useQuery<WishlistItem[]>({
    queryKey: ['wishlist', eventId],
    queryFn: () => listWishlist(eventId),
    enabled: Boolean(eventId) && flags.wishlists,
  })
}

export function useCreateWishlistItem(eventId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (payload: CreateWishlistItemPayload) => createWishlistItem(eventId, payload),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['wishlist', eventId] })
    },
  })
}

export function useUpdateWishlistItem(eventId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateWishlistItemPayload }) =>
      updateWishlistItem(id, payload),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['wishlist', eventId] })
    },
  })
}

export function useDeleteWishlistItem(eventId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteWishlistItem(id),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['wishlist', eventId] })
    },
  })
}
