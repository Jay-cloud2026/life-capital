import { expect, test } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'

test('every menu renders without client errors or third-party requests', async ({ page, isMobile }) => {
  const errors: string[] = []; const external: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => { if (!['127.0.0.1', 'localhost'].includes(new URL(request.url()).hostname)) external.push(request.url()) })
  await page.goto('/')
  await page.getByRole('button', { name: '나중에 설정', exact: true }).click()
  await page.getByRole('button', { name: '데모 보기', exact: true }).click()
  for (const title of ['급여 및 근무', '수입 및 지출', '자산 및 투자', '대출 및 부채', '부동산 시장', '관심 아파트', '주택 구매 시뮬레이션', '미래 자산', '시나리오 비교', '목표 자산', '인생 타임라인', '경제적 자유', '실제 기록', '설정']) {
    if (isMobile) await page.getByRole('button', { name: '메뉴 열기' }).click()
    await page.getByRole('navigation').getByRole('button', { name: title, exact: true }).click()
    await expect(page.locator('.page-heading h1')).toHaveText(title)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  expect(errors).toEqual([])
  expect(external).toEqual([])
})
test('cross-tab edits stop stale autosaves rather than silently overwriting the other tab', async ({ page, context }) => {
  const state = createEmptyState(); state.user.onboardingDismissed = true
  await page.addInitScript(value => { if (!localStorage.getItem('life-capital:v4')) localStorage.setItem('life-capital:v4', JSON.stringify(value)) }, state)
  await page.goto('/')
  await expect(page.locator('.page-heading h1')).toHaveAccessibleName('See what comes next.')
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.locator('.page-heading h1')).toHaveAccessibleName('See what comes next.')
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('life-capital:v4')!)
    state.user.profile.monthlyTakeHome = 3210000
    state.updatedAt = new Date().toISOString()
    localStorage.setItem('life-capital:v4', JSON.stringify(state))
  })
  await expect(other.getByRole('alert')).toContainText('다른 탭에서 저장 데이터가 변경')
  await other.getByRole('button', { name: '화면 테마 전환', exact: true }).click()
  expect(await other.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!).user.profile.monthlyTakeHome)).toBe(3210000)
  await other.close()
})
