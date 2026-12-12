# Managed members (family without email)

## Goal

Let an admin add family members who have no email address — young children, elderly relatives, anyone the family wants represented in KinEvents but who cannot or should not log in. Managed members:

- appear in the birthday list and get auto-generated birthday events and gift pools exactly like full members
- are linked to one or more guardians (existing `Full` users) who can act on their behalf (RSVP, contribute, receive their birthday email)
- can be upgraded to a full member later without losing their history

This supports the long-term goal that KinEvents is a self-management tool — family changes happen in the admin screens, not in code.

## Data model

### Extend `users`

```ts
enum AccountType { Full = 'full', Managed = 'managed' }

interface IUser {
  // ...existing fields
  accountType: AccountType   // existing users are 'full'
  guardianIds?: string[]     // managed users only; each id must reference a Full user
}
```

- Managed users have no `email`, no `password`, no `pinHash`, no auth history. `accountType: 'managed'`, `email: null | undefined`.
- Managed users have `name`, optional `birthday` (`YYYY-MM-DD`), optional `phoneE164` (so admins can call them via the phone link).
- Full users default to `accountType: 'full'` on insert. The migration script sets `accountType: 'full'` on every legacy user (already approved) and copies `guardianIds` through as-is (empty for existing rows).
- The existing email index is tightened to a **partial** unique index: `{ email: 1 }` with `partialFilterExpression: { email: { $type: 'string' } }`. Managed rows with `email: null` do not collide with each other or with full members.

### No new collection

Managed members live in `users` alongside full members. One collection, one `BaseRepository<IUser>`. The split is a flag, not a new store.

## Rules

Expressed as Java-style policy classes; one responsibility each. No new runtime behaviour without a corresponding class.

### `ManagedMemberPolicy`

| Rule | Source of truth | Enforced in |
| ---- | --------------- | ----------- |
| A managed user cannot log in | `authService.resolveLogin` returns `Forbidden` if `user.accountType === 'managed'` | auth handler |
| A managed user has no PIN | `pinSetupRequest`, `pinVerify`, `pinChange` all 404 for a managed user | PIN handlers |
| A managed user has no rate-limit counter | `AuthThrottleService.record` short-circuits on managed | throttle service |
| A managed user has at least one guardian | `ManagedMemberPolicy.assertHasGuardian(user)` on create / update | admin handlers |
| Every `guardianId` references an existing Full user that is not soft-deleted | `ManagedMemberPolicy.resolveGuardians` | admin handlers |
| Managed members are never auto-deleted by `SoftDeletePurgeJob` | job filter `accountType !== 'managed'` | cleanup job |

### Admin is god

An admin can:

- create, edit, link, unlink, soft-delete, restore any managed member
- change the full `guardianIds` set on any managed member, including replacing it entirely
- RSVP or contribute on behalf of any managed member (not just their own linked children)
- upgrade any managed member to a full member by setting an `email`

Managers inherit the admin permissions for managed members (consistent with `AdminPagePolicy` today).

### Guardian is limited

A guardian can only act for a managed member whose `guardianIds` includes the guardian's own id. Specifically:

- `GuardianPolicy.canActFor(guardian, managed): boolean = managed.accountType === 'managed' && managed.guardianIds.includes(guardian.id)`
- RSVP / contribute endpoints accept an optional `onBehalfOfUserId` param. When set, the policy must allow it; otherwise 403.
- Guardians see their linked children on their profile (`GET /api/me/children` → full list of linked managed users).

### Birthdays

- `BirthdayEventJob` iterates over every approved user, including managed users. One event is generated per birthday.
- `BirthdayReminderJob` likewise. Guardians get the alerts about their children (via the email routing below).
- Gift pools open against the birthday event with the managed user as the beneficiary.

### Emails

All email dispatchers get a `RecipientResolver` step that expands a target user into actual email recipients:

- **Full user**: themselves.
- **Managed user**: their guardians (deduped). If the managed user has no guardians, nobody.

Per template:

| Template | To (for a managed celebrant) | Wording |
| -------- | ---------------------------- | ------- |
| `birthday-wish` | each guardian | "Wish {name} a happy birthday from the family" |
| `birthday-today` | every approved user except the celebrant's guardians (same as today, but with the celebrant filtered out via the existing `BirthdayAlertRecipientPolicy`) | unchanged |
| `birthday-reminder` | every approved user except the celebrant's guardians | unchanged |
| `event-reminder`, `event-created`, `event-updated`, `event-cancelled`, `rsvp-confirmation`, `access-approved`, `welcome`, `role-changed`, `account-updated`, `announcement`, `login-pin`, `new-device-alert` | not applicable (managed users have none of these flows) | — |

Dedup (`template:recipient:sydneyDate`) runs on the resolved recipient id, so a guardian with two managed children on the same day receives two birthday-wish emails (different template-context, different recipient keys — intentional; see `BirthdayWishForManagedTemplate` below).

