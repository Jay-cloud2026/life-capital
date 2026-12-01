import { expect, test, type Page } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { thisMonth } from '../src/components/FinanceFields'

async function seed(page: Page, bonusBases = false) {
  const state = createEmptyState()
  state.user.onboardingDismissed = true
  state.user.profile.monthlyTakeHome = 4000000
  state.user.profile.monthlyExpenses = 2000000
  if (bonusBases) {
    state.user.profile.annualSalary = 60000000
    state.user.finance.salary.baseSalary = 3000000
  }
  await page.addInitScript(value => {
    if (!localStorage.getItem('life-capital:v4')) localStorage.setItem('life-capital:v4', JSON.stringify(value))
  }, state)
  await page.goto('/')
}
async function navigate(page: Page, title: string, _mobile: boolean) {
  await page.getByRole('button', { name: '더보기 메뉴 열기', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: title, exact: true }).click()
}

test('custom gross salary, overtime, home opt-in and persistent work calendar', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '급여 및 근무', isMobile)
  await page.getByRole('button', { name: '설정 수정', exact: true }).click()
  await page.getByLabel('급여 계산 모드', { exact: true }).selectOption('monthly')
  await page.getByRole('textbox', { name: '월 세전 급여', exact: true }).fill('4000000')
  await page.getByRole('textbox', { name: '월 기본 급여 공제 총액', exact: true }).fill('500000')
  await page.getByText('상세 설정 · 공제 항목·통상시급·수당', { exact: true }).click()
  await page.getByRole('textbox', { name: '통상시급 직접 입력', exact: true }).fill('20000')
  await page.getByRole('spinbutton', { name: '추가 근무 예상 공제율', exact: true }).fill('20')
  await page.getByRole('spinbutton', { name: '월 추가 근무 한도', exact: true }).fill('8')
  await page.getByRole('checkbox', { name: '급여·부업·지출 계산값을 홈 대시보드에 적용' }).check()
  await page.getByText('상세 설정 · 근무 유형별 가산 규칙', { exact: true }).click()
  await page.locator('summary').filter({ hasText: '평일 연장' }).click()
  await page.getByRole('spinbutton', { name: '평일 연장 회사 가산율', exact: true }).fill('50')
  await page.getByRole('button', { name: '월별 근무', exact: true }).click()
  await page.getByText('상세 설정 · 일별 근무 캘린더', { exact: true }).click()
  await page.getByRole('button', { name: '근무 추가', exact: true }).click()
  await page.getByLabel('근무 날짜', { exact: true }).fill(`${thisMonth()}-05`)
  await page.getByRole('spinbutton', { name: '추가 근무시간', exact: true }).fill('10')
  await page.getByRole('button', { name: '근무 저장', exact: true }).click()
  await expect(page.locator('.finance-results').first().locator('.finance-metric').first()).toContainText('374만 원')
  await expect(page.getByText('사용자가 정한 월 추가 근무 한도를 초과했습니다.', { exact: true })).toBeVisible()
  await navigate(page, '홈 대시보드', isMobile)
  await expect(page.locator('.metric').first()).toContainText('374만 원')
  await page.reload()
  await expect(page.locator('.metric').first()).toContainText('374만 원')
  await navigate(page, '급여 및 근무', isMobile)
  await page.getByRole('button', { name: '월별 근무', exact: true }).click()
  await page.getByText('상세 설정 · 일별 근무 캘린더', { exact: true }).click()
  await expect(page.locator('.calendar-day.has-work')).toContainText('10h')
  await page.getByRole('button', { name: '정보 가리기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '금융정보가 가려져 있습니다' })).toBeVisible()
  await expect(page.locator('.finance-results')).toHaveCount(0)
})

