import { randomUUID } from 'crypto'

import { PollService, PollValidationError } from '../src/services/poll.service'
import { PollRepository, type IPollRow } from '../src/db/PollRepository'

class InMemoryPollRepository extends PollRepository {
  public readonly rows: Map<string, IPollRow> = new Map()
  public constructor() { super(null as never) }
  public async insertOne(entity: IPollRow): Promise<void> { this.rows.set(entity.id, structuredClone(entity)) }
  public async findById(id: string): Promise<IPollRow | null> {
    const r = this.rows.get(id)
    return r && !r.deletedAt ? r : null
  }
  public async findMany(filter: Record<string, unknown>): Promise<readonly IPollRow[]> {
    return [...this.rows.values()].filter((r) =>
      !r.deletedAt && Object.entries(filter ?? {}).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v),
    )
  }
  public async updateOne(id: string, update: unknown): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    const u = update as { $set?: Partial<IPollRow> }
    this.rows.set(id, { ...r, ...(u.$set ?? {}) })
  }
  public async softDelete(id: string): Promise<void> {
    const r = this.rows.get(id); if (!r) return
    this.rows.set(id, { ...r, deletedAt: new Date().toISOString() })
  }
  public async applyVote(pollId: string, voterId: string, optionId: string): Promise<void> {
    const r = this.rows.get(pollId); if (!r) return
    const next = structuredClone(r)
    for (const option of next.options) {
      option.votes = option.votes.filter((v) => v !== voterId)
    }
    const picked = next.options.find((o) => o.id === optionId)
    if (picked && !picked.votes.includes(voterId)) picked.votes.push(voterId)
    this.rows.set(pollId, next)
  }
}

function makeService(): { service: PollService; repo: InMemoryPollRepository } {
  const repo = new InMemoryPollRepository()
  const service = new PollService({ repository: repo })
  return { service, repo }
}

function futureIso(minutes: number = 60): string {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString()
}

