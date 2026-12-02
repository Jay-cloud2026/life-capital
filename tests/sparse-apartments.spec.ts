import { expect, test } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { account, projectionUser } from '../src/test/fixtures'

test('a rental-only result can find an older exact sale and explicitly adopt a newer one', async ({ page }) => {
  const state = createEmptyState()
  state.user = projectionUser()
  state.user.onboardingDismissed = true
  state.user.wealth.projection.startMonth = '2026-12'
  state.user.profile.personal = { residence: '서울', markets: ['11680'], marital: 'single', children: '0', latestBirth: '', homes: '0', firstHome: 'yes' }
  await page.clock.install({ time: new Date('2026-12-02T12:00:00+09:00') })
  await page.addInitScript(value => localStorage.setItem('life-capital:v4', JSON.stringify(value)), state)
  let newer = false
  await page.route('**/api/property?**', route => {
    const query = new URL(route.request().url()).searchParams
    const kind = query.get('kind')
    const month = query.get('month')!
    const value = kind === 'rent' || month === '202610' || newer && month === '202611'
    return route.fulfill({ json: {
      kind, month, region: query.get('region'), page: 1, totalCount: value ? 1 : 0, fetchedAt: new Date().toISOString(),
      rows: value ? [{ name: '과거거래아파트', neighborhood: '역삼동', lot: '1', area: 59, floor: 4,
        date: `${month.slice(0, 4)}-${month.slice(4)}-01`, price: kind === 'rent' ? 240_000_000 : newer ? 480_000_000 : 450_000_000,
        monthlyRent: kind === 'rent' ? 0 : null, cancelled: false }] : [],
    } })
  })
  await page.goto('./')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('더보기 메뉴 열기').click()
  await page.getByRole('navigation').getByRole('button', { name: '부동산 시장', exact: true }).click()
  await button('전세').click()
  await button('거래 조회').click()
  await page.getByLabel('아파트 단지명 검색').fill('과거거래아파트')
  await button('과거거래아파트 단지 등록').click()
  await button('이 단지의 구매가격 선택').click()
  await expect(page.getByText(/예상 매매가격.*4\.5억 원/)).toBeVisible({ timeout: 12_000 })
  newer = true
  await button('최근 매매 확인').click()
  await expect(page.getByText(/새로 확인한 동일 단지·면적 실거래/)).toBeVisible({ timeout: 12_000 })
  await expect(page.getByText(/예상 매매가격.*4\.5억 원/)).toBeVisible()
  await button('동일 단지·면적 실거래 사용').click()
  await expect(page.getByText(/예상 매매가격.*4\.8억 원/)).toBeVisible()
})

test('a presale plan can be registered and simulated when the public endpoint fails', async ({ page }) => {
  const state = createEmptyState()
  state.user = projectionUser()
  state.user.onboardingDismissed = true
  state.user.wealth.accounts = [account({ value: 500_000_000 })]
  state.user.wealth.projection.startMonth = '2026-12'
  state.user.profile.personal = { residence: '서울', markets: ['11680'], marital: 'single', children: '0', latestBirth: '', homes: '0', firstHome: 'yes' }
  await page.clock.setFixedTime(new Date('2026-12-02T12:00:00+09:00'))
  await page.addInitScript(value => localStorage.setItem('life-capital:v4', JSON.stringify(value)), state)
  await page.route('**/api/property?**', route => route.fulfill({ status: 502, json: { error: 'test outage' } }))
  await page.goto('./')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByLabel(name, { exact: true })
  await button('더보기 메뉴 열기').click()
  await page.getByRole('navigation').getByRole('button', { name: '부동산 시장', exact: true }).click()
  await button('거래 조회').click()
  await expect(page.getByRole('alert')).toContainText('거래 자료를 더 가져오지 못했습니다.')
  await page.getByText('거래 없이 단지 찾기·등록', { exact: true }).click()
  await button('가격 없이 관심 아파트 등록').click()
  await field('등록할 단지명').fill('입주예정테스트')
  await field('등록할 전용면적').fill('59')
  await button('관심 아파트 저장').click()
  await button('이 단지의 구매가격 선택').click()
  await expect(page.getByRole('heading', { name: '은행에서 집 담보로 빌리기' })).toBeVisible()
  await expect(page.getByText(/아직 사용할 매매가격이 없어요/)).toBeVisible()
  await field('직접 입력할 가격 종류').selectOption('presale')
  await field('가상 구매할 가격').fill('400000000')
  await button('이 가격을 구매 계획에 사용').click()
  await field('개인이 일반 아파트를 계약으로 사는 건가요? (상속·증여 제외)').selectOption('yes')
  await field('가상 계획에 사용할 대출').selectOption('cash')
  await button('시뮬레이션 실행').click()
  await expect(page.getByText('현재 입력 기준으로 구매 자금이 충분해요.')).toBeVisible()
  await button('결과를 전략으로 저장').click()
  await expect(button('미래 자산 보기')).toBeVisible()
  const housing = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!).user.simulation.housing)
  expect(housing.apartments[0].prices).toEqual([])
  expect(housing.strategies[0].transactions[0].priceBasis).toMatchObject({ kind: 'presale', price: 400_000_000 })
})
