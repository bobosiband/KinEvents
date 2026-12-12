/**
 * Frontend companion to the backend FamilyClock. Comparisons use
 * Australia/Sydney so a user opening the app at 00:30 Sydney (still
 * ~13:30 UTC the previous day) sees "Today" for a birthday on that
 * Sydney date — not "tomorrow".
 */
export const FamilyTimeZone = 'Australia/Sydney'

function toSydneyDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: FamilyTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const year = parts.find((p) => p.type === 'year')?.value
  const month = parts.find((p) => p.type === 'month')?.value
  const day = parts.find((p) => p.type === 'day')?.value
  return `${year}-${month}-${day}`
}

export function todaySydney(now: Date = new Date()): string {
  return toSydneyDate(now)
}

export function daysUntilSydney(targetDate: string, now: Date = new Date()): number {
  const target = /^(\d{4})-(\d{2})-(\d{2})/.exec(targetDate)
  if (!target) return Number.NaN
  const targetMs = Date.UTC(Number(target[1]), Number(target[2]) - 1, Number(target[3]))
  const todayIso = toSydneyDate(now)
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso)
  if (!parts) return Number.NaN
  const todayMs = Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
  return Math.round((targetMs - todayMs) / (1000 * 60 * 60 * 24))
}

export function isTodaySydney(targetDate: string, now: Date = new Date()): boolean {
  return daysUntilSydney(targetDate, now) === 0
}
