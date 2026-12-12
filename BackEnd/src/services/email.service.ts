import { EmailServiceClient } from './EmailServiceClient'
import type {
  EmailTemplateName,
  EmailAddress,
  EmailLogEntry,
  TemplateContext,
} from '../interfaces/email.interface'
import { familyClock } from '../utils/FamilyClock'

/**
 * Thin wrapper over EmailServiceClient. All outbound email is routed through
 * the standalone EmailService stack; this process never opens its own SMTP
 * transport and never writes email logs into Mongo. If the EmailService
 * client is unreachable or not configured, every send logs and returns
 * false — no email failure ever throws into a user request.
 *
 * Dedup is keyed by template + recipient + Sydney date so a scheduled job
 * firing twice sends nothing twice during the same warm Lambda invocation.
 * It does not survive cold starts — that invariant is guarded by job-level
 * idempotence (birthday event + reminder rows are checked before send).
 */
export class EmailService {
  private readonly client: EmailServiceClient | null = EmailServiceClient.fromEnv()
  private readonly recentlySent: Set<string> = new Set()

  public async sendTemplate<T extends TemplateContext>(
    templateName: EmailTemplateName,
    context: T,
    recipient: EmailAddress,
    recipientId: string,
  ): Promise<boolean> {
    if (process.env.NODE_ENV === 'test') return true
    if (!this.client) {
      console.warn(`[EMAIL] Skipping '${templateName}' — EMAIL_SERVICE_URL/EMAIL_SERVICE_API_KEY not configured`)
      return false
    }

    const dedupKey = this.dedupKey(templateName, recipientId)
    if (this.recentlySent.has(dedupKey)) {
      console.log(`[EMAIL] Dedup hit: skipping '${templateName}' to ${recipientId} (already sent today Sydney)`)
      return true
    }

    const ok = await this.client.sendTemplate(templateName, context as Record<string, unknown>, recipient, recipientId)
    if (ok) this.recentlySent.add(dedupKey)
    return ok
  }

  public async getEmailLogs(recipientId?: string): Promise<readonly EmailLogEntry[]> {
    if (!this.client) return []
    return this.client.fetchLogs(recipientId ? { recipientId } : undefined)
  }

  public clearDedupCache(): void {
    this.recentlySent.clear()
  }

  private dedupKey(templateName: EmailTemplateName, recipientId: string): string {
    return `${templateName}:${recipientId}:${familyClock.today()}`
  }
}

export const emailService: EmailService = new EmailService()
