import { validDate } from '../storage/financeValidation'
import { progressiveTax } from './tax'
import { fullYears, housingRegion, policyCheckedOn } from './housingPolicy'
export const ACQUISITION_SOURCE = 'https://law.go.kr/lsLinkProc.do?joNo=001100000&lsNm=지방세법&mode=10'
/** Article 11(1)(8) only, not an automatic determination of surcharge/exemption eligibility. */
export function estimateStandardAcquisition(date: string, wholeHomePrice: number, acquiredSharePercent: number, standardRateConfirmed: boolean) {
  if (!validDate(date) || date < '2026-07-01' || date > policyCheckedOn) throw new Error(`확인한 법령 적용 범위는 2026-07-01~${policyCheckedOn}입니다.`)
  if (!standardRateConfirmed) throw new Error('일반세율 적용 대상인지 먼저 확인하세요. 중과·감면 여부를 임의 판정하지 않습니다.')
  if (!Number.isSafeInteger(wholeHomePrice) || wholeHomePrice <= 0 || wholeHomePrice > 1e14
    || !Number.isFinite(acquiredSharePercent) || acquiredSharePercent <= 0 || acquiredSharePercent > 100
    || Math.abs(acquiredSharePercent * 100 - Math.round(acquiredSharePercent * 100)) > 1e-7) throw new Error('전체 주택 가액과 취득 지분(0 초과~100%, 소수 둘째 자리까지)을 확인하세요.')
  // The statutory expression is a fraction, rounded at its fifth decimal place.
  // 700m => 0.0167 => 1.67%, NOT 1.6667%.
  const rateUnits = wholeHomePrice <= 600000000 ? 100 : wholeHomePrice > 900000000 ? 300
    : Number((BigInt(wholeHomePrice) * 2n - 900000000n + 1500000n) / 3000000n)
  const shareUnits = Math.round(acquiredSharePercent * 100)
  const taxBase = Number(BigInt(wholeHomePrice) * BigInt(shareUnits) / 10000n)
  const acquisitionTax = Number(BigInt(taxBase) * BigInt(rateUnits) / 10000n)
  return { taxBase, ratePercent: rateUnits / 100, acquisitionTax }
}

export const CAPITAL_GAINS_SOURCE = 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=2310&cntntsId=7709'
export function estimateStandardCapitalGains(date: string, sale: number, acquisition: number, expenses: number, completeHoldingYears: number, remainingBasicDeduction: number, generalLongTerm: boolean, confirmed: boolean) {
  if (!validDate(date) || date < '2026-01-01' || date > policyCheckedOn) throw new Error(`양도세는 확인한 2026-01-01~${policyCheckedOn} 범위만 계산합니다.`)
  if (!confirmed) throw new Error('비과세·고가주택 안분·중과·특례가 없는 일반 과세 대상인지 확인하세요.')
  if (![sale, acquisition, expenses, remainingBasicDeduction].every(v => Number.isSafeInteger(v) && v >= 0 && v <= 1e14)
    || sale <= 0 || acquisition <= 0 || remainingBasicDeduction > 2500000
    || !Number.isInteger(completeHoldingYears) || completeHoldingYears < 2 || completeHoldingYears > 100
    || typeof generalLongTerm !== 'boolean') throw new Error('실거래가액·필요경비·만 2년 이상 보유기간·남은 기본공제(0~250만원)를 확인하세요.')
  const gain = sale - acquisition - expenses
  const deductionRate = generalLongTerm && completeHoldingYears >= 3 ? Math.min(30, completeHoldingYears * 2) : 0
  const longTermDeduction = Number(BigInt(Math.max(0, gain)) * BigInt(deductionRate) / 100n)
  const taxable = Math.max(0, gain - longTermDeduction - remainingBasicDeduction)
  const incomeTax = Math.floor((progressiveTax(taxable) + 1e-7) / 10) * 10
  return { gain, deductionRate, longTermDeduction, taxable, incomeTax }
}

export const FIRST_HOME_SOURCE = 'https://www.law.go.kr/lsLinkProc.do?lsNm=지방세특례제한법&joNo=003603001&mode=10'
export const ONE_HOME_SOURCE = 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7707&mi=2308'
export const BROKER_SOURCE = 'https://land.seoul.go.kr/land/broker/brokerageCommission.do'
export type Answer = 'yes' | 'no' | ''

export function brokerCeiling(price: number, region?: string) {
  if (housingRegion(region)?.district.province !== '서울') return null
  if (price < 50_000_000) return Math.min(Math.floor(price * 0.006), 250_000)
  if (price < 200_000_000) return Math.min(Math.floor(price * 0.005), 800_000)
  return Math.floor(price * (price < 900_000_000 ? 0.004 : price < 1_200_000_000 ? 0.005 : price < 1_500_000_000 ? 0.006 : 0.007))
}

