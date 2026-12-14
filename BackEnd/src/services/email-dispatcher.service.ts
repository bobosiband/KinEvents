import { emailService } from './email.service'
import { wishlistService } from './wishlist.service'
import { featureFlags } from '../config/FeatureFlags'
import type { IUser } from '../interfaces/user.interface'
import type { IEvent } from '../interfaces/event.interface'
import type { IAccessRequest } from '../interfaces/auth.interface'
import type { RSVPStatus } from '../interfaces/event.interface'

/**
 * Email dispatcher service - maps domain events to email templates and sends them.
 * Respects user notification preferences and never throws.
 */
class EmailDispatcherService {
  // Hardcoded frontend URL for all email links.
  private readonly baseUrl: string = 'https://kinevents.vercel.app'
  /**
   * Sends access approved email to newly approved user.
   */
  async onAccessApproved(user: IUser): Promise<void> {
    if (!this.shouldSendEmail(user, 'important')) {
      console.log(`[EMAIL] Skipping access-approved email for ${user.id} - user preferences`)
      return
    }

    try {
      const loginUrl = `${this.baseUrl}/login`
      await emailService.sendTemplate(
        'access-approved',
        {
          recipientName: user.name,
          loginUrl,
        },
        { name: user.name, email: user.email },
        user.id
      )
    } catch (error) {
      console.error(`[EMAIL] onAccessApproved failed for ${user.id}:`, error)
    }
  }

  /**
   * Sends welcome email to newly approved user (first approval).
   */
  async onWelcome(user: IUser): Promise<void> {
    if (!this.shouldSendEmail(user, 'all')) {
      console.log(`[EMAIL] Skipping welcome email for ${user.id} - user preferences`)
      return
    }

    try {
      const loginUrl = `${this.baseUrl}/login`
      await emailService.sendTemplate(
        'welcome',
        {
          recipientName: user.name,
          loginUrl,
        },
        { name: user.name, email: user.email },
        user.id
      )
    } catch (error) {
      console.error(`[EMAIL] onWelcome failed for ${user.id}:`, error)
    }
  }

  /**
   * Sends access rejected email.
   */
  async onAccessRejected(request: IAccessRequest): Promise<void> {
    // We don't have user preferences here, so send if email is properly configured
    try {
      const supportEmail = 'kinfamevents@gmail.com'
      await emailService.sendTemplate(
        'access-rejected',
        {
          recipientName: request.name,
          supportEmail,
        },
        { name: request.name, email: request.email },
        request.id
      )
    } catch (error) {
      console.error(`[EMAIL] onAccessRejected failed for ${request.id}:`, error)
    }
  }

  /**
   * Sends account updated email.
   */
  async onAccountUpdated(user: IUser, changedFields: string[]): Promise<void> {
    if (!this.shouldSendEmail(user, 'important')) {
      console.log(`[EMAIL] Skipping account-updated email for ${user.id} - user preferences`)
      return
    }

    try {
      await emailService.sendTemplate(
        'account-updated',
        {
          recipientName: user.name,
          // EmailService validates a `summary` string; keep the changed fields
          // as an inline summary so the message still tells the user what moved.
          summary: changedFields.length > 0
            ? `Updated: ${changedFields.join(', ')}`
            : 'Your account details were updated.',
        },
        { name: user.name, email: user.email },
        user.id
      )
    } catch (error) {
      console.error(`[EMAIL] onAccountUpdated failed for ${user.id}:`, error)
    }
  }

  /**
   * Sends role changed email.
   */
  async onRoleChanged(user: IUser): Promise<void> {
    if (!this.shouldSendEmail(user, 'important')) {
      console.log(`[EMAIL] Skipping role-changed email for ${user.id} - user preferences`)
      return
    }

    try {
      const capabilities = ['View and manage events', 'Create events', 'View notifications']
      if (user.role === 'admin') {
        capabilities.push('Approve access requests', 'Manage users', 'View admin dashboard')
      } else if (user.role === 'manager') {
        capabilities.push('Moderate events')
      }

      await emailService.sendTemplate(
        'role-changed',
        {
          recipientName: user.name,
          newRole: user.role,
          capabilities,
        },
        { name: user.name, email: user.email },
        user.id
      )
    } catch (error) {
      console.error(`[EMAIL] onRoleChanged failed for ${user.id}:`, error)
    }
  }

  /**
   * Sends event created email to all approved users.
   */
  async onEventCreated(event: IEvent, recipients: IUser[]): Promise<void> {
    const promises = recipients.map((user) => {
      if (!this.shouldSendEmail(user, 'all')) {
        console.log(`[EMAIL] Skipping event-created email for ${user.id} - user preferences`)
        return Promise.resolve()
      }

      return (async () => {
        try {
          const eventUrl = `${this.baseUrl}/events/${event.id}`
          await emailService.sendTemplate(
            'event-created',
            {
              recipientName: user.name,
              eventTitle: event.title,
              eventDate: event.date,
              eventLocation: event.location,
              eventUrl,
            },
            { name: user.name, email: user.email },
            user.id
          )
        } catch (error) {
          console.error(`[EMAIL] onEventCreated failed for user ${user.id}:`, error)
        }
      })()
    })

    await Promise.all(promises)
  }

