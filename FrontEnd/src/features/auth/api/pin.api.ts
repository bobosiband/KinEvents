import { apiClient } from '@/services/api/apiClient'
import { unwrapResponse } from '@/services/api/interceptors'

export interface PinVerifyPayload {
  challengeToken: string
  pin: string
  deviceFingerprint: string
  deviceLabel: string
}

export interface PinVerifyResult {
  token: string
  user: {
    id: string
    name: string
    email: string
    role: string
    accessStatus: string
    capabilities: string[]
    notificationPrefs: { level: string; channels: string[] }
    createdAt: string
    updatedAt: string
    birthday?: string
    phone?: string
    phoneVerified?: boolean
  }
}

export async function verifyPin(payload: PinVerifyPayload): Promise<PinVerifyResult> {
  const response = await apiClient.post('/api/auth/pin/verify', payload)
  return unwrapResponse<PinVerifyResult>(response)
}

export async function requestPinSetupCode(): Promise<void> {
  await apiClient.post('/api/auth/pin/setup/request', {})
}

export interface ConfirmPinSetupPayload {
  code: string
  newPin: string
}

export async function confirmPinSetup(payload: ConfirmPinSetupPayload): Promise<void> {
  await apiClient.post('/api/auth/pin/setup/confirm', payload)
}

export interface ChangePinPayload {
  currentPin: string
  newPin: string
}

export async function changePin(payload: ChangePinPayload): Promise<void> {
  await apiClient.post('/api/auth/pin/change', payload)
}

export interface TrustedDevice {
  id: string
  label: string
  firstSeenAt: string
  lastSeenAt: string
  expiresAt: string
}

export async function listTrustedDevices(): Promise<TrustedDevice[]> {
  const response = await apiClient.get('/api/auth/devices')
  return unwrapResponse<TrustedDevice[]>(response)
}

export async function forgetDevice(deviceId: string): Promise<void> {
  await apiClient.post('/api/auth/devices/forget', { deviceId })
}

export interface PinStatus {
  pinSet: boolean
  enforced: boolean
  trustedDevices: number
  lockedUntil: string | null
}

export async function getPinStatus(): Promise<PinStatus> {
  const response = await apiClient.get('/api/auth/pin/status')
  return unwrapResponse<PinStatus>(response)
}

export async function adminResetPin(userId: string): Promise<void> {
  await apiClient.post('/api/admin/users/reset-pin', { userId })
}
