import { SaxesParser } from 'saxes'

// Both proxies make the same request and expose the same allowlisted public fields.
export const ENDPOINTS = Object.freeze({
  trade: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev',
  rent: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent',
})
export function configuredKey(value) {
  const key = typeof value === 'string' ? value.trim() : ''
  if (!/^[A-Za-z0-9+/=]{16,512}$/.test(key)) return ''
  return key
}

export function officialRequest(query, key) {
  const target = new URL(ENDPOINTS[query.kind])
  target.search = new URLSearchParams({
    serviceKey: key, LAWD_CD: query.region, DEAL_YMD: query.month, pageNo: query.page, numOfRows: '100',
  }).toString()
  return target
}

export async function readOfficialBody(response) {
  if (!response.body) throw new Error('Missing body')
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let raw = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 4_000_000) throw new Error('Large body')
      raw += decoder.decode(value, { stream: true })
    }
    return raw + decoder.decode()
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  }
}

function integer(text) {
  return /^\d+$/.test(text ?? '') && Number.isSafeInteger(Number(text)) ? Number(text) : null
}

function amount(text) {
  const digits = text?.replaceAll(',', '')
  const value = integer(digits)
  return value !== null && value <= 10_000_000_000 ? value * 10_000 : null
}

export function parseOfficialData(raw, query, key) {
  const rows = []
  const path = []
  let fields = null
  let totalCount = null
  let resultCode = ''
  let text = ''
  const parser = new SaxesParser()
  const rowFields = new Set(['aptNm', 'umdNm', 'jibun', 'excluUseAr', 'floor', 'dealYear', 'dealMonth',
    'dealDay', 'dealAmount', 'deposit', 'monthlyRent', 'cdealDay', 'cdealType'])
  const redact = value => value.replaceAll(key, '[redacted]').replaceAll(encodeURIComponent(key), '[redacted]')
  parser.on('doctype', () => { throw new Error('Unexpected DOCTYPE') })
  parser.on('opentag', ({ name }) => {
    if (path.length >= 6) throw new Error('Unexpected XML depth')
    path.push(name)
    text = ''
    if (path.join('/') === 'response/body/items/item') fields = {}
  })
  parser.on('text', value => { text += value })
  parser.on('cdata', value => { text += value })
  parser.on('closetag', ({ name }) => {
    const at = path.join('/')
    const value = text.trim()
    if (at === 'response/header/resultCode') resultCode = value
    if (at === 'response/body/totalCount') totalCount = integer(value)
    if (fields && path.length === 5 && rowFields.has(name)) fields[name] = value
    if (fields && at === 'response/body/items/item') {
      const f = fields
      const month = `${f.dealYear}${(f.dealMonth ?? '').padStart(2, '0')}`
      const date = `${month.slice(0, 4)}-${month.slice(4)}-${(f.dealDay ?? '').padStart(2, '0')}`
      const parsedDate = new Date(`${date}T00:00:00Z`)
      const area = Number(f.excluUseAr)
      const price = amount(query.kind === 'trade' ? f.dealAmount : f.deposit)
      const monthlyRent = query.kind === 'rent' ? amount(f.monthlyRent) : null
      const validAmount = price !== null && (query.kind === 'trade' ? price > 0 : monthlyRent !== null && price + monthlyRent > 0)
      if (!f.aptNm || month !== query.month || !Number.isFinite(+parsedDate) || parsedDate.toISOString().slice(0, 10) !== date
        || area < 0.01 || area > 500 || !Number.isFinite(area) || !validAmount) {
        throw new Error('Invalid official trade record')
      }
      rows.push({
        name: redact(f.aptNm).slice(0, 120), neighborhood: redact(f.umdNm ?? '').slice(0, 60),
        lot: redact(f.jibun ?? '').slice(0, 35), area, date, price, monthlyRent,
        floor: /^-?\d{1,3}$/.test(f.floor ?? '') ? Number(f.floor) : null,
        cancelled: Boolean(f.cdealDay && f.cdealDay !== '-') || f.cdealType === 'O',
      })
      fields = null
    }
    path.pop()
    text = ''
  })
  parser.write(raw).close()
  const expected = Math.max(0, Math.min(100, (totalCount ?? 0) - (Number(query.page) - 1) * 100))
  if (!['00', '000'].includes(resultCode) || totalCount === null || rows.length !== expected) throw new Error('Invalid official response')
  return { ...query, page: Number(query.page), totalCount, rows, fetchedAt: new Date().toISOString(), source: ENDPOINTS[query.kind] }
}

export function cacheLifetime(month) {
  // Older months can still be corrected. Recheck historical pages daily.
  const recent = new Date()
  recent.setUTCDate(1)
  recent.setUTCMonth(recent.getUTCMonth() - 2)
  return month < recent.toISOString().slice(0, 7).replace('-', '') ? 86400 : 600
}
export function officialResponseError(raw) {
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
