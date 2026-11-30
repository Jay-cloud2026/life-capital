import { expect, test, type Page } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { projectionUser } from '../src/test/fixtures'
import { shiftMonth } from '../src/engines/salary'
import { thisMonth } from '../src/components/FinanceFields'

async function navigate(page: Page, title: string, _mobile: boolean) {
  await page.getByRole('button', { name: '더보기 메뉴 열기', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: title, exact: true }).click()
}
async function seed(page: Page) {
  const state = createEmptyState()
  state.user = projectionUser(); state.user.onboardingDismissed = true
  state.user.wealth.projection.startMonth = thisMonth()
  await page.addInitScript(value => { if (!localStorage.getItem('life-capital:v4')) localStorage.setItem('life-capital:v4', JSON.stringify(value)) }, state)
  await page.goto('/')
}
test('scenarios can be created, cloned and snapshotted without editing actual income', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '시나리오 비교', isMobile)
  await page.getByRole('button', { name: '현재 정보를 비교 기준으로 고정', exact: true }).click()
  await page.getByRole('button', { name: '시나리오 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '시나리오 이름', exact: true }).fill('부업 계획')
  await page.getByRole('textbox', { name: '월 순수입 변화', exact: true }).fill('100000')
  await page.getByRole('button', { name: '시나리오 저장', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: '부업 계획' })).toContainText('120만 원')
  await page.getByRole('button', { name: '부업 계획 복제', exact: true }).click()
  await expect(page.getByRole('cell', { name: '부업 계획 복사', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '예측 스냅샷 저장', exact: true }).click()
  await expect(page.getByRole('button', { name: '비교 저장본 1', exact: true })).toBeVisible()
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(data.user.profile.monthlyTakeHome).toBe(0)
  expect(data.user.simulation.snapshots[0].summaries).toHaveLength(3)
})
test('a saved goal is reverse-solved using the shared projection engine', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '목표 자산', isMobile)
  await page.getByRole('button', { name: '목표 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '목표 이름', exact: true }).fill('첫 120만원')
  await page.getByRole('textbox', { name: '목표 순자산', exact: true }).fill('1200000')
  await page.getByLabel('목표 월', { exact: true }).fill(shiftMonth(thisMonth(), 11))
  await page.getByRole('textbox', { name: '현실적인 월 추가 수입 한도', exact: true }).fill('1000000')
  await page.getByRole('button', { name: '목표 저장', exact: true }).click()
  await page.getByRole('button', { name: '목표 역산', exact: true }).click()
  await expect(page.locator('.loan-highlights').first()).toContainText('10만 원')
})
test('timeline events require opt-in and do not create actual transactions', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '인생 타임라인', isMobile)
  await page.getByRole('button', { name: '인생 이벤트 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '이벤트 이름', exact: true }).fill('가상 환급')
  await page.getByLabel('이벤트 재무 효과', { exact: true }).selectOption('income')
  await page.getByRole('textbox', { name: '이벤트 세후 금액', exact: true }).fill('100000')
  await page.getByRole('button', { name: '이벤트 저장', exact: true }).click()
  await page.getByRole('checkbox', { name: '인생 이벤트를 미래 자산·목표 역산에 적용', exact: true }).check()
  await navigate(page, '미래 자산', isMobile)
  await expect(page.locator('.finance-results').first().locator('.finance-metric').first()).toContainText('10만 원')
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(data.user.finance.cashRecords).toEqual([])
  expect(data.user.wealth.accounts[0].value).toBe(0)
})
