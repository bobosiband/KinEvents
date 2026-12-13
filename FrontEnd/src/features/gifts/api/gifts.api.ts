import { getData, patchData, postData } from '@/services/api/apiClient'
import { ENDPOINTS } from '@/services/api/endpoints'
import type {
  ConfirmReceivedPayload,
  ContributePayload,
  GiftContribution,
  GiftPool,
  GiftPoolStatus,
  RecordContributionPayload,
  ReopenPoolPayload,
} from '../types/gift.types'

export function getPoolByEvent(eventId: string): Promise<GiftPoolStatus | null> {
  return getData<GiftPoolStatus | null>(ENDPOINTS.GIFT_POOL_BY_EVENT(eventId))
}

export function createPool(payload: {
  eventId: string
  birthdayUserId: string
  targetAmount?: number
  currency?: string
}): Promise<GiftPool> {
  return postData<GiftPool, typeof payload>(ENDPOINTS.GIFT_POOLS, payload)
}

export function contribute(poolId: string, payload: ContributePayload): Promise<GiftContribution> {
  return postData<GiftContribution, ContributePayload>(ENDPOINTS.GIFT_POOL_CONTRIBUTE(poolId), payload)
}

export function listPendingContributions(poolId: string): Promise<GiftContribution[]> {
  return getData<GiftContribution[]>(ENDPOINTS.GIFT_POOL_PENDING_CONTRIBUTIONS(poolId))
}

export function approveContribution(poolId: string, contributionId: string): Promise<GiftContribution> {
  return postData<GiftContribution, { contributionId: string }>(ENDPOINTS.GIFT_POOL_APPROVE_CONTRIBUTION(poolId), { contributionId })
}

export function rejectContribution(poolId: string, contributionId: string, reason?: string): Promise<GiftContribution> {
  return postData<GiftContribution, { contributionId: string; reason?: string }>(ENDPOINTS.GIFT_POOL_REJECT_CONTRIBUTION(poolId), { contributionId, reason })
}

export function closePool(poolId: string): Promise<GiftPool> {
  return patchData<GiftPool, Record<string, never>>(ENDPOINTS.GIFT_POOL_CLOSE(poolId), {})
}

export function reopenPool(poolId: string, payload: ReopenPoolPayload = {}): Promise<GiftPool> {
  return postData<GiftPool, ReopenPoolPayload>(ENDPOINTS.GIFT_POOL_REOPEN(poolId), payload)
}

export function confirmReceived(poolId: string, payload: ConfirmReceivedPayload): Promise<GiftPool> {
  return postData<GiftPool, ConfirmReceivedPayload>(ENDPOINTS.GIFT_POOL_CONFIRM_RECEIVED(poolId), payload)
}

export function recordContribution(poolId: string, payload: RecordContributionPayload): Promise<GiftContribution> {
  return postData<GiftContribution, RecordContributionPayload>(ENDPOINTS.GIFT_POOL_RECORD_CONTRIBUTION(poolId), payload)
}
