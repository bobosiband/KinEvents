export interface IClock {
  now(): Date
  today(): string
  startOfDay(reference?: Date): Date
  daysUntil(isoDate: string, reference?: Date): number
  isSameDay(a: Date | string, b: Date | string): boolean
}

/**
 * Clock fixed to Australia/Sydney. Every "is this today?" or "N days away"
 * comparison in the app must go through this — Lambda runs in UTC, and
 * Sydney is 10–11 hours ahead, so raw UTC comparisons flip to the new day
 * ~11am Sydney and misreport birthdays and reminders.
 */
export class FamilyClock implements IClock {
  public static readonly Zone: string = 'Australia/Sydney'

  public constructor(private readonly nowFn: () => Date = () => new Date()) {}

  public now(): Date {
    return this.nowFn()
  }

  public today(): string {
    return this.toIsoDate(this.now())
  }

  public startOfDay(reference: Date = this.now()): Date {
    const iso = this.toIsoDate(reference)
    return new Date(`${iso}T00:00:00Z`)
  }

  public daysUntil(isoDate: string, reference: Date = this.now()): number {
    const target = this.extractDatePart(isoDate)
    if (!target) return Number.NaN
    const targetMs = new Date(`${target}T00:00:00Z`).getTime()
    const refMs = this.startOfDay(reference).getTime()
    return Math.round((targetMs - refMs) / (1000 * 60 * 60 * 24))
  }

  public isSameDay(a: Date | string, b: Date | string): boolean {
    return this.toIsoDate(this.coerce(a)) === this.toIsoDate(this.coerce(b))
  }

  public toIsoDate(date: Date): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: FamilyClock.Zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date)
    const year = parts.find((p) => p.type === 'year')?.value
    const month = parts.find((p) => p.type === 'month')?.value
    const day = parts.find((p) => p.type === 'day')?.value
    return `${year}-${month}-${day}`
  }

  private coerce(value: Date | string): Date {
    if (value instanceof Date) return value
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return new Date(`${value}T00:00:00Z`)
    }
    return new Date(value)
  }

  private extractDatePart(value: string): string | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
    return match ? `${match[1]}-${match[2]}-${match[3]}` : null
  }
}

export const familyClock: FamilyClock = new FamilyClock()
