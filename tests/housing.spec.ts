import { expect, test, type Page } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { projectionUser } from '../src/test/fixtures'
import { CSV_HEADER } from '../src/storage/propertyCsv'
import { thisMonth } from '../src/components/FinanceFields'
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
  await expect(page.getByText('가격 기록일부터의 복리 가정입니다.', { exact: false })).toBeAttached()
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
