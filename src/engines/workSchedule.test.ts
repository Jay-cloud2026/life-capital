import { describe, expect, it } from 'vitest'
import { createFinance } from '../domain/finance'
import { optimizeSchedule, type ScheduleLimits, type WorkSlot } from './workSchedule'
const limits: ScheduleLimits = { weeklyHours: 52, weeklyExtra: 12, dailyHours: 12, minRestHours: 11, maxConsecutiveDays: 6, totalExtraHours: 40, fatiguePrice: 0, target: null, objective: 'maxIncome' }
const slot = (id: string, date: string, from: string, to: string, patch: Partial<WorkSlot> = {}): WorkSlot => ({ id, start: `${date}T${from}`, end: `${date}T${to}`, typeId: 'work-0', breakMinutes: 0, fatigue: 0, ...patch })
function settings() { const s = createFinance().salary; s.ordinaryHourly = 10000; s.extraDeductionPercent = 0; s.workTypes[0].premiumPercent = 0; return s }
describe('bounded exact work-slot planning', () => {
  it('counts regular work, excludes duplicate slots and obeys weekly extra cap', () => {
    const fixed = Array.from({ length: 5 }, (_, i) => slot(`f${i}`, `2026-11-${String(23 + i).padStart(2, '0')}`, '09:00', '18:00', { typeId: null, breakMinutes: 60 }))
    const candidates = [slot('a', '2026-11-28', '09:00', '17:00'), slot('b', '2026-11-28', '10:00', '18:00'), slot('c', '2026-11-27', '18:00', '21:00')]
    const r = optimizeSchedule(settings(), fixed, candidates, limits)
    expect(r.plan?.hours).toBe(11); expect(r.plan?.ids).toHaveLength(2)
  })
  it('enforces rest between operational days and can join same-day work', () => {
    const fixed = [slot('f', '2026-11-23', '09:00', '18:00', { typeId: null, breakMinutes: 60 }), slot('next', '2026-11-24', '06:00', '14:00', { typeId: null })]
    const r = optimizeSchedule(settings(), fixed, [slot('late', '2026-11-23', '18:00', '22:00')], limits)
    expect(r.plan?.ids).toHaveLength(0)
  })
  it('trades fatigue against income using user valuations and finds a minimum-time target', () => {
    const candidates = [slot('tired', '2026-11-23', '09:00', '13:00', { fatigue: 100 }), slot('easy', '2026-11-25', '09:00', '11:00')]
    expect(optimizeSchedule(settings(), [], candidates, { ...limits, objective: 'balanced', fatiguePrice: 1000 }).plan?.ids).toEqual(['easy'])
    expect(optimizeSchedule(settings(), [], candidates, { ...limits, objective: 'minTime', target: 15000 }).plan?.hours).toBe(2)
    expect(optimizeSchedule(settings(), [], candidates, { ...limits, objective: 'minTime', target: 1e6 }).plan).toBeNull()
  })
  it('uses Monday week boundaries across years and rejects inconsistent fixed work', () => {
    const fixed = [slot('f', '2026-12-31', '08:00', '20:00', { typeId: null })]
    const candidates = [slot('a', '2027-01-01', '08:00', '20:00'), slot('b', '2027-01-02', '08:00', '20:00')]
    expect(optimizeSchedule(settings(), fixed, candidates, limits).plan?.hours).toBe(12)
    expect(optimizeSchedule(settings(), [...fixed, fixed[0]], [], limits).errors.length).toBeGreaterThan(0)
  })
  it('rejects missing pay assumptions, malformed dates and excessive enumeration', () => {
    const s = settings(); s.extraDeductionPercent = null
    expect(optimizeSchedule(s, [], [slot('a', '2026-11-23', '09:00', '10:00')], limits).errors.length).toBeGreaterThan(0)
    expect(optimizeSchedule(settings(), [], [slot('a', '2026-02-30', '09:00', '10:00')], limits).errors.length).toBeGreaterThan(0)
    expect(optimizeSchedule(settings(), [], Array.from({ length: 19 }, (_, i) => slot(`${i}`, '2026-11-23', '09:00', '10:00')), limits).errors.length).toBeGreaterThan(0)
  })
})
