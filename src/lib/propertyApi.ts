import type { OfficialTrade, PropertyPage, PropertyQuery } from '../domain/propertyMarket'
import { propertyApiEndpoint } from './deployment'

const cacheKey = 'aftr:public-property:v2'
const inFlight = new Map<string, Promise<PropertyPage>>()
const connectionKey = 'aftr:property-connection:v1'
export const configuredPropertyEndpoint = () => propertyApiEndpoint(window.location.origin, import.meta.env.VITE_PROPERTY_API_URL)

type ConnectionStatus = {
  query: PropertyQuery
  checkedAt: string
  http: number | null
  code: string
  upstream: string
  count?: number
  fetchedAt?: string
}
let latestConnection: ConnectionStatus | null = null

export function readPropertyConnection(): ConnectionStatus | null {
  if (latestConnection) return latestConnection
  try {
    const status = JSON.parse(sessionStorage.getItem(connectionKey) ?? 'null')
    return status?.query && typeof status.checkedAt === 'string' ? status : null
  } catch { return null }
}

function savePropertyConnection(status: ConnectionStatus) {
  latestConnection = status
  try { sessionStorage.setItem(connectionKey, JSON.stringify(status)) } catch { /* Session storage may be unavailable. */ }
}

export function queryKey(query: PropertyQuery) {
  return `${query.kind}:${query.region}:${query.month}:${query.page}`
}

function validRow(row: OfficialTrade) {
  return row && typeof row.name === 'string' && row.name.trim() !== ''
    && typeof row.neighborhood === 'string' && typeof row.lot === 'string'
    && Number.isFinite(row.area) && row.area >= 0.01 && row.area <= 500
    && typeof row.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date)
    && Number.isSafeInteger(row.price) && row.price >= 0
    && (row.floor === null || Number.isInteger(row.floor))
    && (row.monthlyRent === null || (Number.isSafeInteger(row.monthlyRent) && row.monthlyRent >= 0))
    && typeof row.cancelled === 'boolean'
}

function validPage(page: PropertyPage) {
  return page && ['trade', 'rent'].includes(page.kind) && /^\d{5}$/.test(page.region)
    && /^(19|20)\d{2}(0[1-9]|1[0-2])$/.test(page.month) && Number.isInteger(page.page)
    && page.page >= 1 && page.page <= 9999 && Number.isSafeInteger(page.totalCount) && page.totalCount >= 0
    && Number.isFinite(Date.parse(page.fetchedAt)) && Array.isArray(page.rows)
    && page.rows.length === Math.max(0, Math.min(100, page.totalCount - (page.page - 1) * 100))
    && page.rows.every(row => validRow(row) && row.date.slice(0, 7).replace('-', '') === page.month
      && (page.kind === 'trade' ? row.price > 0 && row.monthlyRent === null : row.monthlyRent !== null && row.price + row.monthlyRent > 0))
}

export function readPropertyCache() {
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey) ?? 'null')
    const pages = Array.isArray(data?.pages) ? (data.pages as PropertyPage[]).slice(0, 48).filter(validPage) : []
    return { pages, area: typeof data?.area === 'string' ? data.area as string : '' }
  } catch { return { pages: [], area: '' } }
}

export function cachePropertyPage(page: PropertyPage, area: string, pages: PropertyPage[]) {
  const next = [page, ...pages.filter(other => queryKey(other) !== queryKey(page) && (
    page.page !== 1 || other.kind !== page.kind || other.region !== page.region || other.month !== page.month
    || other.totalCount === page.totalCount))].slice(0, 48)
  try { localStorage.setItem(cacheKey, JSON.stringify({ pages: next, area })) } catch { /* Private mode or full storage. */ }
  return next
}

export class PropertyApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly upstream: string, readonly retryAfter = 0) { super(message) }
}

export function fetchPropertyPage(endpoint: string, query: PropertyQuery) {
  const url = new URL(endpoint)
  url.search = new URLSearchParams({ kind: query.kind, region: query.region, month: query.month, page: String(query.page) }).toString()
  const existing = inFlight.get(url.href)
  if (existing) return existing
  const pending = (async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000), credentials: 'omit', referrerPolicy: 'no-referrer' })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new PropertyApiError(
      typeof data?.error === 'string' ? data.error.slice(0, 260) : '조회 서버가 오류를 반환했습니다.',
      response.status, /^[A-Z_]{1,40}$/.test(data?.diagnosticCode) ? data.diagnosticCode : '',
      /^\d{1,3}$/.test(data?.upstreamCode) ? data.upstreamCode : '',
      Number(response.headers.get('Retry-After')) || 0,
    )
    if (!validPage(data) || queryKey(data) !== queryKey(query)) {
      throw new PropertyApiError('공식 거래 응답 형식을 확인할 수 없습니다.', response.status, 'INVALID_RESPONSE', '')
    }
    const { rows, totalCount, fetchedAt } = data as PropertyPage
    return { ...query, rows, totalCount, fetchedAt }
  })().then(page => {
    savePropertyConnection({ query, checkedAt: new Date().toISOString(), http: 200, code: '', upstream: '', count: page.totalCount, fetchedAt: page.fetchedAt })
    return page
  }, error => {
    const response = error instanceof PropertyApiError ? error : null
    savePropertyConnection({
      query, checkedAt: new Date().toISOString(), http: response?.status ?? null,
      code: response?.code || (response ? '' : 'NETWORK_OR_TIMEOUT'), upstream: response?.upstream ?? '',
    })
    throw error
  }).finally(() => inFlight.delete(url.href))
  inFlight.set(url.href, pending)
  return pending
}
