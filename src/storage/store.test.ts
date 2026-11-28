import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDemoData, createEmptyState } from '../domain/defaults'
import { loadState, parseBackup, saveState, serializeBackup, STORAGE_KEY } from './store'
import { money } from '../lib/format'

afterEach(() => vi.unstubAllGlobals())

describe('local storage and backup boundary', () => {
  it('round-trips complete state without generating missing information', () => {
    const original = createEmptyState()
    expect(parseBackup(serializeBackup(original))).toEqual(original)
    expect(original.user.profile.cash).toBeNull()
  })
  it('round-trips records, preferences and explicit zero', () => {
    const original = createEmptyState()
    original.user = createDemoData(new Date(2026, 10, 25))
    original.preferences = { theme: 'dark', privacy: true }
    expect(parseBackup(serializeBackup(original))).toEqual(original)
  })
  it('does not share state objects between empty users or demo sessions', () => {
    const a = createEmptyState()
    const b = createEmptyState()
    a.user.profile.cash = 123
    expect(b.user.profile.cash).toBeNull()
    const demoA = createDemoData()
    const demoB = createDemoData()
    demoA.profile.cash = 999
    expect(demoB.profile.cash).toBe(42000000)
    expect(b.user.profile.cash).toBeNull()
  })
  it.each(['not json', '{}', '{"version":9}', 'null', '[]'])('rejects invalid structure %s', text => {
    expect(() => parseBackup(text)).toThrow()
  })
  it.each([-1, 1.5, 1e15, '1000', undefined])('rejects invalid monetary data %s', value => {
    const raw = JSON.parse(serializeBackup(createEmptyState()))
    raw.user.profile.cash = value
    expect(() => parseBackup(JSON.stringify(raw))).toThrow()
  })
  it('rejects unsupported preferences and invalid dates', () => {
    const raw = createEmptyState()
    expect(() => parseBackup(JSON.stringify({ ...raw, updatedAt: 'invalid' }))).toThrow()
    expect(() => parseBackup(JSON.stringify({ ...raw, preferences: { theme: 'unknown', privacy: false } }))).toThrow()
  })
  it('rejects duplicate months, malformed months and negative record assets', () => {
    const state = createEmptyState()
    state.user.records = [
      { month: '2026-01', assets: 100, debt: 0 },
      { month: '2026-01', assets: 300, debt: 0 },
    ]
    expect(() => parseBackup(serializeBackup(state))).toThrow('중복')
    state.user.records = [{ month: '2026-13', assets: 100, debt: 0 }]
    expect(() => parseBackup(serializeBackup(state))).toThrow('날짜')
    state.user.records = [{ month: '2026-01', assets: -100, debt: 0 }]
    expect(() => parseBackup(serializeBackup(state))).toThrow('금액')
  })
  it('strips unexpected properties, including demo and prototype fields', () => {
    const state = createEmptyState()
    const raw = JSON.parse(serializeBackup(state))
    raw.demo = createDemoData()
    raw.user.profile.apiKey = 'never copied'
    raw.user.profile.__proto__ = { polluted: true }
    expect(parseBackup(JSON.stringify(raw))).toEqual(state)
  })
  it('rejects oversized input before parsing', () => {
    expect(() => parseBackup(' '.repeat(2_000_001))).toThrow('2MB')
  })
  it('reports corrupt stored state instead of silently repairing or overwriting it', () => {
    const setItem = vi.fn()
    vi.stubGlobal('localStorage', { getItem: () => '{corrupt', setItem })
    const loaded = loadState()
    expect(loaded.error).toContain('원본 보호')
    expect(setItem).not.toHaveBeenCalled()
  })
  it('surfaces denied storage access and throws write errors to the UI', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('quota') },
    })
    expect(loadState().error).not.toBeNull()
    expect(() => saveState(createEmptyState())).toThrow('quota')
  })
  it('loads and saves only the application namespace', () => {
    const state = createEmptyState()
    const setItem = vi.fn()
    const getItem = vi.fn(() => serializeBackup(state))
    vi.stubGlobal('localStorage', { getItem, setItem })
    expect(loadState().state).toEqual(state)
    saveState(state)
    expect(getItem).toHaveBeenCalledWith(STORAGE_KEY)
    expect(setItem).toHaveBeenCalledWith(STORAGE_KEY, JSON.stringify(state))
  })
})

describe('presentation, not calculation rounding', () => {
  it('formats Korean currency units, explicit zero and missing values', () => {
    expect(money(null)).toBe('미입력')
    expect(money(0)).toBe('0원')
    expect(money(500)).toBe('500원')
    expect(money(4800000)).toBe('480만 원')
    expect(money(184800000)).toBe('1.85억 원')
    expect(money(-1000000)).toBe('−100만 원')
    expect(money(100000000, true)).toBe('••••')
  })
})
