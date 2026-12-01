import { apartmentKey, mergeObservations, observeApartment, tenureMatches } from '../domain/propertyMarket'
import type { ApartmentObservation, ApartmentReference, OfficialTrade, PropertyPage, PropertyQuery } from '../domain/propertyMarket'
import { propertyApiEndpoint } from './deployment'

const cacheKey = 'aftr:public-property:v2'
const inFlight = new Map<string, Promise<PropertyPage>>()
const connectionKey = 'aftr:property-connection:v1'
export const propertyBatchLimit = 12
let lastRequest = 0
const wait = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms))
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
    const favorites = Object.fromEntries(Object.entries(data?.favorites ?? {}).slice(0, 100).flatMap(([key, value]) => {
      if (!Array.isArray(value) || key.length > 500) return []
      return [[key, (value as ApartmentObservation[]).slice(0, 18).filter(item =>
        item && (item.kind === 'trade' || item.kind === 'rent') && /^(19|20)\d{2}(0[1-9]|1[0-2])$/.test(item.month)
        && Number.isFinite(Date.parse(item.fetchedAt)) && typeof item.complete === 'boolean' && Array.isArray(item.rows)
        && item.rows.length <= 24 && item.rows.every(row => validRow(row) && row.date.slice(0, 7).replace('-', '') === item.month))]]
    }))
    return { pages, area: typeof data?.area === 'string' ? data.area as string : '', favorites }
  } catch { return { pages: [], area: '', favorites: {} as Record<string, ApartmentObservation[]> } }
}

function replacePage(page: PropertyPage, pages: PropertyPage[]) {
  return [page, ...pages.filter(other => queryKey(other) !== queryKey(page) && (
    page.page !== 1 || other.kind !== page.kind || other.region !== page.region || other.month !== page.month
    || other.totalCount === page.totalCount))]
}

function writePropertyCache(cache: ReturnType<typeof readPropertyCache>) {
  try { localStorage.setItem(cacheKey, JSON.stringify(cache)) } catch { /* Private mode or full storage. */ }
}

export function cachePropertyPage(page: PropertyPage, area?: string, fallback?: PropertyPage[]) {
  const cache = readPropertyCache()
  const pages = replacePage(page, fallback ?? cache.pages).slice(0, 48)
  writePropertyCache({ ...cache, pages, area: area ?? cache.area })
  return pages
}

export function cacheFavoriteTrades(references: ApartmentReference[], pages: PropertyPage[]) {
  const cache = readPropertyCache()
  const favorites = new Map(Object.entries(cache.favorites))
  for (const reference of references) {
    const key = apartmentKey(reference)
    const observed = observeApartment(pages, reference)
    if (!observed.length) continue
    const combined = mergeObservations(favorites.get(key) ?? [], observed)
      .sort((a, b) => b.month.localeCompare(a.month))
    // Keep compact last-known data even after district pages leave the 48-page cache.
    const remaining = { trade: 12, jeonse: 12, monthly: 12 }
    const empty = { trade: 3, rent: 3 }
    const retained = combined.flatMap(item => {
      if (!item.rows.length) return empty[item.kind]-- > 0 ? [item] : []
      const rows = [...item.rows].sort((a, b) => b.date.localeCompare(a.date)).filter(row => {
        const kind = row.monthlyRent === null ? 'trade' : tenureMatches(row, 'jeonse') ? 'jeonse' : 'monthly'
        return remaining[kind]-- > 0
      })
      return rows.length ? [{ ...item, rows, complete: item.complete && rows.length === item.rows.length }] : []
    }).slice(0, 18)
    favorites.delete(key)
    favorites.set(key, retained)
  }
  const recent = new Set(references.map(apartmentKey))
  const entries = [...favorites]
  writePropertyCache({ ...cache, favorites: Object.fromEntries([
    ...entries.filter(([key]) => recent.has(key)), ...entries.filter(([key]) => !recent.has(key)),
  ].slice(0, 100)) })
}

export class PropertyApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly upstream: string, readonly retryAfter = 0) { super(message) }
}

export function propertyLoadError(error: unknown) {
  return error instanceof PropertyApiError && error.status === 429
    ? '요청이 많습니다. 잠시 후 계속 불러올 수 있습니다.'
    : '거래 자료를 더 가져오지 못했습니다. 잠시 후 다시 시도하세요.'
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

async function requestPage(endpoint: string, query: PropertyQuery, signal: AbortSignal) {
  // Reserve the next slot before waiting so concurrent screens share the same pace.
  const start = Math.max(Date.now(), lastRequest + 1300)
  lastRequest = start
  if (start > Date.now()) await wait(start - Date.now())
  if (signal.aborted) return null
  return fetchPropertyPage(endpoint, query)
}

export async function loadPropertyBatch({ endpoint, signal, pages, next, onPage, area, limit = propertyBatchLimit, retry = true }: {
  endpoint: string; signal: AbortSignal; pages: PropertyPage[]
  next: (pages: PropertyPage[], requested: ReadonlySet<string>) => PropertyQuery | null
  onPage: (pages: PropertyPage[], page: PropertyPage) => void
  area?: string; limit?: number; retry?: boolean
}) {
  const requested = new Set<string>()
  let requests = 0
  let retried = false
  while (!signal.aborted && requests < limit) {
    const query = next(pages, requested)
    if (!query) return
    const key = queryKey(query)
    if (requested.has(key)) throw new Error('조회 도중 공개 자료가 갱신됐습니다. 최근 자료를 갱신한 뒤 다시 불러오세요.')
    requested.add(key)
    requests++
    const page = await requestPage(endpoint, query, signal).catch(async error => {
      if (!retry || retried || requests >= limit || !(error instanceof PropertyApiError) || error.status !== 429
        || error.retryAfter < 1 || error.retryAfter > 3) throw error
      retried = true
      requests++
      await wait(error.retryAfter * 1000 + 300)
      return requestPage(endpoint, query, signal)
    })
    if (!page) return
    cachePropertyPage(page, area)
    if (signal.aborted) return
    pages = replacePage(page, pages)
    onPage(pages, page)
  }
}
