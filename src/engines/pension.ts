/** Private defined-contribution planning model; not an NPS statutory entitlement calculation. */
export function estimatePrivatePension(current: number, monthly: number, savingMonths: number, savingReturn: number, payoutMonths: number, payoutReturn: number) {
  if ([current, monthly].some(v => !Number.isFinite(v) || v < 0 || v > 1e14)
    || [savingMonths, payoutMonths].some(v => !Number.isSafeInteger(v) || v < 0 || v > 1200) || payoutMonths === 0
    || [savingReturn, payoutReturn].some(v => !Number.isFinite(v) || v <= -100 || v > 100)) throw new Error('연금 금액·기간·수익률 범위를 확인하세요.')
  const r = (1 + savingReturn / 100) ** (1 / 12) - 1
  const growth = (1 + r) ** savingMonths
  const accumulated = current * growth + monthly * (Math.abs(r) < 1e-12 ? savingMonths : (growth - 1) / r)
  const p = (1 + payoutReturn / 100) ** (1 / 12) - 1
  const payment = Math.abs(p) < 1e-12 ? accumulated / payoutMonths : accumulated * p / (1 - (1 + p) ** -payoutMonths)
  return { accumulated, monthlyPayout: payment, contributed: current + monthly * savingMonths }
}
