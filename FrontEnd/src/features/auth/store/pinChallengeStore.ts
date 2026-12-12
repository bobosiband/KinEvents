import { create } from 'zustand'

/**
 * In-memory only. The challenge token issued by POST /api/auth/login when a
 * PIN is required must never be persisted — localStorage would survive a
 * logout and let a stale token be reused. Clear it on any route change that
 * leaves /pin-challenge.
 */
interface PinChallengeStore {
  challengeToken: string | null
  email: string | null
  setChallenge: (challengeToken: string, email: string) => void
  clear: () => void
}

export const usePinChallengeStore = create<PinChallengeStore>((set) => ({
  challengeToken: null,
  email: null,
  setChallenge: (challengeToken, email) => set({ challengeToken, email }),
  clear: () => set({ challengeToken: null, email: null }),
}))
