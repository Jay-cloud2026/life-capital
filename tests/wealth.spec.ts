import { expect, test, type Page } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { account } from '../src/test/fixtures'
import { thisMonth } from '../src/components/FinanceFields'

async function navigate(page: Page, title: string, _mobile: boolean) {
  await page.getByRole('button', { name: '더보기 메뉴 열기', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: title, exact: true }).click()
}
async function seed(page: Page, ready = false) {
  const state = createEmptyState()
  state.user.onboardingDismissed = true
  state.user.profile = {
    ...state.user.profile, monthlyTakeHome: 2000000, monthlyExpenses: 1000000,
    cash: 100000000, investments: 0, pension: 0, realEstate: 0, debt: 0,
  }
  if (ready) {
    state.user.wealth.useAccounts = true
    state.user.wealth.accounts = [
      account({ value: 2000000 }),
      account({ id: 'etf', name: 'ETF', kind: 'investment', monthlyContribution: 100000 }),
    ]
  }
  await page.addInitScript(value => {
    if (!localStorage.getItem('life-capital:v4')) localStorage.setItem('life-capital:v4', JSON.stringify(value))
  }, state)
  await page.goto('/')
}

test('accounts replace summaries and a transfer preserves total wealth', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '자산 및 투자', isMobile)
  await page.getByRole('button', { name: '자산 계정 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '자산 계정 이름', exact: true }).fill('생활 계좌')
  await page.getByRole('textbox', { name: '현재 평가액', exact: true }).fill('1000000')
  await page.getByRole('button', { name: '자산 저장', exact: true }).click()
  await page.getByRole('button', { name: '자산 계정 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '자산 계정 이름', exact: true }).fill('ETF 계정')
  await page.getByLabel('자산 종류', { exact: true }).selectOption('investment')
  await page.getByRole('textbox', { name: '현재 평가액', exact: true }).fill('0')
  await page.getByRole('button', { name: '자산 저장', exact: true }).click()
  await page.getByRole('checkbox', { name: '등록한 자산 계정으로 홈·미래 자산 계산 (기본 정보 요약을 대체)' }).check()
  await page.getByRole('button', { name: '계정 간 이체', exact: true }).click()
  await page.getByRole('textbox', { name: '이체 금액', exact: true }).fill('200000')
  await page.getByRole('button', { name: '이체 반영', exact: true }).click()
  await expect(page.getByRole('cell', { name: '80만 원', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '20만 원', exact: true })).toBeVisible()
  await navigate(page, '홈 대시보드', isMobile)
  await expect(page.locator('.wealth-number')).toHaveText('100만 원')
  await page.reload()
  await expect(page.locator('.wealth-number')).toHaveText('100만 원')
})

test('zero-rate loan and monthly projection preserve principal accounting', async ({ page, isMobile }) => {
  await seed(page, true)
  await navigate(page, '대출 및 부채', isMobile)
  await page.getByRole('button', { name: '대출 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '대출 이름', exact: true }).fill('무이자 대출')
  await page.getByRole('textbox', { name: '현재 대출 잔액', exact: true }).fill('1200000')
  await page.getByRole('spinbutton', { name: '남은 대출 기간', exact: true }).fill('12')
  await page.getByRole('spinbutton', { name: '대출 연 금리', exact: true }).fill('0')
  await page.getByRole('button', { name: '대출 저장', exact: true }).click()
  await page.getByRole('checkbox', { name: '등록한 대출로 홈·미래 자산의 부채 계산 (기본 정보 총부채를 대체)' }).check()
  await expect(page.locator('.loan-highlights').first()).toContainText('10만 원')
  await expect(page.locator('.finance-results').first().locator('.finance-metric').nth(1)).toContainText('0원')
  await navigate(page, '미래 자산', isMobile)
  await expect(page.getByRole('button', { name: '설정 완료', exact: true })).toBeVisible()
  await page.getByText('상세 설정 · 물가·생활비·유지 현금', { exact: true }).click()
  await page.getByText('상세 설정 · 급여 상승률', { exact: true }).click()
  await page.getByRole('spinbutton', { name: '시뮬레이션 기간', exact: true }).fill('12')
  for (const name of ['연 물가상승률', '연 기본 급여 상승률', '연 기본 생활비 상승률']) {
    await page.getByRole('spinbutton', { name, exact: true }).fill('0')
  }
  await page.getByRole('textbox', { name: '추가상환·투자 전 유지할 현금', exact: true }).fill('0')
  await expect(page.locator('.finance-results').first().locator('.finance-metric').first()).toContainText('1,280만 원')
  await page.getByRole('button', { name: '설정 완료', exact: true }).click()
  await expect(page.getByRole('spinbutton', { name: '시뮬레이션 기간', exact: true })).toHaveCount(0)
  await expect(page.locator('.settings-summary')).toContainText('1,280만 원')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: '월별', exact: true }).click()
  const first = page.locator('tbody tr').first()
  await expect(first).toContainText(thisMonth())
  await expect(first).toContainText('180만 원')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '월별 결과 CSV', exact: true }).click()
  expect((await downloadPromise).suggestedFilename()).toContain('projection')
  await page.screenshot({ path: `test-results/projection-${isMobile ? 'mobile' : 'desktop'}.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('cash deficit stops predictions instead of selling a pension or inventing cash', async ({ page, isMobile }) => {
  const state = createEmptyState()
  state.user.onboardingDismissed = true
  state.user.profile.monthlyTakeHome = 0; state.user.profile.monthlyExpenses = 100000
  state.user.profile.debt = 0
  state.user.wealth.useAccounts = true
  state.user.wealth.accounts = [account(), account({ id: 'pension', name: '잠긴 연금', kind: 'pension', value: 100000000, liquid: false })]
  state.user.wealth.projection = { ...state.user.wealth.projection, months: 600, inflationPercent: 0, salaryGrowthPercent: 0, expenseGrowthPercent: 0, cashReserve: 0 }
  await page.addInitScript(value => localStorage.setItem('life-capital:v4', JSON.stringify(value)), state)
  await page.goto('/')
  await navigate(page, '미래 자산', isMobile)
  await expect(page.getByRole('alert')).toContainText('현금 부족으로 계산을 중단했습니다')
  await expect(page.getByRole('alert')).toContainText('10만 원')
  await expect(page.locator('.finance-results').first()).toContainText('완료 0 / 요청 600개월')
  await expect(page.getByRole('button', { name: '월별 결과 CSV', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: '정보 가리기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '금융정보가 가려져 있습니다' })).toBeVisible()
  await expect(page.locator('.recharts-surface')).toHaveCount(0)
})

test('v2 finance is migrated intact, and current backup includes asset settings but no demo', async ({ page, isMobile }) => {
  const state = createEmptyState()
  state.user.onboardingDismissed = true
  state.user.finance.salary.ordinaryHourly = 12345
  const { wealth: _wealth, ...user } = state.user
  const original = JSON.stringify({ ...state, version: 2, user })
  await page.addInitScript(text => localStorage.setItem('life-capital:v2', text), original)
  await page.goto('/')
  expect(await page.evaluate(() => localStorage.getItem('life-capital:v2'))).toBe(original)
  const current = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(current.version).toBe(4)
  expect(current.user.finance.salary.ordinaryHourly).toBe(12345)
  expect(current.user.wealth.accounts).toEqual([])
  await page.getByRole('button', { name: '데모 보기', exact: true }).click()
  await navigate(page, '설정', isMobile)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '실제 데이터 백업', exact: true }).click()
  const stream = await (await pending).createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk))
  const backup = JSON.parse(Buffer.concat(chunks).toString())
  expect(backup.user.wealth.accounts).toEqual([])
  expect(backup.user.finance.salary.ordinaryHourly).toBe(12345)
})
