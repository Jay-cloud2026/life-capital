import { validDate } from '../storage/financeValidation'
import officialData from '../data/ntsWithholding.json'

export interface WithholdingTable {
  name: string; sourceUrl: string; effectiveFrom: string; effectiveTo: string
  childCredits: { one: number; two: number; extra: number }
  rows: { lowerWon: number; upperWon: number; familyTaxes: number[] }[]
  familyBeyondEleven?: boolean
  highIncome?: { atTenMillion: number[] }
}
function officialTable(year: '2024' | '2026'): WithholdingTable {
  const source = officialData.tables[year]
  return {
    name: `국세청 홈택스 전체 간이세액표 · ${year}.03.01 시행`,
    sourceUrl: officialData.sourceUrl,
    effectiveFrom: `${year}-03-01`, effectiveTo: year === '2024' ? '2026-02-28' : officialData.verifiedOn,
    childCredits: { one: source.childCredits[0], two: source.childCredits[1], extra: source.childCredits[2] },
    // HomeTax's public calculator explicitly states pay below 1,060,000 has no withholding.
    rows: [{ lowerWon: 0, upperWon: 770000, familyTaxes: Array(11).fill(0) as number[] }, ...source.bands.map(r => ({ lowerWon: r[0], upperWon: r[1], familyTaxes: r.slice(2) }))],
    familyBeyondEleven: true, highIncome: { atTenMillion: source.tenMillionTaxes },
  }
}
export const NTS_2024_TABLE = officialTable('2024')
export const NTS_LATEST_TABLE = officialTable('2026')
/** Compatibility export; now the complete verified table, not the former obsolete example. */
export const NTS_SAMPLE_TABLE = NTS_LATEST_TABLE
export function officialTableForDate(date: string) {
  return [NTS_2024_TABLE, NTS_LATEST_TABLE].find(t => t.effectiveFrom <= date && date <= t.effectiveTo) ?? null
}
export function parseWithholdingTable(raw: unknown): WithholdingTable {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('간이세액표 JSON 구조를 확인하세요.')
  const v = raw as Record<string, unknown>
  const str = (x: unknown, max = 1000): string => { if (typeof x !== 'string' || !x || x.length > max) throw new Error('간이세액표 출처·시행일을 확인하세요.'); return x }
  const num = (x: unknown) => { if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 0 || x > 1e14) throw new Error('간이세액표 금액을 확인하세요.'); return x }
  const url = new URL(str(v.sourceUrl))
  if (url.protocol !== 'https:' || url.username || url.password || !['nts.go.kr', 'hometax.go.kr', 'data.go.kr', 'law.go.kr'].some(h => url.hostname === h || url.hostname.endsWith(`.${h}`))) throw new Error('간이세액표 공식 원문 HTTPS 링크가 필요합니다.')
  const from = str(v.effectiveFrom); const to = str(v.effectiveTo)
  if (!validDate(from) || !validDate(to) || to < from) throw new Error('간이세액표 적용 기간을 확인하세요.')
  const c = v.childCredits as Record<string, unknown>
  if (!c || typeof c !== 'object') throw new Error('자녀 공제 금액을 확인하세요.')
  if (!Array.isArray(v.rows) || !v.rows.length || v.rows.length > 5000) throw new Error('간이세액표는 1~5,000개 구간을 지원합니다.')
  const rows = v.rows.map(item => {
    if (!item || typeof item !== 'object') throw new Error('세액표 구간 구조를 확인하세요.')
    const r = item as Record<string, unknown>
    const lowerWon = num(r.lowerWon); const upperWon = num(r.upperWon)
    if (upperWon <= lowerWon || !Array.isArray(r.familyTaxes) || !r.familyTaxes.length || r.familyTaxes.length > 11) throw new Error('세액표 급여 구간·가족 열을 확인하세요.')
    return { lowerWon, upperWon, familyTaxes: r.familyTaxes.map(num) }
  }).sort((a, b) => a.lowerWon - b.lowerWon)
  if (rows.some((r, i) => i > 0 && r.lowerWon < rows[i - 1].upperWon)) throw new Error('간이세액표 구간이 겹칩니다.')
  if (v.familyBeyondEleven !== undefined && typeof v.familyBeyondEleven !== 'boolean') throw new Error('11명 초과 가족 산식을 확인하세요.')
  let highIncome: WithholdingTable['highIncome']
  if (v.highIncome !== undefined) {
    const h = v.highIncome as Record<string, unknown>
    if (!h || !Array.isArray(h.atTenMillion) || h.atTenMillion.length !== 11) throw new Error('고액 급여 산식에는 1천만원 기준 가족별 11개 세액이 필요합니다.')
    highIncome = { atTenMillion: h.atTenMillion.map(num) }
  }
  return { name: str(v.name, 200), sourceUrl: url.href, effectiveFrom: from, effectiveTo: to, childCredits: { one: num(c.one), two: num(c.two), extra: num(c.extra) }, rows,
    ...(v.familyBeyondEleven === undefined ? {} : { familyBeyondEleven: v.familyBeyondEleven }), ...(highIncome ? { highIncome } : {}) }
}
/** Exact lookup, no extrapolation across missing bands or outside the table's effective dates. */
export function estimateWithholding(table: WithholdingTable, date: string, taxablePay: number, family: number, eligibleChildren: number, ratio: 80 | 100 | 120) {
  if (!validDate(date) || date < table.effectiveFrom || date > table.effectiveTo) throw new Error('세액표 적용 기간 밖입니다. 최신 공식 자료를 확인하세요.')
  if (!Number.isSafeInteger(taxablePay) || taxablePay < 0 || taxablePay > 1e14 || !Number.isSafeInteger(family) || family < 1 || family > 100 || !Number.isSafeInteger(eligibleChildren) || eligibleChildren < 0 || eligibleChildren >= family || ![80, 100, 120].includes(ratio)) throw new Error('과세 급여·공제 가족·공제 자녀·비율을 확인하세요.')
  const familyTax = (taxes: number[]) => {
    if (family <= taxes.length) return taxes[family - 1]
    if (family > 11 && table.familyBeyondEleven && taxes.length === 11) return taxes[10] - (taxes[9] - taxes[10]) * (family - 11)
    throw new Error('해당 가족 수의 공식 표 데이터가 없습니다.')
  }
  const row = table.rows.find(r => r.lowerWon <= taxablePay && taxablePay < r.upperWon)
  let baseTax: number
  if (row) baseTax = familyTax(row.familyTaxes)
  else if (taxablePay >= 10000000 && table.highIncome) {
    baseTax = familyTax(table.highIncome.atTenMillion)
    if (taxablePay > 10000000) {
      const segment = taxablePay <= 14000000 ? [10000000, 25000, 98, 35]
        : taxablePay <= 28000000 ? [14000000, 1397000, 98, 38]
        : taxablePay <= 30000000 ? [28000000, 6610600, 98, 40]
        : taxablePay <= 45000000 ? [30000000, 7394600, 100, 40]
        : taxablePay <= 87000000 ? [45000000, 13394600, 100, 42]
        : [87000000, 31034600, 100, 45]
      baseTax += segment[1] + Number(BigInt(taxablePay - segment[0]) * BigInt(segment[2]) * BigInt(segment[3]) / 10000n)
    }
  } else throw new Error('해당 급여 구간·가족 수의 공식 표 데이터가 없습니다. 임의 보간/외삽하지 않습니다.')
  baseTax = Math.max(0, baseTax)
  const childCredit = eligibleChildren === 0 ? 0 : eligibleChildren === 1 ? table.childCredits.one : table.childCredits.two + (eligibleChildren - 2) * table.childCredits.extra
  const standardTax = Math.floor((Math.max(0, baseTax - childCredit) + 1e-8) / 10) * 10
  const incomeTax = Math.floor((standardTax * ratio / 100 + 1e-8) / 10) * 10
  // Local Tax Act Article 103-13: 10% of income tax withheld. Floor below ten won.
  const localTax = Math.floor(incomeTax * 0.1 / 10) * 10
  return { incomeTax, localTax, total: incomeTax + localTax, baseTax, childCredit }
}

export function estimateBonusWithholding(table: WithholdingTable, date: string, bonus: number, periodWages: number, months: number, alreadyWithheld: number, family: number, children: number, ratio: 80 | 100 | 120) {
  if (![bonus, periodWages, alreadyWithheld].every(v => Number.isSafeInteger(v) && v >= 0 && v <= 1e14) || !Number.isSafeInteger(months) || months < 1 || months > 12) throw new Error('상여·지급대상기간 급여·기징수세액·1~12개월 기간을 확인하세요.')
  const averagePay = Math.floor((bonus + periodWages) / months)
  const monthly = estimateWithholding(table, date, averagePay, family, children, ratio)
  const difference = monthly.incomeTax * months - alreadyWithheld
  const incomeTax = Math.max(0, difference)
  const localTax = Math.floor(incomeTax / 100) * 10
  return { incomeTax, localTax, total: incomeTax + localTax, overWithheld: Math.max(0, -difference), averagePay }
}
