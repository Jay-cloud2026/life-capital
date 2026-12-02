import type { UserData } from '../domain/types'
import { districts } from '../domain/propertyRegions'
import { annuityPayment, calculateLoanSchedule } from './loan'
import { loanCapital } from './housing'
import { salaryBasis, shiftMonth } from './salary'
import { resolveBalances, usesRegisteredLoans } from './financialLedger'
import { validDate } from '../storage/financeValidation'
import { recordedAnnualIncome } from './payrollImport'

export const policyCheckedOn = '2026-12-02'
export const policySources = {
  bank: 'https://www.fsc.go.kr/po010101/87517',
  regions: 'https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95092167',
  caps: 'https://www.fsc.go.kr/po020201/85466',
  stress: 'https://better.fsc.go.kr/fsc_new/status/adminMap/OpertnDetail.do?muNo=145&postNo=4215&stNo=11',
  hf: 'https://www.hf.go.kr/ko/sub01/sub01_01_01.do',
  hfRates: 'https://www.hf.go.kr/ko/sub01/sub01_01_04.do',
  hfAppraisal: 'https://www.hf.go.kr/cms/etcResourceDown.do?site=%24cms%24NYeyA&key=%24cms%24pm9hDxjMB0AEgvTYLz2BuhwNQMQA4BMBmQ',
  didimdolAppraisal: 'https://www.hf.go.kr/cms/etcResourceDown.do?site=$cms$NYeyA&key=$cms$M4VwRgDAjA+qmwgJhtGSAsEBsUCcAdAA4AmAZkA',
  didimdol: 'https://nhuf.molit.go.kr/FP/FP05/FP0503/FP05030101.jsp',
  newlywed: 'https://nhuf.molit.go.kr/FP/FP05/FP0503/FP05030601.jsp',
  baby: 'https://nhuf.molit.go.kr/FP/FP05/FP0503/FP05030801.jsp',
  youth: 'https://nhuf.molit.go.kr/FP/FP05/FP0503/FP05030901.jsp',
} as const

const gyeonggiRegulated = new Set(['41111', '41115', '41117', '41131', '41133', '41135', '41173', '41290', '41465', '41210', '41450', '41430', '41597', '41463', '41310'])
const regulatedSince2016 = new Set(['11680', '11650', '11710', '11170'])
const addedInJuly2026 = new Set(['41597', '41463', '41310'])
export function housingRegion(region?: string) {
  const district = districts.find(item => item.code === region)
  if (!district) return null
  const regulated = district.province === '서울' || gyeonggiRegulated.has(district.code)
  return { district, regulated, capital: ['서울', '경기', '인천'].includes(district.province) }
}
export function knownRegulatedAtPurchase(region: string | undefined, acquired: string) {
  if (!region || !housingRegion(region)?.regulated || acquired > policyCheckedOn) return false
  const start = regulatedSince2016.has(region) ? '2016-11-03' : addedInJuly2026.has(region) ? '2026-07-01' : '2025-10-16'
  return acquired >= start
}

export function houseCount(user: Pick<UserData, 'wealth' | 'profile'>) {
  const registered = user.wealth.accounts.filter(account => account.ownedProperty || account.kind === 'property').length
  const reported = user.profile.personal?.homes
  if (registered >= 2 || reported === '2+') return '2+'
  if (reported === '0' && registered) return ''
  return reported ?? ''
}

export function fullYears(from: string, to: string): number | null {
  if (!validDate(from) || !validDate(to) || from > to) return null
  return Number(to.slice(0, 4)) - Number(from.slice(0, 4)) - Number(to.slice(5) < from.slice(5))
}

export const bankRates = [4, 5, 6] as const // Explicit sensitivity cases, not quoted bank rates.
export const hfRates = { 10: 5, 15: 5.1, 20: 5.15, 30: 5.2 } as const
export type RepaymentYears = number
export type PolicyLoan = {
  id: 'bank' | 'hf' | 'didimdol' | 'newlywed' | 'baby' | 'youth' | 'balance' | 'interim' | 'group' | 'lease' | 'workplace' | 'custom'
  name: string
  status: '비교 가능' | '후보 · 심사 필요' | '추가 확인' | '일반 조건 벗어남'
  reasons: string[]
  source: string
  ltv?: number
  ratio?: number
  ratioType?: 'dsr' | 'dti'
  secondaryDti?: number
  cap?: number
  stress?: number
  rate?: number
  rateRange?: string
  requiresTerms?: boolean
}

