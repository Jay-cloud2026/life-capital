import type { Profile } from '../domain/types'
import { emptyProfile } from '../domain/defaults'

export function parseProfile(raw: unknown): Profile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('사용자 정보 구조가 올바르지 않습니다.')
  const p = raw as Record<string, unknown>
  const result = { ...emptyProfile }
  const keys = ['annualSalary', 'monthlyTakeHome', 'monthlyExpenses', 'cash', 'investments', 'pension', 'realEstate', 'debt', 'targetAssets', 'age', 'hireYear', 'retirementAge'] as const
  for (const key of keys) {
    const value = p[key]
    const max = key === 'age' || key === 'retirementAge' ? 120 : key === 'hireYear' ? 2200 : 1e14
    if (value !== null && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max)) throw new Error(`${key}: 유효하지 않은 숫자입니다.`)
    result[key] = value as number | null
  }
  for (const key of ['jobTitle', 'region'] as const) {
    if (typeof p[key] !== 'string' || p[key].length > 100) throw new Error('텍스트 입력을 확인해 주세요.')
    result[key] = p[key]
  }
  return result
}
