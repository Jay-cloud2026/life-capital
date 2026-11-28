import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

export const ENDPOINTS = Object.freeze({
  trade: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev',
  rent: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent',
})
export function officialResponseError(raw) {
  // Only emit our own messages, never provider free text which may echo a key/URL.
  const xml = raw.replace(/<!--[\s\S]*?-->/g, '')
  const field = name => xml.match(new RegExp(`<${name}>\\s*([0-9]{1,3})\\s*</${name}>`))?.[1] ?? ''
  const gatewayCode = field('returnReasonCode')
  const resultCode = field('resultCode')
  if (!gatewayCode && ['000', '00'].includes(resultCode)) return null
  const code = gatewayCode || resultCode
  const messages = {
    '04': '공식 기관 API의 HTTP 요청/응답 처리에 실패했습니다. 호출 주소·제공기관 상태를 확인하고 잠시 후 다시 조회하세요. 인증키 오류로 단정할 수 없습니다.',
    '10': '공식 API 요청변수 오류입니다. 지역코드·계약 월을 확인하세요.',
    '11': '공식 API 필수 요청변수가 누락됐습니다.',
    '12': '요청한 공식 API 서비스 경로를 찾을 수 없습니다.',
    '20': '공식 API에 인증키가 전달되지 않았습니다.',
    '21': '해당 API의 접근 권한이 거부됐습니다. 활용 승인·권한 반영 상태를 확인하세요.',
    '22': '공식 API 호출 횟수 한도를 초과했습니다. 승인된 한도와 재조회 시점을 확인하세요.',
    '30': '공식 API에 등록되지 않은 인증키입니다. Decoding 키와 승인 반영 상태를 확인하세요.',
    '31': '공식 API 인증키의 사용 기간이 만료됐습니다.',
    '32': '공식 API의 등록 IP 제한으로 거부됐습니다.',
  }
  return { error: `공공데이터포털${code ? ` 오류 ${code}` : ''}: ${messages[code] ?? '성공 응답 구조를 확인할 수 없습니다. 제공기관 응답 상태를 확인하세요.'}`,
    ...(code ? { upstreamCode: code } : {}) }
}
export function publicQuery(input) {
  const url = new URL(input, 'http://127.0.0.1')
  const allowed = ['kind', 'region', 'month', 'page']
  if (url.pathname !== '/api/property' || [...url.searchParams.keys()].some(k => !allowed.includes(k))
    || allowed.some(k => url.searchParams.getAll(k).length > 1)) throw new Error('Invalid query')
  const kind = url.searchParams.get('kind') ?? 'trade'
  const region = url.searchParams.get('region') ?? ''
  const month = url.searchParams.get('month') ?? ''
  const page = url.searchParams.get('page') ?? '1'
  if (!Object.hasOwn(ENDPOINTS, kind) || !/^\d{5}$/.test(region) || !/^(19|20)\d{2}(0[1-9]|1[0-2])$/.test(month)
    || !/^[1-9]\d{0,3}$/.test(page)) throw new Error('Invalid query')
  return { kind, region, month, page }
}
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
  createPropertyProxy().listen(8787, '127.0.0.1', () => console.log('LIFE CAPITAL property proxy: http://127.0.0.1:8787 (loopback only)'))
}
