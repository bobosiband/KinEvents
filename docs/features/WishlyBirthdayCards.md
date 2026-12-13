# Wishly birthday cards

## Goal

Every family birthday in KinEvents gets a **Wishly card** — a shareable,
music-driven card where the recipient's photo dances through seven
themed scenes to a chosen track, ending on a message from the family.

KinEvents already owns the data (name, age, family message, birthday
reminders). Wishly already builds the card. This design integrates
them so an admin doesn't lift a finger per year: the card is created
once per member, updated each year, and surfaced in the existing
birthday touchpoints — the `birthday-wish` email, the birthday alert,
the event page and the wishes wall (see [CelebrationPage](./CelebrationPage.md)).

Bongani's rule for Wishly: **one photo per member, one card per
member, reused every year.** Replacing a photo overwrites the same
Cloudinary `publicId`. A member's `slug` never changes; each year
KinEvents `PATCH`es the same record (new age, new message, maybe a
new song or theme) and the same link goes out again.

## Context — what Wishly is today

Bongani built Wishly in [`bobosiband/Birthdays`](https://github.com/bobosiband/Birthdays)
(see its `README.md`, `DECISIONS.md`, `packages/shared/src/schemas.ts` and
`apps/api/api/cards.ts`). Relevant facts for this integration:

- Vite/React studio and viewer with Vercel serverless functions,
  Upstash Redis and Cloudinary.
- `POST /api/cards` accepts `createCardBodySchema`:
  - `recipient` (`name`, `age`)
  - `message`
  - `sender` (`name`, `relationship`)
  - `photo` (Cloudinary `publicId` with a focus point)
  - optional `track` — Jamendo id or uploaded clip
  - `theme`, `intensity`, per-scene `sceneConfig`
- Returns a short `/c/:slug` link and an `editToken`.
- The viewer plays seven scenes (balloon pop, sparkler text, cake,
  confetti, portrait zoom, countdown, final frame) timed to the song.
  The recipient's photo dances through each.
- Creation is **rate-limited only by IP** today. There is no API key.

The last point is the single biggest blocker — see
[Changes needed in Wishly](#changes-needed-in-wishly).

## Data model

Minimal footprint in KinEvents. Everything heavy lives in Wishly +
Cloudinary.

### Extend `users`

```ts
interface IUser {
  // ...existing
  birthdayCard?: {
    slug: string                 // Wishly /c/:slug — never changes across years
    editTokenCiphertext: string  // AES-256-GCM over editToken; see crypto note
    editTokenIv: string          // base64 IV
    photoPublicId?: string       // Cloudinary publicId; replacing overwrites
    photoFocusX?: number         // 0..1
    photoFocusY?: number         // 0..1
    defaultSongId?: string       // from the shared song library
    theme?: 'confetti' | 'sparkle' | 'cakewalk' | 'retro'
    intensity?: 'calm' | 'party'
    paused: boolean              // admin "switch off" — skip send + hide link
    lastSyncedYear?: number      // last year KinEvents PATCHed this card
    lastSyncedAt?: string
    createdAt: string
    updatedAt: string
  }
}
```

The `editToken` is a secret that would let anyone edit the card —
never send it to the browser. Store it server-side encrypted, keyed
by a new `WISHLY_TOKEN_KEY` env var, and decrypt only inside
`WishlyClient`.

### Shared song library

Separate from users. A content block keyed `wishly.songs`:

```ts
interface IWishlySongLibrary {
  key: 'wishly.songs'
  tracks: Array<{
    id: string               // stable key used by Wishly's API
    title: string
    artist: string
    durationMs: number
    source: 'jamendo' | 'uploaded'
    jamendoId?: string       // present when source === 'jamendo'
    licenseNotes?: string    // see Open questions
  }>
}
```

Admins curate the list. Every member's `defaultSongId` points at this
library — no per-member audio upload.

## Endpoints

All KinEvents side, on the backend. Wishly's own API is never called
directly from the browser.

| Method | Path | Who |
| ------ | ---- | --- |
| `GET /api/me/birthday-card` | authenticated | own card metadata (no editToken) |
| `PATCH /api/me/birthday-card` | authenticated | update message/theme/photo/song; own only |
| `POST /api/me/birthday-card/photo-upload-url` | authenticated | presigned Cloudinary upload (own slot) |
| `GET /api/admin/birthday-cards` | admin/manager | list every member's card state + health |
| `PATCH /api/admin/birthday-cards/:userId` | admin | override any member's card (or pause it) |
| `POST /api/admin/birthday-cards/:userId/preview` | admin | render-but-don't-send: returns a preview URL |
| `POST /api/admin/birthday-cards/:userId/regenerate` | admin | force-regenerate for this year |
| `GET /api/admin/wishly/songs` | admin | list the song library |
| `POST /api/admin/wishly/songs` | admin | add to the song library |
| `DELETE /api/admin/wishly/songs/:id` | admin | remove from the library |

The viewer link itself is a public `wishly.app/c/:slug` — no KinEvents
endpoint. The link is unlisted but anyone with it can view (see
[Privacy](#privacy)).

## Admin controls

- **Preview** a card before the family sees it (`/api/admin/.../preview`).
- **Edit** any member's photo, message, song, theme, intensity.
- **Regenerate** — picks up a changed song / theme and `PATCH`es Wishly.
- **Pause** per member (`paused: true` — card is skipped for the year, no
  reminder links). The admin can un-pause later.
- **Song library** — curate the shared track list; `licenseNotes` field
  surfaces the Jamendo license per track.

Every admin action writes a `wishly.*` audit log entry.

## Separate service or integrated?

**Recommended:** keep Wishly as its own service, with a thin
`WishlyClient implements IBirthdayCardProvider` in the backend.

- Wishly already has its own repo, Vercel project, Redis instance,
  Cloudinary account, and viewer URL (`wishly.app` / `wishly.vercel.app`).
  Merging it into the backend would mean moving the viewer, the editor
  and the Remotion-adjacent scene code — none of which the backend
  stack benefits from.
- Lifecycles are different. Wishly's hot path is public page views
  (viewer) — a much different cold-start and caching profile than the
  API Gateway + Lambda backend.
- Credential surface is different: Wishly needs the Cloudinary secret
  and Upstash token; the backend does not.
- The integration surface is tiny: `createOrUpdateCard`, `getCardHealth`,
  `renderPreview`. All behind one interface.

```ts
export interface IBirthdayCardProvider {
  createOrUpdate(input: ICreateCardInput): Promise<ICardCreated>
  updateForYear(slug: string, editToken: string, input: IYearlyUpdate): Promise<void>
  renderPreview(input: ICreateCardInput): Promise<{ previewUrl: string }>
  revoke(slug: string, editToken: string): Promise<void>
}
```

A `MockBirthdayCardProvider` lives in `tests/` so backend tests don't
hit the real Wishly.

## Timing

Updates run **7 days ahead** of each birthday, in the same scheduled
job that already sends the 7-day reminder (`BirthdayReminderJob` in
`src/jobs`). Idempotent per member per **Sydney** year — the job
looks at `birthdayCard.lastSyncedYear` and skips if already synced.

Pseudocode:

```ts
const sydneyYear = sydneyClock.yearOf(birthdayDate)
if (user.birthdayCard?.lastSyncedYear === sydneyYear) return
await wishlyClient.updateForYear(slug, editToken, {
  age: ageFor(sydneyYear),
  message: resolveMessage(user, sydneyYear),
  // theme / song pulled through unless overridden
})
await userRepository.updateOne(user.id, {
  $set: {
    'birthdayCard.lastSyncedYear': sydneyYear,
    'birthdayCard.lastSyncedAt': now.toISOString(),
  },
})
```

The `birthday-wish`, `birthday-today`, `birthday-reminder` and
`event-reminder` emails (and the birthday alert notification) get a
"See {name}'s wishlist · See {name}'s card" footer when the card
exists and isn't paused.

## Managed members

Works with [ManagedMembers](./ManagedMembers.md). The link is routed
to the guardian — the guardian receives the email and the alert, with
the same card URL. Photo + message changes for a managed member go
through the guardian via the existing managed-member admin surface.

## Privacy

The viewer URL is unlisted — a long opaque `slug` — but anyone with
the link can view. That's a feature (it's a card the family wants to
share), not a bug. Rules:

- The card shows **first name only**. Surname never appears. The
  Wishly `recipient.name` field is populated from `user.name.split(' ')[0]`.
- Photo consent is implicit by birthday membership today; `ManagedMembers`
  reuses the guardian's consent. Pausing a card takes it down from the
  family's touchpoints but **does not** revoke the live `slug` — a
  future PR adds `wishlyClient.revoke()` which marks the card as
  removed on Wishly's side (viewer shows a "no longer available" page).
- No PII is stored on Wishly beyond first name, age, message and photo.
- A takedown workflow: admin pauses → admin regenerates (optional) →
  admin revokes. Revoked slugs cannot be un-paused without creating a
  new card.

## Overlap with existing design docs

This section recommends one coherent path and marks the others as
superseded for the birthday case.

- **[Animations.md](./Animations.md)** — stays as the on-site animation
  for `/home`. Wishly is the per-member card; Animations is the family
  landing page. Different surfaces, no overlap.
- **[AnimatedEmails.md](./AnimatedEmails.md)** — **superseded for the
  birthday case.** Instead of rendering a per-year GIF per client, the
  email contains a hero image + a "See {name}'s card" CTA pointing at
  the Wishly link. The CSS-confetti fallback for Apple Mail stays as
  an optional flourish; the heavy Remotion GIF path isn't needed.
- **[CelebrationPage.md](./CelebrationPage.md)** — **complementary.**
  The wishes wall shows the written wishes from family; the Wishly
  card plays the music video. The celebrate page embeds the Wishly
  link in a card at the top: "Play {name}'s birthday card →".

Net: one card per member per year in Wishly, one wall per event in
KinEvents. No duplication of media.

## Storage estimate

Bongani's direction: one photo, one card, shared songs. With today's
13 members:

- **Cloudinary photos:** 13. Each replaced in place by `publicId`
  (`wishly/members/<userId>`). Stays ~13 even as family grows to 50.
- **Wishly card records (Redis):** 13 — one `slug` per member.
- **Song library:** ~20 tracks total, shared across all members. Small.
- **KinEvents side:** 13 `birthdayCard` sub-documents on `users`.
  Zero per-year rows.

Compared with per-year cards (current Wishly design): 13 members × 5
years = 65 cards in Redis, 65 Cloudinary originals if photos were
per-year. The reuse model is **5× smaller per decade**.

Cleanup: a `CleanupJob` sweep rejects orphan Cloudinary `publicId`s
(photos no longer referenced by any `user.birthdayCard`), similar to
the existing email-log and read-notification purge.

## Changes needed in Wishly

Blocking work in `bobosiband/Birthdays` before this ships:

1. **Server-to-server API key.** Replace IP rate-limiting for the
   `POST/PATCH/DELETE /api/cards` surface with a `KINEVENTS_API_KEY`
   header. Public creation stays rate-limited by IP; the new header
   bypasses the limit.
2. **Accept an existing Cloudinary `publicId`.** `createCardBodySchema`
   today uploads to a Wishly-owned path. Allow callers to pass a
   pre-signed `publicId` in a KinEvents-owned Cloudinary account (same
   account, prefix `wishly/members/<userId>`) so KinEvents can upload
   directly from the admin UI.
3. **Yearly `PATCH`** — Wishly already has an edit flow via `editToken`;
   this is reconfirming the shape:
   `PATCH /api/cards/:slug` with the editToken and the subset that can
   change year-to-year (`age`, `message`, `track`, `theme`, `intensity`).
4. **Revoke** endpoint — `DELETE /api/cards/:slug`, idempotent.
5. **Optional:** a server-rendered `GET /api/cards/:slug/preview-image`
   so KinEvents can embed a thumbnail in the email without the
   viewer's full JS load.

## Open questions

- **Jamendo licensing for automatic use.** Jamendo's standard license
  allows free non-commercial embeds; commercial use requires Jamendo
  Pro. KinEvents is non-commercial family use today — confirm that
  each curated track in the song library is cleared for the use case
  and store the specific license in `tracks[i].licenseNotes`. Open
  question: does Wishly's current public page count as "distribution"
  under Jamendo's terms when the link is shared externally?
- **Cloudinary account sharing.** Today Wishly owns a Cloudinary
  account. For the yearly-reuse model KinEvents writes to the same
  bucket. Shared credentials (via the server-to-server key) vs
  separate account with CDN origin pulls — picking the simpler one
  (shared) unless legal/vendor pushback.
- **Cost limits.** Wishly's Cloudinary + Upstash cost scales with
  renders, not records. 13 members × 1 card × ~1 viewer render per
  year is nothing. A ceiling on previews-per-member-per-day (admin
  preview endpoint) prevents accidental spin-up.
- **Shared workspace between repos.** KinEvents and Wishly are
  separate repos today. Do we publish the `WishlyClient` interface
  as a package (`@kinevents/wishly-client`) or keep it inline in the
  backend? Recommend inline for now — one call site.

## Implementation plan

Five small PRs; each independently reviewable and ships behind the
`FEATURE_WISHLY_CARDS` flag until the whole stack is in.

### PR 1 — `wishly-client-interface`

- New `IBirthdayCardProvider` interface + `WishlyClient` that calls
  Wishly's REST API with the `KINEVENTS_API_KEY` header.
- New env vars `WISHLY_API_URL`, `WISHLY_API_KEY`, `WISHLY_TOKEN_KEY`
  (AES-256 key for `editToken` at rest).
- `MockBirthdayCardProvider` for tests.
- No UI yet. No scheduled job yet. Flag off.

### PR 2 — `wishly-user-slot`

- Extend `IUser` with the `birthdayCard` sub-document and the AES
  helpers.
- `POST /api/me/birthday-card/photo-upload-url` (presigned Cloudinary
  URL in a KinEvents-owned prefix).
- `GET /api/me/birthday-card`, `PATCH /api/me/birthday-card`.
- Profile page gets a "My birthday card" section (photo + message +
  theme picker). Flag off.

### PR 3 — `wishly-admin`

- `GET /api/admin/birthday-cards` list + table on a new
  `/admin/birthday-cards` route.
- `PATCH /api/admin/birthday-cards/:userId` and
  `POST /api/admin/birthday-cards/:userId/preview` + `.../regenerate`.
- Song library endpoints + a simple Songs tab. Still flag off.
- Playwright coverage for the admin table at 390×844.

### PR 4 — `wishly-scheduled-sync`

- Extend `BirthdayReminderJob` with the 7-day-ahead sync.
- Mocked `WishlyClient` in tests, asserting idempotency per Sydney
  year.
- Dry-run mode gated by `FEATURE_WISHLY_CARDS=false`: the job counts
  what would sync but doesn't call Wishly.

### PR 5 — `wishly-turn-on`

- Add the "See {name}'s card" block to the `birthday-wish`,
  `birthday-today`, `birthday-reminder` and `event-reminder` emails
  plus the birthday alert.
- Celebrate page banner + link.
- Flip `FEATURE_WISHLY_CARDS=true` in prod. Smoke-test per the Cutover
  runbook pattern: sync one member in prod, confirm the Wishly card
  updates, confirm the email link resolves.

Each PR is small enough to review end-to-end in under 20 minutes.

## Verdict

**Separate service, integrated via one interface.** Wishly keeps its
own repo, stack, and credentials. KinEvents owns scheduling, admin
surface and per-user state. One `WishlyClient` behind one interface
is the entire seam between them.
