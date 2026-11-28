import { describe, expect, it } from 'vitest'
import { createStatisticsProxy, toBenchmark, validateProfiles } from './statistics-proxy.mjs'
import { request } from 'node:http'
const profile = { id: 'test-only', name: '테스트 전용 (공식 통계 아님)', group: '테스트', population: 'household', statistic: 'median', referenceDate: '2025-03-31', publishedDate: '2025-12-01', expectedItemName: '테스트항목', unitLabel: '만원', wonMultiplier: 10000, query: { orgId: 'test', tblId: 'test', itmId: 'T1', objL1: 'ALL', prdSe: 'Y', startPrdDe: '2025', endPrdDe: '2025' } }
const row = { ITM_ID: 'T1', ITM_NM: '테스트항목', UNIT_NM: '만원', PRD_DE: '2025', DT: '1,234.5' }
const get = url => new Promise((resolve, reject) => {
  const req = request(url, { headers: { Host: '127.0.0.1:8788' } }, res => { let body = ''; res.on('data', part => { body += part }); res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(body) })) })
  req.on('error', reject); req.end()
})
describe('official statistics credential isolation and explicit metadata', () => {
  it('converts a single matched row to won without inventing sample size or percentile', () => {
    expect(toBenchmark(profile, [row]).valueWon).toBe(12345000)
    expect(toBenchmark(profile, [row]).sampleSize).toBeNull()
    expect(() => toBenchmark(profile, [row, row])).toThrow()
    expect(() => toBenchmark(profile, [{ ...row, UNIT_NM: '억원' }])).toThrow()
    expect(() => toBenchmark(profile, [{ ...row, DT: '-' }])).toThrow()
    expect(() => validateProfiles([{ ...profile, query: { ...profile.query, apiKey: 'injected' } }])).toThrow()
  })
  it('uses only server profiles, a fixed official endpoint and never sends credentials to the browser', async () => {
    let calls = 0
    const key = 'test-only-key'
    const server = createStatisticsProxy({ apiKey: key, profiles: [profile], fetcher: async target => {
      calls++; expect(target.origin).toBe('https://kosis.kr'); expect(target.searchParams.get('apiKey')).toBe(key)
      return new Response(JSON.stringify([row]))
    } })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const root = `http://127.0.0.1:${server.address().port}`
      expect(JSON.stringify((await get(`${root}/api/statistics-profiles`)).data)).not.toContain(key)
      expect((await get(`${root}/api/statistics?profile=test-only&income=100`)).status).toBe(400)
      const result = await get(`${root}/api/statistics?profile=test-only`)
      expect(result.status).toBe(200); expect(result.data.benchmark.valueWon).toBe(12345000)
      expect(JSON.stringify(result.data)).not.toContain(key); expect(calls).toBe(1)
    } finally { await new Promise(resolve => server.close(resolve)) }
  })
})
