import type { Apartment } from '../domain/housing'
import { parseHousing } from './housingValidation'
import { createHousing } from '../domain/housing'

/** Small RFC4180-style parser: quotes, escaped quotes, CRLF and embedded newlines. */
function rows(text: string): string[][] {
  const result: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false
  text = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++ }
      else if (quoted || cell === '') quoted = !quoted
      else throw new Error('CSV 따옴표 형식을 확인하세요.')
    } else if (c === ',' && !quoted) { row.push(cell); cell = '' }
    else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); if (row.some(v => v.trim())) result.push(row); row = []; cell = ''
    } else cell += c
  }
  if (quoted) throw new Error('CSV 따옴표가 닫히지 않았습니다.')
  row.push(cell); if (row.some(v => v.trim())) result.push(row)
  return result
}
export const CSV_HEADER = 'name,address,area,price,date,source,cancelled\n'
export function importPropertyCsv(text: string, existing: Apartment[]): Apartment[] {
  if (new TextEncoder().encode(text).length > 2_000_000) throw new Error('CSV는 2MB 이하만 지원합니다.')
  const input = rows(text)
  if (input[0]?.join(',') !== CSV_HEADER.trim()) throw new Error('CSV 헤더는 name,address,area,price,date,source,cancelled 이어야 합니다.')
  if (input.length > 5001) throw new Error('CSV는 최대 5,000행입니다.')
  const apartments = structuredClone(existing)
  for (const [i, cells] of input.slice(1).entries()) {
    if (cells.length !== 7) throw new Error(`${i + 2}행: 열 개수를 확인하세요.`)
    const [name, address, rawArea, rawPrice, date, source, cancelled] = cells.map(v => v.trim())
    if (!name || !source || !rawArea || !rawPrice || !['true', 'false'].includes(cancelled)) throw new Error(`${i + 2}행: 이름·출처·가격·취소 여부를 확인하세요.`)
    const area = Number(rawArea); const price = Number(rawPrice)
    let apartment = apartments.find(a => a.name === name && a.address === address && a.area === area)
    if (!apartment) {
      apartment = { id: crypto.randomUUID(), name, address, area, updatedAt: new Date().toISOString(), dataKind: 'csv', prices: [], lowGrowth: null, baseGrowth: null, highGrowth: null }
      apartments.push(apartment)
    }
    const previous = apartment.prices.find(p => p.date === date && p.price === price && p.source === source)
    if (previous) { previous.cancelled = cancelled === 'true'; apartment.updatedAt = new Date().toISOString(); continue }
    apartment.prices.push({ id: crypto.randomUUID(), date, price, source, cancelled: cancelled === 'true' })
    apartment.updatedAt = new Date().toISOString(); apartment.dataKind = 'csv'
  }
  return parseHousing({ ...createHousing(), apartments }).apartments
}
