import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { AlertTriangle, CheckCircle2, KeyRound, Mail, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react'
import {
  changePin,
  confirmPinSetup,
  forgetDevice,
  getPinStatus,
  listTrustedDevices,
  requestPinSetupCode,
  type PinStatus,
  type TrustedDevice,
} from '@/features/auth/api/pin.api'

type Mode = 'setup' | 'change' | 'devices'

export function PinSettings() {
  const [mode, setMode] = useState<Mode>('setup')
  const [codeRequested, setCodeRequested] = useState(false)
  const [code, setCode] = useState('')
  const [newPin, setNewPin] = useState('')
  const [currentPin, setCurrentPin] = useState('')
  const [changeNewPin, setChangeNewPin] = useState('')
  const client = useQueryClient()

  const status = useQuery<PinStatus>({
    queryKey: ['auth', 'pin-status'],
    queryFn: getPinStatus,
  })

  const devices = useQuery<TrustedDevice[]>({
    queryKey: ['auth', 'devices'],
    queryFn: listTrustedDevices,
  })

  useEffect(() => {
    if (!status.data) return
    setMode((prev) => {
      if (prev !== 'setup' && prev !== 'change' && prev !== 'devices') return 'setup'
      if (status.data!.pinSet && prev === 'setup') return 'devices'
      if (!status.data!.pinSet) return 'setup'
      return prev
    })
  }, [status.data])

  const requestCode = useMutation({
    mutationFn: requestPinSetupCode,
    onSuccess: () => {
      setCodeRequested(true)
      toast.success('Setup code sent to your email')
    },
    onError: (err: Error) => toast.error(err.message || 'Failed to send setup code'),
  })

  const confirm = useMutation({
    mutationFn: confirmPinSetup,
    onSuccess: () => {
      setCode('')
      setNewPin('')
      setCodeRequested(false)
      toast.success('PIN set')
      client.invalidateQueries({ queryKey: ['auth', 'pin-status'] })
      client.invalidateQueries({ queryKey: ['auth', 'devices'] })
      setMode('change')
    },
    onError: (err: Error) => toast.error(err.message || 'PIN setup failed'),
  })

  const change = useMutation({
    mutationFn: changePin,
    onSuccess: () => {
      setCurrentPin('')
      setChangeNewPin('')
      toast.success('PIN updated')
    },
    onError: (err: Error) => toast.error(err.message || 'PIN change failed'),
  })

  const forget = useMutation({
    mutationFn: forgetDevice,
    onSuccess: () => {
      toast.success('Device forgotten')
      client.invalidateQueries({ queryKey: ['auth', 'devices'] })
      client.invalidateQueries({ queryKey: ['auth', 'pin-status'] })
    },
    onError: (err: Error) => toast.error(err.message || 'Failed to forget device'),
  })

  const pinSet = Boolean(status.data?.pinSet)
  const enforced = Boolean(status.data?.enforced)
  const trustedDevicesCount = status.data?.trustedDevices ?? devices.data?.length ?? 0

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <KeyRound className="w-6 h-6 text-primary" /> Admin PIN
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          An admin PIN gives you a second step on sign-in from new devices. It's email-sent on first setup and bcrypt-hashed server-side.
        </p>
      </header>

      <section data-testid="pin-status" className="rounded-2xl border border-border bg-card p-4 space-y-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          {pinSet ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden />
              <span>PIN set</span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden />
              <span>No PIN yet</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {enforced ? (
            <>
              <ShieldCheck className="w-4 h-4 text-primary" aria-hidden />
              <span>PIN login is currently enforced for admins and managers.</span>
            </>
          ) : (
            <>
              <ShieldAlert className="w-4 h-4" aria-hidden />
              <span>PIN login is not enforced yet. You can still set a PIN now.</span>
            </>
          )}
        </div>
        {trustedDevicesCount > 0 ? (
          <div className="text-xs text-muted-foreground">
            {trustedDevicesCount} device{trustedDevicesCount === 1 ? '' : 's'} currently trusted.
          </div>
        ) : null}
      </section>

      <div role="tablist" className="flex gap-2 border-b border-border">
        <TabButton current={mode} value="setup" onSelect={setMode}>{pinSet ? 'Re-setup' : 'First-time setup'}</TabButton>
        <TabButton current={mode} value="change" onSelect={setMode}>Change PIN</TabButton>
        <TabButton current={mode} value="devices" onSelect={setMode}>Trusted devices</TabButton>
      </div>

      {mode === 'setup' ? (
        <section className="space-y-4 bg-card rounded-2xl p-6 shadow-sm">
          <div>
            <h2 className="font-semibold">Step 1 — Email yourself the setup code</h2>
            <p className="text-sm text-muted-foreground">
              We'll send a 6-digit code to the email on file. The code expires in 10 minutes.
            </p>
          </div>
          <button
            type="button"
            disabled={requestCode.isPending}
            onClick={() => requestCode.mutate()}
            className="inline-flex min-h-11 items-center gap-2 px-4 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-60"
          >
            <Mail className="w-4 h-4" />
            {requestCode.isPending ? 'Sending…' : codeRequested ? 'Resend code' : 'Send setup code'}
          </button>

          <div className="h-px bg-border my-4" />

          <div>
            <h2 className="font-semibold">Step 2 — Confirm the code and pick a PIN</h2>
            <p className="text-sm text-muted-foreground">
              Choose a 6-digit PIN that isn't your birthday. We'll bcrypt it on the server.
            </p>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!/^\d{6}$/.test(code)) {
                toast.error('Enter the 6-digit code from your email')
                return
              }
              if (!/^\d{6}$/.test(newPin)) {
                toast.error('New PIN must be 6 digits')
                return
              }
              confirm.mutate({ code, newPin })
            }}
            className="space-y-3"
          >
            <PinInput
              label="Code from email"
              value={code}
              onChange={setCode}
              autoComplete="one-time-code"
            />
            <PinInput
              label="New PIN"
              value={newPin}
              onChange={setNewPin}
              autoComplete="new-password"
            />
            <button
              type="submit"
              disabled={confirm.isPending}
              className="inline-flex min-h-11 items-center gap-2 px-4 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" />
              {confirm.isPending ? 'Setting PIN…' : 'Set PIN'}
            </button>
          </form>
        </section>
      ) : null}

      {mode === 'change' ? (
        <section className="space-y-4 bg-card rounded-2xl p-6 shadow-sm">
          <h2 className="font-semibold">Change your PIN</h2>
          {!pinSet ? (
            <p className="text-sm text-amber-700">You don't have a PIN yet. Use the first-time setup tab.</p>
          ) : null}
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!/^\d{6}$/.test(currentPin) || !/^\d{6}$/.test(changeNewPin)) {
                toast.error('Both PINs must be 6 digits')
                return
              }
              change.mutate({ currentPin, newPin: changeNewPin })
            }}
            className="space-y-3"
          >
            <PinInput
              label="Current PIN"
              value={currentPin}
              onChange={setCurrentPin}
              autoComplete="current-password"
            />
            <PinInput
              label="New PIN"
              value={changeNewPin}
              onChange={setChangeNewPin}
              autoComplete="new-password"
            />
            <button
              type="submit"
              disabled={change.isPending || !pinSet}
              className="inline-flex min-h-11 items-center gap-2 px-4 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-60"
            >
              {change.isPending ? 'Updating…' : 'Update PIN'}
            </button>
          </form>
        </section>
      ) : null}

      {mode === 'devices' ? (
        <section className="space-y-4 bg-card rounded-2xl p-6 shadow-sm">
          <h2 className="font-semibold">Devices you have trusted in the last 30 days</h2>
          {devices.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : null}
          {devices.data && devices.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No trusted devices yet. On your next PIN login this device will be trusted for 30 days.
            </p>
          ) : null}
          <ul className="space-y-2">
            {(devices.data ?? []).map((device) => (
              <li
                key={device.id}
                className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-border"
              >
                <div>
                  <p className="font-medium text-sm">{device.label}</p>
                  <p className="text-xs text-muted-foreground">
                    Trusted until {new Date(device.expiresAt).toLocaleDateString()} · last seen {new Date(device.lastSeenAt).toLocaleDateString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Forget ${device.label}? You'll need the PIN next time you sign in on it.`)) {
                      forget.mutate(device.id)
                    }
                  }}
                  disabled={forget.isPending}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl px-3 text-destructive hover:bg-destructive/10 disabled:opacity-60"
                  aria-label={`Forget ${device.label}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

interface TabButtonProps {
  current: Mode
  value: Mode
  onSelect: (value: Mode) => void
  children: string
}

function TabButton({ current, value, onSelect, children }: TabButtonProps) {
  const isActive = current === value
  return (
    <button
      type="button"
      role="tab"
      aria-selected={isActive}
      onClick={() => onSelect(value)}
      className={
        'inline-flex min-h-11 items-center px-4 text-sm font-medium border-b-2 -mb-px ' +
        (isActive ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')
      }
    >
      {children}
    </button>
  )
}

interface PinInputProps {
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete?: string
}

function PinInput({ label, value, onChange, autoComplete = 'off' }: PinInputProps) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      <input
        type="text"
        inputMode="numeric"
        pattern="\d{6}"
        maxLength={6}
        value={value}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
        className="w-full min-h-11 text-center text-lg tracking-[0.3em] font-semibold bg-muted rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary"
      />
    </label>
  )
}
