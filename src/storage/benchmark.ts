export interface Benchmark {
  title: string
  sourceUrl: string
  referenceDate: string
  publishedDate: string
  population: 'individual' | 'household'
  group: string
  statistic: 'mean' | 'median'
  metric: 'netWorth'
  valueWon: number
  sampleSize: number | null
}
/** User-transcribed official reference; URL validation is not verification of the source's contents. */
export function parseBenchmark(value: unknown): Benchmark {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('통계 JSON 객체를 확인하세요.')
  const v = value as Record<string, unknown>
  const string = (key: string, max = 200) => {
    if (typeof v[key] !== 'string' || !v[key] || v[key].length > max) throw new Error('통계의 제목·기준일·집단·출처를 확인하세요.')
    return v[key] as string
  }
  const sourceUrl = string('sourceUrl', 1000)
  const url = new URL(sourceUrl)
  if (url.protocol !== 'https:' || url.username || url.password || !['kosis.kr', 'kostat.go.kr', 'mods.go.kr', 'bok.or.kr'].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))) throw new Error('공식 통계 사이트의 HTTPS 출처 링크가 필요합니다.')
  const referenceDate = string('referenceDate'); const publishedDate = string('publishedDate')
  if (![referenceDate, publishedDate].every(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date)) throw new Error('통계 기준일·발표일은 유효한 YYYY-MM-DD 형식이어야 합니다.')
  if (!['individual', 'household'].includes(String(v.population)) || !['mean', 'median'].includes(String(v.statistic)) || v.metric !== 'netWorth') throw new Error('개인/가구·평균/중앙값·순자산 지표를 확인하세요.')
  if (typeof v.valueWon !== 'number' || !Number.isSafeInteger(v.valueWon) || Math.abs(v.valueWon) > 1e14) throw new Error('통계 금액은 원 단위 정수여야 합니다.')
  if (v.sampleSize !== null && (typeof v.sampleSize !== 'number' || !Number.isSafeInteger(v.sampleSize) || v.sampleSize < 1 || v.sampleSize > 1e9)) throw new Error('표본 수를 모르면 null을 사용하세요.')
  return { title: string('title'), sourceUrl, referenceDate, publishedDate, population: v.population as Benchmark['population'], group: string('group'), statistic: v.statistic as Benchmark['statistic'], metric: 'netWorth', valueWon: v.valueWon, sampleSize: v.sampleSize as number | null }
}
