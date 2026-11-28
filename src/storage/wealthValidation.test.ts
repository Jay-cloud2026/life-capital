import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWealth } from '../domain/wealth'
import { createEmptyState } from '../domain/defaults'
import { account, loan } from '../test/fixtures'
import { parseWealth } from './wealthValidation'
import { loadState, parseBackup, PREVIOUS_STORAGE_KEY, saveState, STORAGE_KEY } from './store'

afterEach(() => vi.unstubAllGlobals())
describe('wealth boundary and v3 compatibility', () => {
  it('round-trips assets, loans and projection settings without reference sharing', () => {
    const wealth = createWealth()
    wealth.accounts = [account({ value: 100 })]
    wealth.loans = [loan()]
    const result = parseWealth(wealth)
    expect(result).toEqual(wealth)
    expect(result.accounts[0]).not.toBe(wealth.accounts[0])
  })
  it('rejects missing settings, invalid cash locks, impossible grace and duplicate rate months', () => {
    expect(() => parseWealth({})).toThrow()
    const w = createWealth()
    w.accounts = [account({ availableFrom: '2030-01' })]
    expect(() => parseWealth(w)).toThrow('현금 계정')
    w.accounts = []
    w.loans = [loan({ graceMonths: 12 })]
    expect(() => parseWealth(w)).toThrow('거치기간')
    w.loans = [loan({ rateChanges: [{ id: '1', month: '2026-01', annualRate: 1 }, { id: '2', month: '2026-01', annualRate: 2 }] })]
    expect(() => parseWealth(w)).toThrow('금리 변경')
  })
  it('rejects negative debt, non-integer terms, duplicate accounts and loss beyond 100%', () => {
    const w = createWealth()
    w.loans = [loan({ balance: -1 })]
    expect(() => parseWealth(w)).toThrow()
    w.loans = [loan({ remainingMonths: 1.5 })]
    expect(() => parseWealth(w)).toThrow()
    w.loans = []; w.accounts = [account(), account()]
    expect(() => parseWealth(w)).toThrow('중복')
    w.accounts = [account({ annualReturnPercent: -101 })]
    expect(() => parseWealth(w)).toThrow()
  })
  it('preserves nullable original investment basis and accepts fractional transferred cost basis', () => {
    const w = createWealth(); w.accounts = [account({ principal: 1 / 3 })]
    expect(parseWealth(w).accounts[0].principal).toBe(1 / 3)
    w.accounts[0].principal = null
    expect(parseWealth(w).accounts[0].principal).toBeNull()
  })
  it('does not accept speculative code or unknown properties from backup input', () => {
    const w = createWealth()
    expect(parseWealth({ ...w, execute: 'never evaluated', apiKey: 'never copied' })).toEqual(w)
  })
  it('migrates v2 finance intact with empty, opt-in wealth settings', () => {
    const state = createEmptyState()
    state.user.finance.salary.monthlyGross = 123456
    const { wealth: _wealth, ...user } = state.user
    const migrated = parseBackup(JSON.stringify({ ...state, version: 2, user }))
    expect(migrated.version).toBe(4)
    expect(migrated.user.finance).toEqual(state.user.finance)
    expect(migrated.user.wealth.useAccounts).toBe(false)
    expect(migrated.user.wealth.accounts).toEqual([])
  })
  it('preserves original v2 storage, writes v3 separately and does not mask v3 corruption', () => {
    const state = createEmptyState()
    const old = JSON.stringify({ ...state, version: 2 })
    const data = new Map([[PREVIOUS_STORAGE_KEY, old]])
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) })
    const loaded = loadState()
    expect(loaded.error).toBeNull()
    saveState(loaded.state)
    expect(data.get(PREVIOUS_STORAGE_KEY)).toBe(old)
    expect(JSON.parse(data.get(STORAGE_KEY)!).version).toBe(4)
    data.set(STORAGE_KEY, '{corrupt')
    expect(loadState().error).not.toBeNull()
  })
})
