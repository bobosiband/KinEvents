import { apiClient, getData } from '@/services/api/apiClient'
import { unwrapResponse } from '@/services/api/interceptors'

export interface PollOption {
  id: string
  label: string
  votes: string[]
}

export interface Poll {
  id: string
  question: string
  options: PollOption[]
  eventId?: string
  createdBy: string
  createdAt: string
  closesAt: string
  closedAt?: string
  closedBy?: string
}

export interface CreatePollPayload {
  question: string
  options: string[]
  closesAt: string
  eventId?: string
}

export async function listPolls(params?: { includeClosed?: boolean }): Promise<Poll[]> {
  const query: Record<string, string> = {}
  if (params?.includeClosed) query.includeClosed = 'true'
  return getData<Poll[]>('/api/polls', query)
}

export async function createPoll(payload: CreatePollPayload): Promise<Poll> {
  const response = await apiClient.post('/api/polls', payload)
  return unwrapResponse<Poll>(response)
}

export async function votePoll(id: string, optionId: string): Promise<Poll> {
  const response = await apiClient.post(`/api/polls/${id}/vote`, { optionId })
  return unwrapResponse<Poll>(response)
}

export async function closePoll(id: string): Promise<Poll> {
  const response = await apiClient.post(`/api/polls/${id}/close`, {})
  return unwrapResponse<Poll>(response)
}

export async function deletePoll(id: string): Promise<void> {
  await apiClient.delete(`/api/polls/${id}`)
}
