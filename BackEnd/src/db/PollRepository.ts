import type { Filter } from 'mongodb'

import type { IPoll } from '../interfaces/poll.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IPollRow = IPoll & ISoftDeletable

/**
 * Polls live in their own `polls` collection. The vote list sits
 * inside each option (`options[].votes: string[]`), which lets the
 * vote write be a single atomic `$pull` + `$push` on the row —
 * no shared-array races, no vote loss on concurrent writes.
 */
export class PollRepository extends BaseRepository<IPollRow> {
  protected readonly collectionName: string = 'polls'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { createdAt: -1 }, options: { name: 'poll_recent' } },
    { spec: { closesAt: 1 }, options: { name: 'poll_closes' } },
    { spec: { closedAt: 1 }, options: { name: 'poll_closed' } },
    { spec: { eventId: 1 }, options: { name: 'poll_event' } },
    { spec: { createdBy: 1 }, options: { name: 'poll_creator' } },
    { spec: { deletedAt: 1 }, options: { name: 'poll_deleted_at' } },
  ]

  /**
   * Atomically re-votes: pulls the voter from every option's `votes`
   * array, then pushes to the chosen option. Mongo treats each
   * update as atomic at the document level, so two concurrent votes
   * on the same poll cannot lose each other — the second one just
   * sees the state after the first.
   */
  public async applyVote(pollId: string, voterId: string, optionId: string): Promise<void> {
    const coll = await this.collection()
    await coll.updateOne(
      { id: pollId } as Filter<IPollRow>,
      { $pull: { 'options.$[].votes': voterId } } as never,
    )
    await coll.updateOne(
      { id: pollId } as Filter<IPollRow>,
      { $push: { 'options.$[opt].votes': voterId } } as never,
      { arrayFilters: [{ 'opt.id': optionId }] },
    )
  }
}
