import { EmailService } from '../src/services/EmailService'
import { EmailDispatchError } from '../src/errors/DomainError'
import { InMemoryEmailDedupRepository } from '../src/repositories/InMemoryEmailDedupRepository'
import { InMemoryEmailLogRepository } from '../src/repositories/InMemoryEmailLogRepository'
import { TemplateRegistry } from '../src/templates/TemplateRegistry'
import type { ISydneyClock } from '../src/services/SydneyClock'
import type { ISendMailOptions, ITransport } from '../src/services/ITransport'

class SpyTransport implements ITransport {
  public readonly sendCalls: ISendMailOptions[] = []
  public failTimes: number = 0
  public verifyResult: Error | null = null
  public async send(options: ISendMailOptions): Promise<void> {
    if (this.failTimes > 0) {
      this.failTimes--
      this.sendCalls.push(options)
      throw new Error('simulated smtp failure')
    }
    this.sendCalls.push(options)
  }
  public async verify(): Promise<void> {
    if (this.verifyResult) throw this.verifyResult
  }
}

class FrozenClock implements ISydneyClock {
  public constructor(private readonly date: string = '2026-12-13', private readonly ms: number = 1_765_670_400_000) {}
  public today(): string { return this.date }
  public nowMs(): number { return this.ms }
}

describe('EmailService', () => {
  const buildService = () => {
    const transport = new SpyTransport()
    const repo = new InMemoryEmailLogRepository()
    const dedup = new InMemoryEmailDedupRepository()
    const service = new EmailService(transport, repo, dedup, TemplateRegistry.default(), new FrozenClock())
    return { transport, repo, dedup, service }
  }

  it('sends an email on first try and logs it', async () => {
    const { transport, repo, service } = buildService()
    const result = await service.send({
      templateName: 'welcome',
      recipient: { name: 'Alex', email: 'alex@test.com' },
      recipientId: 'user-1',
      data: { recipientName: 'Alex', loginUrl: 'https://app.test' },
    })
    expect(result.success).toBe(true)
    expect(result.status).toBe('sent')
    expect(result.retryCount).toBe(0)
    expect(transport.sendCalls).toHaveLength(1)
    const logs = await repo.listAll(10)
    expect(logs).toHaveLength(1)
    expect(logs[0]?.status).toBe('sent')
    expect(logs[0]?.recipientId).toBe('user-1')
  })

  it('retries up to 3 times and succeeds on the third', async () => {
    const { transport, repo, service } = buildService()
    transport.failTimes = 2
    const result = await service.send({
      templateName: 'welcome',
      recipient: { name: 'Alex', email: 'alex@test.com' },
      recipientId: 'user-2',
      data: { recipientName: 'Alex', loginUrl: 'https://app.test' },
    })
    expect(result.success).toBe(true)
    expect(result.retryCount).toBe(2)
    expect(transport.sendCalls).toHaveLength(3)
    const logs = await repo.listAll(10)
    expect(logs[0]?.status).toBe('sent')
    expect(logs[0]?.retryCount).toBe(2)
  })

  it('records a failure after exhausting retries', async () => {
    const { transport, repo, service } = buildService()
    transport.failTimes = 999
    await expect(
      service.send({
        templateName: 'welcome',
        recipient: { name: 'Alex', email: 'alex@test.com' },
        recipientId: 'user-3',
        data: { recipientName: 'Alex', loginUrl: 'https://app.test' },
      }),
    ).rejects.toBeInstanceOf(EmailDispatchError)
    const logs = await repo.listAll(10)
    expect(logs[0]?.status).toBe('failed')
    expect(logs[0]?.retryCount).toBe(2)
  })

  it('verify() delegates to the transport and reports errors', async () => {
    const { transport, service } = buildService()
    transport.verifyResult = new Error('smtp down')
    await expect(service.verify()).rejects.toThrow('smtp down')
  })

  it('persistent dedup: a second send with the same template:recipient:sydneyDate is skipped', async () => {
    const { transport, repo, service } = buildService()
    const payload = {
      templateName: 'welcome' as const,
      recipient: { name: 'Alex', email: 'alex@test.com' },
      recipientId: 'user-4',
      data: { recipientName: 'Alex', loginUrl: 'https://app.test' },
    }
    const first = await service.send(payload)
    const second = await service.send(payload)
    expect(first.status).toBe('sent')
    expect(second.status).toBe('skipped')
    expect(transport.sendCalls).toHaveLength(1)
    const logs = await repo.listAll(10)
    expect(logs.map((row) => row.status).sort()).toEqual(['sent', 'skipped'])
  })

  it('concurrent dedup: two parallel sends with the same key produce exactly one email', async () => {
    const { transport, service } = buildService()
    const payload = {
      templateName: 'welcome' as const,
      recipient: { name: 'Alex', email: 'alex@test.com' },
      recipientId: 'user-5',
      data: { recipientName: 'Alex', loginUrl: 'https://app.test' },
    }
    const [a, b] = await Promise.all([service.send(payload), service.send(payload)])
    const statuses = [a.status, b.status].sort()
    expect(statuses).toEqual(['sent', 'skipped'])
    expect(transport.sendCalls).toHaveLength(1)
  })

  it('different recipients on the same template are not deduped', async () => {
    const { transport, service } = buildService()
    await service.send({
      templateName: 'welcome',
      recipient: { name: 'Alex', email: 'alex@test.com' },
      recipientId: 'user-6',
      data: { recipientName: 'Alex', loginUrl: 'https://app.test' },
    })
    await service.send({
      templateName: 'welcome',
      recipient: { name: 'Sam', email: 'sam@test.com' },
      recipientId: 'user-7',
      data: { recipientName: 'Sam', loginUrl: 'https://app.test' },
    })
    expect(transport.sendCalls).toHaveLength(2)
  })

  it('different templates to the same recipient are not deduped', async () => {
    const { transport, service } = buildService()
    await service.send({
      templateName: 'welcome',
      recipient: { name: 'Alex', email: 'alex@test.com' },
      recipientId: 'user-8',
      data: { recipientName: 'Alex', loginUrl: 'https://app.test' },
    })
    await service.send({
      templateName: 'birthday-wish',
      recipient: { name: 'Alex', email: 'alex@test.com' },
      recipientId: 'user-8',
      data: { recipientName: 'Alex' },
    })
    expect(transport.sendCalls).toHaveLength(2)
  })
})
