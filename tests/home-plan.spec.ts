import { expect, test } from '@playwright/test'
import { shiftMonth } from '../src/engines/salary'
import { policyCheckedOn } from '../src/engines/housingPolicy'
import { createEmptyState } from '../src/domain/defaults'
import { account, projectionUser } from '../src/test/fixtures'

test('a new user goes from profile to apartment, loan, tax and a future plan', async ({ page }, info) => {
  const month = shiftMonth(policyCheckedOn.slice(0, 7), -1)
  await page.clock.setFixedTime(new Date(`${policyCheckedOn}T12:00:00+09:00`))
  await page.route('**/api/property?**', route => {
    const query = new URL(route.request().url()).searchParams
    expect(query.get('month')).toBe(month.replace('-', ''))
    expect(query.get('region')).toBe('11680')
    return route.fulfill({ json: {
      kind: 'trade', region: '11680', month: month.replace('-', ''), page: 1, totalCount: 1,
      fetchedAt: `${policyCheckedOn}T00:00:00Z`,
      rows: [{ name: '처음살집', neighborhood: '역삼동', lot: '22', area: 59, floor: 7,
        date: `${month}-02`, price: 450_000_000, cancelled: false, monthlyRent: null }],
    } })
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const label = (name: string) => page.getByLabel(name, { exact: true })
  const navigate = async (name: string) => {
    await button('더보기 메뉴 열기').click()
    await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
  }
  await expect(label('만 나이')).toBeVisible()
  await page.screenshot({ path: info.outputPath('after-profile.png') })
  await label('만 나이').selectOption('33')
  await label('지금 사는 지역').selectOption('서울')
  await label('결혼 상태').selectOption('single')
  await label('자녀 수').selectOption('0')
  await label('함께 사는 가족이 가진 집').selectOption('0')
  await label('가족 모두 처음 사는 집인가요?').selectOption('yes')
  await label('관심 지역 검색').fill('서울 강남')
  await button('서울 강남구 추가').click()
  await label('관심 지역 검색').fill('서울 서초')
  await button('서울 서초구 추가').click()
  await label('지금 바로 쓸 수 있는 입출금 잔액').fill('320000000')
  await label('계약 연봉').fill('60000000')
  await label('월평균 실수령액').fill('4000000')
  await label('월평균 생활비').fill('1500000')
  await label('총부채').fill('0')
  await button('내 대시보드 시작').click()
  await navigate('부동산 시장')
  await expect(label('시·군·구')).toHaveValue('11680')
  await expect(page.getByRole('group', { name: '내 관심 지역' })).toContainText('서울 서초구')
  await button('거래 조회').click()
  await button('처음살집 관심 아파트에 저장').click()
  await navigate('주택 구매 시뮬레이션')
  await expect(label('구매할 아파트')).toContainText('처음살집')
  await expect(page.getByText('공시 기본 금리 연 5.2% · 30년')).toBeVisible()
  await expect(label('LTV 가정')).toBeHidden()
  await label('개인이 일반 아파트를 계약으로 사는 건가요? (상속·증여 제외)').selectOption('yes')
  await expect(page.getByText('예상 취득 관련 세금', { exact: false })).toBeVisible()
  await expect(button('이 계획을 미래 자산에 적용')).toBeEnabled()
  await page.screenshot({ path: info.outputPath('after-plan.png'), fullPage: true })
  await button('이 계획을 미래 자산에 적용').click()
  await button('미래 자산 보기').click()
  await expect(page.locator('.finance-results').first()).toBeVisible()
  await page.screenshot({ path: info.outputPath('after-forecast.png') })
  const actual = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!).user)
  expect(actual.wealth.accounts.map((account: { value: number }) => account.value)).toEqual([320_000_000])
  expect(actual.wealth.loans).toEqual([])
  expect(actual.simulation.housing.strategies[0].transactions[0]).toMatchObject({ price: 450_000_000, costs: 6_750_000 })
  expect(actual.simulation.housing.activeStrategyId).toBe(actual.simulation.housing.strategies[0].id)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('a registered home supplies the sale price, buying price and share without entering them again', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date(`${policyCheckedOn}T12:00:00+09:00`))
  const state = createEmptyState()
  state.user = projectionUser()
  state.user.onboardingDismissed = true
  state.user.profile.personal = { residence: '서울', markets: ['11680'], marital: 'single', children: '0', latestBirth: '', homes: '1', firstHome: 'no' }
  state.user.wealth.projection.startMonth = '2026-12'
  state.user.wealth.accounts.push(account({
    id: 'known-home', name: '등록해 둔 우리 집', kind: 'property', liquid: false, housingEligible: false, value: 400_000_000,
    ownedProperty: {
      address: '서울 강남구 역삼동 10', area: 84, sharePercent: 50, purchasePrice: 500_000_000, currentPrice: 800_000_000,
      priceUpdatedAt: `${policyCheckedOn}T00:00:00Z`, acquiredOn: '2020-01-01', unitLabel: '', estimate: null,
      market: { region: '11680', neighborhood: '역삼동', lot: '10', name: '등록해 둔 우리 집' },
      occupancy: 'owner', tenantDeposit: 0, monthlyRent: 0, leaseEndMonth: null, acquisitionTax: 5_000_000,
      acquisitionBrokerage: 0, annualHoldingTax: 0, monthlyMaintenance: 0, saleTax: 3_000_000, saleCosts: 1_000_000, loanIds: [],
    },
  }))
  await page.addInitScript(value => { if (!localStorage.getItem('life-capital:v4')) localStorage.setItem('life-capital:v4', JSON.stringify(value)) }, state)
  await page.goto('/')
  await page.getByRole('button', { name: '내 집 계획 시작', exact: true }).click()
  await page.getByLabel('팔 집 선택', { exact: true }).selectOption('known-home')
  await expect(page.getByText(/내 지분 50% · 현재 평가 8억 원/)).toBeVisible()
  await page.getByLabel('한국에 사는 가족의 일반 매매인가요? (상속·증여·입주권·임대 특례 없음)', { exact: true }).selectOption('yes')
  await expect(page.getByText('예상 매도 세금', { exact: false })).toHaveCount(0)
  await page.getByLabel('이 집에 실제로 산 기간', { exact: true }).selectOption('3')
  await expect(page.getByText(/예상 매도 세금 0원/)).toBeVisible()
  await page.screenshot({ path: info.outputPath('after-sale.png'), fullPage: true })
  await page.getByRole('button', { name: '매도만 미래 자산에 적용', exact: true }).click()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!).user)
  expect(saved.wealth.accounts[1].ownedProperty.saleTax).toBe(3_000_000)
  expect(saved.simulation.housing.strategies[0].transactions[0]).toMatchObject({ kind: 'sell', accountId: 'known-home', price: 400_000_000, costs: 1_000_000, saleTax: 0 })
})
