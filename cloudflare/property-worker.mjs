import { ENDPOINTS, officialResponseError, publicQuery } from '../scripts/property-common.mjs'

const MAX_BYTES = 4_000_000
const WINDOW_MS = 24 * 60 * 60 * 1000
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers },
})

/** Singleton durable quota: protects all regions/kinds and all Worker instances together.
 * Counts attempted upstream calls (including errors), never IPs or financial data.
 */
export class PropertyQuota {
  constructor(ctx, env) { this.ctx = ctx; this.env = env }
  async fetch(request) {
    if (request.method !== 'POST') return json({ allowed: false }, 405)
    try {
      const configured = Number(this.env.UPSTREAM_LIMIT_24H ?? 1000)
      if (!Number.isInteger(configured) || configured < 1 || configured > 1000) return json({ allowed: false }, 503)
      const decision = await this.ctx.storage.transaction(async storage => {
        const now = Date.now()
        const saved = await storage.get('attempts') ?? []
        if (!Array.isArray(saved) || saved.some(v => !Number.isSafeInteger(v))) throw new Error('Invalid quota state')
        const attempts = saved.filter(time => time > now - WINDOW_MS)
        if (attempts.length >= configured) return { allowed: false, retryAfter: Math.max(1, Math.ceil((attempts[0] + WINDOW_MS - now) / 1000)) }
        if (attempts.length && now - attempts.at(-1) < 1000) return { allowed: false, retryAfter: 1 }
        attempts.push(now)
        await storage.put('attempts', attempts)
        return { allowed: true }
      })
      return json(decision, decision.allowed ? 200 : 429)
    } catch { return json({ allowed: false }, 503) }
  }
}

