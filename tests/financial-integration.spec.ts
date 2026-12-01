import { expect, test } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { account, loan, projectionUser } from '../src/test/fixtures'
import { thisMonth } from '../src/components/FinanceFields'

test('monthly payroll flows into debt-aware cash flow and an isolated strategy', async ({ page }, info) => {
  const month = thisMonth()
  const state = createEmptyState()
  state.user = projectionUser()
  const { user } = state
  user.onboardingDismissed = true
  user.profile.monthlyTakeHome = 4_000_000
  user.profile.monthlyExpenses = 2_000_000
  user.wealth.projection = { ...user.wealth.projection, startMonth: month, cashFlowMode: 'finance', cashReserve: 1_000_000 }
  user.wealth.accounts = [account({ value: 3_000_000 }), account({ id: 'etf', name: '테스트 ETF', kind: 'investment' })]
  user.wealth.loans = [loan({ firstPaymentMonth: month, method: 'equalPrincipal', annualRate: 12 })]
  await page.addInitScript(value => {
    if (!localStorage.getItem('life-capital:v4')) localStorage.setItem('life-capital:v4', JSON.stringify(value))
  }, state)
  await page.goto(process.env.AFTR_SMOKE_URL ?? '/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const text = (label: string, value: string) => page.getByRole('textbox', { name: label, exact: true }).fill(value)
  const decimal = (label: string, value: string) => page.getByRole('spinbutton', { name: label, exact: true }).fill(value)
  const summary = (label: string) => page.getByText(label, { exact: true }).click()
  async function navigate(name: string) {
    await button('더보기 메뉴 열기').click()
    await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
  }
  const metric = (label: string) => page.locator('.finance-metric').filter({ has: page.getByText(label, { exact: true }) })
  await navigate('급여 및 근무')
  await button('설정 수정').click()
  await page.getByLabel('급여 계산 모드').selectOption('annual')
  await text('계약 연봉', '60000000')
  await text('월 기본 급여 공제 총액', '500000')
  await summary('상세 설정 · 공제 항목·통상시급·수당')
  await text('통상시급 직접 입력', '20000')
  await decimal('추가 근무 예상 공제율', '0')
  await summary('상세 설정 · 근무 유형별 가산 규칙')
  await page.locator('summary').filter({ hasText: '평일 연장' }).click()
  await decimal('평일 연장 회사 가산율', '50')
  await decimal('평일 연장 월 지급 기준시간', '14.4')

  await button('월별 근무').click()
  await decimal('평일 연장 월 합계', '20')
  await button('월 근무시간 저장').click()
  await expect(metric('월 예상 실수령액')).toContainText('466.8만 원')
  await summary('월 급여 계산 내역')
  await expect(page.locator('.salary-breakdown')).toContainText('평일 연장 · 20시간 중 5.6시간 지급')
  await page.screenshot({ path: info.outputPath('salary-breakdown.png') })

  await button('성과급').click()
  await button('성과급 추가').click()
  await text('성과급 이름', 'OPI')
  await text('지급액', '1000000')
  await decimal('성과급 예상 공제율', '0')
  await page.getByLabel('성과급 상태').selectOption('confirmed')
  await button('성과급 저장').click()
  await expect(metric('월 예상 실수령액')).toContainText('566.8만 원')
  await button('성과급 추가').click()
  await text('성과급 이름', 'TAI')
  await text('지급액', '100000')
  await page.getByRole('checkbox', { name: '계약 급여에 이미 포함된 성과급' }).check()
  await button('성과급 저장').click()
  await expect(metric('월 예상 실수령액')).toContainText('566.8만 원')

  await navigate('수입 및 지출')
  await expect(metric('월 순수입')).toContainText('566.8만 원')
  await expect(metric('월 총지출')).toContainText('201.2만 원')
  await expect(metric('월 잉여금')).toContainText('355.6만 원')
  await summary('대출·주거·자산 이체 내역')
  await expect(page.getByText(/대출 원금 10만 원 · 이자 1.2만 원/)).toBeVisible()
  await page.screenshot({ path: info.outputPath('cash-flow.png') })

  await navigate('미래 자산')
  await button('설정 수정').click()
  await summary('상세 설정 · 경제 환경·연도별 변경')
  await button('연도별 가정 추가').click()
  await decimal('물가 상승률', '3')
  await button('연도별 가정 저장').click()
  await expect(page.getByText(`${month.slice(0, 4)}년 · 물가 상승률 3%`, { exact: true })).toBeVisible()

  await navigate('시나리오 비교')
  await button('현재 정보를 비교 기준으로 고정').click()
  await button('5년').click()
  await button('시나리오 추가').click()
  await text('시나리오 이름', '성과급 투자')
  await summary('상세 설정 · 저축·투자·조기 상환 배분')
  await page.getByRole('checkbox', { name: '고정 납입 대신 남은 현금을 비율로 배분' }).check()
  await decimal('성과급 투자 비중', '100')
  await page.getByLabel('투자 계정', { exact: true }).selectOption('etf')
  await button('시나리오 저장').click()
  await expect(page.getByRole('row').filter({ hasText: '성과급 투자' })).toContainText('60개월 계산')
  await button('20년').click()
  await expect(page.getByRole('row').filter({ hasText: '성과급 투자' })).toContainText('240개월 계산')
  await page.screenshot({ path: info.outputPath('strategy.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth))
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.wealth.accounts.find((item: { id: string }) => item.id === 'etf').value).toBe(0)
  expect(stored.user.simulation.scenarios[0].adjustments.allocation.bonus.investment).toBe(100)
})
