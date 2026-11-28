import { describe, expect, it } from 'vitest'
import { parseBenchmark } from './benchmark'

const fixture = { title: '테스트 전용 통계 형식', sourceUrl: 'https://kosis.kr/', referenceDate: '2026-01-01', publishedDate: '2026-11-01', population: 'household', group: '테스트용 집단 (실제 통계 아님)', statistic: 'median', metric: 'netWorth', valueWon: 123, sampleSize: null }
describe('user-verified reference metadata', () => {
  it('keeps dates, units and population explicit', () => {
    expect(parseBenchmark(fixture)).toEqual(fixture)
  })
  it('rejects unofficial/lookalike URLs, invalid dates and unsupported ranks', () => {
    for (const sourceUrl of ['http://kosis.kr', 'https://kosis.kr.evil.test', 'javascript:alert(1)', 'https://user:secret@kosis.kr']) expect(() => parseBenchmark({ ...fixture, sourceUrl })).toThrow()
    expect(() => parseBenchmark({ ...fixture, referenceDate: '2026-02-30' })).toThrow()
    expect(() => parseBenchmark({ ...fixture, statistic: 'percentile' })).toThrow()
    expect(() => parseBenchmark({ ...fixture, sampleSize: -1 })).toThrow()
  })
})
