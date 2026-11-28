export const NPS_SOURCE = 'https://nps.or.kr/pnsinfo/ntpsklg/getOHAF0048M0.do?menuId=MN24001117&tab=tab3'
// Official factors for benefit-trigger dates 2025-12 through 2026-11.
const factors = [8.528, 7.540, 6.565, 5.489, 4.763, 4.217, 3.714, 3.429, 3.145, 2.843,
  2.533, 2.474, 2.511, 2.467, 2.419, 2.261, 2.132, 2.039, 1.973, 1.904,
  1.824, 1.782, 1.751, 1.688, 1.650, 1.611, 1.562, 1.517, 1.467, 1.407,
  1.355, 1.310, 1.257, 1.191, 1.116, 1.068, 1.034, 1.000]
export interface SubscriptionYear { year: number; months: number; monthlyIncome: number }
export function parseSubscriptionHistory(raw: unknown): SubscriptionYear[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > 38) throw new Error('1988~2025년 가입 이력 배열을 입력하세요.')
  const years = new Set<number>()
  return raw.map(item => {
    if (!item || typeof item !== 'object') throw new Error('가입 이력 구조를 확인하세요.')
    const { year, months, monthlyIncome } = item as Record<string, unknown>
    if (typeof year !== 'number' || !Number.isInteger(year) || year < 1988 || year > 2025 || years.has(year)
      || typeof months !== 'number' || !Number.isInteger(months) || months < 1 || months > 12
      || typeof monthlyIncome !== 'number' || !Number.isSafeInteger(monthlyIncome) || monthlyIncome < 0 || monthlyIncome > 1e9) {
      throw new Error('연도 중복 없이 1988~2025년, 납부 1~12개월, 실제 기준소득월액을 입력하세요.')
    }
    years.add(year)
    return { year, months, monthlyIncome }
  })
}
export function normalPensionAge(birthYear: number) {
  if (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > 2026) throw new Error('출생연도를 확인하세요.')
  return birthYear < 1953 ? 60 : birthYear < 1957 ? 61 : birthYear < 1961 ? 62 : birthYear < 1965 ? 63 : birthYear < 1969 ? 64 : 65
}
export function estimateNationalPension(raw: unknown, lastFiveYearAverage: number) {
  const rows = parseSubscriptionHistory(raw)
  if (!Number.isSafeInteger(lastFiveYearAverage) || lastFiveYearAverage < 0 || lastFiveYearAverage > 1e9) throw new Error('최종 5년 기준소득월액 평균을 입력하세요.')
  const months = rows.reduce((sum, r) => sum + r.months, 0)
  const b = rows.reduce((sum, r) => sum + r.monthlyIncome * factors[r.year - 1988] * r.months, 0) / months
  const weightedBase = rows.reduce((sum, r) => {
    const coefficient = r.year <= 1998 ? 2.4 : r.year <= 2007 ? 1.8 : (1500 - 15 * (r.year - 2008)) / 1000
    return sum + coefficient * (3193511 + b * (r.year <= 1998 ? 0.75 : 1)) * r.months / months
  }, 0)
  // Under 20 years use the 50%+monthly rate; over 20 years use excess accrual ONCE.
  const serviceRate = months < 240 ? months / 240 : 1 + (months - 240) / 240
  const uncappedMonthly = weightedBase * serviceRate / 12
  const incomeCap = Math.max(lastFiveYearAverage, b)
  return { months, revaluedAverage: b, eligible: months >= 120, incomeCap,
    uncappedMonthly, monthlyPension: months >= 120 ? Math.floor(Math.min(incomeCap, uncappedMonthly) / 10) * 10 : null }
}
