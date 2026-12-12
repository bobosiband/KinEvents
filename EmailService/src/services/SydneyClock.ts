export interface ISydneyClock {
  today(): string
  nowMs(): number
}

export class SydneyClock implements ISydneyClock {
  private static readonly Zone: string = 'Australia/Sydney'

  public constructor(private readonly nowFn: () => Date = () => new Date()) {}

  public today(): string {
    const date = this.nowFn()
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: SydneyClock.Zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date)
    const year = parts.find((p) => p.type === 'year')?.value
    const month = parts.find((p) => p.type === 'month')?.value
    const day = parts.find((p) => p.type === 'day')?.value
    return `${year}-${month}-${day}`
  }

  public nowMs(): number {
    return this.nowFn().getTime()
  }
}
