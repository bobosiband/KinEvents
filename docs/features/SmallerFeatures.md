# Smaller features

Short design notes for the smaller features on the roadmap. Each is a
single-screen or single-interaction add-on; none needs its own service.
Every one is integrated into the main backend unless noted.

## Birthday wishlists linked to gift pools

### Goal

Let the birthday person declare "what I'd love" so the family's gift
pool points at something real.

### Data model

- Reuse `giftPools` with a new nullable `wishlistItemId` on contributions.
- `wishlistItems`: `{ id, userId, eventId: /* their birthday event */, title, url?, imagePath?, createdAt, updatedAt, deletedAt? }`
  Optional: `votes: Array<{ userId, weight }>` so family members can
  nudge the pool toward their favourite item.

### Endpoints

- `GET /api/events/:eventId/wishlist` — list for that event; member & up.
- `POST /api/events/:eventId/wishlist` — create (self only unless admin).
- `PATCH /api/wishlist/:id` — edit (owner or admin).
- `DELETE /api/wishlist/:id` — soft delete (owner or admin).

### Admin controls

Owner moderates urls/images on the wishlist page (hide / unhide).

### Verdict

**Integrate.** Shares `events` and `giftPools`; no external vendor.

---

## Chat reactions and replies

### Goal

Low-friction emotional feedback in the family chat without needing a
full comment thread.

### Data model

- Extend `IMessage`: `reactions: Record<string, string[]>` where key is
  emoji, value is array of userIds. Capped to 6 reactions per message.
- Threading: new `replyToMessageId: string | null`. A reply increments a
  denormalised `replyCount` on the parent.

### Endpoints

- `POST /api/chat/messages/:id/react` — body `{ emoji }`; toggle.
- `POST /api/chat/messages/:id/reply` — body `{ body }`; creates a new
  message with `replyToMessageId` set.

### Admin controls

Admins can remove any reaction (abuse mitigation).

### Verdict

**Integrate.** Hot path; no external services.

---

## Avatars

### Goal

Replace the generated initials-circle with a user photo.

### Data model

- Extend `IUser.avatarPath: string | null` pointing at an S3 key in a
  new `kinevents-avatars` bucket.
- No thumbnails stored — rely on CloudFront to resize on the fly.

### Endpoints

- `POST /api/me/avatar/upload-url` — returns a presigned S3 PUT URL.
- `PATCH /api/me/avatar` — body `{ s3Key }`; validates the key is in the
  user's own prefix.

### Admin controls

Admin can clear any user's avatar (returns to initials).

### Verdict

**Integrate** for metadata, but the S3 bucket is a separate CloudFormation
stack (`kinevents-avatars`) because its lifecycle (bucket policy,
CloudFront distribution) is independent of the backend Lambdas. Same
pattern as the EmailService split.

---

## RSVP plus-ones

### Goal

A member may bring a guest without creating a user account for them.

### Data model

- Add to the RSVP row (`rsvps` repository introduced in Phase 3.5):
  `plusOnes: Array<{ name, dietary?, ageBand: 'adult' | 'child' }>`.
- Events get `allowPlusOnes: boolean` (default false) and
  `plusOneLimit: number` (default 2 when enabled).

### Endpoints

Extend `POST /api/events/rsvp` to accept a `plusOnes` array.

### Admin controls

Event admin sees the full roster with plus-ones expanded.

### Verdict

**Integrate.** Pure data extension.

---

## Family polls

### Goal

Quick "where should we go?" votes, time-boxed.

### Data model

- `polls`: `{ id, question, options: Array<{ id, label, votes: string[] }>, createdBy, createdAt, closesAt, closedAt? }`
- Votes live inside the options array for atomic reads; a user can
  change their vote (removing from previous option) via `updateOne` with
  `$pull` + `$push`.

### Endpoints

- `GET /api/polls` / `POST /api/polls`
- `POST /api/polls/:id/vote` — body `{ optionId }`.

### Admin controls

Admin can close any poll early and delete polls that break community
rules (soft delete; the row stays).

### Verdict

**Integrate.** Tiny feature, no external services.

---

## Web push

### Goal

Push notifications to open PWA tabs — the family doesn't use SMS and
WhatsApp is not every member's primary channel.

### Data model

- `pushSubscriptions`: `{ id, userId, endpoint, p256dh, auth, userAgent,
  createdAt, lastUsedAt, revokedAt? }` — one row per device per user.

### Endpoints

- `POST /api/me/push/subscribe` — body: Web Push subscription JSON.
- `DELETE /api/me/push/subscription/:id`.

### Admin controls

Admin can revoke all subscriptions for a user from the user-detail page
(if the user reports their device was stolen).

### Dispatch

Push is a new channel in `NotificationDispatcherService`, driven by the
user's `notificationPrefs.channels`. Sent via `web-push` from a new
`PushTransport` class behind `IPushTransport` so a vendor swap only
touches one file.

### Verdict

**Integrate.** Web Push uses VAPID keys — no third-party vendor; the
keys sit next to `JWT_SECRET` in Lambda env.

---

## WhatsApp reminders

### Goal

The current WhatsApp scaffolding sends basic notifications; make it a
proper channel per-template.

### Data model

- No new tables. Reuse `notificationPrefs.channels.includes('whatsapp')`
  and the existing WhatsApp phone on `IUser`.

### Endpoints

Already in place via `whatsapp-dispatcher.service.ts`. The design work
is to add per-template parity with EmailService:

- A WhatsApp-template registry (template IDs, approved by Meta).
- Rate-limiting and quiet hours (07:00–21:00 Sydney).
- A dry-run mode for local testing.

### Admin controls

Admin toggles `whatsappEnabled` per user (useful when a number is bad)
and sees delivery status in the Emails / WhatsApp tab.

### Verdict

**Separate stack** eventually, mirroring EmailService. WhatsApp has its
own vendor credentials, its own rate limits, and a different cold-start
profile. In the near term, keep it inside the backend; the extraction
can come after the data-split cutover.
