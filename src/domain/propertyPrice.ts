export const priceLabels = {
  trade: '동일 단지·면적 실거래',
  purchase: '등록한 실제 매입가',
  presale: '분양가',
  valuation: '보유 부동산 평가액',
  kb: 'KB 시세',
  reb: '한국부동산원 시세',
  assessed: '공동주택 공시가격',
  nearby: '주변 유사 단지 추정',
  manual: '기타 · 직접 입력',
} as const

export interface PropertyPrice {
  kind: keyof typeof priceLabels
  price: number
  date: string | null
  updatedAt: string
  source: string
}

export const externalPrices = {
  kb: 'https://kbland.kr/',
  reb: 'https://www.rtech.or.kr/',
  assessed: 'https://www.realtyprice.kr/notice/',
  presale: 'https://www.applyhome.co.kr/',
}
