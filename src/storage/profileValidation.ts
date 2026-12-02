import type { Profile } from '../domain/types'
import { emptyProfile } from '../domain/defaults'
import { districts, provinces } from '../domain/propertyRegions'
import { validDate } from './financeValidation'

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
  if (p.personal !== undefined) {
    if (!p.personal || typeof p.personal !== 'object' || Array.isArray(p.personal)) throw new Error('내 프로필을 확인하세요.')
    const fields = p.personal as Record<string, unknown>
    const choice = <T extends string>(key: string, options: readonly T[]): T => {
      const value = fields[key] as T
      if (!options.includes(value)) throw new Error('내 프로필을 확인하세요.')
      return value
    }
    const { markets, latestBirth, coIncome } = fields
    if (!Array.isArray(markets) || markets.length > 5 || markets.some(code => !districts.some(district => district.code === code))
      || typeof latestBirth !== 'string' || latestBirth !== '' && !validDate(latestBirth)) throw new Error('관심 지역 또는 출생일을 확인하세요.')
    if (coIncome != null && (typeof coIncome !== 'number' || !Number.isSafeInteger(coIncome) || coIncome < 0 || coIncome > 1e14)) throw new Error('함께 심사받는 사람의 소득을 확인하세요.')
    result.personal = {
      residence: choice('residence', ['', ...provinces]), markets: [...new Set<string>(markets)], latestBirth,
      marital: choice('marital', ['', 'single', 'married', 'recent', 'engaged']),
      children: choice('children', ['', '0', '1', '2+']),
      homes: choice('homes', ['', '0', '1', '2+']),
      firstHome: choice('firstHome', ['', 'yes', 'no']),
      ...(coIncome === undefined ? {} : { coIncome: coIncome as number | null }),
    }
  }
  return result
}
