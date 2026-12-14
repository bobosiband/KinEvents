# Family polls

## Goal

Quick "where should we go?" votes for the family, time-boxed. Any
approved member can start a poll with 2–6 options and a closing
time. Everyone else votes with one tap; they can change their vote
until the poll closes. Closed polls show the final counts.

Design origin: the "Family polls" section of
[SmallerFeatures.md](./SmallerFeatures.md).

## Data model

New collection `polls`:

```ts
interface IPollOption {
  id: string
  label: string
  votes: string[]
}

interface IPoll {
  id: string
  question: string
  options: IPollOption[]
  eventId?: string          // optional — attach a poll to an event
  createdBy: string
  createdAt: string
  closesAt: string          // ISO; poll auto-closes read-side after this
  closedAt?: string         // set by close() — explicit close
  closedBy?: string
  deletedAt?: string | null // soft delete
}
```

Indexes on `createdAt desc`, `closesAt`, `closedAt`, `eventId`,
`createdBy`, and `deletedAt`.

The vote list sits inside each option (`options[].votes: string[]`),
which makes the vote write a single atomic `$pull` + `$push` on the
same document — no shared-array races, no vote loss.

## Endpoints

Flag-gated behind `FEATURE_POLLS`. All return 404 when off.

| Method | Path | Who |
| ------ | ---- | --- |
| `GET`    | `/api/polls`                | Any approved. `?includeClosed=true` to include historical. |
| `POST`   | `/api/polls`                | Any approved. 2–6 options, closing date in the future. |
| `POST`   | `/api/polls/:id/vote`       | Any approved. Body: `{ optionId }`. |
| `POST`   | `/api/polls/:id/close`      | Creator or admin. |
| `GET`    | `/api/polls/:id`            | Any approved. |
| `DELETE` | `/api/polls/:id`            | Admin only; soft-delete. |

A successful create fans out one `poll_opened` notification per
approved member (except the creator) so they see it on next load.

## Voting mechanics

The service handles votes through a dedicated `PollRepository.applyVote(pollId, voterId, optionId)`:

1. `$pull` removes `voterId` from `options.$[].votes` (every option
   — a no-op if they haven't voted yet).
2. `$push` with `arrayFilters` adds `voterId` to the chosen
   option's `votes` array.

Both operations run as single-document updates, so Mongo serialises
concurrent writes on the same poll. 20 simultaneous votes land as 20
distinct entries — the contention test in
`BackEnd/tests/poll.service.test.ts` asserts this against an
in-memory fake that mirrors the same `pull-then-push` logic.

## Rules

- **Question:** required, ≤ 240 chars.
- **Options:** 2–6, each ≤ 120 chars, case-insensitive unique.
- **Closes at:** future ISO timestamp.
- **Vote:** one per person per poll; a repeat vote replaces the
  previous. Blocked once the poll is closed or its `closesAt` has
  passed (both checked server-side).
- **Close:** creator or admin before `closesAt`; the server also
  treats polls with `closesAt <= now` as closed on read — no
  scheduled close job, no race.
- **Delete:** admin only; soft-delete keeps the row for history.

## Screens

- **Home** — `PollsSection` renders above "Upcoming Events" when
  `FEATURE_POLLS` is on. Open polls first; closed polls in an
  expandable `<details>` block.
- **PollCard** — one card per poll. Each option is a tappable button
  (≥ 44 × 44) that shows the running count and share-of-votes bar.
  The user's own pick is highlighted with a check icon. Admins see
  Delete; the creator (or admin) sees Close.
- **CreatePollModal** — reuses the mobile-safe shared `Modal`.
  Question + 2–6 option inputs (add/remove) + datetime-local close
  picker. Defaults to 7 days ahead.

## Notifications

- **Create** — fan out `poll_opened` to every other approved member
  (in-app only; no email).
- **Closing soon** — reserved notification type
  `poll_closing_soon` for members who haven't voted the day before
  close. (Scheduled sweep lands separately — the type is registered
  so email/whatsapp dispatchers compile cleanly.)

Email is deliberately out — polls are quick in-app decisions, not
things to queue mail about.

## Tests

- `BackEnd/tests/poll.service.test.ts` — 14 cases: create validation
  (min/max options, past closesAt), voting records + idempotency on
  re-vote, voting unknown option, voting on closed poll, close
  permissions (creator/admin), delete permissions, **20 concurrent
  votes with none lost**, listAll filters closed by default,
  `nonVotersFor`.
- `FrontEnd/tests-e2e/polls.spec.ts` — mobile viewport harness at
  390 × 844: section visible, New Poll button ≥ 44 × 44, every
  option button ≥ 44 px tall, no horizontal scroll with long labels.

## Rollback

```bash
FEATURE_POLLS=false FEATURE_ADMIN_PIN=true FEATURE_USE_COLLECTIONS=true \
  FEATURE_SHADOW_WRITES=true FEATURE_CALENDAR_SYNC=true FEATURE_EVENT_COMMENTS=true \
  FEATURE_WISHES_WALL=true FEATURE_SHARED_LISTS=true FEATURE_PAYMENTS_LEDGER=true \
  FEATURE_WISHLISTS=true bash BackEnd/scripts/deploy.sh
```

Polls collection stays — flipping the flag back off just hides it
from the UI and makes every endpoint 404. Re-enabling later picks
right back up where it left off.
