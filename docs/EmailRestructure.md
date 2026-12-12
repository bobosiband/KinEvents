# Email restructure

## Why

Three structural problems drove this change:

1. **The birthday person never received a wish.** `BirthdayTodayTemplate` is
   phrased as an alert to everyone else ("today is X's birthday — send them a
   message"), but `onBirthdayToday` dispatched it to the celebrant. The
   celebrant received a note telling them to message themselves; nobody
   actually sent the family wish.
2. **Two send paths existed.** Backend code could call either
   `emailService.send(payload, meta)` (free-form) or
   `emailService.sendTemplate(...)` (validated). The free-form path bypassed
   `TemplateRegistry.requireString` validation and silently dropped emails
   with malformed payloads — the precise class of bug that broke all
   scheduled jobs on 2026-11-20.
3. **Recipient selection was buried in callers.** Each dispatcher method
   re-derived "which users should receive this?" inline, so a rule change
   (e.g. "don't email the creator of an event about their own event") had to
   be hunted across six files.

## What changed

### Templates

- Added `BirthdayWishTemplate` with template name `birthday-wish`. It takes
  only `recipientName` and renders a "Happy birthday, <name>!" email. This
  is the ONE email a user ever receives about their own birthday.
- `TemplateRegistry.default()` registers it alongside the existing 15.
- `tests/emailContract.test.ts` declares required-field coverage for the new
  template, so a dispatcher that calls it without `recipientName` fails CI.

### One send path

- Removed `EmailService.send(payload, meta)`. The free-form path is gone.
- All outbound email goes through `EmailService.sendTemplate(template,
  context, recipient, recipientId)`. `TemplateRegistry.requireString()`
  validates the context before send; a missing field throws
  `ValidationError` rather than silently dropping.
- `tests/bugfixes.test.ts` BUG-05 now asserts that `sendTemplate` is the
  no-op path in test mode (the previous assertion against the deleted
  `send(...)` has been removed).

### Recipient policy classes

New file: `BackEnd/src/services/email/EmailRecipientPolicy.ts`. One abstract
base, three concrete policies:

- `BirthdayWishRecipientPolicy` — the birthday person, if approved.
- `BirthdayAlertRecipientPolicy` — every other approved user.
- `EventReminderRecipientPolicy` — every user who RSVP'd yes, plus the
  event creator (deduped), restricted to approved.

The rule "nobody is notified about themselves except via the wish" is
enforced at two layers:

- `BirthdayAlertRecipientPolicy` filters out the celebrant.
- `emailDispatcher.onBirthdayToday(celebrant, notify)` refuses to send when
  `celebrant.id === notify.id`.

### Dedup

`EmailService` keeps an in-memory `Set` of `${template}:${recipientId}:${sydney-date}`
dedup keys populated from the backend `FamilyClock`. Within a single warm
Lambda invocation the same template → same recipient → same Sydney calendar
day short-circuits before hitting EmailService.

The in-memory cache does not survive a cold start. That is the correct
boundary — scheduled jobs are already idempotent at the record level
(BirthdayEventJob checks for an existing event; BirthdayReminderJob
creates a notification per recipient and the notification layer dedups).
The dedup here is belt-and-suspenders for the "two warm invocations fire
within a minute" case, not the authoritative guarantee.

### BirthdayService

`BirthdayService.generateBirthdayReminders` now emits:

- On the day: one `birthday_wish` to the celebrant AND one `birthday_today`
  per other approved user.
- Within the 7-day window: one `birthday_reminder` per other approved user.

### Admin "emails today" view

An admin-only `EmailsToday` page under `/admin/emails-today` hits
`GET /api/admin/email-logs` (which proxies EmailService `/emails/logs`) and
groups the day's sends by template and recipient with per-status counts.

## Rollback

- Delete `BirthdayWishTemplate` from `TemplateRegistry.default()` and remove
  the `birthday-wish` branch from `NotificationDispatcherService.mapEmailTemplate`
  and `buildEmailContextFor`. The old wishless behaviour returns.
- To re-enable `emailService.send`, restore the method from Git history and
  reinstate the BUG-05 assertion. Nothing in production still calls it.

## Not yet shipped

- The "verify with a real wish/alert/reminder" step in the overnight
  prompt requires an approved test user and an `OWNER_EMAIL` setting; both
  were unavailable this run and the step is recorded as skipped in
  `docs/reports/OvernightRun3.md`.
