import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { ENDPOINTS, officialResponseError, publicQuery } from './property-common.mjs'
export { ENDPOINTS, officialResponseError, publicQuery } from './property-common.mjs'

export function createPropertyProxy({ serviceKey = process.env.DATA_GO_KR_SERVICE_KEY ?? '', port = 8787, fetcher = fetch, origins = ['http://127.0.0.1:5173', 'http://127.0.0.1:4173'] } = {}) {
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
    if (!serviceKey) return reply(503, { error: '서버에 공공데이터 서비스 키가 설정되지 않았습니다.' })
    const cacheKey = JSON.stringify(query)
    const cached = cache.get(cacheKey)
    if (cached && cached.until > Date.now()) return reply(200, cached.value)
    if (active || Date.now() < nextCall) return reply(429, { error: '조회 간격을 두고 다시 요청하세요.' })
    active = true; nextCall = Date.now() + 1000
    try {
      const target = new URL(ENDPOINTS[query.kind])
      // Supply the decoded key via environment; URLSearchParams encodes it exactly once.
      target.searchParams.set('serviceKey', serviceKey)
      target.searchParams.set('LAWD_CD', query.region)
      target.searchParams.set('DEAL_YMD', query.month)
      target.searchParams.set('pageNo', query.page)
      target.searchParams.set('numOfRows', '100')
      const response = await fetcher(target, { signal: AbortSignal.timeout(15000), redirect: 'error' })
      if (!response.body) throw new Error()
      const reader = response.body.getReader()
      const chunks = []; let length = 0
      while (true) {
        const part = await reader.read()
        if (part.done) break
        length += part.value.byteLength
        if (length > 4_000_000) { await reader.cancel(); throw new Error() }
        chunks.push(part.value)
      }
      const raw = Buffer.concat(chunks).toString('utf8')
      if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw new Error()
      const upstreamError = officialResponseError(raw)
      // HTTP 200 may contain a service error. Never cache it as a ten-minute success.
      if (upstreamError) return reply(502, upstreamError)
      if (!response.ok) throw new Error()
      const xml = raw.replaceAll(serviceKey, '[redacted]').replaceAll(encodeURIComponent(serviceKey), '[redacted]')
      const value = { xml, kind: query.kind, region: query.region, month: query.month, page: Number(query.page), fetchedAt: new Date().toISOString(), source: ENDPOINTS[query.kind] }
      if (cache.size >= 100) cache.delete(cache.keys().next().value)
      cache.set(cacheKey, { until: Date.now() + 600000, value })
      reply(200, value)
    } catch { reply(502, { error: '공식 API 응답을 가져오지 못했습니다. 서비스 승인·호출 한도·서버 연결을 확인하세요.' }) }
    finally { active = false }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createPropertyProxy().listen(8787, '127.0.0.1', () => console.log('AFTR. property proxy: http://127.0.0.1:8787 (loopback only)'))
}
