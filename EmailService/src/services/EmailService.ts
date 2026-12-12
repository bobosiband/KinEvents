import { randomUUID } from 'crypto'
import { AppConfig } from '../config/AppConfig'
import { EmailDispatchError } from '../errors/DomainError'
import type { IEmailDedupRepository } from '../repositories/IEmailDedupRepository'
import type { IEmailLogRepository } from '../repositories/IEmailLogRepository'
import type { TemplateRegistry } from '../templates/TemplateRegistry'
import type { EmailLogRecord, SendEmailRequest, SendEmailResult } from '../types/EmailTypes'
import type { ITransport } from './ITransport'
import { SydneyClock, type ISydneyClock } from './SydneyClock'

export class EmailService {
  private readonly clock: ISydneyClock

  public constructor(
    private readonly transport: ITransport,
    private readonly repository: IEmailLogRepository,
    private readonly dedup: IEmailDedupRepository,
    private readonly templates: TemplateRegistry,
    clock?: ISydneyClock,
  ) {
    this.clock = clock ?? new SydneyClock()
  }

  public async send(request: SendEmailRequest): Promise<SendEmailResult> {
    const template = this.templates.get(request.templateName)
    const rendered = template.render(request.data)
    const fromAddress = `${AppConfig.emailFromName} <${AppConfig.gmailUser}>`
    const to = `${request.recipient.name} <${request.recipient.email}>`
    const createdAt = new Date().toISOString()
    const nowSeconds = Math.floor(this.clock.nowMs() / 1000)
    const sydneyDate = this.clock.today()
    const dedupKey = `${request.templateName}:${request.recipientId}:${sydneyDate}`
    const dedupExpiresAt = nowSeconds + AppConfig.emailDedupRetentionDays * 86400
    const logExpiresAt = nowSeconds + AppConfig.emailLogsRetentionDays * 86400

    const claimed = await this.dedup.tryClaim({
      dedupKey,
      templateName: request.templateName,
      recipientId: request.recipientId,
      sydneyDate,
      createdAt,
      expiresAt: dedupExpiresAt,
    })
    if (!claimed) {
      const record: EmailLogRecord = {
        id: randomUUID(),
        templateName: request.templateName,
        recipientId: request.recipientId,
        recipientEmail: request.recipient.email,
        subject: rendered.subject,
        status: 'skipped',
        createdAt,
        retryCount: 0,
        expiresAt: logExpiresAt,
      }
      await this.repository.write(record)
      return { success: true, logId: record.id, status: 'skipped', retryCount: 0 }
    }

    let attempt = 0
    let lastError: Error | undefined
    while (attempt < AppConfig.maxRetries) {
      attempt++
      try {
        await this.transport.send({
          from: fromAddress,
          to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          replyTo: request.replyTo,
        })
        const record: EmailLogRecord = {
          id: randomUUID(),
          templateName: request.templateName,
          recipientId: request.recipientId,
          recipientEmail: request.recipient.email,
          subject: rendered.subject,
          status: 'sent',
          sentAt: new Date().toISOString(),
          createdAt,
          retryCount: attempt - 1,
          expiresAt: logExpiresAt,
        }
        await this.repository.write(record)
        return { success: true, logId: record.id, status: 'sent', retryCount: attempt - 1 }
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error))
        if (attempt < AppConfig.maxRetries) {
          await this.wait(AppConfig.retryBaseDelayMs * Math.pow(2, attempt - 1))
        }
      }
    }

    const record: EmailLogRecord = {
      id: randomUUID(),
      templateName: request.templateName,
      recipientId: request.recipientId,
      recipientEmail: request.recipient.email,
      subject: rendered.subject,
      status: 'failed',
      error: (lastError?.message ?? 'Unknown error').substring(0, 500),
      createdAt,
      retryCount: attempt - 1,
      expiresAt: logExpiresAt,
    }
    await this.repository.write(record)
    throw new EmailDispatchError(`Failed to send '${request.templateName}' after ${attempt} attempts: ${lastError?.message ?? 'unknown'}`)
  }

  public async verify(): Promise<void> {
    await this.transport.verify()
  }

  public async logsAll(limit: number): Promise<readonly EmailLogRecord[]> {
    return this.repository.listAll(limit)
  }

  public async logsByRecipient(recipientId: string, limit: number): Promise<readonly EmailLogRecord[]> {
    return this.repository.listByRecipient(recipientId, limit)
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}
