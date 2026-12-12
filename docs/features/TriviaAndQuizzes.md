# Trivia and quizzes

## Goal

Family trivia stitches memory into play. "Whose birthday is in April?",
"Who hosted the 2024 reunion?", "What's Mum's favourite colour?" — a
weekly pack keeps the app warm between events, and a live quiz mode
turns a family gathering into a shared game.

## Data model

- `questions`: `{ id, prompt, options: string[] | null, correctAnswerIndex | correctAnswer, kind: 'auto' | 'submission', source: { type: 'birthday' | 'event' | 'custom', refId? }, approvedAt?, approvedBy?, hiddenAt?, difficulty: 'easy' | 'medium' | 'hard' }`
- `quizPacks`: `{ id, title, description, questionIds: string[], windowStart, windowEnd, status: 'draft' | 'live' | 'archived' }`
- `quizAttempts`: `{ id, userId, packId, questionId, answerIndex | answer, isCorrect, answeredAt }`
- `liveSessions`: `{ id, packId, hostId, status: 'lobby' | 'running' | 'finished', startedAt?, endedAt?, scoreboard: Array<{ userId, score, lastAnsweredAt }> }`
- `livePresence`: `{ sessionId, userId, joinedAt, lastHeartbeatAt }` (TTL index for cleanup)

## Auto-generation sources

A small background job walks `users`, `events`, and `giftPools` once a
week to propose fresh questions, all stored with `kind: 'auto'`:

- Birthdays: "Whose birthday is in {month}?" (one per month that has
  birthdays), "Who is turning {age} this year?".
- Events: "Where was {event.title} held?" (uses `event.location`),
  "What day of the week is {event.title}?".
- Relationships: once a lightweight relationship graph exists, "Who is
  {user}'s sibling?".

Auto-generated questions default to `approvedAt: null` — admins approve
them before they land in a pack. Approval is a single-click admin UI.

## Question of the day

A cron each morning picks one `approvedAt != null` question not yet
served to the user and pushes it to the home screen. A correct answer
is a ledger entry (ties into the Gamification doc) of 2 points.

## Weekly packs

A pack of 5 approved questions goes live every Monday at 07:00 Sydney.
Any approved question can be in a pack; the admin curates them in a
`quizPacks` draft and promotes to `live`. Members can attempt a pack
at any time between `windowStart` and `windowEnd`.

## Live gathering mode

A host (admin or manager) starts a live session by picking a pack and
sharing a short code (room code). Everyone joins from their own phone.
The host advances questions; each player answers against a 20-second
timer; scores stream to every participant. A live session is a web
socket conversation, not HTTP polling — see "Open questions" for the
hosting decision.

## Family submissions

Any user may submit a question via `POST /api/quiz/questions/submit`.
It lands as `kind: 'submission'` and `approvedAt: null`. Admin approves
it in the moderation queue; approved submissions earn the submitter 5
points. Hidden submissions never appear to other users.

## Quiz library

The admin page lists:

- Pending submissions (approve/reject).
- Approved pool (filter by source, difficulty, pack).
- Packs (filter by status).
- Live session history.

## Scoring rules

- 2 points for a correct standard question.
- 3 points for a correct hard-difficulty question.
- -1 point for a wrong answer in a live session (wrong answers in
  async packs cost nothing).
- Live sessions award bonus "fastest finger" points to the first
  correct answerer (+1).
- A perfect pack earns a "Pack champion" badge once per pack.

## Admin controls

- Approve / reject submitted and auto-generated questions.
- Edit approved questions in-place (edits bump `editedAt`, keep history).
- Hide a question across every pack with one click.
- Promote a draft pack to live; archive a live pack.
- Start / end a live session; kick participants.

## Open questions

- Live mode wants WebSockets; the current backend is Lambda-only. A
  short-poll scoreboard (2s) works but feels laggy. Owner call:
  (a) accept the 2s polling trade-off; (b) add a separate Fargate
  service for live sessions; (c) use API Gateway WebSockets.
  **Recommendation:** start with polling (b/c can land later without
  changing the data model).
- Should auto-questions with `approvedAt: null` ever be shown to users
  as "preview"? Probably no — approval is cheap and keeps quality high.
- Translation of generated questions — defer until the shared string
  table lands.

## Verdict

**Integrate into the main backend** for everything except the live
session scoreboard. Scaffolded as flag-gated endpoints on the
`kinevents-backend` stack; the live-session scoreboard stays a separate
concern that can be bolted on later.
