// Shared public query rules. No server imports, credentials or financial records.
export const ENDPOINTS = Object.freeze({
  trade: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev',
  rent: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent',
})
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
