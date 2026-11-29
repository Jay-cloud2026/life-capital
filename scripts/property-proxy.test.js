import { describe, expect, it } from 'vitest'
import { createPropertyProxy, officialResponseError, publicQuery } from './property-proxy.mjs'
import { request } from 'node:http'

const get = (url, headers = {}) => new Promise((resolve, reject) => {
  const req = request(url, { headers }, res => {
    let text = ''
    res.on('data', chunk => { text += chunk })
    res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(text) }))
  })
  req.on('error', reject)
  req.end()
})

describe('credential-isolated loopback public-data proxy', () => {
  it('accepts only allowlisted public region, contract month and page fields', () => {
    expect(publicQuery('/api/property?kind=trade&region=11680&month=202611')).toEqual({ kind: 'trade', region: '11680', month: '202611', page: '1' })
    for (const query of [
      '/api/property?region=11680&month=202613',
      '/api/property?region=11680&month=202611&income=100',
      '/api/property?region=11680&month=202611&url=https://evil.test',
      '/api/property?region=11680&month=202611&kind=__proto__',
      '/api/property?region=11680&region=11110&month=202611',
    ]) expect(() => publicQuery(query)).toThrow()
  })
  it('rejects missing credentials, foreign browser origins and nonlocal hosts without upstream calls', async () => {
    let calls = 0
    const server = createPropertyProxy({ serviceKey: '', fetcher: async () => { calls++; throw new Error() } })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    // Host must match configured proxy port, not merely any loopback header.
    try {
      const url = `http://127.0.0.1:${port}/api/property?region=11680&month=202611`
      const denied = await get(url)
      expect(denied.status).toBe(403)
      const noKey = await get(url, { Host: '127.0.0.1:8787' })
      expect(noKey.status).toBe(503)
      const foreign = await get(url, { Host: '127.0.0.1:8787', Origin: 'https://evil.test' })
      expect(foreign.status).toBe(403)
      expect(calls).toBe(0)
    } finally { await new Promise(resolve => server.close(resolve)) }
  })
  it('calls only the fixed upstream, encodes keys once, redacts returned keys and caches public data', async () => {
    let calls = 0
    const key = 'syntheticTestOnly+/secret'
    const server = createPropertyProxy({ serviceKey: key, fetcher: async target => {
      calls++
      expect(target.origin).toBe('https://apis.data.go.kr')
      expect(target.searchParams.get('serviceKey')).toBe(key)
      expect(target.searchParams.get('numOfRows')).toBe('100')
      return new Response(`<response><header><resultCode>000</resultCode></header><body><totalCount>0</totalCount>${key}</body></response>`)
    } })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const url = `http://127.0.0.1:${server.address().port}/api/property?region=11680&month=202611`
      const first = await get(url, { Host: '127.0.0.1:8787' })
      expect(first.status).toBe(200)
      expect(JSON.stringify(first.data)).not.toContain(key)
      expect(first.data.rows).toEqual([])
      expect((await get(url, { Host: '127.0.0.1:8787' })).data).toEqual(first.data)
      expect(calls).toBe(1)
    } finally { await new Promise(resolve => server.close(resolve)) }
  })
  it('classifies official HTTP and credential errors without echoing provider text', () => {
    const error = officialResponseError('<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>04</returnReasonCode><returnAuthMsg>key=test-secret</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>')
    expect(error.upstreamCode).toBe('04')
    expect(error.error).toContain('인증키 오류로 단정할 수 없습니다')
    expect(error.error).not.toContain('test-secret')
    expect(officialResponseError('<response><header><resultCode>00</resultCode></header></response>')).toBeNull()
    expect(officialResponseError('<!--<resultCode>00</resultCode>--><html>bad</html>')).not.toBeNull()
    expect(officialResponseError('<returnReasonCode>30</returnReasonCode>').error).toContain('등록되지 않은')
  })
  it('does not cache a service error returned over HTTP 200 and permits recovery', async () => {
    let calls = 0
    const server = createPropertyProxy({ serviceKey: 'syntheticTestOnlyKey', fetcher: async () => {
      calls++
      return new Response(calls === 1
        ? '<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>04</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>'
        : '<response><header><resultCode>000</resultCode></header><body><totalCount>0</totalCount></body></response>')
    } })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const url = `http://127.0.0.1:${server.address().port}/api/property?region=11110&month=202501`
      const headers = { Host: '127.0.0.1:8787' }
      const first = await get(url, headers)
      expect(first.status).toBe(502); expect(first.data.upstreamCode).toBe('04')
      // Advance the clock for the deliberate per-second upstream request limit.
      const originalNow = Date.now
      const later = originalNow() + 1100
      Date.now = () => later
      try {
        const second = await get(url, headers)
        expect(second.status).toBe(200)
        expect(second.data.totalCount).toBe(0)
        expect(calls).toBe(2)
        expect((await get(url, headers)).status).toBe(200)
        expect(calls).toBe(2)
      } finally { Date.now = originalNow }
    } finally { await new Promise(resolve => server.close(resolve)) }
  })
})
