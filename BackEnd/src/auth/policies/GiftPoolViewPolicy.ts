import type { IGiftPool, IGiftContribution } from '../../interfaces/gift.interface'
import type { IUser, UserRole } from '../../interfaces/user.interface'

export interface IGiftPoolViewInput {
  readonly pool: IGiftPool
  readonly contributions: readonly IGiftContribution[]
  readonly contributorIds: readonly string[]
  readonly nonContributors: readonly IUser[]
  readonly totalRaised: number
  readonly viewer: { readonly id: string; readonly role: UserRole }
}

export interface IFullGiftPoolView {
  readonly scope: 'full'
  readonly pool: IGiftPool
  readonly contributions: readonly IGiftContribution[]
  readonly contributorIds: readonly string[]
  readonly nonContributors: readonly IUser[]
  readonly totalRaised: number
}

export interface IMemberGiftPoolView {
  readonly scope: 'member'
  readonly pool: Pick<
    IGiftPool,
    'id' | 'eventId' | 'birthdayUserId' | 'currency' | 'status' | 'receivedAt'
    | 'giftDescription' | 'reopenedAt'
  >
  readonly contributions: readonly IGiftContribution[]
  readonly yourTotal: number
}

export type GiftPoolView = IFullGiftPoolView | IMemberGiftPoolView

/**
 * Shapes the gift-pool response per viewer role.
 *
 * - Admin and manager (and the owner, treated as admin) get the full view.
 * - Everyone else — members, including the birthday person — get a
 *   scope='member' view. Totals, contributor lists, non-contributor
 *   lists and other people's contributions are stripped at the backend,
 *   not just hidden in the UI.
 *
 * The birthday person is explicitly treated as a member so the surprise
 * holds. If a member was covered by somebody else (their id appears in
 * another contribution's onBehalfOf list without being the payer), the
 * contribution is included with its `amount` set to 0 and a
 * `coveredByPayerId` field so the widget can render "Covered by {payer}"
 * without revealing the dollar value.
 */
export class GiftPoolViewPolicy {
  public static canSeeFull(role: UserRole): boolean {
    return role === 'admin' || role === 'manager'
  }

  public static canReopen(role: UserRole): boolean {
    return role === 'admin' || role === 'manager'
  }

  public static view(input: IGiftPoolViewInput): GiftPoolView {
    if (GiftPoolViewPolicy.canSeeFull(input.viewer.role)) {
      return {
        scope: 'full',
        pool: input.pool,
        contributions: input.contributions,
        contributorIds: input.contributorIds,
        nonContributors: input.nonContributors,
        totalRaised: input.totalRaised,
      }
    }

    const viewerId = input.viewer.id
    const isBirthdayPerson = viewerId === input.pool.birthdayUserId
    const myContributions: IGiftContribution[] = []
    let yourTotal = 0

    for (const contribution of input.contributions) {
      const isPayer = contribution.paidBy === viewerId
      const isCovered = !isPayer && contribution.onBehalfOf.includes(viewerId)
      if (isPayer) {
        // Payer sees their own contribution — including which wishlist item
        // they picked. The birthday person is never the payer on their own
        // pool, so this still never exposes `wishlistItemId` to them.
        myContributions.push(contribution)
        if (contribution.status === 'CONFIRMED') yourTotal += contribution.amount
      } else if (isCovered && !isBirthdayPerson) {
        // Covered members see "Covered by {payer}" with no amount, no notes,
        // no wishlist-item link. The payer's choice stays private.
        myContributions.push({
          ...contribution,
          amount: 0,
          onBehalfOf: [viewerId],
          note: undefined,
          reference: undefined,
          wishlistItemId: undefined,
          coveredByPayerId: contribution.paidBy,
        } as IGiftContribution & { coveredByPayerId: string })
      }
    }

    return {
      scope: 'member',
      pool: {
        id: input.pool.id,
        eventId: input.pool.eventId,
        birthdayUserId: input.pool.birthdayUserId,
        currency: input.pool.currency,
        status: input.pool.status,
        receivedAt: input.pool.receivedAt,
        giftDescription: input.pool.giftDescription,
        reopenedAt: input.pool.reopenedAt,
      },
      contributions: myContributions,
      yourTotal,
    }
  }
}
