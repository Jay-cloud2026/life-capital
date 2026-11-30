import districtNames from '../data/propertyRegions.json'
import neighborhoods from '../data/propertyNeighborhoods.json'

export const provinces = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원',
  '충북', '충남', '전북', '전남', '경북', '경남', '제주'] as const

const prefixes: Record<string, typeof provinces[number]> = {
  서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천', 대전광역시: '대전',
  울산광역시: '울산', 세종특별자치시: '세종', 경기도: '경기', 강원특별자치도: '강원',
  충청북도: '충북', 충청남도: '충남', 전북특별자치도: '전북', 경상북도: '경북',
  경상남도: '경남', 제주특별자치도: '제주',
}
const formerGwangju = new Set(['12210', '12240', '12270', '12300', '12330'])
export const districts = districtNames.map(([code, name]) => {
  const [prefix, ...parts] = name.split(' ')
  // Keep familiar regional entry points while querying the current integrated codes.
  const province = prefix === '전남광주통합특별시' ? formerGwangju.has(code) ? '광주' : '전남' : prefixes[prefix]
  return { code, name, province, label: parts.join(' ') || '세종시', neighborhoods: (neighborhoods as Record<string, string[]>)[code] ?? [] }
})

export const normalizedName = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
export function searchRegions(value: string) {
  const words = value.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const matches = (text: string) => words.every(word => normalizedName(text).includes(word))
  const byDistrict = districts.filter(district => matches(`${district.name} ${district.province} ${district.label}`))
    .map(district => ({ district, neighborhood: '' }))
  if (byDistrict.length >= 8) return byDistrict.slice(0, 8)
  const byNeighborhood = districts.flatMap(district => district.neighborhoods
    .filter(neighborhood => !byDistrict.some(match => match.district.code === district.code)
      && matches(`${district.name} ${district.province} ${district.label} ${neighborhood}`))
    .map(neighborhood => ({ district, neighborhood })))
  return [...byDistrict, ...byNeighborhood].slice(0, 8)
}