export type CollateralProduct = 'bank' | 'hf' | 'didimdol' | 'newlywed' | 'baby' | 'balance'
export const collateralProducts = ['bank', 'hf', 'didimdol', 'newlywed', 'baby', 'balance'] as const

export function assessHousingLoans(user: UserData, home: { region?: string; price: number | null; area: number; collateral?: Partial<Record<CollateralProduct, number>> }, date: string, years: RepaymentYears, bankRate: number, sellingFirst: boolean) {
  const place = housingRegion(home.region)
  const personal = user.profile.personal
  const homes = houseCount(user)
  const noHome = homes === '0' || homes === '1' && sellingFirst
  const first = homes === '0' && personal?.firstHome === 'yes'
  const adult = user.profile.age === null ? undefined : user.profile.age >= 19
  const contractIncome = salaryBasis(user.finance.salary, user.profile).annual
  const reportedIncome = contractIncome === null ? recordedAnnualIncome(user.finance.payroll, date) : undefined
  const personalIncome = contractIncome ?? reportedIncome?.values.annualGross ?? null
  const familyIncome = personalIncome === null ? null : personal?.marital === 'single' && personal.children === '0'
    ? personalIncome : personal?.coIncome == null ? null : personalIncome + personal.coIncome
  const price = home.price
  const bankValue = home.collateral?.bank ?? price
  const exceeds = (id: CollateralProduct, limit: number) => (price !== null && price > limit) || (home.collateral?.[id] ?? 0) > limit
  const inPeriod = date >= '2026-12-01' && date <= '2026-12-31'
  const metro = !!place && (place.capital || place.regulated)
  const bank: PolicyLoan = {
    id: 'bank', name: '은행에서 집 담보로 빌리기', source: policySources.bank, rate: bankRate,
    status: !inPeriod || !place || !homes || adult === undefined ? '추가 확인' : !adult || !noHome && metro ? '일반 조건 벗어남' : '비교 가능',
    reasons: [],
  }
  const restrictedExisting = place?.regulated && user.wealth.loans.some(loan => loan.balance > 0 && loan.kind.includes('전세'))
  if (restrictedExisting && bank.status === '비교 가능') {
    bank.status = '추가 확인'
    bank.reasons.push('등록한 전세대출이 있어요. 이 집을 사기 전 반환·상환 조건을 확인해야 해요.')
  }
  if (!inPeriod) bank.reasons.push('확인한 규제는 2026년 12월 기준입니다.')
  if (!place) bank.reasons.push('시장에 연결된 집을 선택하면 집이 있는 지역을 확인합니다.')
  if (!homes) bank.reasons.push('내 프로필에서 가족이 가진 집 수를 확인해 주세요.')
  if (adult === undefined) bank.reasons.push('내 프로필에 만 나이를 선택해 주세요.')
  if (adult === false) bank.reasons.push('성인 개인의 주택담보대출을 비교합니다.')
  if (homes && !noHome && metro) bank.reasons.push('수도권·규제지역의 기존 집을 유지한 추가 구매는 일반 은행 대출이 제한됩니다.')
  if (bank.status === '비교 가능' && place) {
    bank.ltv = first ? metro ? 70 : 80 : noHome ? place.regulated ? 40 : 70 : 60
    bank.ratio = 40; bank.ratioType = 'dsr'
    bank.secondaryDti = place.regulated ? first ? 60 : 40 : place.capital ? 60 : undefined
    bank.stress = metro ? 3 : 0.75
    bank.cap = metro && bankValue !== null ? bankValue <= 1_500_000_000 ? 600_000_000 : bankValue <= 2_500_000_000 ? 400_000_000 : 200_000_000 : undefined
    bank.reasons.push(`${place.district.name} · ${place.regulated ? '규제지역' : '일반 지역'}${first ? ' · 첫 주택 구입 조건' : ''}`, '실제 담보 평가·소득 인정·전입 요건과 예외는 심사에서 확인합니다.')
    if (metro && years > 30) {
      bank.status = '일반 조건 벗어남'
      bank.reasons.push('수도권·규제지역 일반 구입 대출은 30년 이내로 비교해 주세요.')
    }
  }
  const birthYears = personal?.latestBirth ? fullYears(personal.latestBirth, date) : null
  const recentMarriage = personal?.marital === 'recent' || personal?.marital === 'engaged'
  function program(id: PolicyLoan['id'], name: string, source: string, excluded: string[], pending: string[], terms: Partial<PolicyLoan> = {}): PolicyLoan {
    if (adult === false) excluded.push('성인 신청 기준입니다.')
    if (adult === undefined) pending.push('만 나이 확인')
    if (!homes) pending.push('가족이 가진 집 수 확인')
    if (!inPeriod) pending.push('이 날짜에 적용될 공식 기준 확인')
    if (price === null) pending.push('예상 매매가격 입력')
    return { id, name, source, status: excluded.length ? '일반 조건 벗어남' : pending.length ? '추가 확인' : '후보 · 심사 필요',
      reasons: excluded.length ? excluded : [...pending, '신용·담보 평가와 필요한 서류는 실제 심사에서 확인합니다.'], ...terms }
  }
  const hfLimit = personal?.marital === 'single' && personal.children === '0' ? 70_000_000 : null
  const hfException = noHome && familyIncome !== null && familyIncome <= 70_000_000
  const hf = program('hf', first ? '생애 첫 집 보금자리론' : '보금자리론', policySources.hf,
    [...(exceeds('hf', 600_000_000) ? ['일반 구입용 보금자리론은 매매가액과 심사 시세·감정가가 6억 원 이하여야 해요.'] : []),
      ...(homes === '2+' ? ['보유한 집이 두 채 이상이에요.'] : []),
      ...(hfLimit !== null && personal?.marital === 'single' && familyIncome !== null && familyIncome > hfLimit ? ['일반 연 소득 기준 7,000만 원을 넘어요.'] : [])],
    [...(familyIncome === null || hfLimit === null && familyIncome > 70_000_000 ? ['가족별 소득 기준 확인'] : []),
      ...(personal?.marital !== 'single' ? ['함께 심사받는 사람의 부채와 가구별 우대 확인'] : []),
      ...(!(years in hfRates) ? ['이 기간은 자동 비교 범위가 아니에요. 10·15·20·30년으로 바꿔 보세요.'] : []),
      ...(!noHome ? ['기존 집을 파는 조건 확인'] : []), ...(!place ? ['구입할 집의 지역 확인'] : [])],
    { cap: first ? 420_000_000 : 360_000_000, ltv: first ? metro ? 70 : 80 : place?.regulated && !hfException ? 60 : 70,
      ratio: place?.regulated && !first && !hfException ? 50 : 60, ratioType: 'dti', rate: inPeriod ? hfRates[years as keyof typeof hfRates] : undefined })
  const common = [...(homes && !noHome ? ['새로 살 때 가족 모두 집이 없어야 해요.'] : []),
    ...(home.area > 85 && metro ? ['수도권의 일반 대상 면적은 전용 85㎡ 이하예요.'] : [])]
  const householdCheck = ['2026년 순자산 기준 5억 1,100만 원 · 세대주, 가족 자산과 중복 대출은 서류 확인이 필요해요.']
  const additionalFamily = recentMarriage || personal?.children === '2+'
  const ordinaryIncomeLimit = first || personal?.children === '2+' ? 70_000_000 : 60_000_000
  const singleCheck = personal?.marital === 'single' ? ['혼자 사는 경우 나이·면적·가격에 더 낮은 한도가 적용될 수 있어요.'] : []
  const didimdolCap = additionalFamily ? 320_000_000 : first ? 240_000_000 : 200_000_000
  const specialLtv = first && place && !metro ? 80 : 70
  const didimdol = program('didimdol', first ? '생애 첫 집 디딤돌대출' : '내집마련 디딤돌대출', policySources.didimdol,
    [...common, ...((home.collateral?.didimdol ?? price ?? 0) > (additionalFamily || !personal?.marital ? 600_000_000 : 500_000_000) ? ['일반 대상 주택가격 범위를 넘어가요.'] : []),
      ...(!recentMarriage && familyIncome !== null && familyIncome > ordinaryIncomeLimit ? ['기본 소득 기준을 넘어가요.'] : [])],
    [...householdCheck, ...singleCheck, ...(!place || familyIncome === null ? ['지역과 가구 소득 확인'] : [])],
    { ltv: specialLtv, ratio: 60, ratioType: 'dti', cap: didimdolCap, rateRange: '연 2.85~4.15%', requiresTerms: true })
  const newlywed = program('newlywed', '신혼부부전용 구입자금', policySources.newlywed,
    [...common, ...((home.collateral?.newlywed ?? price ?? 0) > 600_000_000 ? ['일반 대상 가격은 6억 원 이하예요.'] : []),
      ...(personal?.marital && !recentMarriage ? ['결혼 7년 이내 또는 3개월 내 결혼 예정인 가구 대상이에요.'] : []),
      ...(personal?.firstHome === 'no' ? ['일반 상품은 가족의 첫 집 구입이 조건이에요.'] : [])],
    [...householdCheck, '합산 8,500만 원 이하 또는 신청인 소득 6,000만 원 이하인 해당 신혼가구 · 첫 집 구입 및 결혼 신고·예정일 확인'],
    { ltv: metro ? 70 : 80, ratio: 60, ratioType: 'dti', cap: 320_000_000, rateRange: '연 2.55~3.85%', requiresTerms: true })
  const baby = program('baby', '신생아 특례 디딤돌', policySources.baby,
    [...common, ...((home.collateral?.baby ?? price ?? 0) > 900_000_000 ? ['일반 대상 가격은 9억 원 이하예요.'] : [])],
    [...householdCheck, ...(birthYears === null || birthYears >= 2 ? ['최근 2년 내 출산·입양 또는 신생아 특별공급 당첨 여부 확인'] : ['등록한 자녀 생일은 최근 2년 기준에 들어요.']),
      '합산 연 1억 3,000만 원, 맞벌이 일부는 2억 원까지 · 특례 금리는 기본 5년이며 이후 달라져요.'],
    { ltv: specialLtv, ratio: 60, ratioType: 'dti', cap: 400_000_000, rateRange: '연 1.8~4.5% (초기 특례)', requiresTerms: true })
  const youth = program('youth', '청년 주택드림 디딤돌', policySources.youth,
    user.profile.age !== null && user.profile.age > 39 ? ['일반 청년 기준은 만 39세 이하예요.'] : [],
    ['청년 주택드림 통장으로 청약에 당첨된 집만 대상이에요. 일반 실거래 매수에 바로 쓸 수 없어요.'])
  const balance: PolicyLoan = { ...bank, id: 'balance', name: '분양 잔금대출', status: '추가 확인', requiresTerms: true, rate: undefined,
    reasons: ['분양받은 집에 입주할 때 남은 잔금을 내는 대출이에요. 해당 단지의 입주 안내와 은행 조건으로 확인하세요. 일반 매매 잔금은 은행 담보대출에서 비교합니다.'] }
  const interim: PolicyLoan = { id: 'interim', name: '분양 중도금대출', source: 'https://www.fsc.go.kr/no010102/85522',
    status: '추가 확인', reasons: ['분양 계약의 중간 납입금에만 사용해요. 주택가격별 구입 한도와 별도로 중도금 담보 규제는 적용될 수 있어요. 이 화면은 중도금 분할 실행을 계산하지 않아요.'] }
  const group: PolicyLoan = { id: 'group', name: '단지 단위 집단대출', source: policySources.caps,
    status: '추가 확인', reasons: ['입주자 모집 공고와 지정 은행에 따라 조건이 달라요. 잔금의 실제 안내 금액은 분양 잔금대출에서 가상으로 비교할 수 있어요.'] }
  const lease: PolicyLoan = { id: 'lease', name: '전세대출 · 은행 / 버팀목', source: 'https://nhuf.molit.go.kr/FP/FP05/FP0502/FP05020101.jsp',
    status: '일반 조건 벗어남', reasons: ['집을 사는 돈에 쓸 수 없어요. 전세 보증금을 비교하려면 아래 주거 전략에서 전월세 입주를 선택하세요.',
      ...(homes === '0' && familyIncome !== null && familyIncome <= 50_000_000 ? ['등록한 주택 수와 소득은 일반 버팀목의 기본 조건에 들어요. 임대차·자산·보증은 별도 확인이 필요해요.'] : [])],
    rateRange: inPeriod ? '버팀목 연 2.5~3.5%, 최초 2년 이내' : undefined,
    cap: inPeriod && place ? place.capital ? 120_000_000 : 80_000_000 : undefined }
  const workplace: PolicyLoan = { id: 'workplace', name: '사내 주택자금 대출', source: '', status: '추가 확인', requiresTerms: true,
    reasons: ['회사 복지에 구입 자금 제도가 있고 본인이 대상인지 확인한 뒤 받은 조건을 넣어 주세요. 공통 금리·한도가 없어요.'] }
  const custom: PolicyLoan = { id: 'custom', name: '기타 · 내 대출 조건', source: '', status: '추가 확인', requiresTerms: true,
    reasons: ['받아 둔 제안 또는 가상의 조건을 입력해 비교합니다. 실제 승인 여부를 판단하지 않아요.'] }
  return { place, personalIncome, reportedIncomeYear: reportedIncome?.period, familyIncome, homes, products: [bank, hf, didimdol, newlywed, baby, youth, balance, interim, group, lease, workplace, custom] }
}

