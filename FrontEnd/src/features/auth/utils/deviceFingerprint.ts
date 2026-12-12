/**
 * Minimal, stable-per-browser device identifier. Not security-critical — the
 * backend's DeviceTrustService salts and hashes it server-side and treats a
 * matching fingerprint as "this browser has already proven it has the PIN
 * within the last 30 days." A user who clears site data (or opens an
 * incognito window) gets a fresh fingerprint and is asked for the PIN again,
 * which is the correct behaviour.
 */
export function readDeviceFingerprint(): string {
  const parts: readonly string[] = [
    typeof navigator !== 'undefined' ? navigator.userAgent : 'no-ua',
    typeof navigator !== 'undefined' ? navigator.language : 'no-lang',
    typeof screen !== 'undefined' ? `${screen.width}x${screen.height}` : 'no-screen',
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'no-tz',
  ]
  return bufferToHex(parts.join('|'))
}

export function readDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Unknown device'
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser'
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Unknown OS'
  return `${browser} on ${os}`
}

function bufferToHex(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0') + input.length.toString(16).padStart(4, '0')
}
