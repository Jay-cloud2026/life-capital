import { expect, test, type Page } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'

async function start(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: '나중에 설정' }).click()
}

async function navigate(page: Page, title: string, _mobile: boolean) {
  await page.getByRole('button', { name: '더보기 메뉴 열기', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: title, exact: true }).click()
}

test('empty onboarding, real/demo separation and persistence', async ({ page, isMobile }) => {
  await start(page)
  await expect(page.getByRole('heading', { name: 'See what comes next.', exact: true })).toBeVisible()
  await expect(page.locator('.wealth-number')).toHaveText('미입력')
  await page.getByRole('button', { name: '내 정보 설정', exact: true }).click()
  await page.getByRole('textbox', { name: '월평균 실수령액', exact: true }).fill('4000000')
  await expect(page.getByRole('textbox', { name: '월평균 실수령액', exact: true })).toHaveValue('4,000,000')
  await page.getByRole('textbox', { name: '월평균 생활비', exact: true }).fill('2000000')
  await expect(page.getByRole('textbox', { name: '주식 및 금융투자', exact: true })).toBeHidden()
  await page.getByText('상세 설정 · 연봉·보유 자산·개인 정보', { exact: true }).click()
  for (const name of ['현금 및 예적금', '주식 및 금융투자', '연금 및 퇴직연금', '부동산 및 임차 보증금', '총부채']) {
    await page.getByRole('textbox', { name, exact: true }).fill(name === '현금 및 예적금' ? '10000000' : '0')
  }
  await page.getByRole('button', { name: '변경사항 저장' }).click()
  await expect(page.locator('.wealth-number')).toHaveText('1,000만 원')
  await page.getByRole('button', { name: '데모 보기', exact: true }).click()
  await expect(page.locator('.wealth-number')).toHaveText('1.85억 원')
  await page.getByRole('button', { name: '내 정보 설정', exact: true }).click()
  await page.getByRole('textbox', { name: '현금 및 예적금', exact: true }).fill('999')
  await page.getByRole('button', { name: '변경사항 저장' }).click()
  await page.getByRole('button', { name: '데모 종료', exact: true }).click()
  await expect(page.locator('.wealth-number')).toHaveText('1,000만 원')
  await page.reload()
  await expect(page.locator('.wealth-number')).toHaveText('1,000만 원')
  await navigate(page, '설정', isMobile)
  await expect(page.getByRole('heading', { name: '개인정보와 저장 방식' })).toBeVisible()
})

test('privacy, theme, keyboard dismissal and layout', async ({ page, isMobile }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await start(page)
  await page.getByRole('button', { name: '데모 보기', exact: true }).click()
  await expect(page.locator('.recharts-surface')).toBeVisible()
  await page.getByRole('button', { name: '정보 가리기', exact: true }).click()
  await expect(page.locator('.wealth-number')).toHaveText('••••')
  await expect(page.locator('.recharts-surface')).toHaveCount(0)
  await page.getByRole('button', { name: '정보 표시', exact: true }).click()
  await page.getByRole('button', { name: '화면 테마 전환' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: '내 정보 설정', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: `test-results/dashboard-${isMobile ? 'mobile' : 'desktop'}.png`, fullPage: true })
  expect(errors).toEqual([])
})

test('append-only actual records are independent of current profile', async ({ page, isMobile }) => {
  await start(page)
  await navigate(page, '실제 기록', isMobile)
  await page.getByRole('button', { name: '기록 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '기록할 총자산', exact: true }).fill('50000000')
  await page.getByRole('textbox', { name: '기록할 총부채', exact: true }).fill('10000000')
  await page.getByRole('button', { name: '기록 저장', exact: true }).click()
  await expect(page.getByRole('cell', { name: '4,000만 원', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '기록 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '기록할 총자산', exact: true }).fill('123')
  await page.getByRole('textbox', { name: '기록할 총부채', exact: true }).fill('0')
  await page.getByRole('button', { name: '기록 저장', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('기존 기록은 덮어쓰지 않습니다')
  await page.getByRole('button', { name: '닫기', exact: true }).click()
  await navigate(page, '홈 대시보드', isMobile)
  await expect(page.locator('.wealth-number')).toHaveText('미입력')
  await expect(page.locator('.recharts-surface')).toBeVisible()
})

test('backup restore requires confirmation; reset can be cancelled', async ({ page, isMobile }) => {
  await start(page)
  await navigate(page, '설정', isMobile)
  const backup = createEmptyState()
  backup.user.onboardingDismissed = true
  backup.user.profile.monthlyTakeHome = 7770000
  await page.getByLabel('백업 파일', { exact: true }).setInputFiles({
    name: 'restore.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await expect(page.getByRole('dialog')).toContainText('현재 실제 정보와 기록이 백업 내용으로 교체됩니다')
  await page.getByRole('button', { name: '복원 실행', exact: true }).click()
  await expect(page.locator('.metric').first()).toContainText('777만 원')
  await navigate(page, '설정', isMobile)
  await page.getByRole('button', { name: '초기화', exact: true }).click()
  await page.getByRole('button', { name: '취소', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.profile.monthlyTakeHome).toBe(7770000)
})

test('corrupt local data is not overwritten on load or demo', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('life-capital:v4', '{broken'))
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('원본 보호')
  await page.getByRole('button', { name: '데모 보기', exact: true }).click()
  await page.getByRole('button', { name: '화면 테마 전환' }).click()
  expect(await page.evaluate(() => localStorage.getItem('life-capital:v4'))).toBe('{broken')
})

test('download excludes demo; confirmed reset clears only application data', async ({ page, isMobile }) => {
  await start(page)
  await page.evaluate(() => localStorage.setItem('unrelated-app', 'keep'))
  await page.getByRole('button', { name: '데모 보기', exact: true }).click()
  await navigate(page, '설정', isMobile)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '실제 데이터 백업', exact: true }).click()
  const download = await downloadPromise
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk))
  const backup = JSON.parse(Buffer.concat(chunks).toString())
  expect(backup.user.profile.cash).toBeNull()
  expect(backup.user.records).toEqual([])
  await page.getByRole('button', { name: '초기화', exact: true }).click()
  await page.getByRole('button', { name: '전체 초기화', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('나의 첫 번째 재무 스페이스')
  await page.getByRole('button', { name: '나중에 설정', exact: true }).click()
  await expect(page.locator('.wealth-number')).toHaveText('미입력')
  expect(await page.evaluate(() => localStorage.getItem('unrelated-app'))).toBe('keep')
})

test('invalid restore leaves real data untouched and no third-party requests occur', async ({ page, isMobile }) => {
  const thirdPartyRequests: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).hostname !== '127.0.0.1') thirdPartyRequests.push(request.url())
  })
  await start(page)
  await navigate(page, '설정', isMobile)
  const before = await page.evaluate(() => localStorage.getItem('life-capital:v4'))
  await page.getByLabel('백업 파일', { exact: true }).setInputFiles({
    name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"version":99}'),
  })
  await expect(page.getByRole('status')).toContainText('지원하지 않는 백업 버전')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('life-capital:v4'))).toBe(before)
  expect(thirdPartyRequests).toEqual([])
})
