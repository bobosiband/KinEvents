# Gamification

## Goal

Give the family a light, warm reason to keep showing up. A points ledger
rewards acts of care (sending a birthday wish, RSVPing on time,
contributing to a gift pool) without turning the app into a leaderboard
sport. Rewards are real-world things chosen by the owner — a bottle of
Mum's favourite wine, the next family-dinner seat of honour — not virtual
trinkets.

## Data model

- `pointsLedger` (append-only): `{ id, userId, action, points, context: { eventId?, poolId?, wishId? }, awardedAt, awardedBy: 'system' | adminId, correctionOf?: entryId }`
- `questDefinitions`: `{ id, title, description, startAt, endAt, rule: { kind: 'count' | 'streak' | 'one-shot', action, target }, points, scope: 'all' | roleList, badge?: badgeId }`
- `questProgress` (derived or cached): `{ userId, questId, current, completedAt?, lastEventAt }`
- `badges`: `{ id, title, description, icon, awardedFor: { kind: 'quest' | 'manual', questId? } }`
- `badgeAwards`: `{ id, userId, badgeId, awardedAt, questEntryId? }`
- `rewards`: `{ id, title, description, costPoints, status: 'available' | 'reserved' | 'claimed', reservedBy?, imageUrl? }`
- `rewardClaims`: `{ id, userId, rewardId, claimedAt, redeemedAt?, note? }`

Points are never decremented by a user action; a correction is a new
entry with a negative `points` and `correctionOf` pointing at the
original entry. The ledger is the authoritative balance.

## Auto-awarded actions (first pass)

| Action | Points | Guard |
| --- | --- | --- |
| Send a birthday wish on the day | 10 | Once per celebrant per year |
| RSVP yes within 24h of invite | 5 | Once per event |
| Approve a contribution (manager/admin) | 2 | Once per contribution |
| Create an event the family RSVPs yes to | 10 | Once the event's RSVP yes count hits 3 |
| Post on the wishes wall | 3 | Once per celebration page |
| Complete profile (name + photo + birthday) | 15 | Once |
| 7-day streak of opening the app | 20 | Rolling, resets on break |

## Leaderboards

Three windows: weekly, monthly, and seasonal. Each is a cached sum over
the ledger; nothing is written to the leaderboard table — recomputed on
read, cached 5 minutes. All leaderboards inclusively list every user,
never just the top 5, so nobody (especially older relatives) feels
left out.

## Rewards

Owner only creates rewards; owner decides when to mark `redeemedAt`. The
UI shows "You have X points — redeemable for Y, Z." Rewards never expire.

## Admin controls

- Define quests (admin or manager).
- Approve / reject manually awarded badges or point adjustments.
- Mark a reward as claimed + delivered.
- Audit: every ledger row is read-only and every correction keeps its
  reference.

## Anti-gaming

- Actions are keyed by their target: one wish per celebrant per year even
  if posted ten times.
- Streaks require a real page visit (recorded server-side on
  `GET /api/me/activity-ping` — cannot be forged by a scheduled job).
- Negative-points corrections are the only way to undo an award, and they
  require admin.

## Inclusivity

- No age bucketing; children and grandparents share a leaderboard but
  each is celebrated for their own participation (the wishes wall shows a
  "most hearted" badge, not a ranking).
- Translations: all new strings go through the existing string table so
  older relatives can read Shona / isiNdebele versions when added.

## Open questions

- Should quests ever expire silently or always mark "didn't complete"? Owner call.
- One shared family leaderboard, or a per-branch (surname) view? Current
  recommendation: one family, with a "your branch" filter.
- Points per manual gift-pool contribution — tempting but risks
  rewarding big spenders. Current recommendation: fixed 3 points per
  contribution regardless of amount.

## Verdict

**Integrate into the main backend.** Shares `users`, `events`,
`giftPools`, `wishes`. No external vendor credentials. Cold-start cost
is negligible (points are a small write + a cached aggregate).
