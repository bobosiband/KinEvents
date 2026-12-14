import { execSync } from 'child_process'
import { resolve } from 'path'

/**
 * CI guard against new `readData` / `mutateData` / `persistData` imports.
 *
 * All ten services from the data-split plan now wrap their legacy reads
 * and writes behind `featureFlags.useCollections` and use targeted
 * repository writes for the v2 path. The legacy helpers are still
 * called on the legacy branch + as reverse mirrors, which is fine —
 * what this guard protects against is a NEW file (new service, new
 * handler) silently joining the legacy-only path.
 *
 * The whitelist is the exact set of files that legitimately import the
 * legacy helpers today: the config module itself, shadow sync, the
 * two legacy-store wrappers, migrated services + their mirrors,
 * handlers that haven't been migrated to their own repository yet,
 * and local/server for dev seeding.
 */
const ALLOWED_FILES: ReadonlySet<string> = new Set<string>([
  // The legacy store + its mirrors / wrappers
  'BackEnd/src/config/db.ts',
  'BackEnd/src/db/ShadowSync.ts',
  'BackEnd/src/stores/LegacyDocumentEventStore.ts',
  'BackEnd/src/stores/LegacyDocumentUserStore.ts',
  // app.ts re-exports persistData for other consumers via `from '../config/db'`
  'BackEnd/src/app.ts',
  // Middleware that reads the live user (invoked on every authenticated request)
  'BackEnd/src/middleware/withAuth.ts',
  // Migrated services — dual-mode, legacy branch + reverse mirror
  'BackEnd/src/services/event.service.ts',
  'BackEnd/src/services/message.service.ts',
  'BackEnd/src/services/giftPool.service.ts',
  'BackEnd/src/services/notification.service.ts',
  'BackEnd/src/services/auth.service.ts',
  'BackEnd/src/services/authThrottle.service.ts',
  'BackEnd/src/services/birthday.service.ts',
  'BackEnd/src/services/content.service.ts',
  'BackEnd/src/services/cleanup.service.ts',
  'BackEnd/src/local/server.ts',
  // Email dispatcher reads notifications state during fan-out
  'BackEnd/src/services/email-dispatcher.service.ts',
  // Handlers that still read the live legacy document for a lookup —
  // acceptable because they do small per-request reads (not shared-state
  // writes). Migrated services always go through repositories for writes.
  'BackEnd/api/auth/login.ts',
  'BackEnd/api/auth/pin/change.ts',
  'BackEnd/api/auth/pin/setup-confirm.ts',
  'BackEnd/api/auth/pin/status.ts',
  'BackEnd/api/auth/pin/verify.ts',
  'BackEnd/api/admin/create-admin.ts',
  'BackEnd/api/admin/dashboard.ts',
  'BackEnd/api/admin/invalid-phones.ts',
  'BackEnd/api/admin/users/reset-pin.ts',
  'BackEnd/api/admin/users/reset-calendar-token.ts',
  'BackEnd/api/users/[id].ts',
  'BackEnd/api/users/promote.ts',
  'BackEnd/api/celebrate/[eventId].ts',
  'BackEnd/api/celebrate/[eventId]/wishes.ts',
  'BackEnd/api/chat/messages/read.ts',
  'BackEnd/api/debug/db.ts',
  'BackEnd/api/ics/feed.ts',
  'BackEnd/api/me/calendar-feed.ts',
  'BackEnd/api/me/ics/rotate.ts',
  'BackEnd/api/events/[eventId]/wishlist.ts',
  'BackEnd/api/polls/index.ts',
])

function toRepoRelative(path: string): string {
  // The test runs from `BackEnd/` as the jest cwd.
  const prefix = resolve(__dirname, '..', '..')
  const trimmed = path.startsWith(prefix) ? path.slice(prefix.length + 1) : path
  return trimmed.replace(/\\/g, '/')
}

describe('Legacy-store imports CI guard', () => {
  it('no new file imports readData / mutateData / persistData outside the whitelist', () => {
    const grep = execSync(
      'grep -rl -E "\\b(readData|mutateData|persistData)\\b" BackEnd/src BackEnd/api --include="*.ts"',
      { cwd: resolve(__dirname, '..', '..'), encoding: 'utf8' },
    )
    const offenders = grep
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => toRepoRelative(line))
      .filter((file) => !ALLOWED_FILES.has(file))

    if (offenders.length > 0) {
      const message = [
        `New files import the legacy readData/mutateData/persistData helpers.`,
        `Services must use repositories for writes and only touch the legacy document as a reverse mirror.`,
        `Offending files:`,
        ...offenders.map((f) => `  - ${f}`),
        '',
        `If the file is a legitimate new consumer, add it to ALLOWED_FILES in tests/legacyStoreImportsGuard.test.ts.`,
      ].join('\n')
      throw new Error(message)
    }
    expect(offenders).toEqual([])
  })
})
