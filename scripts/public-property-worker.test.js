import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPublicPropertyWorker, PropertyQuota } from '../cloudflare/property-worker.mjs'

const origin = 'https://jay-cloud2026.github.io'
const cloudflareOrigin = 'https://aftr-life-capital.pages.dev'
const key = 'synthetic-test-key'.replaceAll('-', '') + '+/=='
const url = 'https://aftr-property-api.example.workers.dev/api/property?kind=trade&region=11110&month=202610&page=1'
const success = '<response><header><resultCode>000</resultCode></header><body><totalCount>1</totalCount><items><item><aptNm>합성 테스트 단지</aptNm><umdNm>청운동</umdNm><jibun>1-2</jibun><dealYear>2026</dealYear><dealMonth>10</dealMonth><dealDay>7</dealDay><excluUseAr>84.12</excluUseAr><floor>10</floor><dealAmount>50,000</dealAmount></item></items></body></response>'
const request = (target = url, options = {}) => new Request(target, { headers: { Origin: origin }, ...options })
function quotaEnv(extra = {}) {
  return { ALLOWED_ORIGINS: `${origin},${cloudflareOrigin}`, DATA_GO_KR_SERVICE_KEY: key, PROPERTY_QUOTA: {
    idFromName: name => name,
    get: () => ({ fetch: async () => Response.json({ allowed: true }) }),
  }, ...extra }
}
function memoryCache() {
  const map = new Map()
  return { match: async r => map.get(r.url)?.clone(), put: async (r, v) => map.set(r.url, v.clone()), size: () => map.size }
}
afterEach(() => vi.restoreAllMocks())

