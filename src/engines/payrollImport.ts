import { annualPayroll, payrollKey, type PayrollField, type PayrollKind, type PayrollRecord, type PayrollValues } from '../domain/payroll'

const aliases: Record<PayrollField, string[]> = {
  annualGross: ['연간총급여', '총급여액', '총급여'],
  contractAnnual: ['계약연봉', '약정연봉', '연봉총액', '연봉금액', '연봉'],
  gross: ['세전지급총액', '세전급여', '총지급액', '지급총액', '지급액계', '지급합계', '급여총액', '과세급여'],
  base: ['월기본급', '기본급여', '기본급'],
  bonus: ['상여금합계', '성과급합계', '성과급지급액', '성과상여금', '상여금', '성과급', '상여'],
  allowances: ['근무수당합계', '제수당합계', '수당합계', '근무수당'],
  deductions: ['총공제액', '공제총액', '공제금액계', '공제합계', '공제액계'],
  incomeTax: ['근로소득세', '소득세'], localTax: ['지방소득세', '주민세'],
  pension: ['국민연금보험료', '국민연금'], health: ['국민건강보험료', '건강보험료', '건강보험'],
  care: ['노인장기요양보험료', '장기요양보험료', '장기요양보험'],
  employment: ['고용보험료', '고용보험'], industrial: ['산재보험료', '산재보험'],
  net: ['차인지급액', '차인지급금액', '실지급금액', '실지급액', '실수령액', '실수령금액', '입금액'],
}
const separators = '[:：=|\\s]'
// OCR can drop an early comma or read it as a dot. Only permit separators followed by whole groups of three.
const amountPattern = '(?:[−-]\\s*)?\\d+(?:[,.]{1,2}[ \\t]*\\d{3})*(?![\\d,./-])'
const valuePatterns = Object.entries(aliases).map(([field, words]) => [
  field as PayrollField,
  new RegExp(`(?:^|\\s|[|])(?:${words.map(word => [...word].join('[ \\t]*')).join('|')})${separators}*(?:\\n[ \\t]*)?(${amountPattern})(?:[ \\t]*원|(?=[ \\t]*$)|(?=[ \\t]+\\D))`, 'gm'),
] as const)

function labelHits(text: string, regex: RegExp) {
  return [...new Set([...text.matchAll(regex)].map(match => match[1]))]
}

export function extractPayroll(raw: string) {
  const text = raw.normalize('NFKC').replace(/\r\n?/g, '\n')
  const joined = text.replace(/[^\S\n]/g, '')
  const kind: PayrollKind | null = /근로소득(?:원천징수영수증|지급명세서)/.test(joined) ? 'withholding'
    : /(?:연봉|연간급여)계약서/.test(joined) ? 'contract'
    : /(?:급여|임금)명세서/.test(joined) ? 'payslip'
    : /(?:성과급|상여금)(?:지급)?명세서/.test(joined) ? 'bonus' : null
  const monthMatches = [...text.matchAll(/(귀속\s*(?:연월|월)|지급\s*(?:연월|년월|년?월|일자|일)|급여\s*년?월)\s*[:：=]?\s*(20\d{2})\s*[년./-]?\s*(0?[1-9]|1[0-2])(?=\s*(?:월|[./-]|\s|$))/g)]
  const paymentMatches = monthMatches.filter(match => match[1].startsWith('지급'))
  const months = [...new Set((paymentMatches.length ? paymentMatches : monthMatches).map(match => `${match[2]}-${match[3].padStart(2, '0')}`))]
  const years = labelHits(text, /(?:귀속\s*(?:연도|년도|년)|계약\s*(?:연도|년도|년)|적용\s*(?:연도|년도))\s*[:：=]?\s*(20\d{2})(?!\d)/g)
  const titleYears = labelHits(text, /(?:^|\n)\s*(20\d{2})\s*년\s*(?:귀속|연봉계약서|근로소득|급여)/g)
  const contractStarts = labelHits(text, /계약\s*기간\s*[:：]?\s*(20\d{2})\s*[년./-]/g)
  const period = kind && annualPayroll(kind) ? years.length === 1 ? years[0] : years.length ? '' : titleYears.length === 1 ? titleYears[0] : kind === 'contract' && contractStarts.length === 1 ? contractStarts[0] : ''
    : months.length === 1 ? months[0] : ''
  const values: PayrollValues = {}
  const conflicts: PayrollField[] = []
  for (const [field, pattern] of valuePatterns) {
    const candidates = [...new Set([...text.matchAll(pattern)].map(match => Number(match[1].replace(/[.,\s]/g, '').replace('−', '-'))))]
      .filter(value => Number.isSafeInteger(value) && Math.abs(value) <= 1e14 && (value >= 0 || !['gross', 'annualGross', 'contractAnnual', 'base', 'bonus', 'allowances', 'net'].includes(field)))
    if (candidates.length === 1) values[field] = candidates[0]
    if (candidates.length > 1) conflicts.push(field)
  }
  if (kind !== 'contract') delete values.contractAnnual
  if (kind !== 'withholding') delete values.annualGross
  if (kind === 'contract') delete values.gross
  // Do not infer recurring pay or treat an annual payroll line as a monthly base.
  if (kind === 'withholding') delete values.base
  return { kind, period, values, conflicts }
}

