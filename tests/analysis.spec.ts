import { expect, test } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { projectionUser, account } from '../src/test/fixtures'
import { thisMonth } from '../src/components/FinanceFields'

test('retirement, combined stress and privacy use real calculations', async ({ page, isMobile }) => {
  const state = createEmptyState(); state.user = projectionUser(); state.user.onboardingDismissed = true
  state.user.wealth.projection.startMonth = thisMonth()
  state.user.wealth.accounts.push(account({ id: 'etf', kind: 'investment', value: 500000 }))
  state.user.simulation.analysis = { ...state.user.simulation.analysis, retirementMonth: thisMonth(), retirementExpenses: 100000, monthlyPension: 0, withdrawalPercent: 4, retirementReturnPercent: 0, retirementInflationPercent: 0, liquidationFeePercent: 0 }
  await page.addInitScript(value => localStorage.setItem('life-capital:v4', JSON.stringify(value)), state)
  await page.goto('/')
  if (isMobile) await page.getByRole('button', { name: '메뉴 열기' }).click()
  await page.getByRole('navigation').getByRole('button', { name: '경제적 자유', exact: true }).click()
  await expect(page.locator('.finance-results').first().locator('.finance-metric').first()).toContainText('3,000만 원')
  await expect(page.getByRole('alert')).toContainText('필수 자금 부족')
  await page.getByRole('button', { name: '스트레스 테스트', exact: true }).click()
  await page.getByRole('spinbutton', { name: '금융투자 가격 충격', exact: true }).fill('-50')
  await expect(page.locator('.finance-results').first().locator('.finance-metric').first()).toContainText('25만 원')
  await page.getByRole('button', { name: '재무 지표', exact: true }).click()
  await expect(page.getByRole('cell', { name: '총부채÷총자산', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '정보 가리기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '금융정보가 가려져 있습니다', exact: true })).toBeVisible()
})
