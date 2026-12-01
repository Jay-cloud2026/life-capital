import { expect, test, type Page } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { projectionUser } from '../src/test/fixtures'
import { CSV_HEADER } from '../src/storage/propertyCsv'
import { thisMonth } from '../src/components/FinanceFields'
import { shiftMonth } from '../src/engines/salary'
async function navigate(page: Page, title: string, _mobile: boolean) {
  await page.getByRole('button', { name: '더보기 메뉴 열기', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: title, exact: true }).click()
}
test('CSV creates source-labelled, separate area records without pretending an API is connected', async ({ page, isMobile }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '나중에 설정', exact: true }).click()
  await navigate(page, '관심 아파트', isMobile)
  await page.getByLabel('아파트 CSV 파일', { exact: true }).setInputFiles({
    name: 'apartments.csv', mimeType: 'text/csv',
    buffer: Buffer.from(CSV_HEADER + '테스트단지,테스트주소,84,100000000,2026-01-01,테스트 사용자,false\n테스트단지,테스트주소,59,80000000,2026-01-01,테스트 사용자,false'),
  })
  await expect(page.locator('.property-row')).toHaveCount(2)
  await expect(page.locator('.property-row').first()).toContainText('CSV 입력')
  await expect(page.locator('.property-row').first()).toContainText('테스트 사용자')
  await expect(page.getByText('자동 조회 연결 필요', { exact: false })).toHaveCount(2)
  await page.getByRole('textbox', { name: '등록 단지 검색', exact: true }).fill('없는단지')
  await expect(page.locator('.property-row')).toHaveCount(0)
})
test('housing budget requires dated assumptions and displays a constrained purchase month', async ({ page, isMobile }) => {
  const state = createEmptyState()
  state.user = projectionUser(); state.user.onboardingDismissed = true
  state.user.profile.monthlyTakeHome = 2000000; state.user.profile.monthlyExpenses = 1000000
  state.user.wealth.accounts[0].value = 100000000; state.user.wealth.projection.startMonth = thisMonth()
  state.user.simulation.housing = {
    strategies: [], activeStrategyId: null,
    apartments: [{ id: 'apt', name: '테스트단지', address: '테스트주소', area: 84, updatedAt: new Date().toISOString(), dataKind: 'user', prices: [{ id: 'price', date: '2026-01-01', price: 100000000, source: '테스트 사용자 입력', cancelled: false }], lowGrowth: -2, baseGrowth: 0, highGrowth: 2 }],
    settings: { annualIncome: 60000000, ltv: 50, dsr: 40, dti: 40, annualExistingService: 0, annualExistingMortgageService: 0, annualOtherDebtInterest: 0, annualRate: 0, stressRateAdd: 0, months: 120, acquisitionPercent: 0, brokerPercent: 0, fixedCosts: 0, reserve: 10000000, liquidationCostPercent: 0, ruleAsOf: '2026-01-01', ruleSource: '테스트 가정' },
  }
  await page.addInitScript(value => localStorage.setItem('life-capital:v4', JSON.stringify(value)), state)
  await page.goto('/')
  await navigate(page, '주택 구매 시뮬레이션', isMobile)
  await expect(page.locator('.loan-highlights').first()).toContainText(thisMonth())
  await expect(page.getByText('금융기관 승인 한도가 아닙니다.', { exact: false })).toBeVisible()
  await expect(page.getByRole('application').first()).toBeVisible()
  await page.screenshot({ path: `test-results/housing-${isMobile ? 'mobile' : 'desktop'}.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('watchlist shares one rent query for jeonse and monthly rent and keeps cached quotes on failure', async ({ page, isMobile }) => {
  test.setTimeout(60_000)
  const state = createEmptyState()
  state.user = projectionUser()
  state.user.onboardingDismissed = true
  const month = shiftMonth(thisMonth(), -1).replace('-', '')
  const row = {
    name: '관심단지', neighborhood: '역삼동', lot: '1-2', area: 84.83, floor: 5,
    date: `${month.slice(0, 4)}-${month.slice(4)}-05`, price: 500_000_000, monthlyRent: null, cancelled: false,
  }
  const cached = { kind: 'trade', region: '11680', month, page: 1, fetchedAt: new Date().toISOString(), totalCount: 1, rows: [row] }
  await page.addInitScript(({ state, cached }) => {
    if (localStorage.getItem('life-capital:v4')) return
    localStorage.setItem('life-capital:v4', JSON.stringify(state))
    localStorage.setItem('aftr:public-property:v2', JSON.stringify({ pages: [cached], area: '' }))
  }, { state, cached })
  const requests: string[] = []
  let offline = false
  await page.route('**/api/property?**', async route => {
    const query = new URL(route.request().url()).searchParams
    const kind = query.get('kind')
    const queriedMonth = query.get('month')
    requests.push(`${kind}:${queriedMonth}:${query.get('page')}`)
    if (offline) return route.abort()
    const rows = queriedMonth !== month ? [] : kind === 'trade' ? [row]
      : [{ ...row, price: 300_000_000, monthlyRent: 0 }, { ...row, price: 30_000_000, monthlyRent: 1_000_000 }]
    return route.fulfill({ json: { ...cached, kind, month: queriedMonth, totalCount: rows.length, rows } })
  })
  await page.goto('/')
  await navigate(page, '부동산 시장', isMobile)
  const marketRow = page.locator('.market-transaction').filter({ hasText: row.name })
  await marketRow.getByRole('button', { name: `${row.name} 관심 아파트에 저장` }).click()
  await expect(marketRow.getByRole('button', { name: `${row.name} 관심 아파트에서 해제` })).toHaveAttribute('aria-pressed', 'true')
  await navigate(page, '관심 아파트', isMobile)
  const card = page.locator('.watchlist-card')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('5억 원')
  await expect(card).toContainText('3억 원', { timeout: 15_000 })
  await expect(card).toContainText('100만 원/월')
  await expect(card).toContainText('최근 3개월 조회 완료', { timeout: 15_000 })
  expect(requests.filter(key => key === `rent:${month}:1`)).toHaveLength(1)
  await card.getByRole('button', { name: '관심단지 · 84.83㎡' }).click()
  const details = page.getByRole('region', { name: '선택한 관심 아파트 실거래' })
  await details.getByRole('button', { name: '월세', exact: true }).click()
  await expect(details.getByText('거래 상세 목록')).toBeVisible()
  offline = true
  await card.getByRole('button', { name: '관심단지 새로고침' }).click()
  await expect(page.getByRole('alert')).toContainText('이전에 확인한 자료')
  await expect(card).toContainText('100만 원/월')
  await card.getByRole('button', { name: '이 아파트 매수 계획' }).click()
  await expect(page.getByLabel('매수 목표 아파트')).toBeVisible()
  await expect(page.getByText('기준 기록:', { exact: false })).toContainText('5억 원')
})
