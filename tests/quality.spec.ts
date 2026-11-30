import { expect, test } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'

test('responsive navigation stays usable at narrow widths and at the bottom of the page', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  await page.getByRole('button', { name: '나중에 설정', exact: true }).click()
  const quick = page.getByRole('navigation', { name: '모바일 빠른 메뉴' })
  if (!isMobile) {
    await expect(quick).toHaveCount(0)
    const sidebar = page.locator('.sidebar')
    await expect(sidebar).toBeVisible()
    await expect(page.getByRole('navigation', { name: '핵심 메뉴' }).getByRole('button')).toHaveCount(5)
    await expect(page.getByRole('navigation', { name: '전체 메뉴' })).toHaveCount(0)
    expect((await sidebar.boundingBox())?.x).toBe(0)
    return
  }

  await expect(quick).toBeVisible()
  await expect(quick.getByRole('button', { name: '홈', exact: true })).toHaveAttribute('aria-current', 'page')
  const bottom = (await quick.boundingBox())!
  expect(bottom.y + bottom.height).toBeCloseTo(640, 0)
  expect((await quick.getByRole('button', { name: '재무', exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  expect((await page.locator('.page-footer').boundingBox())!.y + (await page.locator('.page-footer').boundingBox())!.height).toBeLessThan(bottom.y)
  await quick.getByRole('button', { name: '부동산', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('부동산 시장')
  await expect(quick.getByRole('button', { name: '부동산', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByLabel('지역명 검색', { exact: true })).toHaveCSS('font-size', '16px')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const more = quick.getByRole('button', { name: '더보기 메뉴 열기', exact: true })
  await more.click()
  const menu = page.getByRole('dialog', { name: '전체 메뉴' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('button', { name: '메뉴 닫기', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await more.click()
  await menu.getByRole('button', { name: '설정', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('설정')
  await expect(menu).toHaveCount(0)
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(quick).toBeVisible()
  await expect(page.locator('.sidebar')).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(844)
})

test('every menu renders without client errors or third-party requests', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 640 })
  const errors: string[] = []; const external: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => { if (!['127.0.0.1', 'localhost'].includes(new URL(request.url()).hostname)) external.push(request.url()) })
  await page.goto('/')
  await page.getByRole('button', { name: '나중에 설정', exact: true }).click()
  await page.getByRole('button', { name: '데모 보기', exact: true }).click()
  for (const title of ['급여 및 근무', '수입 및 지출', '자산 및 투자', '대출 및 부채', '부동산 시장', '관심 아파트', '주택 구매 시뮬레이션', '미래 자산', '시나리오 비교', '목표 자산', '인생 타임라인', '경제적 자유', '실제 기록', '설정']) {
    await page.getByRole('button', { name: '더보기 메뉴 열기', exact: true }).click()
    await page.getByRole('navigation').getByRole('button', { name: title, exact: true }).click()
    await expect(page.locator('.page-heading h1')).toHaveText(title)
    if (title === '부동산 시장') await expect(page.locator('.market-workspace')).toBeVisible()
    else if (!['실제 기록', '설정'].includes(title)) await expect(page.locator('.finance-workspace').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), title).toBe(true)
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
