export function money(value: number | null, hidden = false): string {
  if (hidden) return '••••'
  if (value === null) return '미입력'
  const absolute = Math.abs(value)
  const sign = value < 0 ? '−' : ''
  if (absolute >= 1e12) return `${sign}${Number((absolute / 1e12).toFixed(2)).toLocaleString('ko-KR')}조 원`
  if (absolute >= 100000000) {
    return `${sign}${Number((absolute / 100000000).toFixed(2)).toLocaleString('ko-KR')}억 원`
  }
  if (absolute >= 10000) {
    return `${sign}${Number((absolute / 10000).toFixed(1)).toLocaleString('ko-KR')}만 원`
  }
  return `${sign}${Math.round(absolute).toLocaleString('ko-KR')}원`
}

export function exactMoney(value: number): string {
  return `${Math.round(value).toLocaleString('ko-KR')}원`
}

export function monthLabel(value: string): string {
  return `${Number(value.slice(5))}월`
}