test('bonus scenarios are editable and a zero payout is not invented income', async ({ page, isMobile }) => {
  await seed(page, true)
  await navigate(page, '급여 및 근무', isMobile)
  await page.getByRole('button', { name: '설정 수정', exact: true }).click()
  await page.getByRole('checkbox', { name: '직접 입력액에 추가근무 수당·성과급이 이미 포함됨 (중복 합산 방지)' }).uncheck()
  await page.getByRole('button', { name: '성과급', exact: true }).click()
  await page.getByRole('button', { name: '성과급 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '성과급 이름', exact: true }).fill('사용자 OPI')
  const basis = page.getByLabel('성과급 지급 기준', { exact: true })
  await basis.selectOption('annualPercent')
  await page.getByRole('spinbutton', { name: '지급률', exact: true }).fill('10')
  await expect(page.getByRole('dialog').locator('.input-summary')).toContainText('세전 600만 원')
  await basis.selectOption('basePercent')
  await page.getByRole('spinbutton', { name: '지급률', exact: true }).fill('50')
  await expect(page.getByRole('dialog').locator('.input-summary')).toContainText('세전 150만 원')
  await basis.selectOption('fixed')
  await expect(page.getByRole('textbox', { name: '보수적 지급액', exact: true })).toBeHidden()
  await page.getByText('상세 설정 · 지급 범위·가능성', { exact: true }).click()
  await page.getByRole('textbox', { name: '보수적 지급액', exact: true }).fill('0')
  await page.getByRole('textbox', { name: '지급액', exact: true }).fill('1000000')
  await page.getByRole('textbox', { name: '낙관적 지급액', exact: true }).fill('2000000')
  await page.getByRole('spinbutton', { name: '성과급 예상 공제율', exact: true }).fill('20')
  await page.getByRole('spinbutton', { name: '성과급 지급 가능성', exact: true }).fill('50')
  await page.getByRole('button', { name: '성과급 저장', exact: true }).click()
  await expect(page.locator('.finance-results').first().locator('.finance-metric').first()).toContainText('480만 원')
  await page.getByText('상세 설정 · 성과급 시나리오', { exact: true }).click()
  await page.getByLabel('성과급 계산 시나리오', { exact: true }).selectOption('conservative')
  await expect(page.locator('.finance-results').first().locator('.finance-metric').first()).toContainText('400만 원')
  await page.getByRole('button', { name: '사용자 OPI 삭제' }).click()
  await page.getByRole('button', { name: '취소', exact: true }).click()
  await expect(page.getByRole('cell').filter({ hasText: '사용자 OPI' })).toBeVisible()
})

test('side-income net, expense mode and actual records never double count', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '수입 및 지출', isMobile)
  await page.getByRole('button', { name: '수입원 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '항목 이름', exact: true }).fill('콘텐츠 부업')
  await page.getByRole('textbox', { name: '월 매출 또는 지급액', exact: true }).fill('500000')
  await page.getByText('상세 설정 · 기간·성장률·비용', { exact: true }).click()
  await page.getByRole('textbox', { name: '운영 비용', exact: true }).fill('100000')
  await page.getByRole('textbox', { name: '직접 입력 세금', exact: true }).fill('50000')
  await page.getByRole('spinbutton', { name: '월 투자 시간', exact: true }).fill('10')
  await page.getByRole('button', { name: '수입·지출 저장', exact: true }).click()
  await expect(page.locator('.finance-results').first().locator('.finance-metric').first()).toContainText('435만 원')
  await expect(page.getByRole('cell', { name: '3.5만 원', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '지출 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '항목 이름', exact: true }).fill('식비 계획')
  await page.getByRole('textbox', { name: '지출 금액', exact: true }).fill('300000')
  await page.getByRole('button', { name: '수입·지출 저장', exact: true }).click()
  await expect(page.locator('.finance-results').first().locator('.finance-metric').nth(1)).toContainText('200만 원')
  await page.getByLabel('생활비 계산 기준', { exact: true }).selectOption('items')
  await expect(page.locator('.finance-results').first().locator('.finance-metric').nth(1)).toContainText('30만 원')
  await page.getByRole('button', { name: '실제 거래 기록', exact: true }).click()
  await page.getByRole('button', { name: '실제 거래 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '실제 거래 금액', exact: true }).fill('999000')
  await page.getByRole('button', { name: '실제 거래 저장', exact: true }).click()
  await expect(page.locator('.compact-results').locator('.finance-metric').nth(1)).toContainText('99.9만 원')
  await expect(page.locator('.finance-results').first().locator('.finance-metric').nth(1)).toContainText('30만 원')
  await page.screenshot({ path: `test-results/cashflow-${isMobile ? 'mobile' : 'desktop'}.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('legacy v1 is migrated without overwriting the legacy original', async ({ page }) => {
  const original = createEmptyState()
  original.user.onboardingDismissed = true
  original.user.profile.monthlyTakeHome = 1230000
  const legacy = JSON.stringify({
    version: 1, updatedAt: original.updatedAt, preferences: original.preferences,
    user: { profile: original.user.profile, records: [], onboardingDismissed: true },
  })
  await page.addInitScript(text => localStorage.setItem('life-capital:v1', text), legacy)
  await page.goto('/')
  await expect(page.locator('.metric').first()).toContainText('123만 원')
  expect(await page.evaluate(() => localStorage.getItem('life-capital:v1'))).toBe(legacy)
  const current = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(current.version).toBe(4)
  expect(current.user.finance.enabled).toBe(false)
})

test('detailed payslip rules and per-item deductions are calculated rather than mocked', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '급여 및 근무', isMobile)
  await page.getByRole('button', { name: '설정 수정', exact: true }).click()
  await page.getByLabel('급여 계산 모드', { exact: true }).selectOption('detailed')
  await page.getByRole('textbox', { name: '월 기본급', exact: true }).fill('3000000')
  await page.getByText('상세 설정 · 공제 항목·통상시급·수당', { exact: true }).click()
  await page.getByLabel('월 기본 급여 공제 방식', { exact: true }).selectOption('items')
  await page.getByRole('button', { name: '기본 공제 항목 추가', exact: true }).click()
  for (const label of ['근로소득세', '지방소득세', '국민연금', '건강보험', '장기요양보험', '고용보험', '기타 공제']) {
    await page.getByRole('textbox', { name: label, exact: true }).fill(label === '근로소득세' ? '200000' : '0')
  }
  await page.getByRole('button', { name: '급여 항목 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '급여 항목 이름', exact: true }).fill('식대')
  await page.getByRole('textbox', { name: '항목 금액', exact: true }).fill('200000')
  await page.getByRole('checkbox', { name: '비과세 분류 (공제는 직접 입력)' }).check()
  await page.getByRole('button', { name: '항목 저장', exact: true }).click()
  await expect(page.locator('.finance-results').first().locator('.finance-metric').first()).toContainText('300만 원')
  await expect(page.getByRole('cell').filter({ hasText: '식대' })).toContainText('비과세 분류')
  await page.screenshot({ path: `test-results/salary-${isMobile ? 'mobile' : 'desktop'}.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