describe('public HTTPS property Worker', () => {
  it('rejects unknown origins, missing Origin, HTTP and POST without spending upstream quota', async () => {
    const fetcher = vi.fn()
    const worker = createPublicPropertyWorker({ fetcher })
    for (const r of [request(url, { headers: { Origin: 'https://evil.test' } }), new Request(url), request(url.replace('https:', 'http:')), request(url, { method: 'POST' })]) {
      expect((await worker.fetch(r, quotaEnv())).status).toBeGreaterThanOrEqual(400)
    }
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('rejects injected/private query parameters and rent unless explicitly enabled', async () => {
    const fetcher = vi.fn()
    const worker = createPublicPropertyWorker({ fetcher })
    for (const suffix of ['&income=123', '&serviceKey=browser-key', '&url=https://evil.test', '&region=11680']) {
      expect((await worker.fetch(request(url + suffix), quotaEnv())).status).toBe(400)
    }
    expect((await worker.fetch(request(url.replace('kind=trade', 'kind=rent')), quotaEnv())).status).toBe(403)
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('never echoes credentials and encodes the server key exactly once', async () => {
    const fetcher = vi.fn(async (target, options) => {
      expect(target.origin).toBe('https://apis.data.go.kr')
      expect(target.searchParams.get('serviceKey')).toBe(key)
      expect(target.searchParams.get('numOfRows')).toBe('100')
      expect(options.redirect).toBe('manual')
      return new Response(success.replace('합성 테스트 단지', `${key}${encodeURIComponent(key)}`))
    })
    const response = await createPublicPropertyWorker({ fetcher }).fetch(request(), quotaEnv())
    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    const text = await response.text()
    expect(text).not.toContain(key)
    expect(text).not.toContain(encodeURIComponent(key))
    expect(text).toContain('[redacted]')
  })
  it('never follows redirects or exposes their keyed locations', async () => {
    for (const location of [`http://apis.data.go.kr/unsafe?serviceKey=${key}`, `https://evil.test/?serviceKey=${key}`, null]) {
      const fetcher = vi.fn(async () => new Response(null, {
        status: 302, headers: location ? { Location: location } : {},
      }))
      const response = await createPublicPropertyWorker({ fetcher }).fetch(request(), quotaEnv())
      expect(response.status).toBe(502)
      const data = await response.json()
      expect(data.diagnosticCode).toBe('UPSTREAM_REDIRECT')
      expect(data.redirectSameOrigin).toBe(false)
      expect(data.redirectKnownPath).toBe(false)
      expect(JSON.stringify(data)).not.toContain(key)
      expect(JSON.stringify(data)).not.toContain('evil.test')
      expect(fetcher).toHaveBeenCalledTimes(1)
    }
  })
  it('returns verified results when optional cache operations fail', async () => {
    const cache = {
      match: async () => { throw new Error('Cache unavailable') },
      put: async () => { throw new Error('Cache unavailable') },
    }
    const response = await createPublicPropertyWorker({
      cache, fetcher: async () => new Response(success),
    }).fetch(request(), quotaEnv())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ totalCount: 1, kind: 'trade', rows: [{
      name: '합성 테스트 단지', date: '2026-10-07', area: 84.12, floor: 10, price: 500000000, monthlyRent: null, cancelled: false,
    }] })
  })
  it('normalizes paid rent without mixing it with the deposit and rejects malformed successful responses', async () => {
    const rentUrl = url.replace('kind=trade', 'kind=rent')
    const xml = success.replace('<dealAmount>50,000</dealAmount>', '<deposit>50,000</deposit><monthlyRent>75</monthlyRent>')
    const worker = createPublicPropertyWorker({ fetcher: async () => new Response(xml) })
    const rent = await worker.fetch(request(rentUrl), quotaEnv({ ENABLED_KINDS: 'trade,rent' }))
    expect((await rent.json()).rows[0]).toMatchObject({ price: 500000000, monthlyRent: 750000 })
    const malformed = createPublicPropertyWorker({ fetcher: async () => new Response(success.replace('</items>', '')) })
    expect((await malformed.fetch(request(), quotaEnv())).status).toBe(502)
  })
  it('reports only fixed diagnostic codes for upstream exceptions', async () => {
    for (const [message, code] of [['redirect ' + key, 'UPSTREAM_REDIRECT'], ['TLS ' + key, 'UPSTREAM_TLS'],
      ['DNS ' + key, 'UPSTREAM_DNS'], ['timeout ' + key, 'UPSTREAM_TIMEOUT']]) {
      const response = await createPublicPropertyWorker({
        fetcher: async () => { throw new Error(message) },
      }).fetch(request(), quotaEnv())
      const data = await response.json()
      expect(data.diagnosticCode).toBe(code)
      expect(JSON.stringify(data)).not.toContain(key)
    }
  })
  it('caches only successful public data, never keys in cache URLs', async () => {
    const cache = memoryCache()
    const fetcher = vi.fn(async () => new Response(success))
    const worker = createPublicPropertyWorker({ fetcher, cache })
    const env = quotaEnv()
    const oldSite = await worker.fetch(request(), env)
    const newSite = await worker.fetch(request(url, { headers: { Origin: cloudflareOrigin } }), env)
    expect(oldSite.status).toBe(200)
    expect(oldSite.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    expect(newSite.status).toBe(200)
    expect(newSite.headers.get('Access-Control-Allow-Origin')).toBe(cloudflareOrigin)
    expect(newSite.headers.get('Access-Control-Expose-Headers')).toBe('Retry-After')
    expect(newSite.headers.get('Vary')).toBe('Origin')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(cache.size()).toBe(1)
  })
  it('does not cache or expose provider error text even when upstream HTTP is 200', async () => {
    const cache = memoryCache()
    const fetcher = vi.fn(async () => new Response(`<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>04</returnReasonCode><returnAuthMsg>${key}</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>`))
    const worker = createPublicPropertyWorker({ fetcher, cache })
    for (let i = 0; i < 2; i++) {
      const response = await worker.fetch(request(), quotaEnv())
      expect(response.status).toBe(502)
      const result = await response.json()
      expect(result.upstreamCode).toBe('04')
      expect(JSON.stringify(result)).not.toContain(key)
    }
    expect(cache.size()).toBe(0)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('fails closed on missing key or durable quota, and does not disclose exceptions', async () => {
    const fetcher = vi.fn(async () => { throw new Error('Network error URL serviceKey=' + key) })
    const worker = createPublicPropertyWorker({ fetcher })
    expect((await worker.fetch(request(), quotaEnv({ DATA_GO_KR_SERVICE_KEY: '' }))).status).toBe(503)
    expect((await worker.fetch(request(), quotaEnv({ PROPERTY_QUOTA: null }))).status).toBe(503)
    expect((await worker.fetch(request(), quotaEnv({ DATA_GO_KR_SERVICE_KEY: encodeURIComponent(key) }))).status).toBe(503)
    expect(await (await worker.fetch(request(), quotaEnv())).text()).not.toContain(key)
  })
  it('honors a shared quota refusal without calling upstream', async () => {
    const fetcher = vi.fn()
    const env = quotaEnv({ PROPERTY_QUOTA: { idFromName: x => x, get: () => ({ fetch: async () => Response.json({ allowed: false, retryAfter: 3600 }, { status: 429 }) }) } })
    const response = await createPublicPropertyWorker({ fetcher }).fetch(request(), env)
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('3600')
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('rejects unsafe/oversized XML and permits only a narrow CORS preflight', async () => {
    for (const xml of ['<!DOCTYPE response><response><resultCode>000</resultCode></response>', success + 'x'.repeat(4000000)]) {
      const worker = createPublicPropertyWorker({ fetcher: async () => new Response(xml) })
      expect((await worker.fetch(request(), quotaEnv())).status).toBe(502)
    }
    const worker = createPublicPropertyWorker()
    expect((await worker.fetch(request(url, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } }), quotaEnv())).status).toBe(204)
    expect((await worker.fetch(request(url, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } }), quotaEnv())).status).toBe(403)
  })
})

describe('shared durable quota', () => {
  function quota(limit = '2') {
    const map = new Map()
    let pending = Promise.resolve()
    const storage = {
      get: async k => structuredClone(map.get(k)), put: async (k, v) => map.set(k, structuredClone(v)),
      transaction: async fn => {
        const previous = pending
        let release
        pending = new Promise(resolve => { release = resolve })
        await previous
        try { return await fn(storage) } finally { release() }
      },
    }
    return new PropertyQuota({ storage }, { UPSTREAM_LIMIT_24H: limit })
  }
  const reserve = q => q.fetch(new Request('https://quota.internal/reserve', { method: 'POST' }))
  it('enforces one upstream attempt per second and a rolling 24-hour budget across regions', async () => {
    let now = 1800000000000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const q = quota()
    expect((await reserve(q)).status).toBe(200)
    expect((await reserve(q)).status).toBe(429)
    now += 1001
    expect((await reserve(q)).status).toBe(200)
    now += 1001
    expect((await reserve(q)).status).toBe(429)
    now += 86400000
    expect((await reserve(q)).status).toBe(200)
  })
  it('serializes concurrent reservations and cannot raise the configured ceiling above 1000', async () => {
    const results = await Promise.all([reserve(quota('1001')), reserve(quota('0'))])
    expect(results.every(r => r.status === 503)).toBe(true)
    const q = quota('1000')
    const concurrent = await Promise.all([reserve(q), reserve(q), reserve(q)])
    expect(concurrent.filter(r => r.status === 200)).toHaveLength(1)
  })
})
