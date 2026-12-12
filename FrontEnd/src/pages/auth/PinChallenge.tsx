import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { motion } from 'motion/react'
import { verifyPin } from '@/features/auth/api/pin.api'
import { usePinChallengeStore } from '@/features/auth/store/pinChallengeStore'
import { useAuthStore } from '@/features/auth/store/authStore'
import { readDeviceFingerprint, readDeviceLabel } from '@/features/auth/utils/deviceFingerprint'
import type { User } from '@/features/auth/types/auth.types'

export function PinChallenge() {
  const navigate = useNavigate()
  const challengeToken = usePinChallengeStore((state) => state.challengeToken)
  const email = usePinChallengeStore((state) => state.email)
  const clearChallenge = usePinChallengeStore((state) => state.clear)
  const setAuth = useAuthStore((state) => state.setAuth)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!challengeToken || !email) {
      navigate('/login', { replace: true })
      return
    }
    inputRef.current?.focus()
    return () => {
      /*
       * Do NOT clear the challenge here — the user may still be mid-submit.
       * The store is cleared on successful verify + redirect, or on an
       * explicit navigate-away handled by the Back button below.
       */
    }
  }, [challengeToken, email, navigate])

  const onSubmit = async (): Promise<void> => {
    setError('')
    if (!/^\d{6}$/.test(pin)) {
      setError('Enter the 6-digit PIN')
      return
    }
    if (!challengeToken || !email) {
      navigate('/login', { replace: true })
      return
    }
    setSubmitting(true)
    try {
      const { token, user } = await verifyPin({
        challengeToken,
        pin,
        deviceFingerprint: readDeviceFingerprint(),
        deviceLabel: readDeviceLabel(),
      })

      setAuth(user as User, token)
      clearChallenge()
      navigate(user.role === 'admin' || user.role === 'manager' ? '/admin' : '/home', { replace: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'PIN is incorrect'
      setError(message)
      setPin('')
      inputRef.current?.focus()
    } finally {
      setSubmitting(false)
    }
  }

  const onCancel = (): void => {
    clearChallenge()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#fff5f5] via-[#fff9f0] to-[#f0f9ff] dark:from-[#1a1a1a] dark:via-[#1f1a1a] dark:to-[#1a1f24] flex items-center justify-center px-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md"
      >
        <div className="bg-card rounded-3xl shadow-xl p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-primary/10">
              <Lock className="w-6 h-6 text-primary" />
            </div>
            <h1 className="text-2xl font-semibold">Enter your admin PIN</h1>
            <p className="text-sm text-muted-foreground">
              Signed in as {email ?? 'unknown'}. Your PIN is a 6-digit code.
            </p>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl bg-destructive/10 border border-destructive/20 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </div>
          ) : null}

          <form
            onSubmit={(event) => {
              event.preventDefault()
              onSubmit()
            }}
            className="space-y-5"
          >
            <input
              ref={inputRef}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              pattern="\d{6}"
              maxLength={6}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
              aria-label="6-digit PIN"
              disabled={submitting}
              className="w-full min-h-11 text-center text-2xl tracking-[0.6em] font-semibold bg-muted rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="submit"
              disabled={submitting || pin.length !== 6}
              className="w-full min-h-11 py-3 bg-primary text-primary-foreground rounded-xl font-semibold shadow-lg disabled:opacity-60"
            >
              {submitting ? 'Verifying…' : 'Verify PIN'}
            </button>
          </form>

          <button
            type="button"
            onClick={onCancel}
            className="w-full min-h-11 text-sm text-muted-foreground hover:text-foreground"
          >
            Cancel and sign in as a different user
          </button>
        </div>
      </motion.div>
    </div>
  )
}
