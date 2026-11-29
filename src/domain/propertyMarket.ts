export type PropertyKind = 'trade' | 'rent'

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

const dongtan = '능동 반송동 석우동 청계동 영천동 중동 신동 목동 산척동 장지동 송동 방교동 금곡동 여울동'.split(' ')
const oldDongtan = '오산리 청계리 반송리 석우리 영천리 중리 신리 목리 산척리 장지리 송리 방교리 금곡리'.split(' ')

export const propertyAreas = [
  { label: '동탄', region: '41597', neighborhoods: dongtan },
  { label: '광교 · 수원', region: '41117', neighborhoods: ['이의동', '하동'] },
  { label: '광교 · 용인 상현동', region: '41465', neighborhoods: ['상현동'] },
  { label: '판교', region: '41135', neighborhoods: ['판교동', '삼평동', '백현동', '운중동'] },
]

export function areaSelection(label: string, month: string) {
  const area = propertyAreas.find(item => item.label === label)
  if (label === '동탄' && month < '202602') {
    return { region: '41590', neighborhoods: [...dongtan.filter(name => name !== '여울동'), ...oldDongtan] }
  }
  return area
}

export function tradeGroup(row: OfficialTrade) {
  // Do not group identical names when a lot or legal neighborhood is missing.
  return row.neighborhood && row.lot ? JSON.stringify([row.neighborhood, row.lot, row.name, row.area]) : ''
}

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
