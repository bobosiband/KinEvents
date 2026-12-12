import type { IEvent } from '../src/interfaces/event.interface'
import type { IUser } from '../src/interfaces/user.interface'
import {
  BirthdayAlertRecipientPolicy,
  BirthdayWishRecipientPolicy,
  EventReminderRecipientPolicy,
} from '../src/services/email/EmailRecipientPolicy'

function makeUser(overrides: Partial<IUser> = {}): IUser {
  return {
    id: 'u-' + (overrides.name ?? 'x'),
    name: 'U',
    email: 'u@example.com',
    role: 'member',
    accessStatus: 'approved',
    capabilities: [],
    notificationPrefs: { level: 'all', channels: ['email'] },
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
    ...overrides,
  } as IUser
}

describe('EmailRecipientPolicy', () => {
  describe('BirthdayWishRecipientPolicy', () => {
    const policy = new BirthdayWishRecipientPolicy()

    it('returns only the birthday person when approved', () => {
      const birthday = makeUser({ name: 'Mom' })
      const others = [makeUser({ name: 'Alex' }), makeUser({ name: 'Sam' })]
      const result = policy.recipients({ birthdayUser: birthday }, [birthday, ...others])
      expect(result).toEqual([birthday])
    })

    it('returns nobody when the birthday person is not approved', () => {
      const birthday = makeUser({ name: 'Pending', accessStatus: 'pending' })
      const result = policy.recipients({ birthdayUser: birthday }, [birthday])
      expect(result).toEqual([])
    })
  })

  describe('BirthdayAlertRecipientPolicy', () => {
    const policy = new BirthdayAlertRecipientPolicy()

    it('includes every other approved user and excludes the celebrant', () => {
      const birthday = makeUser({ name: 'Mom' })
      const alex = makeUser({ name: 'Alex' })
      const sam = makeUser({ name: 'Sam' })
      const pending = makeUser({ name: 'Pending', accessStatus: 'pending' })
      const result = policy.recipients({ birthdayUser: birthday }, [birthday, alex, sam, pending])
      expect(result).toEqual([alex, sam])
    })
  })

  describe('EventReminderRecipientPolicy', () => {
    const policy = new EventReminderRecipientPolicy()

    it('includes RSVP-yes users plus the event creator and excludes nos/maybes', () => {
      const creator = makeUser({ name: 'Creator' })
      const yes = makeUser({ name: 'Yes' })
      const no = makeUser({ name: 'No' })
      const maybe = makeUser({ name: 'Maybe' })
      const event: IEvent = {
        id: 'e1',
        title: 't',
        description: '',
        date: '2026-12-25',
        type: 'custom',
        locked: false,
        createdBy: creator.id,
        rsvps: { [yes.id]: 'yes', [no.id]: 'no', [maybe.id]: 'maybe' },
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      } as unknown as IEvent
      const result = policy.recipients({ event }, [creator, yes, no, maybe])
      expect(result.map((u) => u.name).sort()).toEqual(['Creator', 'Yes'])
    })
  })
})