export function mergePayroll(existing: PayrollRecord[], selected: PayrollRecord[], replacements: ReadonlySet<string>) {
  const records = new Map(existing.map(record => [payrollKey(record), record]))
  const hashes = new Set(existing.map(record => record.fingerprint))
  for (const entry of selected) {
    const key = payrollKey(entry)
    if (hashes.has(entry.fingerprint)) throw new Error('이미 등록했거나 이번에 두 번 선택한 서류가 있어요.')
    if (records.has(key) && !replacements.has(key)) throw new Error('같은 종류·기간의 기록을 바꿀지 먼저 선택하세요.')
    if (selected.filter(item => payrollKey(item) === key).length > 1) throw new Error('같은 종류·기간은 비교 후 한 건만 선택하세요.')
    hashes.add(entry.fingerprint)
    records.set(key, entry)
  }
  return [...records.values()].sort((a, b) => b.period.localeCompare(a.period))
}

export function payrollHistory(records: PayrollRecord[]) {
  const years = [...new Set(records.map(record => record.period.slice(0, 4)))].sort()
  const totals = years.map(year => {
    const annual = records.find(record => record.kind === 'withholding' && record.period === year)?.values
    const months = records.filter(record => record.period.startsWith(`${year}-`) && record.kind === 'payslip')
    const gross = annual?.annualGross ?? (months.length === 12 && months.every(item => item.values.gross !== undefined)
      ? months.reduce((sum, item) => sum + item.values.gross!, 0) : null)
    const contract = records.find(record => record.kind === 'contract' && record.period === year)?.values.contractAnnual ?? null
    const bonusMonths = records.filter(record => record.kind === 'bonus' && record.period.startsWith(`${year}-`))
    const observed = new Map(bonusMonths.flatMap(record => record.values.bonus === undefined ? [] : [[record.period, record.values.bonus]]))
    for (const record of months) if (record.values.bonus !== undefined) observed.set(record.period, record.values.bonus)
    const bonus = annual?.bonus ?? (observed.size ? [...observed.values()].reduce((sum, value) => sum + value, 0) : null)
    return { year, gross, contract, bonus, bonusComplete: annual?.bonus !== undefined || observed.size === 12, months: months.length }
  })
  const fullGross = totals.filter(item => item.gross !== null && item.gross > 0)
  const start = fullGross[0], end = fullGross.at(-1)
  const growth = start && end && start !== end ? ((end.gross! / start.gross!) ** (1 / (Number(end.year) - Number(start.year))) - 1) * 100 : null
  const fullBonus = totals.flatMap(item => item.bonusComplete && item.bonus !== null ? [item.bonus] : [])
  const averageBonus = fullBonus.length ? Math.round(fullBonus.reduce((sum, value) => sum + value, 0) / fullBonus.length) : null
  return { totals, growth, averageBonus }
}

export function recordedAnnualIncome(records: PayrollRecord[] | undefined, referenceDate: string) {
  const year = Number(referenceDate.slice(0, 4))
  return records?.filter(item => item.kind === 'withholding' && [year - 1, year].includes(Number(item.period)) && item.values.annualGross !== undefined)
    .sort((a, b) => b.period.localeCompare(a.period))[0]
}
