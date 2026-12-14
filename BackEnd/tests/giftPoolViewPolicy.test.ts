import { randomUUID } from 'crypto'

import { GiftPoolViewPolicy } from '../src/auth/policies/GiftPoolViewPolicy'
import type { IGiftPool, IGiftContribution } from '../src/interfaces/gift.interface'
import type { IUser } from '../src/interfaces/user.interface'

function makePool(overrides: Partial<IGiftPool> = {}): IGiftPool {
  const now = new Date().toISOString()
  return {
    id: randomUUID(),
    eventId: randomUUID(),
    birthdayUserId: randomUUID(),
    currency: 'AUD',
    status: 'open',
    createdBy: randomUUID(),
    createdAt: now,
    updatedAt: now,
    targetAmount: 200,
    ...overrides,
  }
}

function makeContribution(poolId: string, overrides: Partial<IGiftContribution> = {}): IGiftContribution {
  return {
    id: randomUUID(),
    poolId,
    paidBy: randomUUID(),
    onBehalfOf: [],
    amount: 50,
    createdAt: new Date().toISOString(),
    status: 'CONFIRMED',
    ...overrides,
  }
}

const viewerUser = (role: 'admin' | 'manager' | 'member', id: string = randomUUID()) => ({ id, role })

describe('GiftPoolViewPolicy', () => {
  it('admins see the full view', () => {
    const pool = makePool()
    const payer = randomUUID()
    const contribution = makeContribution(pool.id, { paidBy: payer, onBehalfOf: [payer, randomUUID()], amount: 100 })
    const view = GiftPoolViewPolicy.view({
      pool,
      contributions: [contribution],
      contributorIds: [payer],
      nonContributors: [],
      totalRaised: 100,
      viewer: viewerUser('admin'),
    })
    expect(view.scope).toBe('full')
    if (view.scope === 'full') {
      expect(view.totalRaised).toBe(100)
      expect(view.contributions).toHaveLength(1)
      expect(view.contributorIds).toEqual([payer])
    }
  })

  it('managers see the full view', () => {
    const view = GiftPoolViewPolicy.view({
      pool: makePool(),
      contributions: [],
      contributorIds: [],
      nonContributors: [],
      totalRaised: 0,
      viewer: viewerUser('manager'),
    })
    expect(view.scope).toBe('full')
  })

  it('members see only their own contributions, no total, no contributor lists', () => {
    const pool = makePool({ targetAmount: 500, status: 'open' })
    const alice = randomUUID()
    const bob = randomUUID()
    const carol = randomUUID()
    const contributions = [
      makeContribution(pool.id, { paidBy: alice, onBehalfOf: [alice], amount: 50 }),
      makeContribution(pool.id, { paidBy: bob, onBehalfOf: [bob], amount: 75 }),
      makeContribution(pool.id, { paidBy: carol, onBehalfOf: [carol], amount: 100 }),
    ]
    const view = GiftPoolViewPolicy.view({
      pool,
      contributions,
      contributorIds: [alice, bob, carol],
      nonContributors: [],
      totalRaised: 225,
      viewer: viewerUser('member', alice),
    })
    expect(view.scope).toBe('member')
    if (view.scope === 'member') {
      expect(view.contributions).toHaveLength(1)
      expect(view.contributions[0].paidBy).toBe(alice)
      expect(view.yourTotal).toBe(50)
      expect((view as unknown as { totalRaised?: number }).totalRaised).toBeUndefined()
      expect((view as unknown as { contributorIds?: string[] }).contributorIds).toBeUndefined()
      expect((view as unknown as { nonContributors?: unknown[] }).nonContributors).toBeUndefined()
      expect((view.pool as unknown as { targetAmount?: number }).targetAmount).toBeUndefined()
    }
  })

  it('members covered by someone else see a stripped entry pointing at the payer', () => {
    const pool = makePool()
    const payer = randomUUID()
    const covered = randomUUID()
    const contributions = [makeContribution(pool.id, { paidBy: payer, onBehalfOf: [payer, covered], amount: 80, note: 'secret note', reference: 'TX-1' })]
    const view = GiftPoolViewPolicy.view({
      pool,
      contributions,
      contributorIds: [payer, covered],
      nonContributors: [],
      totalRaised: 80,
      viewer: viewerUser('member', covered),
    })
    expect(view.scope).toBe('member')
    if (view.scope === 'member') {
      expect(view.contributions).toHaveLength(1)
      const entry = view.contributions[0] as IGiftContribution & { coveredByPayerId?: string }
      expect(entry.amount).toBe(0)
      expect(entry.coveredByPayerId).toBe(payer)
      expect(entry.note).toBeUndefined()
      expect(entry.reference).toBeUndefined()
      expect(view.yourTotal).toBe(0)
    }
  })

  it('the birthday person is treated as a member — total and contributor list are hidden', () => {
    const pool = makePool()
    const birthdayId = pool.birthdayUserId
    const payer = randomUUID()
    const contributions = [makeContribution(pool.id, { paidBy: payer, onBehalfOf: [payer], amount: 120 })]
    const view = GiftPoolViewPolicy.view({
      pool,
      contributions,
      contributorIds: [payer],
      nonContributors: [],
      totalRaised: 120,
      viewer: viewerUser('member', birthdayId),
    })
    expect(view.scope).toBe('member')
    if (view.scope === 'member') {
      expect(view.contributions).toEqual([])
      expect(view.yourTotal).toBe(0)
    }
  })

  it('pending contributions do not count towards the member total', () => {
    const pool = makePool()
    const me = randomUUID()
    const contributions = [
      makeContribution(pool.id, { paidBy: me, onBehalfOf: [me], amount: 50, status: 'PENDING_VERIFICATION' }),
      makeContribution(pool.id, { paidBy: me, onBehalfOf: [me], amount: 30, status: 'CONFIRMED' }),
    ]
    const view = GiftPoolViewPolicy.view({
      pool,
      contributions,
      contributorIds: [me],
      nonContributors: [],
      totalRaised: 30,
      viewer: viewerUser('member', me),
    })
    expect(view.scope).toBe('member')
    if (view.scope === 'member') {
      expect(view.contributions).toHaveLength(2)
      expect(view.yourTotal).toBe(30)
    }
  })

  it('canReopen only returns true for admins and managers', () => {
    expect(GiftPoolViewPolicy.canReopen('admin')).toBe(true)
    expect(GiftPoolViewPolicy.canReopen('manager')).toBe(true)
    expect(GiftPoolViewPolicy.canReopen('member')).toBe(false)
  })

  it('members see their own wishlistItemId picks (the payer always sees their choice)', () => {
    const pool = makePool()
    const payer = randomUUID()
    const wishlistItemId = randomUUID()
    const contribution = makeContribution(pool.id, {
      paidBy: payer, onBehalfOf: [payer], amount: 50, wishlistItemId,
    })
    const view = GiftPoolViewPolicy.view({
      pool,
      contributions: [contribution],
      contributorIds: [payer],
      nonContributors: [],
      totalRaised: 50,
      viewer: viewerUser('member', payer),
    })
    expect(view.scope).toBe('member')
    if (view.scope === 'member') {
      expect(view.contributions[0].wishlistItemId).toBe(wishlistItemId)
    }
  })

  it('covered members do NOT see which wishlist item the payer picked', () => {
    const pool = makePool()
    const payer = randomUUID()
    const covered = randomUUID()
    const wishlistItemId = randomUUID()
    const contribution = makeContribution(pool.id, {
      paidBy: payer, onBehalfOf: [payer, covered], amount: 80, wishlistItemId,
    })
    const view = GiftPoolViewPolicy.view({
      pool,
      contributions: [contribution],
      contributorIds: [payer, covered],
      nonContributors: [],
      totalRaised: 80,
      viewer: viewerUser('member', covered),
    })
    expect(view.scope).toBe('member')
    if (view.scope === 'member') {
      expect(view.contributions).toHaveLength(1)
      expect(view.contributions[0].wishlistItemId).toBeUndefined()
      expect(view.contributions[0].amount).toBe(0)
    }
  })

  it('birthday person sees no contributions at all, even if they were covered by someone', () => {
    const pool = makePool()
    const birthdayId = pool.birthdayUserId
    const payer = randomUUID()
    const wishlistItemId = randomUUID()
    const contribution = makeContribution(pool.id, {
      paidBy: payer, onBehalfOf: [payer, birthdayId], amount: 150, wishlistItemId,
    })
    const view = GiftPoolViewPolicy.view({
      pool,
      contributions: [contribution],
      contributorIds: [payer, birthdayId],
      nonContributors: [],
      totalRaised: 150,
      viewer: viewerUser('member', birthdayId),
    })
    expect(view.scope).toBe('member')
    if (view.scope === 'member') {
      // The brief is explicit: birthday person never sees who contributed
      // towards which item or any amounts — not even the "Covered by {payer}"
      // card, because that leaks the fact that a contribution was made.
      expect(view.contributions).toEqual([])
      expect(view.yourTotal).toBe(0)
    }
  })
})