function configuredKey(value) {
  if (typeof value !== 'string') return ''
  const key = value.trim()
  // Require the decoded key; don't silently transform a credential twice.
  return /^[A-Za-z0-9+/=]{16,512}$/.test(key) ? key : ''
}
export function createPublicPropertyWorker({ fetcher = fetch, cache } = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url)
      const origin = request.headers.get('Origin')
      const allowedOrigin = env.ALLOWED_ORIGIN ?? 'https://jay-cloud2026.github.io'
      if (url.protocol !== 'https:') return json({ error: 'HTTPS 요청만 허용합니다.' }, 403)
      if (origin !== allowedOrigin) return json({ error: '허용되지 않은 사이트입니다.' }, 403)
      const cors = { 'Access-Control-Allow-Origin': allowedOrigin, 'Vary': 'Origin' }
      const reply = (body, status = 200, extra = {}) => json(body, status, { ...cors, ...extra })
      if (request.method === 'OPTIONS') {
        if (url.pathname !== '/api/property' || request.headers.get('Access-Control-Request-Method') !== 'GET'
          || request.headers.get('Access-Control-Request-Headers')) return reply({ error: '허용되지 않은 요청입니다.' }, 403)
        return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '600' } })
      }
      if (request.method !== 'GET') return reply({ error: '조회 요청만 허용합니다.' }, 405)
      let query
      try { query = publicQuery(url.href) } catch { return reply({ error: '지역코드·계약 월·페이지를 확인하세요.' }, 400) }
      const enabledKinds = (env.ENABLED_KINDS ?? 'trade').split(',')
      if (!enabledKinds.includes(query.kind)) return reply({ error: '이 거래 종류는 아직 공개 조회가 활성화되지 않았습니다.' }, 403)
      const key = configuredKey(env.DATA_GO_KR_SERVICE_KEY)
      if (!key || !env.PROPERTY_QUOTA) return reply({ error: '공식 자료 서버 설정이 아직 완료되지 않았습니다.' }, 503)
      let stage = 'CACHE_READ'
      try {
        const store = cache ?? globalThis.caches?.default
        const cacheUrl = new URL('/__public_property_cache', url.origin)
        cacheUrl.search = new URLSearchParams(query).toString()
        const cacheRequest = new Request(cacheUrl.href)
        let cached
        try { cached = await store?.match(cacheRequest) } catch { /* Cache is optional; quota is not. */ }
        if (cached) {
          const headers = new Headers(cached.headers)
          for (const [name, value] of Object.entries(cors)) headers.set(name, value)
          headers.set('Cache-Control', 'no-store')
          return new Response(cached.body, { status: 200, headers })
        }
        stage = 'QUOTA_SERVICE'
        const quota = env.PROPERTY_QUOTA.get(env.PROPERTY_QUOTA.idFromName('all-public-property-v1'))
        const quotaResponse = await quota.fetch('https://quota.internal/reserve', { method: 'POST' })
        const decision = await quotaResponse.json()
        if (!quotaResponse.ok || decision.allowed !== true) return reply({
          error: quotaResponse.status === 429 ? '공개 조회 간격 또는 서버의 24시간 조회 한도에 도달했습니다. 잠시 후 다시 이용하세요.' : '조회 한도 보호 장치를 확인할 수 없어 요청을 중지했습니다.',
        }, quotaResponse.status === 429 ? 429 : 503, quotaResponse.status === 429 ? { 'Retry-After': String(Math.min(86400, Math.max(1, Number(decision.retryAfter) || 60))) } : {})
        const target = new URL(ENDPOINTS[query.kind])
        target.search = new URLSearchParams({ serviceKey: key, LAWD_CD: query.region, DEAL_YMD: query.month, pageNo: query.page, numOfRows: '100' }).toString()
        stage = 'UPSTREAM_FETCH'
        const response = await fetcher(target, { signal: AbortSignal.timeout(15000), redirect: 'manual' })
        if (response.status >= 300 && response.status < 400) {
          let redirected
          const location = response.headers.get('Location')
          try { if (location) redirected = new URL(location, target) } catch { /* No untrusted URL output. */ }
          return reply({
            error: '공식 API가 다른 주소로 이동을 요청해 인증키 보호를 위해 자동 이동하지 않았습니다.',
            diagnosticCode: 'UPSTREAM_REDIRECT', upstreamStatus: response.status,
            redirectSecure: redirected?.protocol === 'https:',
            redirectSameOrigin: redirected?.origin === target.origin,
            redirectKnownPath: redirected?.pathname === target.pathname,
          }, 502)
        }
        stage = 'UPSTREAM_BODY'
        if (!response.body) throw new Error('Missing response')
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let raw = ''; let size = 0
        while (true) {
          const part = await reader.read()
          if (part.done) break
          size += part.value.byteLength
          if (size > MAX_BYTES) { await reader.cancel(); throw new Error('Large response') }
          raw += decoder.decode(part.value, { stream: true })
        }
        raw += decoder.decode()
        stage = 'XML_VALIDATION'
        if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw new Error('Unsafe XML')
        const error = officialResponseError(raw)
        if (error) return reply(error, 502)
        stage = 'UPSTREAM_STATUS'
        if (!response.ok) throw new Error('Upstream status')
        const xml = raw.replaceAll(key, '[redacted]').replaceAll(encodeURIComponent(key), '[redacted]')
        const value = { xml, ...query, page: Number(query.page), fetchedAt: new Date().toISOString(), source: ENDPOINTS[query.kind] }
        const result = reply(value)
        if (store) {
          const cacheHeaders = new Headers(result.headers)
          cacheHeaders.set('Cache-Control', 'public, max-age=600')
          cacheHeaders.delete('Vary')
          cacheHeaders.delete('Access-Control-Allow-Origin')
          // Await the small public cache write; errors never become cached successes.
          try { await store.put(cacheRequest, new Response(JSON.stringify(value), { headers: cacheHeaders })) } catch { /* Return verified data uncached. */ }
        }
        return result
      } catch (error) {
        // Never log or return exception text: fetch errors can contain the keyed URL.
        if (stage === 'UPSTREAM_FETCH') {
          const message = typeof error?.message === 'string' ? error.message : ''
          if (['TimeoutError', 'AbortError'].includes(error?.name) || /timed? ?out|timeout/i.test(message)) stage = 'UPSTREAM_TIMEOUT'
          else if (/redirect/i.test(message)) stage = 'UPSTREAM_REDIRECT'
          else if (/certificate|ssl|tls/i.test(message)) stage = 'UPSTREAM_TLS'
          else if (/resolve|dns/i.test(message)) stage = 'UPSTREAM_DNS'
          else if (/illegal invocation|incorrect.*this/i.test(message)) stage = 'WORKER_FETCH_BINDING'
        }
        return reply({ error: `공식 API 응답을 가져오지 못했습니다. 제공기관 상태·승인·서버 연결을 확인하세요. 확인 코드: ${stage}`, diagnosticCode: stage }, 502)
      }
    },
  }
}
export default createPublicPropertyWorker()
