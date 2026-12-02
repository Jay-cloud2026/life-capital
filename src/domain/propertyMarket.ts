export type PropertyKind = 'trade' | 'rent'
export type PropertyTenure = 'trade' | 'jeonse' | 'monthly'
export const officialSaleSource = '국토교통부 아파트 매매 실거래가 상세 자료'
export const normalizedName = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

export interface PropertyQuery {
  kind: PropertyKind
  region: string
  month: string
  page: number
}
export interface OfficialTrade {
  name: string
  neighborhood: string
  lot: string
  area: number
  floor: number | null
  date: string
  price: number
  monthlyRent: number | null
  cancelled: boolean
}
export interface PropertyPage extends PropertyQuery {
  rows: OfficialTrade[]
  totalCount: number
  fetchedAt: string
}

export interface ApartmentReference {
  region: string
  neighborhood: string
  lot: string
  name: string
  area: number
}
export interface ApartmentObservation {
  kind: PropertyKind
  month: string
  rows: OfficialTrade[]
  fetchedAt: string
  complete: boolean
}

const dongtan = '능동 반송동 석우동 청계동 영천동 중동 신동 목동 산척동 장지동 송동 방교동 금곡동 여울동'.split(' ')

export const propertyAreas = [
  { label: '동탄', region: '41597', neighborhoods: dongtan },
  { label: '광교 · 수원', region: '41117', neighborhoods: ['이의동', '하동'] },
  { label: '광교 · 용인 상현동', region: '41465', neighborhoods: ['상현동'] },
  { label: '판교', region: '41135', neighborhoods: ['판교동', '삼평동', '백현동', '운중동'] },
]

export function contractMonths(end: string, count: number) {
  const date = new Date(`${end}-01T00:00:00Z`)
  if (!Number.isFinite(+date)) return []
  return Array.from({ length: count }, () => {
    const month = date.toISOString().slice(0, 7).replace('-', '')
    date.setUTCMonth(date.getUTCMonth() - 1)
    return month
  })
}

export function nextPropertyQuery(pages: PropertyPage[], kind: PropertyKind, region: string, months: string[]): PropertyQuery | null {
  const scoped = pages.filter(page => page.kind === kind && page.region === region)
  const missing = months.find(month => !scoped.some(page => page.month === month && page.page === 1))
  if (missing) return { kind, region, month: missing, page: 1 }
  for (const month of months) {
    const records = scoped.filter(page => page.month === month)
    const first = records.find(page => page.page === 1)!
    const known = new Set(records.filter(page => page.totalCount === first.totalCount).map(page => page.page))
    for (let page = 2; page <= Math.min(9999, Math.ceil(first.totalCount / 100)); page++) {
      if (!known.has(page)) return { kind, region, month, page }
    }
  }
  return null
}

export function completePropertyMonth(pages: PropertyPage[]) {
  const first = pages.find(page => page.page === 1)
  if (!first) return false
  const count = Math.max(1, Math.ceil(first.totalCount / 100))
  return pages.length === count && pages.every(page => page.totalCount === first.totalCount && page.page <= count)
}

export function tenureMatches(row: OfficialTrade, tenure: PropertyTenure) {
  if (tenure === 'trade') return row.monthlyRent === null
  return tenure === 'jeonse' ? row.monthlyRent === 0 : (row.monthlyRent ?? 0) > 0
}

export function tradeGroup(row: Pick<OfficialTrade, 'name' | 'neighborhood' | 'lot' | 'area'>) {
  // Do not group identical names when a lot or legal neighborhood is missing.
  return row.neighborhood && row.lot ? JSON.stringify([row.neighborhood, row.lot, row.name, row.area]) : ''
}

export const apartmentKey = (reference: ApartmentReference) => `${reference.region}:${tradeGroup(reference)}`

export function observeApartment(pages: PropertyPage[], reference: ApartmentReference): ApartmentObservation[] {
  const groups = new Map<string, PropertyPage[]>()
  for (const page of pages) {
    if (page.region !== reference.region) continue
    const key = `${page.kind}:${page.month}`
    const group = groups.get(key) ?? []
    group.push(page)
    groups.set(key, group)
  }
  const group = tradeGroup(reference)
  return [...groups.values()].map(records => ({
    kind: records[0].kind, month: records[0].month,
    fetchedAt: records.map(page => page.fetchedAt).sort().at(-1)!,
    complete: completePropertyMonth(records),
    rows: records.flatMap(page => page.rows.filter(row => tradeGroup(row) === group)),
  }))
}

export function mergeObservations(previous: ApartmentObservation[], incoming: ApartmentObservation[]) {
  const observations = new Map(previous.map(item => [`${item.kind}:${item.month}`, item]))
  for (const item of incoming) {
    const key = `${item.kind}:${item.month}`
    const old = observations.get(key)
    if (!old || item.fetchedAt > old.fetchedAt || (item.fetchedAt === old.fetchedAt && (item.complete || !old.complete))) {
      const identity = (row: OfficialTrade) => JSON.stringify([row.date, row.price, row.floor, row.monthlyRent])
      // A partial refresh is not evidence that an earlier reported contract disappeared.
      const reported = new Set(item.rows.map(identity))
      observations.set(key, old && !item.complete
        ? { ...item, rows: [...item.rows, ...old.rows.filter(row => !reported.has(identity(row)))] } : item)
    }
  }
  return [...observations.values()]
}

export function observedTrades(observations: ApartmentObservation[], tenure: PropertyTenure) {
  return observations.flatMap(item => item.rows.filter(row => !row.cancelled && tenureMatches(row, tenure)))
    .sort((a, b) => b.date.localeCompare(a.date))
}

export const propertyMonthLabel = (month: string) => `${month.slice(0, 4)}-${month.slice(4)}`

export function summarizePrices(rows: OfficialTrade[]) {
  if (!rows.length) return null
  const values = rows.map(row => row.price).sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  return {
    low: values[0], high: values.at(-1)!,
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    median: values.length % 2 === 0 ? (values[middle - 1] + values[middle]) / 2 : values[middle],
  }
}

export function priceChanges(rows: OfficialTrade[]) {
  // Several contracts on one day have no reliable ordering.
  const dates = [...new Set(rows.map(row => row.date))].sort()
  const latest = dates.at(-1)
  const previous = dates.at(-2)
  const priorRows = rows.filter(row => row.date === previous)
  const latestRows = rows.filter(row => row.date === latest)
  const change = priorRows.length === 1 && latestRows.length === 1
    ? (latestRows[0].price / priorRows[0].price - 1) * 100 : null
  return { latest, change }
}
