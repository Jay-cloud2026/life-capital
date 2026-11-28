import type { MarketHistory } from '../domain/marketHistory'
import { shiftMonth } from '../engines/salary'
import { validDate, validMonth } from './financeValidation'
export function parseHistory(raw: unknown): MarketHistory {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('과거 시장 자료 구조를 확인하세요.')
  const v = raw as Record<string, unknown>
  if (typeof v.name !== 'string' || !v.name || v.name.length > 200 || typeof v.asOf !== 'string' || !validDate(v.asOf) || typeof v.sourceUrl !== 'string' || v.sourceUrl.length > 1000) throw new Error('자료명·출처·기준일을 확인하세요.')
  const url = new URL(v.sourceUrl)
  if (url.protocol !== 'https:' || url.username || url.password || !['bok.or.kr', 'kosis.kr', 'krx.co.kr', 'reb.or.kr', 'data.go.kr'].some(h => url.hostname === h || url.hostname.endsWith(`.${h}`))) throw new Error('공식 원문 HTTPS 출처를 입력하세요.')
  if (!Array.isArray(v.observations) || v.observations.length < 24 || v.observations.length > 1200) throw new Error('과거 자료는 연속된 월별 관측 24~1,200개가 필요합니다.')
  const number = (x: unknown, min: number, max: number) => { if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max) throw new Error('과거 수익률·금리변화는 유한한 백분율/%p 숫자여야 합니다.'); return x }
  const observations = v.observations.map(raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('월별 관측 구조를 확인하세요.')
    const r = raw as Record<string, unknown>
    if (typeof r.month !== 'string' || !validMonth(r.month) || r.month > (v.asOf as string).slice(0, 7)) throw new Error('관측 월·자료 기준일을 확인하세요.')
    return { month: r.month, investmentPriceReturn: number(r.investmentPriceReturn, -99.999999, 1000), propertyPriceReturn: number(r.propertyPriceReturn, -99.999999, 1000), variableRateDelta: number(r.variableRateDelta, -100, 100) }
  }).sort((a, b) => a.month.localeCompare(b.month))
  if (observations.some((r, i) => i > 0 && r.month !== shiftMonth(observations[i - 1].month, 1))) throw new Error('월별 자료가 중복되거나 연속되지 않습니다. 결측치를 임의 보간하지 않습니다.')
  return { name: v.name, sourceUrl: url.href, asOf: v.asOf, observations }
}