export function acquisitionPlan({ price, area, region, date, homes, share, ordinary, first, qualify }: {
  price: number | null; area: number | null; region?: string; date: string; homes: string; share: number
  ordinary: Answer; first: Answer; qualify: Answer
}) {
  if (!price || !area) return { message: '관심 아파트와 매매 가격을 선택해 주세요.' } as const
  if (!validDate(date) || date < '2026-07-01') return { message: '2026년 7월부터 확인한 기준을 사용합니다. 그 이전 거래는 추가 확인이 필요해요.' } as const
  if (homes !== '0') return { message: homes ? '집을 보유한 채 추가로 사는 경우의 세금과 갈아타기 특례는 추가 확인이 필요해요.' : '거래 전에 가족이 가진 집이 몇 채인지 확인해 주세요.' } as const
  if (ordinary !== 'yes') return { message: '개인이 일반 아파트를 계약해 사는 경우인지 확인해 주세요. 상속·증여·고급주택 등은 별도예요.' } as const
  const place = housingRegion(region)
  if (!place) return { message: '집의 지역을 확인할 수 있어야 부대 세금을 추정할 수 있어요.' } as const
  if (area > 85 && !place.capital) return { message: '수도권 밖 85㎡ 초과 주택은 읍·면 면적 예외 확인이 필요해요.' } as const
  const estimate = estimateStandardAcquisition(policyCheckedOn, Math.round(price), share, true)
  const rural = area > 85 ? Math.floor(estimate.taxBase * 0.002) : 0
  const education = Math.floor(estimate.acquisitionTax / 10)
  const before = estimate.acquisitionTax + rural + education
  const possible = price <= 1_200_000_000 && first !== 'no' && qualify !== 'no'
  // Independently check the regional uplift and joint allocation before applying any exact reduction.
  const ordinaryDiscount = Math.min(2_000_000, estimate.acquisitionTax)
  const confirmed = possible && first === 'yes' && qualify === 'yes' && share === 100 && place.district.province === '서울' && date <= '2028-12-31'
  const high = confirmed ? before - ordinaryDiscount : before
  const maximumDiscount = place.district.province === '서울' ? ordinaryDiscount : Math.min(3_000_000, estimate.acquisitionTax)
  const low = possible && !confirmed && date <= '2028-12-31' ? before - maximumDiscount : high
  return { ...estimate, education, rural, before, low, high, brokerage: brokerCeiling(price, region),
    confirmed, future: date > policyCheckedOn }
}

export function salePlan({ acquired, sold, price, cost, share, homes, ordinary, residence, otherSales, expenses, regulatedAtPurchase }: {
  acquired: string; sold: string; price: number; cost: number; share: number; homes: string
  ordinary: Answer; residence: string; otherSales: Answer; expenses: number; regulatedAtPurchase: boolean
}) {
  const holding = fullYears(acquired, sold)
  if (!validDate(sold) || sold < '2026-01-01') return { message: '2026년 이전에 파는 경우는 지원하지 않아요.' } as const
  if (holding === null || holding < 2 || !price || !cost) return { message: '산 날짜·가격과 팔 가격이 필요해요. 2년 미만 보유한 집은 별도 확인이 필요해요.' } as const
  if (homes !== '1' || ordinary !== 'yes') return { message: '한국에 사는 가족의 한 채를 일반 매매하는 경우만 자동 계산합니다. 두 채 이상·상속·증여·입주권은 별도 확인이 필요해요.' } as const
  const lived = residence === '' ? null : Number(residence)
  if (lived !== null && lived > holding) return { message: '직접 산 기간이 보유한 기간을 넘지 않도록 확인해 주세요.' } as const
  const qualifies = (lived !== null && lived >= 2) || acquired < '2017-08-03'
  if (qualifies && price <= 1_200_000_000) return { holding, total: 0, national: 0, basis: '한 채를 2년 이상 보유하고 거주 요건을 충족한 12억 원 이하 매매', future: sold > policyCheckedOn }
  if (!qualifies && (!regulatedAtPurchase || lived === null)) return { message: '직접 산 기간 또는 집을 샀을 때의 지역 규정을 확인해야 세금을 추정할 수 있어요.' } as const
  if (otherSales === 'yes') return { message: '같은 해의 다른 부동산 매매 손익을 합쳐야 해서 이 화면에서 단독 계산할 수 없어요.' } as const
  const gain = Math.max(0, Math.round((price - cost) * share / 100) - expenses)
  const taxableGain = qualifies ? Math.floor(gain * (price - 1_200_000_000) / price) : gain
  const deductionRate = holding < 3 ? 0 : qualifies && lived !== null && lived >= 2
    ? Math.min(40, holding * 4) + Math.min(40, lived * 4) : Math.min(30, holding * 2)
  const afterDeduction = taxableGain - Math.floor(taxableGain * deductionRate / 100)
  const national = Math.floor((progressiveTax(Math.max(0, afterDeduction - (otherSales === 'no' ? 2_500_000 : 0))) + 1e-7) / 10) * 10
  const total = national + Math.floor(national / 100) * 10
  return { holding, national, total, basis: `${qualifies ? '12억 원 초과분에 해당하는 이익만 사용' : '일반 매매 이익 사용'} · 오래 보유한 집 공제 ${deductionRate}%${otherSales === '' ? ' · 연간 기본 공제 미반영' : ''}`,
    future: sold > policyCheckedOn }
}
