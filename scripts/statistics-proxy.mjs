import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const FIELDS = ['orgId', 'tblId', 'itmId', 'objL1', 'objL2', 'objL3', 'objL4', 'objL5', 'objL6', 'objL7', 'objL8', 'prdSe', 'startPrdDe', 'endPrdDe']
const date = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v
export function validateProfiles(raw) {
  if (!Array.isArray(raw) || raw.length > 20) throw new Error('통계 서버 프로필은 최대20개입니다.')
  const seen = new Set()
  return raw.map(p => {
    if (!p || typeof p !== 'object' || !/^[A-Za-z0-9_-]{1,50}$/.test(p.id) || seen.has(p.id)) throw new Error('통계 프로필 ID 확인')
    seen.add(p.id)
    if (!p.query || typeof p.query !== 'object' || Object.keys(p.query).some(k => !FIELDS.includes(k))
      || Object.values(p.query).some(v => typeof v !== 'string' || !v || v.length > 500)
      || !p.query.orgId || !p.query.tblId || !p.query.itmId || !p.query.prdSe || !p.query.startPrdDe || p.query.startPrdDe !== p.query.endPrdDe) throw new Error('한 기준기간·항목의 공식 통계 조회 프로필을 설정하세요.')
    if (!['individual', 'household'].includes(p.population) || !['mean', 'median'].includes(p.statistic) || !date(p.referenceDate) || !date(p.publishedDate)
      || !['name', 'group', 'expectedItemName', 'unitLabel'].every(k => typeof p[k] === 'string' && p[k].length > 0 && p[k].length <= 200)
      || ![1, 1000, 10000, 1000000, 100000000].includes(p.wonMultiplier)) throw new Error('통계의 집단·단위·날짜·평균/중앙값 메타데이터를 설정하세요.')
    return p
  })
}
export function toBenchmark(profile, rows) {
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error('기준기간·집단·항목을 유일한 한 행으로 좁혀야 합니다.')
  const r = rows[0]
  if (!r || r.ITM_NM !== profile.expectedItemName || r.UNIT_NM !== profile.unitLabel || String(r.PRD_DE) !== profile.query.startPrdDe || String(r.ITM_ID) !== profile.query.itmId) throw new Error('공식 응답의 항목·단위·기준기간이 설정과 일치하지 않습니다.')
  const text = String(r.DT).replaceAll(',', '').trim()
  if (!/^-?\d+(\.\d+)?$/.test(text)) throw new Error('비공개·결측 통계값은 계산하지 않습니다.')
  const valueWon = Math.round(Number(text) * profile.wonMultiplier)
  if (!Number.isSafeInteger(valueWon) || Math.abs(valueWon) > 1e14) throw new Error('통계 금액 범위를 확인하세요.')
  const source = new URL('https://kosis.kr/statHtml/statHtml.do')
  source.searchParams.set('orgId', profile.query.orgId); source.searchParams.set('tblId', profile.query.tblId)
  return { title: profile.name, sourceUrl: source.href, referenceDate: profile.referenceDate, publishedDate: profile.publishedDate, population: profile.population, group: profile.group, statistic: profile.statistic, metric: 'netWorth', valueWon, sampleSize: null }
}
export function createStatisticsProxy({ apiKey = process.env.KOSIS_API_KEY ?? '', profiles = [], port = 8788, fetcher = fetch } = {}) {
  const configured = validateProfiles(profiles)
  let active = false; let nextCall = 0
  const cache = new Map()
  return createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff')
    const reply = (status, value) => { res.writeHead(status); res.end(JSON.stringify(value)) }
    if (![ `127.0.0.1:${port}`, `localhost:${port}` ].includes(req.headers.host ?? '') || req.headers.origin && !['http://127.0.0.1:5173', 'http://127.0.0.1:4173'].includes(req.headers.origin)) return reply(403, { error: '허용되지 않은 출처/호스트입니다.' })
    if (req.headers.origin) { res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin') }
    if (req.method !== 'GET') return reply(405, { error: '통계 조회만 허용합니다.' })
    const url = new URL(req.url ?? '', 'http://127.0.0.1')
    if (url.pathname === '/api/statistics-profiles' && !url.search) return reply(200, { profiles: configured.map(p => ({ id: p.id, name: p.name, referenceDate: p.referenceDate, population: p.population, group: p.group })) })
    if (url.pathname !== '/api/statistics' || [...url.searchParams.keys()].some(k => k !== 'profile') || url.searchParams.getAll('profile').length !== 1) return reply(400, { error: '등록한 통계 프로필 ID만 조회할 수 있습니다.' })
    const profile = configured.find(p => p.id === url.searchParams.get('profile'))
    if (!profile) return reply(404, { error: '서버에 등록된 통계 프로필이 없습니다.' })
    if (!apiKey) return reply(503, { error: '서버 KOSIS 인증키가 설정되지 않았습니다.' })
    const previous = cache.get(profile.id)
    if (previous && previous.until > Date.now()) return reply(200, previous.value)
    if (active || Date.now() < nextCall) return reply(429, { error: '조회 간격을 두고 다시 요청하세요.' })
    active = true; nextCall = Date.now() + 1000
    try {
      const target = new URL('https://kosis.kr/openapi/statisticsData.do')
      target.search = new URLSearchParams({ method: 'getList', format: 'json', jsonVD: 'Y', apiKey, ...profile.query }).toString()
      const response = await fetcher(target, { redirect: 'error', signal: AbortSignal.timeout(15000) })
      if (!response.ok || !response.body) throw new Error()
      let size = 0; const chunks = []; const reader = response.body.getReader()
      while (true) {
        const part = await reader.read()
        if (part.done) break
        size += part.value.byteLength
        if (size > 2_000_000) { await reader.cancel(); throw new Error() }
        chunks.push(part.value)
      }
      const benchmark = toBenchmark(profile, JSON.parse(Buffer.concat(chunks).toString('utf8')))
      const value = { benchmark, fetchedAt: new Date().toISOString(), transport: 'KOSIS official API', mapping: 'server-configured metadata; user verification required' }
      cache.set(profile.id, { until: Date.now() + 3600000, value })
      reply(200, value)
    } catch { reply(502, { error: '공식 통계 응답·단위·집단 매핑을 확인하지 못했습니다. 서버 프로필과 원문을 점검하세요.' }) }
    finally { active = false }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let profiles
  try { profiles = JSON.parse(process.env.KOSIS_PROFILES_JSON ?? '[]'); validateProfiles(profiles) }
  catch { console.error('KOSIS_PROFILES_JSON 설정이 올바르지 않습니다. 키·설정 내용은 출력하지 않습니다.'); process.exit(1) }
  createStatisticsProxy({ profiles }).listen(8788, '127.0.0.1', () => console.log('LIFE CAPITAL statistics proxy: http://127.0.0.1:8788 (loopback only)'))
}