export function mortgageDebt(user: UserData, start: string, sellingId = '') {
  if (!usesRegisteredLoans(user.wealth) && resolveBalances(user.profile, user.wealth).loanBalance !== 0) return null
  const closing = new Set(user.wealth.accounts.find(account => account.id === sellingId)?.ownedProperty?.loanIds)
  const end = shiftMonth(start, 12)
  let total = 0, housing = 0
  for (const loan of user.wealth.loans) {
    if (closing.has(loan.id) || !loan.balance) continue
    if (loan.firstPaymentMonth < start) return null
    const mortgage = loan.kind.includes('주택담보') || user.wealth.accounts.some(account => account.ownedProperty?.loanIds.includes(loan.id))
    for (const row of calculateLoanSchedule(loan)) {
      if (row.month < start || row.month >= end) continue
      total += row.principal + row.interest + row.extra
      housing += (mortgage ? row.principal + row.extra : 0) + row.interest
    }
  }
  return { total, housing }
}

export function compareMortgage(product: PolicyLoan, price: number, income: number | null, existing: ReturnType<typeof mortgageDebt>, years: RepaymentYears, monthlyRoom: number | null, cash: number | null, costs: number | null, collateral = price) {
  if (!['비교 가능', '후보 · 심사 필요'].includes(product.status) || product.ltv === undefined || product.rate === undefined || !product.ratio) return null
  const months = years * 12
  const priceLimit = Math.floor(Math.min(collateral * product.ltv / 100, product.cap ?? Infinity, price))
  const debt = product.ratioType === 'dti' ? existing?.housing : existing?.total
  const annualDti = product.secondaryDti && income !== null && existing ? Math.max(0, income * product.secondaryDti / 100 - existing.housing) : null
  const limit = income === null || debt === undefined ? null : Math.floor(Math.min(priceLimit,
    loanCapital(Math.max(0, income * product.ratio / 100 - debt) / 12, product.rate + (product.stress ?? 0), months),
    annualDti === null ? Infinity : loanCapital(annualDti / 12, product.rate, months)))
  const sustainable = limit === null || monthlyRoom === null ? null : Math.floor(Math.min(limit, loanCapital(monthlyRoom, product.rate, months)))
  const needed = cash === null || costs === null ? null : Math.max(0, Math.ceil(price + costs - cash))
  return { priceLimit, limit, sustainable, needed,
    payment: needed === null ? null : Math.round(annuityPayment(needed, product.rate, months)),
    shortfall: needed === null || sustainable === null ? null : Math.max(0, needed - sustainable) }
}

export function compareQuotedLoan({ cap, ratio, rate }: { cap: number | null; ratio: number | null; rate: number }, price: number,
  years: number, monthlyRoom: number | null, cash: number | null, costs: number | null, collateral = price) {
  const limit = cap === null ? null : Math.floor(Math.min(cap, ratio === null ? Infinity : collateral * ratio / 100, price))
  const sustainable = limit === null || monthlyRoom === null ? null : Math.floor(Math.min(limit, loanCapital(monthlyRoom, rate, years * 12)))
  const needed = cash === null || costs === null ? null : Math.max(0, Math.ceil(price + costs - cash))
  return { priceLimit: limit, limit, sustainable, needed, payment: needed === null ? null : Math.round(annuityPayment(needed, rate, years * 12)),
    shortfall: needed === null || sustainable === null ? null : Math.max(0, needed - sustainable) }
}
