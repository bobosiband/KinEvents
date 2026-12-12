import { FamilyClock } from '../src/utils/FamilyClock'

describe('FamilyClock', () => {
  it('reports the Sydney date even when UTC is still on the previous day', () => {
    const clock = new FamilyClock(() => new Date('2026-06-10T14:30:00Z'))
    expect(clock.today()).toBe('2026-06-11')
  })

  it('reports the Sydney date when UTC is already on the next day', () => {
    const clock = new FamilyClock(() => new Date('2026-06-10T23:30:00Z'))
    expect(clock.today()).toBe('2026-06-11')
  })

  it('23:30 Sydney (before midnight) still reads as the day before', () => {
    const clock = new FamilyClock(() => new Date('2026-06-10T13:30:00Z'))
    expect(clock.today()).toBe('2026-06-10')
  })

  it('00:30 Sydney (just past midnight) rolls to the new day', () => {
    const clock = new FamilyClock(() => new Date('2026-06-10T14:30:00Z'))
    expect(clock.today()).toBe('2026-06-11')
  })

  it('daysUntil is zero when the target is today in Sydney', () => {
    const clock = new FamilyClock(() => new Date('2026-06-10T15:00:00Z'))
    expect(clock.daysUntil('2026-06-11')).toBe(0)
  })

  it('daysUntil counts forward past Sydney midnight', () => {
    const clock = new FamilyClock(() => new Date('2026-06-10T13:00:00Z'))
    expect(clock.daysUntil('2026-06-11')).toBe(1)
    expect(clock.daysUntil('2026-06-17')).toBe(7)
  })

  it('handles the start of daylight saving (first Sunday of October, +11h)', () => {
    const beforeDstStart = new Date('2026-10-03T16:30:00Z')
    const afterDstStart = new Date('2026-10-04T16:30:00Z')
    const beforeClock = new FamilyClock(() => beforeDstStart)
    const afterClock = new FamilyClock(() => afterDstStart)
    expect(beforeClock.today()).toBe('2026-10-04')
    expect(afterClock.today()).toBe('2026-10-05')
  })

  it('handles the end of daylight saving (first Sunday of April, +10h)', () => {
    const beforeDstEnd = new Date('2026-04-04T16:30:00Z')
    const afterDstEnd = new Date('2026-04-05T16:30:00Z')
    const beforeClock = new FamilyClock(() => beforeDstEnd)
    const afterClock = new FamilyClock(() => afterDstEnd)
    expect(beforeClock.today()).toBe('2026-04-05')
    expect(afterClock.today()).toBe('2026-04-06')
  })

  it('isSameDay compares in Sydney time', () => {
    const clock = new FamilyClock(() => new Date('2026-06-10T14:00:00Z'))
    // Both 00:00 and 08:00 Sydney on 2026-06-11
    expect(clock.isSameDay('2026-06-10T14:00:00Z', '2026-06-10T22:00:00Z')).toBe(true)
    // 23:00 Sydney on 2026-06-10 vs 01:00 Sydney on 2026-06-11 — different Sydney days
    expect(clock.isSameDay('2026-06-10T13:00:00Z', '2026-06-10T15:00:00Z')).toBe(false)
  })
})