describe('PollService', () => {
  it('creates a poll with the stated options and defaults to open', async () => {
    const { service } = makeService()
    const poll = await service.create({
      question: 'Beach or park?',
      options: ['Beach', 'Park'],
      closesAt: futureIso(),
      createdBy: randomUUID(),
    })
    expect(poll.question).toBe('Beach or park?')
    expect(poll.options).toHaveLength(2)
    expect(poll.closedAt).toBeUndefined()
    expect(poll.options.every((o) => o.votes.length === 0)).toBe(true)
  })

  it('rejects polls with fewer than 2 options', async () => {
    const { service } = makeService()
    await expect(service.create({
      question: 'Q', options: ['Only one'], closesAt: futureIso(), createdBy: randomUUID(),
    })).rejects.toThrow(PollValidationError)
  })

  it('rejects polls with more than 6 options', async () => {
    const { service } = makeService()
    await expect(service.create({
      question: 'Q', options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      closesAt: futureIso(), createdBy: randomUUID(),
    })).rejects.toThrow(PollValidationError)
  })

  it('rejects polls with a past closesAt', async () => {
    const { service } = makeService()
    await expect(service.create({
      question: 'Q', options: ['a', 'b'],
      closesAt: new Date(Date.now() - 1000).toISOString(),
      createdBy: randomUUID(),
    })).rejects.toThrow(PollValidationError)
  })

  it('voting records the user on the chosen option', async () => {
    const { service } = makeService()
    const poll = await service.create({
      question: 'Pick one', options: ['A', 'B'], closesAt: futureIso(), createdBy: randomUUID(),
    })
    const voter = randomUUID()
    const after = await service.vote(poll.id, voter, poll.options[0].id)
    expect(after.options[0].votes).toContain(voter)
    expect(after.options[1].votes).not.toContain(voter)
  })

  it('a user changing their vote never shows up in both options', async () => {
    const { service } = makeService()
    const poll = await service.create({
      question: 'Pick one', options: ['A', 'B'], closesAt: futureIso(), createdBy: randomUUID(),
    })
    const voter = randomUUID()
    await service.vote(poll.id, voter, poll.options[0].id)
    const changed = await service.vote(poll.id, voter, poll.options[1].id)
    expect(changed.options[0].votes).not.toContain(voter)
    expect(changed.options[1].votes).toContain(voter)
    expect(changed.options[1].votes.filter((v) => v === voter)).toHaveLength(1)
  })

  it('voting an unknown option fails', async () => {
    const { service } = makeService()
    const poll = await service.create({
      question: 'Pick', options: ['A', 'B'], closesAt: futureIso(), createdBy: randomUUID(),
    })
    await expect(service.vote(poll.id, randomUUID(), randomUUID())).rejects.toThrow('Unknown option')
  })

  it('voting on a closed poll fails', async () => {
    const { service } = makeService()
    const poll = await service.create({
      question: 'Pick', options: ['A', 'B'], closesAt: futureIso(), createdBy: randomUUID(),
    })
    await service.close(poll.id, poll.createdBy, 'member')
    await expect(service.vote(poll.id, randomUUID(), poll.options[0].id))
      .rejects.toThrow('Poll is closed')
  })

  it('only the creator or an admin can close a poll', async () => {
    const { service } = makeService()
    const creator = randomUUID()
    const poll = await service.create({
      question: 'Pick', options: ['A', 'B'], closesAt: futureIso(), createdBy: creator,
    })
    await expect(service.close(poll.id, randomUUID(), 'member'))
      .rejects.toThrow('Only the creator or an admin can close this poll')
    const asCreator = await service.close(poll.id, creator, 'member')
    expect(asCreator.closedAt).toBeTruthy()
  })

  it('admin can close any poll', async () => {
    const { service } = makeService()
    const poll = await service.create({
      question: 'Pick', options: ['A', 'B'], closesAt: futureIso(), createdBy: randomUUID(),
    })
    const closed = await service.close(poll.id, randomUUID(), 'admin')
    expect(closed.closedAt).toBeTruthy()
  })

  it('only admin can delete a poll', async () => {
    const { service, repo } = makeService()
    const poll = await service.create({
      question: 'Pick', options: ['A', 'B'], closesAt: futureIso(), createdBy: randomUUID(),
    })
    await expect(service.softDelete(poll.id, 'member')).rejects.toThrow('Only admins can delete polls')
    expect(await service.softDelete(poll.id, 'admin')).toBe(true)
    expect(repo.rows.get(poll.id)?.deletedAt).toBeTruthy()
  })

  it('20 concurrent votes on the same poll never lose any vote', async () => {
    const { service } = makeService()
    const poll = await service.create({
      question: 'Beach or park?', options: ['Beach', 'Park'],
      closesAt: futureIso(), createdBy: randomUUID(),
    })
    const voters = Array.from({ length: 20 }, () => randomUUID())
    // Half vote Beach, half vote Park
    await Promise.all(voters.map((id, idx) =>
      service.vote(poll.id, id, poll.options[idx % 2].id),
    ))
    const refreshed = (await service.getById(poll.id))!
    const totalVotes = refreshed.options.reduce((sum, o) => sum + o.votes.length, 0)
    expect(totalVotes).toBe(20)
    expect(refreshed.options[0].votes.length).toBe(10)
    expect(refreshed.options[1].votes.length).toBe(10)
    // No duplicate voters
    const uniq = new Set<string>()
    for (const option of refreshed.options) {
      for (const v of option.votes) uniq.add(v)
    }
    expect(uniq.size).toBe(20)
  })

  it('listAll (default) returns open polls only', async () => {
    const { service } = makeService()
    const open = await service.create({
      question: 'Open', options: ['A', 'B'], closesAt: futureIso(), createdBy: randomUUID(),
    })
    const closed = await service.create({
      question: 'Will close', options: ['A', 'B'], closesAt: futureIso(), createdBy: randomUUID(),
    })
    await service.close(closed.id, closed.createdBy, 'member')
    const openList = await service.listAll()
    expect(openList.map((p) => p.id)).toEqual([open.id])
    const allList = await service.listAll({ includeClosed: true })
    expect(allList.map((p) => p.id).sort()).toEqual([open.id, closed.id].sort())
  })

  it('nonVotersFor skips users who have already voted', async () => {
    const { service } = makeService()
    const poll = await service.create({
      question: 'Pick', options: ['A', 'B'], closesAt: futureIso(), createdBy: randomUUID(),
    })
    const [alice, bob, carol] = [randomUUID(), randomUUID(), randomUUID()]
    await service.vote(poll.id, alice, poll.options[0].id)
    const nonVoters = await service.nonVotersFor(poll.id, [alice, bob, carol])
    expect(nonVoters.sort()).toEqual([bob, carol].sort())
  })
})