A new template variant may be cleanest:

- `BirthdayWishForManagedTemplate` (`birthday-wish-for-managed`, data: `{ guardianName, childName }`) — rendered as "Wish {childName} a happy birthday from the family". Keeping it a separate template name means dedup is per `(guardianId, childId, date)`, not `(guardianId, date)`, so two children's emails are not deduped against each other.

Birthday emails to the celebrant themselves are suppressed for managed users (they have no inbox).

### Guardian acting-on-behalf

- `POST /api/events/:id/rsvp` — body may include `onBehalfOfUserId`. Admin: no check. Guardian: must pass `GuardianPolicy.canActFor`. Resulting `IRsvp` records `actorId = guardian.id`, `userId = managed.id` (new field). The event roster shows "Managed-Child (via Guardian-Name)" using a `RosterRowView` helper.
- `POST /api/gift-pools/:id/contribute` — same pattern. `IGiftContribution` records `actorId`.
- Audit log entries record both ids: `{ actorId, subjectId, action }`.

### Becoming a full member

An admin PATCH on the managed user with a new `email`:

1. Validate the email is new (partial unique index enforces it).
2. Flip `accountType` to `'full'`.
3. Clear `guardianIds`.
4. Create an `access-approved` row and dispatch the welcome email (if the admin opts in — a `sendWelcomeEmail: boolean` param on the endpoint).

History (RSVPs, contributions, birthday events) stays attached to the same `userId`. No new user is created. The guardian relationship becomes historical only; audit entries still reference the old `guardianIds` by the actor fields on each write.

## Endpoints

| Method | Path | Who | Notes |
| ------ | ---- | --- | ----- |
| `POST /api/admin/users/managed` | admin, manager | create | body `{ name, birthday?, phoneE164?, guardianIds: string[] }` |
| `PATCH /api/admin/users/managed/:id` | admin, manager | edit any field | including `guardianIds` replacement |
| `POST /api/admin/users/managed/:id/upgrade` | admin, manager | upgrade | body `{ email, sendWelcomeEmail?: boolean }` |
| `DELETE /api/admin/users/managed/:id` | admin, manager | soft-delete | `users.deletedAt` |
| `POST /api/admin/users/managed/:id/restore` | admin, manager | restore | clears `deletedAt` |
| `GET /api/me/children` | authenticated | list the caller's linked managed users | returns `[]` when none |
| `POST /api/events/:id/rsvp` | authenticated | add `onBehalfOfUserId` param | guardian or admin |
| `POST /api/gift-pools/:id/contribute` | authenticated | add `onBehalfOfUserId` param | guardian or admin |

Swagger: each endpoint documented with its policy and the `onBehalfOfUserId` contract. The existing route-policy registry (`routePolicies.ts`) gets rows for every new path; the CI coverage test fails if any route is missing.

## Admin UI

On `/admin/users`:

- A new "Family members without email" section listing managed users with columns: name, birthday, phone, guardians, "upgrade" button, "edit" button.
- "Add family member (no email)" button → modal with: name, birthday, phone, guardian picker (a multi-select of existing Full users).
- Clicking a guardian name in the row opens that Full user's edit page (existing screen).

On any member list (dashboard tiles, birthday list, roster): a small "child" badge `child` next to the name when `accountType === 'managed'`.

Guardian experience:

- RSVP form on `EventDetail` grows a "RSVP for" picker when the caller has children. Defaults to themselves. Children appear as options.
- Contribute form on a gift pool grows the same picker.
- Profile page shows "My family" with a list of linked children.

## Separate service or integrated

**Integrated.** Managed members are rows in the existing `users` collection with `accountType: 'managed'`. The reasons:

- Birthdays, RSVPs, gift pools, audit logs already key on `userId`. Splitting into a separate collection would fork every join and double every repository.
- The upgrade path (`managed` → `full`) is trivial when they share the same `userId` — just flip the field. A separate collection would force a copy + history-rewrite.
- The permission policies (`ManagedMemberPolicy`, `GuardianPolicy`) are small and new; the gain from isolating them into a service doesn't outweigh the integration cost.

What is new:

- `ManagedMemberService` — admin create / edit / upgrade. Thin; delegates to `UserRepository` + the policies above.
- `GuardianPolicy`, `ManagedMemberPolicy` — pure rule classes, zero I/O.
- `RecipientResolver` — expands `userId` to emails for a given template. Lives in the email layer.

## Open questions

