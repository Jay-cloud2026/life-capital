import { expect, test } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { shiftMonth } from '../src/engines/salary'
import { account, loan, projectionUser } from '../src/test/fixtures'
import { thisMonth } from '../src/components/FinanceFields'

test('registered market property reuses its asset account and funds a simulated sale', async ({ page }, info) => {
  test.setTimeout(60_000)
  const month = thisMonth()
  const tradeMonth = shiftMonth(month, -1)
  const state = createEmptyState()
  state.user = projectionUser()
  const u = state.user
  u.onboardingDismissed = true
  u.profile.monthlyTakeHome = 4_000_000
  u.profile.monthlyExpenses = 2_000_000
  u.wealth.projection = { ...u.wealth.projection, startMonth: month, cashFlowMode: 'finance' }
  u.wealth.accounts = [account({ value: 80_000_000 }), account({ id: 'legacy-home', kind: 'property', name: '기존 자산 계정', value: 250_000_000 })]
  u.wealth.loans = [loan({ name: '주택담보 테스트', firstPaymentMonth: month, balance: 12_000_000 })]
  await page.addInitScript(value => {
    if (!localStorage.getItem('life-capital:v4')) localStorage.setItem('life-capital:v4', JSON.stringify(value))
  }, state)
  let requests = 0
  await page.route('**/api/property?**', route => {
    requests++
    const url = new URL(route.request().url())
    const queryMonth = url.searchParams.get('month')
    const isTradeMonth = queryMonth === tradeMonth.replace('-', '')
    return route.fulfill({ json: {
      kind: 'trade', page: 1, region: '11680', month: queryMonth, fetchedAt: new Date().toISOString(), totalCount: isTradeMonth ? 1 : 0,
      rows: isTradeMonth ? [{ name: '테스트 실거래 아파트', neighborhood: '역삼동', lot: '1-2', area: 84, floor: 10, date: `${tradeMonth}-05`,
        price: requests === 1 ? 500_000_000 : 520_000_000, monthlyRent: null, cancelled: false }] : [],
    } })
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const label = (name: string) => page.getByLabel(name, { exact: true })
  const activate = (name: string) => page.getByText(name, { exact: true }).click()
  async function navigate(name: string) {
    await button('더보기 메뉴 열기').click()
    await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
  }
  await navigate('부동산 시장')
  await label('시·도').selectOption('서울')
  await label('시·군·구').selectOption('11680')
  await activate('기준 월 변경')
  await label('기준 계약 월').fill(tradeMonth)
  await button('거래 조회').click()
  await button('테스트 실거래 아파트').click()
  await button('관심 아파트에 저장').click()
  await button('보유 아파트로 등록').click()
  await expect(page.getByRole('dialog', { name: '보유 부동산 설정' })).toBeVisible({ timeout: 15000 })
  await label('이어 사용할 기존 부동산 계정').selectOption('legacy-home')
  await label('소유 지분').fill('50')
  await label('취득일').fill('2026-01-01')
  await label('전체 매입가').fill('400000000')
  await label('이용 형태').selectOption('monthly')
  await label('임차인에게 반환할 보증금').fill('30000000')
  await label('월 임대수입').fill('700000')
  await activate('상세 설정 · 연결 대출·비용·가격 상승률')
  await page.getByRole('checkbox', { name: '주택담보 테스트 연결' }).check()
  await label('월 유지비').fill('100000')
  await label('예상 매도 세금').fill('2000000')
  await label('예상 매도 중개·거래비용').fill('1000000')
  await button('보유 부동산 저장').click()
  await expect(page.locator('.owned-card')).toContainText('동일 면적 거래 중앙값')
  await button('실거래로 시세 갱신').click()
  await label('비교 계약 기간').selectOption('1')
  await label('비교 기준 계약 월').fill(tradeMonth)
  await button('최근 자료 갱신').click()
  await expect(page.getByRole('dialog').locator('.input-summary')).toContainText('5.2억 원')
  await button('이 추정 시세 적용').click()
  await button('보유 부동산 저장').click()
  await expect(page.locator('.owned-card')).toContainText('2.6억 원')
  await page.screenshot({ path: info.outputPath('owned-properties.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth))

  await navigate('자산 및 투자')
  const propertyAsset = page.getByRole('row').filter({ hasText: '테스트 실거래 아파트' })
  await expect(propertyAsset).toHaveCount(1)
  await expect(propertyAsset).toContainText('2.6억 원')
  await navigate('수입 및 지출')
  await activate('대출·주거·자산 이체 내역')
  await expect(page.getByText(/보유 부동산 월 임대료 70만 원 · 보유세 및 유지비 10만 원/)).toBeVisible()
  await navigate('주택 구매 시뮬레이션')
  await button('주거 전략 추가').click()
  await label('주거 전략 이름').fill('보유 주택 매도 계획')
  await button('주거 전략 저장').click()
  await button('주거 거래 추가').click()
  await label('주거 거래 종류').selectOption('sell')
  await expect(label('매도·반환 대상 자산')).toHaveValue('legacy-home')
  await button('주거 거래 저장').click()
  await activate('상세 설정 · 매도 후 실제 확보 예상 자금')
  await expect(page.getByText(/보유 주택 매도 계획 · .*테스트 실거래 아파트/)).toContainText('2.15억 원')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.wealth.accounts).toHaveLength(2)
  expect(stored.user.wealth.loans[0].balance).toBe(12_000_000)
  expect(stored.user.simulation.housing.apartments).toHaveLength(1)
})
