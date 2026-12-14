# Birthday wishlists

## Goal

The birthday person declares "what I'd love" so the family's gift
pool can point at something real. Family members picking a
contribution can optionally mark it as going "towards:" one of the
listed items.

Design origin: the "Birthday wishlists" section of
[SmallerFeatures.md](./SmallerFeatures.md).

## Data model

New collection `wishlistItems` on `BaseRepository<T>`:

```ts
interface IWishlistItem {
  id: string
  userId: string           // the birthday person on this event
  eventId: string          // the birthday event
  title: string
  url?: string             // http:// or https:// only
  imagePath?: string
  priceHint?: string       // free-form, e.g. "under $200"
  hidden: boolean          // admin moderation (e.g. bad link)
  hiddenBy?: string        // admin userId who hid it
  hiddenReason?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}
```

Indexes on `(eventId, createdAt)` for the read path, `(userId,
eventId)` for per-user lookups, and `deletedAt` for the standard
soft-delete scan.

Gift contributions carry a new optional `wishlistItemId: string` so a
contributor can mark which item they chipped in for.

## Endpoints

All flag-gated behind `FEATURE_WISHLISTS`. Return 404 when off.

| Method | Path | Who |
| ------ | ---- | --- |
| `GET`    | `/api/events/:eventId/wishlist`   | Any approved user. Hidden items filtered out except for admins/managers. |
| `POST`   | `/api/events/:eventId/wishlist`   | Birthday person only (admins can add on anyone's behalf for managed members). |
| `PATCH`  | `/api/wishlist/:id`               | Owner or admin. `hidden` toggle is admin-only. |
| `DELETE` | `/api/wishlist/:id`               | Owner or admin; soft-delete. |

The `POST /api/gift-pools/:id/contribute` and `/record-contribution`
schemas now accept an optional `wishlistItemId`.

## Screens

- **Event detail page (birthday events)** — a `WishlistWidget`
  renders above the gift pool. The birthday person (and admins) see
  Add/Edit/Remove controls; everyone else gets a read-only list.
- **Profile** — managed via the event detail page, since each
  wishlist is tied to a specific birthday event. Deliberately not a
  separate "my wishlists" page.
- **Contribute form** — when the pool's event has wishlist items, a
  "Towards (optional)" select appears. The picker is rendered under
  the on-behalf-of block and above the note field.

## Privacy

Two guardrails enforced server-side:

1. **The birthday person never sees who contributed towards what.**
   `GiftPoolViewPolicy` filters the contributions array for the
   celebrant to the empty list (no "Covered by {payer}" entries
   either — a covered-member card would leak that a contribution was
   made).
2. **Covered members never see the payer's wishlist pick.** The
   covered-member entry in the view policy strips `wishlistItemId`
   along with the amount, note, and reference. Only the payer sees
   their own choice.

Normal members who were the payer see their own contributions
including `wishlistItemId` — the brief's "members see only their own"
rule is already provided by `GiftPoolViewPolicy`.

## Admin controls

- Hide/unhide an item (`PATCH /api/wishlist/:id` with
  `hidden: true | false`). Admins see hidden items in the list with a
  "Hidden by admin" badge; members never see a hidden item at all.
- Delete any item (`DELETE /api/wishlist/:id`).
- Admins can also add items on behalf of another user — this is the
  seam for managed-member wishlists once that feature ships.

## Email

The `birthday-reminder` email template receives an optional
`wishlistUrl` payload field when the celebrant has at least one
active wishlist item on the event. The template renders a
"See {name}'s wishlist" link pointing at
`https://kinevents.vercel.app/events/{eventId}#wishlist`. When the
wishlist is empty (or the flag is off), no link appears.

## Tests

- `BackEnd/tests/wishlist.service.test.ts` — create/validation
  (title required, URL scheme), list filters hidden, update $set,
  unhide clears moderation fields, soft-delete removes from list,
  `countActiveForEvent` excludes hidden.
- `BackEnd/tests/giftPoolViewPolicy.test.ts` — three new cases:
  payer sees their own `wishlistItemId`, covered members don't, the
  birthday person sees no contributions at all.
- `FrontEnd/tests-e2e/wishlist.spec.ts` — mobile viewport layout
  assertion: widget fits 390×844, add button + link buttons stay
  ≥ 44×44, no horizontal scroll.

## Rollback

```bash
FEATURE_WISHLISTS=false FEATURE_ADMIN_PIN=true FEATURE_USE_COLLECTIONS=true \
  FEATURE_SHADOW_WRITES=true FEATURE_CALENDAR_SYNC=true FEATURE_EVENT_COMMENTS=true \
  FEATURE_WISHES_WALL=true FEATURE_SHARED_LISTS=true FEATURE_PAYMENTS_LEDGER=true \
  bash BackEnd/scripts/deploy.sh
```

Existing `wishlistItemId` values on contributions become harmless
orphans — read-path code doesn't dereference them on the member or
admin view.
