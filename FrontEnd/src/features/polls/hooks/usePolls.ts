import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  closePoll,
  createPoll,
  deletePoll,
  listPolls,
  votePoll,
  type CreatePollPayload,
  type Poll,
} from '../api/polls.api'
import { useFeatureFlags } from '@/features/featureFlags'

export function usePolls(options: { includeClosed?: boolean } = {}): ReturnType<typeof useQuery<Poll[]>> {
  const flags = useFeatureFlags()
  return useQuery<Poll[]>({
    queryKey: ['polls', { includeClosed: Boolean(options.includeClosed) }],
    queryFn: () => listPolls({ includeClosed: options.includeClosed }),
    enabled: flags.polls,
  })
}

export function useCreatePoll() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (payload: CreatePollPayload) => createPoll(payload),
    onSuccess: () => client.invalidateQueries({ queryKey: ['polls'] }),
  })
}

export function useVotePoll() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, optionId }: { id: string; optionId: string }) => votePoll(id, optionId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['polls'] }),
  })
}

export function useClosePoll() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => closePoll(id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['polls'] }),
  })
}

export function useDeletePoll() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deletePoll(id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['polls'] }),
  })
}
