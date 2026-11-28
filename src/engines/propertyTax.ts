import { validDate } from '../storage/financeValidation'
import { progressiveTax } from './tax'
export const ACQUISITION_SOURCE = 'https://law.go.kr/lsLinkProc.do?joNo=001100000&lsNm=지방세법&mode=10'
/** Article 11(1)(8) only, not an automatic determination of surcharge/exemption eligibility. */
export function estimateStandardAcquisition(date: string, wholeHomePrice: number, acquiredSharePercent: number, standardRateConfirmed: boolean) {
  if (!validDate(date) || date < '2026-07-01' || date > '2026-11-28') throw new Error('확인한 법령 적용 범위는 2026-07-01~2026-11-28입니다.')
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
  if (!validDate(date) || date < '2026-01-01' || date > '2026-11-28') throw new Error('양도세는 확인한 2026-01-01~2026-11-28 범위만 계산합니다.')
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
