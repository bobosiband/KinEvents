import { BaseEmailTemplate } from './BaseEmailTemplate'
import { Layout } from './Layout'
import type { RenderedEmail } from '../types/EmailTypes'

interface BirthdayWishData {
  readonly recipientName: string
}

export class BirthdayWishTemplate extends BaseEmailTemplate {
  public readonly name: string = 'birthday-wish'

  public render(data: Record<string, unknown>): RenderedEmail {
    return this.renderInternal(this.validate(data))
  }

  private validate(data: Record<string, unknown>): BirthdayWishData {
    return {
      recipientName: this.requireString(data, 'recipientName'),
    }
  }

  private renderInternal(data: BirthdayWishData): RenderedEmail {
    const subject = `Happy birthday, ${data.recipientName}!`
    const body = `<p>Hi ${Layout.escapeHtml(data.recipientName)},</p>
<p>The whole KinEvents family is thinking of you today. Wishing you a wonderful birthday — enjoy every message, every call, and every slice of cake that comes your way.</p>
<p>Love,<br />The family</p>`
    return {
      subject,
      html: Layout.renderHtml({ title: subject, body }),
      text: Layout.renderPlain({ title: subject, body: `Hi ${data.recipientName}, the whole KinEvents family is thinking of you today. Happy birthday!` }),
    }
  }
}
