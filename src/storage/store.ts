import { createEmptyState } from '../domain/defaults'
import type { StoredState } from '../domain/types'
import { parseFinance } from './financeValidation'
import { parseWealth } from './wealthValidation'
import { parseSimulation } from './simulationValidation'
import { parseProfile } from './profileValidation'

export const STORAGE_KEY = 'life-capital:v4'
export const WEALTH_STORAGE_KEY = 'life-capital:v3'
export const PREVIOUS_STORAGE_KEY = 'life-capital:v2'
export const LEGACY_STORAGE_KEY = 'life-capital:v1'
const MAX_BACKUP_BYTES = 2_000_000

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Whitelist restoration; never merge arbitrary backup properties into application state. */
export function parseBackup(text: string): StoredState {
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) throw new Error('백업은 2MB 이하만 지원합니다.')
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error('올바른 JSON 파일이 아닙니다.') }
  if (!object(raw) || ![1, 2, 3, 4].includes(Number(raw.version)) || typeof raw.version !== 'number') throw new Error('지원하지 않는 백업 버전입니다.')
  if (!object(raw.user) || !object(raw.user.profile) || !object(raw.preferences)) {
    throw new Error('백업 구조가 올바르지 않습니다.')
  }
  const result = createEmptyState()
  result.user.profile = parseProfile(raw.user.profile)
  if (!Array.isArray(raw.user.records) || raw.user.records.length > 1200) throw new Error('기록이 올바르지 않습니다.')
  const seen = new Set<string>()
  result.user.records = raw.user.records.map(record => {
    if (!object(record) || typeof record.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(record.month)) {
      throw new Error('기록의 날짜가 올바르지 않습니다.')
    }
    if (seen.has(record.month)) throw new Error('중복된 월별 기록이 있습니다.')
    seen.add(record.month)
    for (const key of ['assets', 'debt']) {
      if (typeof record[key] !== 'number' || !Number.isSafeInteger(record[key]) || record[key] < 0 || record[key] > 1e14) {
        throw new Error('기록의 금액이 올바르지 않습니다.')
      }
    }
    return { month: record.month, assets: record.assets as number, debt: record.debt as number }
  })
  if (typeof raw.user.onboardingDismissed !== 'boolean') throw new Error('초기 설정 정보가 올바르지 않습니다.')
  result.user.onboardingDismissed = raw.user.onboardingDismissed
  if (raw.version >= 2) result.user.finance = parseFinance(raw.user.finance)
  if (raw.version >= 3) result.user.wealth = parseWealth(raw.user.wealth)
  if (raw.version >= 4) result.user.simulation = parseSimulation(raw.user.simulation)
  if (!['light', 'dark', 'system'].includes(String(raw.preferences.theme)) || typeof raw.preferences.privacy !== 'boolean') {
    throw new Error('화면 설정이 올바르지 않습니다.')
  }
  result.preferences = {
    theme: raw.preferences.theme as StoredState['preferences']['theme'],
    privacy: raw.preferences.privacy,
  }
  if (typeof raw.updatedAt !== 'string' || !Number.isFinite(Date.parse(raw.updatedAt))) throw new Error('저장 일시가 올바르지 않습니다.')
  result.updatedAt = raw.updatedAt
  return result
}

export function loadState(): { state: StoredState; error: string | null; revision: string | null } {
  try {
    // Older versions remain intact while the migrated state is saved under a new key.
    const revision = localStorage.getItem(STORAGE_KEY)
    const text = revision ?? localStorage.getItem(WEALTH_STORAGE_KEY) ?? localStorage.getItem(PREVIOUS_STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY)
    return { state: text === null ? createEmptyState() : parseBackup(text), error: null, revision }
  } catch {
    return {
      state: createEmptyState(),
      error: '기존 데이터를 읽지 못했습니다. 원본 보호를 위해 자동 저장을 중지했습니다. 백업을 복원하거나 초기화해 주세요.',
      revision: null,
    }
  }
}

export function saveState(state: StoredState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

export function serializeBackup(state: StoredState): string {
  return JSON.stringify(state, null, 2)
}