  /**
   * Sends event updated email.
   */
  async onEventUpdated(event: IEvent, recipients: IUser[], changes: string[]): Promise<void> {
    const promises = recipients.map((user) => {
      if (!this.shouldSendEmail(user, 'all')) {
        console.log(`[EMAIL] Skipping event-updated email for ${user.id} - user preferences`)
        return Promise.resolve()
      }

      return (async () => {
        try {
          const eventUrl = `${this.baseUrl}/events/${event.id}`
          await emailService.sendTemplate(
            'event-updated',
            {
              recipientName: user.name,
              eventTitle: event.title,
              eventDate: event.date,
              changes,
              eventUrl,
            },
            { name: user.name, email: user.email },
            user.id
          )
        } catch (error) {
          console.error(`[EMAIL] onEventUpdated failed for user ${user.id}:`, error)
        }
      })()
    })

    await Promise.all(promises)
  }

  /**
   * Sends event cancelled email.
   */
  async onEventCancelled(event: IEvent, recipients: IUser[]): Promise<void> {
    const promises = recipients.map((user) => {
      if (!this.shouldSendEmail(user, 'important')) {
        console.log(`[EMAIL] Skipping event-cancelled email for ${user.id} - user preferences`)
        return Promise.resolve()
      }

      return (async () => {
        try {
          await emailService.sendTemplate(
            'event-cancelled',
            {
              recipientName: user.name,
              eventTitle: event.title,
              reason: 'Event has been cancelled',
            },
            { name: user.name, email: user.email },
            user.id
          )
        } catch (error) {
          console.error(`[EMAIL] onEventCancelled failed for user ${user.id}:`, error)
        }
      })()
    })

    await Promise.all(promises)
  }

  /**
   * Sends event reminder email.
   */
  async onEventReminder(event: IEvent, recipients: IUser[], daysUntil: number): Promise<void> {
    const promises = recipients.map((user) => {
      if (!this.shouldSendEmail(user, 'all')) {
        console.log(`[EMAIL] Skipping event-reminder email for ${user.id} - user preferences`)
        return Promise.resolve()
      }

      return (async () => {
        try {
          const eventUrl = `${this.baseUrl}/events/${event.id}`
          await emailService.sendTemplate(
            'event-reminder',
            {
              recipientName: user.name,
              eventTitle: event.title,
              eventDate: event.date,
              // EmailService requireString('daysUntil') — must be string
              daysUntil: String(daysUntil),
              eventUrl,
            },
            { name: user.name, email: user.email },
            user.id
          )
        } catch (error) {
          console.error(`[EMAIL] onEventReminder failed for user ${user.id}:`, error)
        }
      })()
    })

    await Promise.all(promises)
  }

  /**
   * Sends RSVP confirmation email.
   */
  async onRsvpConfirmed(event: IEvent, user: IUser, status: RSVPStatus): Promise<void> {
    if (!this.shouldSendEmail(user, 'all')) {
      console.log(`[EMAIL] Skipping rsvp-confirmation email for ${user.id} - user preferences`)
      return
    }

    try {
      await emailService.sendTemplate(
        'rsvp-confirmation',
        {
          recipientName: user.name,
          eventTitle: event.title,
          rsvpStatus: status,
          eventDate: event.date,
        },
        { name: user.name, email: user.email },
        user.id
      )
    } catch (error) {
      console.error(`[EMAIL] onRsvpConfirmed failed for ${user.id}:`, error)
    }
  }

  /**
   * Sends the "today is X's birthday — reach out" alert to someone OTHER
   * than the birthday person. Nobody gets an email about their own birthday
   * through this path — see onBirthdayWish for the celebrant's own message.
   */
  async onBirthdayToday(birthdayUser: IUser, notifyUser: IUser): Promise<void> {
    if (birthdayUser.id === notifyUser.id) {
      console.log(`[EMAIL] Suppressing self-notify birthday-today for ${notifyUser.id}`)
      return
    }
    if (!this.shouldSendEmail(notifyUser, 'all')) {
      console.log(`[EMAIL] Skipping birthday-today email for ${notifyUser.id} - user preferences`)
      return
    }

    try {
      await emailService.sendTemplate(
        'birthday-today',
        {
          recipientName: notifyUser.name,
          birthdayName: birthdayUser.name,
        },
        { name: notifyUser.name, email: notifyUser.email },
        notifyUser.id
      )
    } catch (error) {
      console.error(`[EMAIL] onBirthdayToday failed for ${notifyUser.id}:`, error)
    }
  }

  /**
   * Sends the happy-birthday wish directly to the birthday person. This is
   * the one and only email a user receives about their OWN birthday.
   */
  async onBirthdayWish(user: IUser): Promise<void> {
    if (!this.shouldSendEmail(user, 'all')) {
      console.log(`[EMAIL] Skipping birthday-wish email for ${user.id} - user preferences`)
      return
    }
    try {
      await emailService.sendTemplate(
        'birthday-wish',
        {
          recipientName: user.name,
        },
        { name: user.name, email: user.email },
        user.id,
      )
    } catch (error) {
      console.error(`[EMAIL] onBirthdayWish failed for ${user.id}:`, error)
    }
  }

