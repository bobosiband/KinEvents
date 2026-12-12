import type { IIndexSpec } from './BaseRepository'
import { BaseRepository } from './BaseRepository'

export type RsvpStatus = 'yes' | 'no' | 'maybe'

export interface IRsvp {
  id: string
  eventId: string
  userId: string
  status: RsvpStatus
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

/**
 * Per-user, per-event RSVP rows. Unique on (eventId, userId) so an RSVP
 * update is a single $set on the one row rather than a whole-document
 * rewrite on the event (the shape that lost RSVPs in production).
 */
export class RsvpRepository extends BaseRepository<IRsvp> {
  protected readonly collectionName: string = 'rsvps'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { eventId: 1, userId: 1 }, options: { unique: true, name: 'rsvp_event_user_unique' } },
    { spec: { userId: 1 }, options: { name: 'rsvp_by_user' } },
    { spec: { deletedAt: 1 }, options: { name: 'rsvp_deleted_at' } },
  ]
}
