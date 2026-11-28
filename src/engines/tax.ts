/** NTS/NHIS/NPS tables checked 2026-11-27. Planning estimates, not withholding tables. */
export const TAX_SOURCES = [
  { name: '국세청 근로소득공제', url: 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=6435&cntntsId=7871' },
  { name: '국세청 과세표준·세율', url: 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=6594&cntntsId=7873' },
  { name: '국세청 근로소득세액공제', url: 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=6596&cntntsId=7875' },
  { name: '건강보험공단 2026 보험료율', url: 'https://edi.nhis.or.kr/portal/images/popup/20251204_pop01longdesc.html' },
  { name: '국민연금 기준소득월액', url: 'https://www.nps.or.kr/pnsinfo/ntpsklg/getOHAF0038M0.do' },
  { name: '국민연금 사업장가입자 보험료율', url: 'https://www.nps.or.kr/pnsinfo/ntpsklg/getOHAF0097M0.do?menuId=MN24001131' },
  { name: '건강보험 상하한 고시 (2026 적용)', url: 'https://www.nhis.or.kr/lm/lmxsrv/law/lawFullContent.do?SEQ=39' },
  { name: '고용노동부 고용보험 안내 (2026)', url: 'https://www.moel.go.kr/common/downloadFile.do?file_seq=20260201644&bbs_seq=20260200945&bbs_id=23&file_ext=pdf' },
]
function valid(values: number[]) {
  if (values.some(v => !Number.isFinite(v) || v < 0 || v > 1e14)) throw new Error('금액은 0 이상 유한한 숫자로 입력하세요.')
}
export function earnedIncomeDeduction(gross: number) {
  valid([gross])
  return Math.min(20_000_000, gross <= 5_000_000 ? gross * 0.7
    : gross <= 15_000_000 ? 3_500_000 + (gross - 5_000_000) * 0.4
    : gross <= 45_000_000 ? 7_500_000 + (gross - 15_000_000) * 0.15
    : gross <= 100_000_000 ? 12_000_000 + (gross - 45_000_000) * 0.05
    : 14_750_000 + (gross - 100_000_000) * 0.02)
}
export function progressiveTax(base: number) {
  valid([base])
  const limits = [0, 14_000_000, 50_000_000, 88_000_000, 150_000_000, 300_000_000, 500_000_000, 1_000_000_000]
  const rates = [0.06, 0.15, 0.24, 0.35, 0.38, 0.40, 0.42, 0.45]
  return limits.reduce((sum, low, i) => sum + Math.max(0, Math.min(base, limits[i + 1] ?? Infinity) - low) * rates[i], 0)
}
export function earnedTaxCredit(gross: number, tax: number) {
  valid([gross, tax])
  const limit = gross <= 33_000_000 ? 740_000
    : gross <= 70_000_000 ? Math.max(660_000, 740_000 - (gross - 33_000_000) * 0.008)
    : gross <= 120_000_000 ? Math.max(500_000, 660_000 - (gross - 70_000_000) * 0.5)
    : Math.max(200_000, 500_000 - (gross - 120_000_000) * 0.5)
  return Math.min(limit, tax <= 1_300_000 ? tax * 0.55 : 715_000 + (tax - 1_300_000) * 0.3)
}
export function estimateAnnualTax(year: number, gross: number, incomeDeductions: number, otherCredits: number) {
  if (year !== 2026) throw new Error('확인된 2026년 기준만 지원합니다.')
  valid([gross, incomeDeductions, otherCredits])
  const deduction = earnedIncomeDeduction(gross)
  const taxable = Math.max(0, gross - deduction - incomeDeductions)
  const calculated = progressiveTax(taxable)
  const earnedCredit = earnedTaxCredit(gross, calculated)
  return { deduction, taxable, calculated, earnedCredit, incomeTax: Math.max(0, calculated - earnedCredit - otherCredits) }
}
export function estimateEmployeeInsurance(month: string, pensionBase: number, healthBase: number) {
  if (!/^2026-(0[1-9]|1[0-2])$/.test(month)) throw new Error('보험료는 2026년 월만 지원합니다.')
  valid([pensionBase, healthBase])
  const secondHalf = month >= '2026-07'
  const pensionIncome = Math.min(secondHalf ? 6_590_000 : 6_370_000, Math.max(secondHalf ? 410_000 : 400_000, Math.floor(pensionBase / 1000) * 1000))
  // Currency rounding is an estimate; insurer billing/adjustments remain authoritative.
  const pension = Math.floor(pensionIncome * 0.0475)
  const health = Math.floor(Math.min(9_183_480, Math.max(20_160, healthBase * 0.0719)) / 2)
  const care = Math.floor(health * 0.009448 / 0.0719)
  return { pensionIncome, pension, health, care }
}
export function estimateEmploymentInsurance(month: string, remuneration: number) {
  if (!/^2026-(0[1-9]|1[0-2])$/.test(month)) throw new Error('고용보험은 2026년만 지원합니다.')
  valid([remuneration])
  return Math.floor(remuneration * 9 / 1000)
}
