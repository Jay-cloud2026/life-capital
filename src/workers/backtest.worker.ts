import { backtestHistory } from '../engines/empirical'
import { seededRandom } from '../engines/monteCarlo'
import type { MarketHistory } from '../domain/marketHistory'
self.onmessage = (e: MessageEvent<{ history: MarketHistory; cutoff: string; block: number; paths: number; seed: number }>) => {
  try { const { history, cutoff, block, paths, seed } = e.data; self.postMessage(backtestHistory(history, cutoff, block, paths, seededRandom(seed))) }
  catch { self.postMessage({ errors: ['과거 검증 작업을 실행하지 못했습니다.'], trainMonths: 0, holdoutMonths: 0, actualReturn: null, p10: null, median: null, p90: null, inside80: null }) }
}
