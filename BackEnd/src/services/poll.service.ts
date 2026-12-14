import { randomUUID } from 'crypto'

import { MongoConnection } from '../db/MongoConnection'
import { PollRepository, type IPollRow } from '../db/PollRepository'
import type { IPoll, IPollOption } from '../interfaces/poll.interface'

export interface ICreatePollInput {
  readonly question: string
  readonly options: readonly string[]
  readonly closesAt: string
  readonly createdBy: string
  readonly eventId?: string
}

export interface IPollServiceOptions {
  readonly repository?: PollRepository
}

export class PollValidationError extends Error {
  public constructor(message: string) {
    super(message)
    this.name = 'PollValidationError'
  }
}

/**
 * Family polls. One `polls` collection; per-option `votes: string[]`.
 *
 * - Create: any approved member; 2–6 options; closing date in the future.
 * - Vote: any approved member while the poll is open; one vote per
 *   person, change allowed until close. The write is a single
 *   `$pull` (removing the voter from every option) + `$push` (adding
 *   them to the chosen option) on the same document — Mongo makes
 *   this atomic, so 20 concurrent votes cannot lose each other.
 * - Close: creator or admin before `closesAt`; closes automatically
 *   once that time passes (read-side computation — never a scheduled
 *   mutation that could race).
 * - Delete: admin only; soft-delete keeps the row for history.
 */
export class PollService {
  private static readonly MinOptions: number = 2
  private static readonly MaxOptions: number = 6
  private static readonly MaxQuestionLength: number = 240
  private static readonly MaxOptionLength: number = 120
  private readonly repository: PollRepository

  public constructor(options: IPollServiceOptions = {}) {
    this.repository = options.repository ?? new PollRepository(MongoConnection.get())
  }

  public async create(input: ICreatePollInput): Promise<IPoll> {
    const question = input.question.trim()
    if (!question) throw new PollValidationError('Question is required')
    if (question.length > PollService.MaxQuestionLength) {
      throw new PollValidationError(`Question is too long (max ${PollService.MaxQuestionLength})`)
    }
    const optionLabels = input.options.map((o) => o.trim()).filter((o) => o.length > 0)
    if (optionLabels.length < PollService.MinOptions) {
      throw new PollValidationError(`A poll needs at least ${PollService.MinOptions} options`)
    }
    if (optionLabels.length > PollService.MaxOptions) {
      throw new PollValidationError(`A poll can have at most ${PollService.MaxOptions} options`)
    }
    for (const label of optionLabels) {
      if (label.length > PollService.MaxOptionLength) {
        throw new PollValidationError(`Option label too long (max ${PollService.MaxOptionLength})`)
      }
    }
    const uniq = new Set(optionLabels.map((l) => l.toLowerCase()))
    if (uniq.size !== optionLabels.length) {
      throw new PollValidationError('Options must be unique')
    }
    const closesAtMs = Date.parse(input.closesAt)
    if (!Number.isFinite(closesAtMs)) {
      throw new PollValidationError('Invalid closing date')
    }
    const now = new Date()
    if (closesAtMs <= now.getTime()) {
      throw new PollValidationError('Closing date must be in the future')
    }

    const nowIso = now.toISOString()
    const options: IPollOption[] = optionLabels.map((label) => ({
      id: randomUUID(),
      label,
      votes: [],
    }))
    const row: IPollRow = {
      id: randomUUID(),
      question,
      options,
      createdBy: input.createdBy,
      eventId: input.eventId,
      createdAt: nowIso,
      closesAt: new Date(closesAtMs).toISOString(),
      deletedAt: null,
    }
    await this.repository.insertOne(row)
    return this.toPoll(row)
  }

  public async getById(id: string): Promise<IPoll | null> {
    const row = await this.repository.findById(id)
    return row ? this.toPoll(row) : null
  }

  public async listAll(options: { includeClosed?: boolean } = {}): Promise<IPoll[]> {
    const rows = await this.repository.findMany({} as never, { sort: { createdAt: -1 } })
    const nowMs = Date.now()
    const items = rows.map((row) => this.toPoll(row))
    if (options.includeClosed) return items
    return items.filter((p) => !p.closedAt && Date.parse(p.closesAt) > nowMs)
  }

  public async listForEvent(eventId: string): Promise<IPoll[]> {
    const rows = await this.repository.findMany({ eventId } as never, { sort: { createdAt: -1 } })
    return rows.map((row) => this.toPoll(row))
  }

  public async vote(pollId: string, userId: string, optionId: string): Promise<IPoll> {
    const poll = await this.requireOpen(pollId)
    const option = poll.options.find((o) => o.id === optionId)
    if (!option) throw new PollValidationError('Unknown option')
    await this.repository.applyVote(pollId, userId, optionId)
    const refreshed = await this.repository.findById(pollId)
    if (!refreshed) throw new PollValidationError('Poll disappeared mid-vote')
    return this.toPoll(refreshed)
  }

  public async close(pollId: string, actorId: string, actorRole: string): Promise<IPoll> {
    const poll = await this.requirePoll(pollId)
    const isCreator = poll.createdBy === actorId
    const isAdmin = actorRole === 'admin' || actorRole === 'manager'
    if (!isCreator && !isAdmin) {
      throw new PollValidationError('Only the creator or an admin can close this poll')
    }
    if (poll.closedAt) return poll
    const now = new Date().toISOString()
    await this.repository.updateOne(pollId, {
      $set: { closedAt: now, closedBy: actorId },
    } as never)
    return { ...poll, closedAt: now, closedBy: actorId }
  }

  public async softDelete(pollId: string, actorRole: string): Promise<boolean> {
    if (actorRole !== 'admin' && actorRole !== 'manager') {
      throw new PollValidationError('Only admins can delete polls')
    }
    const row = await this.repository.findById(pollId)
    if (!row) return false
    await this.repository.softDelete(pollId)
    return true
  }

  public async nonVotersFor(pollId: string, allApprovedUserIds: readonly string[]): Promise<string[]> {
    const poll = await this.requirePoll(pollId)
    const voted = new Set<string>()
    for (const option of poll.options) {
      for (const voter of option.votes) voted.add(voter)
    }
    return allApprovedUserIds.filter((uid) => !voted.has(uid))
  }

  private async requirePoll(pollId: string): Promise<IPoll> {
    const row = await this.repository.findById(pollId)
    if (!row) throw new PollValidationError('Poll not found')
    return this.toPoll(row)
  }

  private async requireOpen(pollId: string): Promise<IPoll> {
    const poll = await this.requirePoll(pollId)
    if (poll.closedAt) throw new PollValidationError('Poll is closed')
    if (Date.parse(poll.closesAt) <= Date.now()) {
      throw new PollValidationError('Poll is closed')
    }
    return poll
  }

  private toPoll(row: IPollRow): IPoll {
    const { deletedAt: _deletedAt, ...rest } = row
    void _deletedAt
    return rest as IPoll
  }
}

export const pollService: PollService = new PollService()