  /**
   * Sends birthday reminder email. When the wishlists feature is on
   * and the celebrant has an active wishlist for this event, the
   * payload carries a `wishlistUrl` the template renders as a "See
   * {name}'s wishlist" link.
   */
  async onBirthdayReminder(birthdayUser: IUser, notifyUser: IUser, daysUntil: number, eventId?: string): Promise<void> {
    if (!this.shouldSendEmail(notifyUser, 'all')) {
      console.log(`[EMAIL] Skipping birthday-reminder email for ${notifyUser.id} - user preferences`)
      return
    }

    const payload: Record<string, string> = {
      recipientName: notifyUser.name,
      // EmailService contract: expects `birthdayName` and `daysUntil` as a
      // string. Prior field name `birthdayPersonName` + numeric daysUntil
      // both failed requireString() on the EmailService side so this email
      // was silently dropped for every recipient.
      birthdayName: birthdayUser.name,
      daysUntil: String(daysUntil),
    }

    if (featureFlags.wishlists && eventId) {
      try {
        const count = await wishlistService.countActiveForEvent(eventId)
        if (count > 0) {
          const base = (process.env.APP_URL ?? 'https://kinevents.vercel.app').replace(/\/$/, '')
          payload.wishlistUrl = `${base}/events/${eventId}#wishlist`
        }
      } catch (error) {
        console.error(`[EMAIL] wishlist link lookup failed for ${eventId}:`, error)
      }
    }

    try {
      await emailService.sendTemplate(
        'birthday-reminder',
        payload,
        { name: notifyUser.name, email: notifyUser.email },
        notifyUser.id
      )
    } catch (error) {
      console.error(`[EMAIL] onBirthdayReminder failed for ${notifyUser.id}:`, error)
    }
  }

  /**
   * Sends announcement email to multiple recipients.
   */
  async onAnnouncement(
    title: string,
    body: string,
    recipients: IUser[],
    priority: 'normal' | 'important' = 'normal'
  ): Promise<void> {
    const promises = recipients.map((user) => {
      const levelToCheck = priority === 'important' ? 'important' : 'all'
      if (!this.shouldSendEmail(user, levelToCheck)) {
        console.log(`[EMAIL] Skipping announcement email for ${user.id} - user preferences`)
        return Promise.resolve()
      }

      return (async () => {
        try {
          await emailService.sendTemplate(
            'announcement',
            {
              recipientName: user.name,
              // EmailService expects `title` and `message`; the prior
              // `announcementTitle`/`announcementBody` fields failed
              // requireString and the email was silently dropped.
              title,
              message: body,
              priority,
            },
            { name: user.name, email: user.email },
            user.id
          )
        } catch (error) {
          console.error(`[EMAIL] onAnnouncement failed for user ${user.id}:`, error)
        }
      })()
    })

    await Promise.all(promises)
  }

  /**
   * Sends access request notification to all admins.
   */
  async onAccessRequested(request: IAccessRequest): Promise<void> {
    try {
      // Get all admin users
      const { users } = await import('../config/db').then((db) => db.readData())
      const admins = (users || []).filter((user: IUser) => user.role === 'admin')

      if (admins.length === 0) {
        console.log(`[EMAIL] No admin users found to notify about access request ${request.id}`)
        return
      }

      const approvalUrl = `${this.baseUrl}/admin/access-requests/${request.id}/approve`
      const rejectionUrl = `${this.baseUrl}/admin/access-requests/${request.id}/reject`

      const promises = admins.map((admin: IUser) =>
        (async () => {
          try {
            await emailService.sendTemplate(
              'access-request',
              {
                requesterName: request.name,
                requesterEmail: request.email,
                message: request.message,
                // EmailService contract: requires a single `adminUrl` string
                // pointing at the review page. Approval / rejection are both
                // reachable from there.
                adminUrl: `${this.baseUrl}/admin/access-requests`,
                approvalUrl,
                rejectionUrl,
              },
              { name: admin.name, email: admin.email },
              request.id
            )
          } catch (error) {
            console.error(`[EMAIL] onAccessRequested failed to send to admin ${admin.id}:`, error)
          }
        })()
      )

      await Promise.all(promises)
    } catch (error) {
      console.error(`[EMAIL] onAccessRequested failed for ${request.id}:`, error)
    }
  }

  /**
   * Checks if email should be sent based on user notification preferences.
   */
  private shouldSendEmail(user: IUser, messageLevel: 'all' | 'important'): boolean {
    const { notificationPrefs } = user

    // Must have email in channels
    if (!notificationPrefs?.channels?.includes('email')) {
      return false
    }

    if (user.notificationPreferences?.email === false) {
      return false
    }

    // level: 'none' - never send
    if (notificationPrefs.level === 'none') {
      return false
    }

    // level: 'important' - only send important messages
    if (notificationPrefs.level === 'important' && messageLevel !== 'important') {
      return false
    }

    // level: 'all' - send everything
    return true
  }
}

export const emailDispatcher = new EmailDispatcherService()
