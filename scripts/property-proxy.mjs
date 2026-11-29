import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { cacheLifetime, configuredKey, officialRequest, officialResponseError, parseOfficialData, publicQuery, readOfficialBody } from './property-common.mjs'
export { ENDPOINTS, officialResponseError, publicQuery } from './property-common.mjs'

export function createPropertyProxy({ serviceKey = process.env.DATA_GO_KR_SERVICE_KEY ?? '', port = 8787, fetcher = fetch, origins = ['http://127.0.0.1:5173', 'http://127.0.0.1:4173'] } = {}) {
  const key = configuredKey(serviceKey)
  const cache = new Map()
  let active = false; let nextCall = 0
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    const reply = (status, value) => { res.writeHead(status); res.end(JSON.stringify(value)) }
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host ?? '')) return reply(403, { error: '허용되지 않은 호스트입니다.' })
    const origin = req.headers.origin
    if (origin && !origins.includes(origin)) return reply(403, { error: '허용되지 않은 앱 출처입니다.' })
    if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin') }
    if (req.method !== 'GET') return reply(405, { error: '조회 요청만 허용합니다.' })
    let query
    try { query = publicQuery(req.url ?? '') } catch { return reply(400, { error: '지역코드·계약 월·페이지를 확인하세요.' }) }
    if (!key) return reply(503, { error: '서버의 Decoding 인증키 설정을 확인하세요.', diagnosticCode: 'KEY_CONFIG' })
    const cacheKey = JSON.stringify(query)
    const cached = cache.get(cacheKey)
    if (cached && cached.until > Date.now()) return reply(200, cached.value)
    if (active || Date.now() < nextCall) return reply(429, { error: '조회 간격을 두고 다시 요청하세요.' })
    active = true; nextCall = Date.now() + 1000
    try {
      const response = await fetcher(officialRequest(query, key), { signal: AbortSignal.timeout(15000), redirect: 'manual' })
      if (response.status >= 300 && response.status < 400) return reply(502, {
        error: '공식 API 이동 요청을 중단했습니다.', diagnosticCode: 'UPSTREAM_REDIRECT', upstreamStatus: response.status,
      })
      const raw = await readOfficialBody(response)
      if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw new Error()
      const upstreamError = officialResponseError(raw)
      // HTTP 200 may contain a service error. Never cache it as a ten-minute success.
      if (upstreamError) return reply(502, { ...upstreamError, upstreamStatus: response.status })
      if (!response.ok) throw new Error()
      const value = parseOfficialData(raw, query, key)
      if (cache.size >= 100) cache.delete(cache.keys().next().value)
      cache.set(cacheKey, { until: Date.now() + cacheLifetime(query.month) * 1000, value })
      reply(200, value)
    } catch { reply(502, { error: '공식 API 응답을 가져오지 못했습니다. 서비스 승인·호출 한도·서버 연결을 확인하세요.' }) }
    finally { active = false }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createPropertyProxy().listen(8787, '127.0.0.1', () => console.log('AFTR. property proxy: http://127.0.0.1:8787 (loopback only)'))
}
