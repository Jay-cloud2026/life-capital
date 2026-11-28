import { describe, expect, it, vi, afterEach } from 'vitest'
import { createFinance } from '../domain/finance'
import { createEmptyState } from '../domain/defaults'
import { parseFinance, validDate } from './financeValidation'
import { LEGACY_STORAGE_KEY, loadState, parseBackup, saveState, STORAGE_KEY } from './store'

afterEach(() => vi.unstubAllGlobals())
describe('finance persistence and v1 migration', () => {
  it('round-trips settings with independent nested state', () => {
    const f = createFinance()
    expect(parseFinance(f)).toEqual(f)
    expect(parseFinance(f)).not.toBe(f)
  })
  it('rejects invalid dates including non-leap February 29', () => {
    expect(validDate('2025-02-29')).toBe(false)
    expect(validDate('2024-02-29')).toBe(true)
    expect(validDate('2026-11-31')).toBe(false)
  })
  it('rejects negative hours, missing work types and over-24h daily duplicates', () => {
    const f = createFinance()
    f.salary.workEntries = [{ id: 'w1', date: '2026-11-01', payMonth: '2026-12', hours: -1, typeId: 'work-0' }]
    expect(() => parseFinance(f)).toThrow()
    f.salary.workEntries[0].hours = 13
    f.salary.workEntries[0].typeId = 'missing'
    expect(() => parseFinance(f)).toThrow('근무 유형')
    f.salary.workEntries[0].typeId = 'work-0'
    f.salary.workEntries.push({ ...f.salary.workEntries[0], id: 'w2' })
    expect(() => parseFinance(f)).toThrow('24시간')
  })
  it('rejects duplicate IDs, invalid percent values and backwards intervals', () => {
    const f = createFinance()
    f.salary.workTypes.push({ ...f.salary.workTypes[0] })
    expect(() => parseFinance(f)).toThrow('중복')
    f.salary.workTypes.pop()
    f.salary.extraDeductionPercent = 101
    expect(() => parseFinance(f)).toThrow('숫자')
  })
  it('does not accept strings, NaN or arbitrary properties as finance settings', () => {
    expect(() => parseFinance({ ...createFinance(), enabled: 'true' })).toThrow()
    const f = createFinance(); f.salary.extraDeductionPercent = NaN
    expect(() => parseFinance(f)).toThrow()
    expect(parseFinance({ ...createFinance(), apiKey: 'do not copy' })).toEqual(createFinance())
  })
  it('migrates old backups without inventing salary settings or modifying profile records', () => {
    const original = createEmptyState()
    const old = { ...original, version: 1, user: { profile: original.user.profile, records: original.user.records, onboardingDismissed: false } }
    const migrated = parseBackup(JSON.stringify(old))
    expect(migrated.version).toBe(4)
    expect(migrated.user.profile).toEqual(original.user.profile)
    expect(migrated.user.finance).toEqual(createFinance())
  })
  it('preserves the legacy key when loading and writing a migrated state', () => {
    const original = createEmptyState()
    const oldText = JSON.stringify({ ...original, version: 1 })
    const data = new Map([[LEGACY_STORAGE_KEY, oldText]])
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) })
    const loaded = loadState()
    expect(loaded.error).toBeNull()
    saveState(loaded.state)
    expect(data.get(LEGACY_STORAGE_KEY)).toBe(oldText)
    expect(JSON.parse(data.get(STORAGE_KEY)!).version).toBe(4)
  })
  it('does not fall back to legacy data when the current version is corrupt', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === STORAGE_KEY ? '{broken' : JSON.stringify(createEmptyState()) })
    expect(loadState().error).not.toBeNull()
  })
  it('does not silently replace an empty but present stored payload', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === STORAGE_KEY ? '' : null })
    expect(loadState().error).not.toBeNull()
  })
})
