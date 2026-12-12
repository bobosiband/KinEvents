import type { IEvent } from '../../interfaces/event.interface'
import type { IUser } from '../../interfaces/user.interface'

/**
 * Who should receive a given class of email. Keeps the dispatcher free of
 * hidden "whom to email" logic — every policy answers the one question
 * "given this domain object, which approved family members should receive
 * this message?" Rules per the EmailRestructure doc:
 *
 * - The birthday person gets the wish on the day.
 * - All other approved members get the birthday alert on the day and the 7-day reminder.
 * - Attendees who RSVP'd yes, plus the event creator, get event reminders.
 * - Nobody gets an email about themselves except the wish.
 */
export abstract class EmailRecipientPolicy<Context> {
  public abstract readonly name: string
  public abstract recipients(context: Context, allUsers: readonly IUser[]): readonly IUser[]

  protected approvedExcluding(excludeId: string, allUsers: readonly IUser[]): readonly IUser[] {
    return allUsers.filter((user) => user.id !== excludeId && user.accessStatus === 'approved')
  }
}

export interface BirthdayContext {
  readonly birthdayUser: IUser
}

export class BirthdayWishRecipientPolicy extends EmailRecipientPolicy<BirthdayContext> {
  public readonly name: string = 'birthday-wish'

  public recipients(context: BirthdayContext, _allUsers: readonly IUser[] = []): readonly IUser[] {
    void _allUsers
    return context.birthdayUser.accessStatus === 'approved' ? [context.birthdayUser] : []
  }
}

export class BirthdayAlertRecipientPolicy extends EmailRecipientPolicy<BirthdayContext> {
  public readonly name: string = 'birthday-alert'

  public recipients(context: BirthdayContext, allUsers: readonly IUser[]): readonly IUser[] {
    return this.approvedExcluding(context.birthdayUser.id, allUsers)
  }
}

export interface EventContext {
  readonly event: IEvent
}

export class EventReminderRecipientPolicy extends EmailRecipientPolicy<EventContext> {
  public readonly name: string = 'event-reminder'

  public recipients(context: EventContext, allUsers: readonly IUser[]): readonly IUser[] {
    const event = context.event
    const rsvpYesIds = new Set<string>(
      Object.entries(event.rsvps ?? {})
        .filter(([, status]) => status === 'yes')
        .map(([userId]) => userId),
    )
    rsvpYesIds.add(event.createdBy)

    return allUsers.filter((user) => rsvpYesIds.has(user.id) && user.accessStatus === 'approved')
  }
}
