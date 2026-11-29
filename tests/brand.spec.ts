import { expect, test } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'

test('AFTR. identity, metadata and prior storage survive rebranding', async ({ page, isMobile }) => {
  const state = createEmptyState()
  state.user.onboardingDismissed = true
  state.user.profile.cash = 12345678
  state.user.profile.investments = 0
  state.user.profile.pension = 0
  state.user.profile.realEstate = 0
  state.user.profile.debt = 0
  await page.addInitScript(value => {
    if (!localStorage.getItem('life-capital:v4')) localStorage.setItem('life-capital:v4', JSON.stringify(value))
  }, state)
  await page.goto('/')
  await expect(page).toHaveTitle('AFTR. — See what comes next.')
  await expect(page.locator('meta[name=application-name]')).toHaveAttribute('content', 'AFTR.')
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute('content', 'AFTR.')
  await expect(page.getByRole('heading', { name: 'See what comes next.', exact: true })).toBeVisible()
  await expect(page.locator('.hero-korean')).toHaveText('오늘의 선택, 내일의 자산.')
  await expect(page.locator('.hero-description')).toContainText('아직 오지 않은 내일을 시뮬레이션하세요.')
  await expect(page.locator('.wealth-number')).toContainText('1,234.6만 원')
  await expect(page.getByRole('link', { name: 'AFTR. 홈으로', exact: true })).toBeVisible()
  if (isMobile) await page.getByRole('button', { name: '더보기 메뉴 열기', exact: true }).click()
  await expect(page.getByRole('link', { name: 'AFTR. 홈', exact: true })).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: '설정', exact: true }).click()
  await expect(page.locator('.brand-about')).toContainText('애프터(After)')
  await expect(page.locator('body')).not.toContainText('LIFE CAPITAL')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '실제 데이터 백업', exact: true }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^aftr-.*\.backup\.json$/)
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.profile.cash).toBe(12345678)
  await page.reload()
  await expect(page.locator('.wealth-number')).toContainText('1,234.6만 원')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