1. **Phone number for the family — do guardians share it?** Current proposal: a managed user can store their own `phoneE164` (e.g. a grandparent who answers landline calls). Guardians' phones live on the Full user. Family roster shows the managed phone when present, otherwise falls back to the primary guardian's phone.
2. **Multiple guardians voting on RSVP.** First writer wins. The roster shows `(via Guardian-Name)` of the actor. If a second guardian re-RSVPs, it overwrites. No conflict resolution UI until there's a reported case.
3. **Auto-RSVP for shared events.** Should a guardian's "yes" automatically RSVP their children too? Proposed default: **no**, keep the `onBehalfOfUserId` explicit. A convenience checkbox on the RSVP form can batch multiple submissions.
4. **Upgrade email on a managed user's first login.** When an admin flips a managed user to `full`, do we trigger a login-pin flow since there's no password? Proposal: send the same `access-approved` email the admin flow sends, the user signs in email-only like any member, no PIN (members never have PINs).
5. **Deletion of the last guardian.** What happens to the managed user if their one guardian is deleted? Proposal: the managed user becomes **inaccessible but not deleted** — reads still return them (birthday, roster) but no one can act on their behalf until an admin assigns a new guardian. Admins see a banner on the user's row.
6. **Guardian seeing child's birthday emails.** Today guardians receive `birthday-today` alerts for every approved user. Sending them a `birthday-wish` from their own kid is awkward ("wish yourself a happy birthday for Alex"). Proposal: suppress `birthday-today`/`birthday-reminder` to the celebrant's own guardians — they already got `birthday-wish-for-managed`.

## Planned tests

### Unit (policies, no I/O)

- `ManagedMemberPolicy.assertHasGuardian` — throws on empty list, passes on one+.
- `ManagedMemberPolicy.assertAllGuardiansAreFull` — rejects a guardian id that resolves to a managed user or a soft-deleted user.
- `GuardianPolicy.canActFor` — matrix: admin, manager, guardian-of, guardian-not-of, self (always false for managed).

### Integration (service + repository, in-memory Mongo)

- `ManagedMemberService.create` persists with `accountType: 'managed'`, `email: null`, guardians set.
- `.update` cannot flip `accountType` to `full` without an email; conversely an email flips `accountType` automatically and clears `guardianIds`.
- `.upgrade` fails if the email is taken by another Full user.
- `RecipientResolver.expand(celebrant: managed)` returns the guardians' emails; `.expand(celebrant: full)` returns the celebrant.
- `BirthdayEventJob` creates events for managed users with no email.
- `BirthdayReminderJob` dispatches `birthday-wish-for-managed` to each guardian, deduped per `(guardianId, childId, date)`.
- Soft-delete purge skips managed users regardless of `deletedAt`.

### Endpoint (handler + policy)

- `POST /api/admin/users/managed` — 403 for member, 200 for admin and manager, 400 if `guardianIds` empty, 400 if guardian id is managed or soft-deleted.
- `PATCH /api/admin/users/managed/:id` — guardian replacement is a full replace (not merge).
- `POST /api/admin/users/managed/:id/upgrade` — 409 on duplicate email, 200 on new email, follows with `access-approved` dispatcher when `sendWelcomeEmail: true`.
- `POST /api/events/:id/rsvp` with `onBehalfOfUserId` — 403 for non-guardian non-admin, 200 otherwise, roster shows `(via …)`.
- `GET /api/me/children` — returns only the caller's linked managed users, not every managed user.

### End-to-end

- Admin flow: log in as admin, create a managed member with a guardian, see the "child" badge on the roster, RSVP as the guardian on their behalf, confirm the event detail shows "(via admin-name)", flip `adminPin` off/on without touching the managed row.

## Implementation plan — small PRs

Each PR is behind `featureFlags.managedMembers` (new flag, default `false`). Flip the flag only after PR 5 lands.

1. **`bongani/managed-members-model`** — add `accountType` and `guardianIds` to `IUser`, tighten the email index to partial, extend the migration script to set `accountType: 'full'` on existing rows. Policies (`ManagedMemberPolicy`, `GuardianPolicy`) in place but unused.
2. **`bongani/managed-members-service`** — `ManagedMemberService` with unit + repository tests. No handlers yet.
3. **`bongani/managed-members-admin-endpoints`** — admin create / edit / upgrade / delete / restore endpoints; Swagger; `routePolicies.ts` rows. Flag-gated with 404 when off.
4. **`bongani/managed-members-guardian-flows`** — `onBehalfOfUserId` param on RSVP and contribute, `GET /api/me/children`, audit log records actor + subject.
5. **`bongani/managed-members-email-routing`** — `RecipientResolver`, `BirthdayWishForManagedTemplate`, dispatcher wiring; tests that a managed celebrant's wish reaches the guardians.
6. **`bongani/managed-members-admin-ui`** — the "Family members without email" section on `/admin/users`, the add / edit modals, the "child" badge, the guardian's children picker on RSVP and contribute, "My family" on the profile. End-to-end test.
7. **`bongani/managed-members-flag-on`** — flip `featureFlags.managedMembers = true` in production; smoke test; document the rollback (flag off + redeploy).

Rollback at any stage is a single flag flip. The schema additions (`accountType`, `guardianIds`, partial index) stay in place even on rollback — they are additive and backwards-compatible with every existing read.
