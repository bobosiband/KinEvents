import { useQuery } from '@tanstack/react-query'
import { getData } from '@/services/api/apiClient'
import type { AdminPageId, IAdminPagesResponse } from './types'

/**
 * Admin pages the current user can access. Backed by
 * GET /api/config/admin-pages — the backend's AdminPagePolicy is the single
 * source of truth so there's no duplicated role → page mapping on the client.
 */
export function useAdminPages(): { pages: readonly AdminPageId[]; isLoading: boolean } {
  const query = useQuery({
    queryKey: ['adminPages'],
    queryFn: async (): Promise<readonly AdminPageId[]> => {
      const data = await getData<IAdminPagesResponse>('/api/config/admin-pages')
      return data?.pages ?? []
    },
    staleTime: 60_000,
  })
  return {
    pages: query.data ?? [],
    isLoading: query.isLoading,
  }
}

export function useCanAdminPage(page: AdminPageId): boolean {
  const { pages } = useAdminPages()
  return pages.includes(page)
}
