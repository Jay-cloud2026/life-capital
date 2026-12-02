import { expect, test, type Page } from '@playwright/test'
import { createEmptyState } from '../src/domain/defaults'
import { projectionUser } from '../src/test/fixtures'
import { thisMonth } from '../src/components/FinanceFields'
import { readFile } from 'node:fs/promises'
import { captureBase, createSnapshot } from '../src/engines/scenario'
import { shiftMonth } from '../src/engines/salary'
import { officialSaleSource } from '../src/domain/propertyMarket'

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

async function seed(page: Page, savedProperty = false) {
  const state = createEmptyState(); state.user = projectionUser(); state.user.onboardingDismissed = true
  state.user.wealth.accounts[0].value = 10000000
  state.user.finance.salary.ordinaryHourly = 10000
  state.user.finance.salary.extraDeductionPercent = 0
  state.user.finance.salary.workTypes[0].premiumPercent = 0
  state.user.wealth.projection.startMonth = thisMonth()
  if (savedProperty) state.user.simulation.housing.apartments.push({
    id: 'saved-apartment', name: '검증용 아파트', address: '테스트 주소', area: 84,
    dataKind: 'official', updatedAt: new Date().toISOString(),
    prices: [{ id: 'point', date: '2026-01-01', price: 6000000, source: officialSaleSource, cancelled: false }],
    lowGrowth: 0, baseGrowth: 2, highGrowth: 4,
  })
  await page.addInitScript(value => { if (!localStorage.getItem('life-capital:v4')) localStorage.setItem('life-capital:v4', JSON.stringify(value)) }, state)
  await page.goto('/')
}
async function navigate(page: Page, title: string, _mobile: boolean) {
  await page.getByRole('button', { name: '더보기 메뉴 열기', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: title, exact: true }).click()
}
test('a housing purchase plan transforms cash into property without changing actual accounts', async ({ page, isMobile }) => {
  await seed(page, true)
  await navigate(page, '주택 구매 시뮬레이션', isMobile)
  await page.getByRole('button', { name: '주거 전략 추가', exact: true }).click()
  await page.getByRole('textbox', { name: '주거 전략 이름', exact: true }).fill('가상 매수')
  await page.getByRole('button', { name: '주거 전략 저장', exact: true }).click()
  await page.getByRole('button', { name: '주거 거래 추가', exact: true }).click()
  await page.getByText('관심 아파트에 선택한 구매가격 사용', { exact: true }).click()
  await page.getByLabel('가져올 관심 아파트 구매가격').selectOption('saved-apartment')
  await expect(page.getByRole('textbox', { name: '매수 가격·보증금', exact: true })).toHaveValue('6,000,000')
  await page.getByRole('button', { name: '주거 거래 저장', exact: true }).click()
  await page.getByLabel('미래 자산에 적용할 주거 전략', { exact: true }).selectOption({ label: '가상 매수' })
  await navigate(page, '미래 자산', isMobile)
  await expect(page.getByText('적용한 주거 전략:', { exact: false })).toContainText('가상 매수')
  await expect(page.locator('.finance-results').first().locator('.finance-metric').nth(2)).toContainText('400만 원')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.wealth.accounts[0].value).toBe(10000000)
  expect(stored.user.wealth.accounts).toHaveLength(1)
  expect(stored.user.simulation.housing.strategies[0].transactions[0].priceBasis).toMatchObject({ kind: 'trade', price: 6_000_000 })
})
test('the probability worker produces reproducible zero-volatility results from explicit inputs', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '경제적 자유', isMobile)
  await page.getByRole('button', { name: '확률 경로', exact: true }).click()
  await page.getByRole('spinbutton', { name: '확률 경로 수', exact: true }).fill('20')
  for (const name of ['금융투자·연금 연 변동성', '부동산 연 변동성', '금융·부동산 로그수익 상관계수', '변동 대출 금리 수준 표준편차', '금리 충격 월 지속계수']) await page.getByRole('spinbutton', { name, exact: true }).fill('0')
  await page.getByRole('button', { name: '확률 시뮬레이션 실행', exact: true }).click()
  await expect(page.locator('.finance-results').first().locator('.finance-metric').nth(1)).toContainText('1,000만 원')
  await expect(page.getByText('20 / 20', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('dated tax estimates do not replace actual payroll deductions', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '급여 및 근무', isMobile)
  await page.getByLabel('급여 계산 월', { exact: true }).fill('2026-07')
  await page.getByText('상세 설정 · 세금·원천징수·부양가족', { exact: true }).click()
  await page.getByRole('textbox', { name: '연간 총급여 (비과세 제외)', exact: true }).fill('50000000')
  await page.getByRole('textbox', { name: '연간 소득공제 합계 (근로소득공제 제외)', exact: true }).fill('0')
  await page.getByRole('textbox', { name: '연간 기타 세액공제 합계 (근로소득세액공제 제외)', exact: true }).fill('0')
  await page.getByRole('textbox', { name: '신고된 국민연금 기준소득월액', exact: true }).fill('10000000')
  await page.getByRole('textbox', { name: '신고된 건강보험 보수월액', exact: true }).fill('3000000')
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '2026 세금·직장 보험료 추정', exact: true }) })
  await expect(panel.locator('.finance-metric').nth(1)).toContainText('31.3만 원')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.finance.salary.monthlyDeductions).toBeNull()
  await page.getByLabel('급여 계산 월', { exact: true }).fill('2027-01')
  await expect(panel.getByRole('alert')).toContainText('2026년')
})

test('work allocation stays within entered capacity and does not create work records', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '급여 및 근무', isMobile)
  await page.getByRole('button', { name: '근무 전략', exact: true }).click()
  // Seed fixture contains one type with entered hourly pay.
  await page.getByLabel('근무 자동 배분 목적', { exact: true }).selectOption('max')
  await page.getByRole('spinbutton', { name: '새로 배분할 총 시간 한도', exact: true }).fill('2')
  const capacity = page.getByRole('spinbutton', { name: /배분 가능 시간$/ }).first()
  await capacity.fill('1')
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '근무 유형 자동 배분', exact: true }) })
  await expect(panel.locator('.solver-result')).toContainText('1.00시간')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.finance.salary.workEntries).toHaveLength(0)
})

test('shared purpose withdrawals use one budget in a cancellable worker', async ({ page, isMobile }) => {
  const state = createEmptyState(); state.user = projectionUser(); state.user.onboardingDismissed = true
  state.user.wealth.accounts[0].value = 100
  state.user.simulation.goals = ['a', 'b'].map((id, i) => ({ id, name: id, target: 100, targetMonth: `2026-0${i + 1}`, basis: 'nominal', maxMonthlyIncome: 100, priority: i + 1 }))
  await page.addInitScript(value => localStorage.setItem('life-capital:v4', JSON.stringify(value)), state)
  await page.goto('/')
  await navigate(page, '목표 자산', isMobile)
  await page.getByRole('textbox', { name: '모든 목적을 위한 공유 월 추가 세후 수입 한도', exact: true }).fill('100')
  await page.getByRole('checkbox', { name: '모든 등록 목표를 목적 월에 실제 소비·출금하는 비교 가정에 동의', exact: true }).check()
  await page.getByRole('button', { name: '공유 예산 역산', exact: true }).click()
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '여러 목적 출금 · 공유 예산 역산', exact: true }) })
  await expect(panel.locator('.notice[role="status"]')).toContainText('최소 고정 추가 세후 수입')
  await expect(panel.locator('.loan-highlights > div').first()).toContainText('50원')
})

test('spouse backup is consented session-only and does not overwrite the current user', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '경제적 자유', isMobile)
  await page.getByRole('button', { name: '배우자 합산', exact: true }).click()
  await expect(page.getByRole('button', { name: '배우자 비교용 백업 불러오기', exact: true })).toBeDisabled()
  await page.getByRole('checkbox', { name: '배우자의 동의를 받았고 공동 자산·공동 생활비를 두 사람에게 중복 기록하지 않았습니다', exact: true }).check()
  const state = createEmptyState(); state.user = projectionUser()
  state.user.wealth.accounts[0].value = 10000000; state.user.wealth.projection.startMonth = thisMonth()
  await page.getByLabel('배우자 비교용 JSON 백업', { exact: true }).setInputFiles({ name: 'partner.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(state)) })
  await expect(page.locator('.finance-metric').first()).toContainText('2,000만 원')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.wealth.accounts[0].value).toBe(10000000)
  expect(stored.user.simulation).not.toHaveProperty('partner')
  await page.getByRole('button', { name: '배우자 비교 정보 제거', exact: true }).click()
  await expect(page.locator('.finance-metric')).toHaveCount(0)
})

test('official property viewer sends only public query fields and leaves asset records unchanged', async ({ page, isMobile }) => {
  await seed(page)
  await page.route('http://127.0.0.1:8787/api/property?**', async route => {
    const url = new URL(route.request().url())
    expect([...url.searchParams.keys()].sort()).toEqual(['kind', 'month', 'page', 'region'])
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      fetchedAt: new Date().toISOString(), kind: 'trade', region: '11680', month: '202611', page: 1, totalCount: 2,
      rows: [
        { name: '테스트 전용 가상 단지', neighborhood: '역삼동', lot: '1-2', area: 84, floor: 10, date: '2026-11-01', price: 500000000, monthlyRent: null, cancelled: false },
        { name: '다른 단지', neighborhood: '역삼동', lot: '1-3', area: 59, floor: 5, date: '2026-11-01', price: 400000000, monthlyRent: null, cancelled: true },
      ],
    }) })
  })
  await navigate(page, '부동산 시장', isMobile)
  await expect(page.getByLabel('시·도').locator('option')).toHaveCount(17)
  await expect(page.getByLabel('시·군·구').locator('option')).toHaveCount(25)
  await page.getByLabel('지역명 검색').fill('서울 강남 역삼동')
  await page.getByRole('list', { name: '지역 검색 결과' }).getByRole('button', { name: '서울 강남구 역삼동', exact: true }).click()
  await page.getByText('기준 월 변경', { exact: true }).click()
  await page.getByLabel('기준 계약 월', { exact: true }).fill('2026-11')
  await page.getByRole('button', { name: '거래 조회', exact: true }).click()
  await expect(page.getByRole('button', { name: '테스트 전용 가상 단지', exact: true })).toBeVisible()
  await expect(page.getByText('· 취소 거래', { exact: true })).toBeVisible()
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.simulation.housing.apartments).toHaveLength(0)
  await page.getByRole('textbox', { name: '아파트 단지명 검색' }).fill('가상 단지')
  await expect(page.getByRole('button', { name: '다른 단지', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '테스트 전용 가상 단지', exact: true }).click()
  await page.getByRole('button', { name: '관심 아파트에 저장', exact: true }).click()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(saved.user.simulation.housing.apartments[0]).toMatchObject({ dataKind: 'official', prices: [{ price: 500000000 }] })
  expect(saved.user.wealth).toEqual(stored.user.wealth)
  await page.route('http://127.0.0.1:8787/api/property?**', route => route.fulfill({
    status: 502, contentType: 'application/json', body: JSON.stringify({ error: '기관 응답 오류', upstreamCode: '04' }),
  }))
  await page.getByRole('button', { name: '최근 자료 갱신', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('이전 조회 결과는 유지됩니다')
  await expect(page.getByText('기관 코드 04', { exact: false })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '테스트 전용 가상 단지', exact: true })).toBeVisible()
  await navigate(page, '설정', isMobile)
  await expect(page.getByText('기관 코드 04', { exact: false })).toBeVisible()
  await navigate(page, '부동산 시장', isMobile)

  await page.route('http://127.0.0.1:8787/api/property?**', route => {
    const query = new URL(route.request().url()).searchParams
    expect(query.get('region')).toBe('41597')
    const row = { lot: '1-2', area: 84, floor: 10, date: '2026-01-01', price: 500000000, monthlyRent: null, cancelled: false }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      fetchedAt: new Date().toISOString(), kind: 'trade', region: '41597', month: '202601', page: 1, totalCount: 2,
      rows: [{ ...row, name: '동탄 표본', neighborhood: '청계동' }, { ...row, name: '화성 다른 지역 표본', neighborhood: '봉담읍' }],
    }) })
  })
  await page.getByRole('group', { name: '빠른 지역 선택' }).getByRole('button', { name: '동탄', exact: true }).click()
  await page.getByText('기준 월 변경', { exact: true }).click()
  await page.getByLabel('기준 계약 월', { exact: true }).fill('2026-01')
  await page.getByRole('button', { name: '거래 조회', exact: true }).click()
  await expect(page.getByRole('button', { name: '동탄 표본', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '화성 다른 지역 표본', exact: true })).toHaveCount(0)
  await page.reload()
  await navigate(page, '부동산 시장', isMobile)
  await expect(page.getByRole('button', { name: '동탄 표본', exact: true })).toBeVisible()
})

test('encrypted backup requires its password and explicit restore confirmation', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '설정', isMobile)
  await page.getByText('암호로 보호하는 백업 · 복원', { exact: true }).click()
  await page.getByLabel('백업 보호 암호', { exact: true }).fill('test-only-password-12345')
  await page.getByLabel('내보내기 암호 확인', { exact: true }).fill('test-only-password-12345')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '실제 데이터 암호화 백업', exact: true }).click()
  const downloaded = await download
  const path = await downloaded.path()
  const raw = await readFile(path!, 'utf8')
  expect(JSON.parse(raw).format).toBe('life-capital:encrypted-backup:v1')
  expect(raw).not.toContain('monthlyTakeHome')
  await page.getByLabel('백업 보호 암호', { exact: true }).fill('incorrect-password-12345')
  await page.getByLabel('암호화 백업 파일', { exact: true }).setInputFiles(path!)
  await expect(page.getByText('암호가 다르거나 백업이 손상되었습니다. 기존 정보는 변경하지 않았습니다.', { exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByLabel('백업 보호 암호', { exact: true }).fill('test-only-password-12345')
  await page.getByLabel('암호화 백업 파일', { exact: true }).setInputFiles(path!)
  await expect(page.getByRole('dialog', { name: '백업으로 복원할까요?' })).toBeVisible()
  await page.getByRole('button', { name: '취소', exact: true }).click()
  const stored = await page.evaluate(() => localStorage.getItem('life-capital:v4')!)
  expect(stored).not.toContain('test-only-password')
})

test('user-transcribed household statistics never silently compare to individual wealth', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '경제적 자유', isMobile)
  await page.getByRole('button', { name: '재무 지표', exact: true }).click()
  const fixture = { title: '테스트 통계 (실제 공식 수치 아님)', sourceUrl: 'https://kosis.kr/', referenceDate: '2026-01-01', publishedDate: '2026-11-01', population: 'household', group: '테스트용 가구', statistic: 'median', metric: 'netWorth', valueWon: 10000000, sampleSize: null }
  await page.getByLabel('출처 있는 순자산 통계 JSON', { exact: true }).setInputFiles({ name: 'test-benchmark.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)) })
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '출처 있는 통계와 비교 · 사용자 검증 자료', exact: true }) })
  await page.getByRole('checkbox', { name: '원문 수치·원 단위·기준일·연령/가구 집단·자산 정의가 비교 가능한지 확인했습니다', exact: true }).check()
  await expect(panel.locator('.solver-result')).toHaveCount(0)
  await page.getByRole('textbox', { name: '중복 제거한 가구 현재 순자산 (개인 자산과 구분)', exact: true }).fill('20000000')
  await expect(panel.locator('.solver-result')).toContainText('1,000만 원')
})

test('private pension tool uses declared savings and does not create pension income', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '경제적 자유', isMobile)
  await page.getByRole('textbox', { name: '개인연금 현재 평가액', exact: true }).fill('12000000')
  await page.getByRole('textbox', { name: '개인연금 매월 말 납입액', exact: true }).fill('1000000')
  await page.getByRole('spinbutton', { name: '개인연금 추가 적립 기간', exact: true }).fill('12')
  await page.getByRole('spinbutton', { name: '개인연금 적립기 연 수익률', exact: true }).fill('0')
  await page.getByRole('spinbutton', { name: '개인연금 인출 기간', exact: true }).fill('24')
  await page.getByRole('spinbutton', { name: '개인연금 인출기 연 수익률', exact: true }).fill('0')
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '개인연금 · 확정기여 적립/인출 가정', exact: true }) })
  await expect(panel.locator('.finance-metric').nth(1)).toContainText('100만 원')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.simulation.analysis.monthlyPension).toBeNull()
})

test('national pension history imports locally and leaves retirement income untouched', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '경제적 자유', isMobile)
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '국민연금 · 개인 가입 이력 계산', exact: true }) })
  const history = Array.from({ length: 20 }, (_, i) => ({ year: 2006 + i, months: 12, monthlyIncome: 2000000 }))
  await panel.locator('input[type=file]').setInputFiles({ name: 'synthetic-history.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(history)) })
  await page.getByRole('textbox', { name: '국민연금 최종 5년 기준소득월액 평균 (상한 판정)', exact: true }).fill('2000000')
  await page.getByRole('spinbutton', { name: '국민연금 수령 연령 확인용 출생연도', exact: true }).fill('1969')
  await expect(panel).toContainText('만 65세')
  await panel.getByRole('checkbox').check()
  await expect(panel).toContainText('가입 240개월')
  await expect(panel).toContainText('기본 노령연금 월액 추정')
  const stored = await page.evaluate(() => localStorage.getItem('life-capital:v4')!)
  expect(JSON.parse(stored).user.simulation.analysis.monthlyPension).toBeNull()
  expect(stored).not.toContain('monthlyIncome')
  await panel.getByRole('button', { name: '2025년 가입 이력 제거', exact: true }).click()
  await expect(panel.getByRole('checkbox')).not.toBeChecked()
})

test('dependent screening distinguishes unknown, eligible and duplicate claims', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '급여 및 근무', isMobile)
  await page.getByText('상세 설정 · 세금·원천징수·부양가족', { exact: true }).click()
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '부양가족 기본공제 자격 점검 · 2025 귀속', exact: true }) })
  await expect(panel.getByRole('status')).toContainText('판정 보류')
  await panel.getByLabel('근로소득만 있습니까 (퇴직·양도 등 다른 소득 없음)', { exact: true }).selectOption('true')
  await panel.getByRole('textbox', { name: '공제 점검 연간 총급여 (비과세 제외)', exact: true }).fill('5000000')
  await panel.getByLabel('다른 납세자가 이미 이 가족을 기본공제합니까', { exact: true }).selectOption('false')
  await expect(panel.getByRole('status')).toContainText('일반 요건 충족')
  await panel.getByLabel('다른 납세자가 이미 이 가족을 기본공제합니까', { exact: true }).selectOption('true')
  await expect(panel.getByRole('status')).toContainText('중복 공제')
})

test('standard acquisition tax uses the whole home price before ownership share', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '주택 구매 시뮬레이션', isMobile)
  await page.getByText('상세 설정 · 기존 세금 산식으로 직접 계산', { exact: true }).click()
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '주택 취득세 · 일반세율 본세 계산', exact: true }) })
  await panel.getByLabel('취득세 계산 취득일', { exact: true }).fill('2026-11-28')
  await panel.getByRole('textbox', { name: '취득세 계산 전체 주택 취득당시가액 (지분가액 아님)', exact: true }).fill('1000000000')
  await panel.getByRole('spinbutton', { name: '취득세 계산 취득 지분', exact: true }).fill('50')
  await panel.getByRole('checkbox').check()
  await expect(panel).toContainText('일반 취득세율 3%')
  await expect(panel).toContainText('취득세 본세 추정 15,000,000원')
  await panel.getByLabel('취득세 계산 취득일', { exact: true }).fill('2027-01-01')
  await expect(panel.getByRole('alert')).toContainText('확인한 법령 적용 범위')
})

test('ordinary capital gains uses remaining annual allowance and never updates actual assets', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '주택 구매 시뮬레이션', isMobile)
  await page.getByText('상세 설정 · 기존 세금 산식으로 직접 계산', { exact: true }).click()
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '부동산 양도소득세 · 일반 과세 산식', exact: true }) })
  await panel.getByLabel('일반 양도세 양도일', { exact: true }).fill('2026-11-28')
  for (const [name, value] of [
    ['일반 양도세 본인 지분 양도가액', '700000000'],
    ['일반 양도세 본인 지분 실제 취득가액', '500000000'],
    ['일반 양도세 증빙 확인 필요경비 (취득가액과 중복 제외)', '10000000'],
    ['해당 연도 같은 자산군에 남은 양도 기본공제 (최대250만원)', '2500000'],
  ]) await panel.getByRole('textbox', { name, exact: true }).fill(value)
  await panel.getByRole('spinbutton', { name: '일반 양도세 법정 기산일로 확인한 만 보유연수', exact: true }).fill('5')
  await panel.getByLabel('일반 양도세 장기보유특별공제 적용 자격', { exact: true }).selectOption('general')
  await panel.getByRole('checkbox').check()
  await expect(panel).toContainText('국세 산출세액 추정 44,090,000원')
  await panel.getByRole('textbox', { name: '해당 연도 같은 자산군에 남은 양도 기본공제 (최대250만원)', exact: true }).fill('0')
  await expect(panel).toContainText('과세표준 171,000,000원')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(stored.user.wealth.accounts[0].value).toBe(10000000)
})

test('time-slot worker respects confirmed capacity and reports a real selected slot', async ({ page, isMobile }) => {
  await seed(page)
  await navigate(page, '급여 및 근무', isMobile)
  await page.getByRole('button', { name: '근무 전략', exact: true }).click()
  await page.getByLabel('일정 탐색 목적', { exact: true }).selectOption('maxIncome')
  await page.getByRole('button', { name: '확정·후보 근무 슬롯 추가', exact: true }).click()
  await page.getByRole('checkbox', { name: '이미 확정된 근무 (미선택은 배분 후보)', exact: true }).uncheck()
  await page.getByLabel('슬롯 시작 현지 시각', { exact: true }).fill('2026-11-23T09:00')
  await page.getByLabel('슬롯 종료 현지 시각', { exact: true }).fill('2026-11-23T11:00')
  await page.getByRole('button', { name: '일정 슬롯 저장', exact: true }).click()
  await page.getByRole('checkbox', { name: '정규·기존 추가근무와 경계 날짜를 빠짐없이 입력했고 제한값의 적용 범위를 확인했습니다', exact: true }).check()
  await page.getByRole('button', { name: '일정 제약 최적화 실행', exact: true }).click()
  await expect(page.getByText('선택 1개 · 2.00시간 · 세후 2만 원 · 피로 점수×시간 0.0', { exact: true })).toBeVisible()
})

test('priority planning defers infeasible goals and exact frontier lists attainable choices', async ({ page, isMobile }) => {
  const state = createEmptyState(); state.user = projectionUser(); state.user.onboardingDismissed = true
  state.user.wealth.accounts[0].value = 100
  state.user.simulation.goals = ['높은 순위', '낮은 순위'].map((name, i) => ({ id: `g${i}`, name, target: 100, targetMonth: '2026-01', basis: 'nominal', maxMonthlyIncome: 100, priority: i + 1 }))
  await page.addInitScript(value => localStorage.setItem('life-capital:v4', JSON.stringify(value)), state)
  await page.goto('/'); await navigate(page, '목표 자산', isMobile)
  await page.getByRole('textbox', { name: '모든 목적을 위한 공유 월 추가 세후 수입 한도', exact: true }).fill('0')
  await page.getByRole('checkbox', { name: '모든 등록 목표를 목적 월에 실제 소비·출금하는 비교 가정에 동의', exact: true }).check()
  await page.getByRole('button', { name: '우선순위 내 목표 선택', exact: true }).click()
  await expect(page.getByText(/채택: 높은 순위.*보류: 낮은 순위/)).toBeVisible()
  await page.getByRole('button', { name: '정확 파레토 프런티어 계산', exact: true }).click()
  await expect(page.getByRole('cell', { name: '높은 순위', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '낮은 순위', exact: true })).toHaveCount(0)
})

test('pooled spouse wallet funds mandatory costs without changing either actual wallet', async ({ page, isMobile }) => {
  const state = createEmptyState(); state.user = projectionUser(); state.user.onboardingDismissed = true
  state.user.profile.monthlyExpenses = 10
  await page.addInitScript(value => localStorage.setItem('life-capital:v4', JSON.stringify(value)), state)
  await page.goto('/'); await navigate(page, '경제적 자유', isMobile)
  await page.getByRole('button', { name: '배우자 합산', exact: true }).click()
  await page.getByRole('checkbox', { name: '배우자의 동의를 받았고 공동 자산·공동 생활비를 두 사람에게 중복 기록하지 않았습니다', exact: true }).check()
  const spouse = createEmptyState(); spouse.user = projectionUser(); spouse.user.wealth.accounts[0].value = 1000
  await page.getByLabel('배우자 비교용 JSON 백업', { exact: true }).setInputFiles({ name: 'spouse.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(spouse)) })
  await page.getByRole('checkbox', { name: '부부 공동 현금 사용과 지분별 자산·부채 합산 가정에 동의', exact: true }).check()
  await page.getByRole('button', { name: '공동 지갑 가상 원장 계산', exact: true }).click()
  await expect(page.locator('.finance-metric').filter({ hasText: '공동 원장 완료 구간말 순자산' })).toContainText('880원')
  const actual = await page.evaluate(() => JSON.parse(localStorage.getItem('life-capital:v4')!))
  expect(actual.user.wealth.accounts[0].value).toBe(0)
})

test('monthly attribution is based on saved predictions and explicitly entered actual components', async ({ page, isMobile }) => {
  const state = createEmptyState(); state.user = projectionUser(); state.user.onboardingDismissed = true
  state.user.wealth.accounts[0].value = 1000; state.user.profile.monthlyTakeHome = 100; state.user.profile.monthlyExpenses = 20
  state.user.simulation.snapshots = [createSnapshot('s', '월별 테스트', captureBase(state.user), [])]
  state.user.records = [{ month: '2025-12', assets: 1100, debt: 0 }, { month: '2026-01', assets: 1210, debt: 0 }]
  await page.addInitScript(value => localStorage.setItem('life-capital:v4', JSON.stringify(value)), state)
  await page.goto('/'); await navigate(page, '경제적 자유', isMobile)
  await page.getByRole('button', { name: '예측과 실제', exact: true }).click()
  await page.getByRole('button', { name: '해당 월 실제 원인 분류 입력·수정', exact: true }).click()
  for (const [name, amount] of [['실제 월 급여·부업 순수입 (투자 손익 제외)', '120'], ['실제 월 생활 소비 (이자·원금·투자 제외)', '30'], ['실제 월 대출 이자', '0'], ['실제 투자·평가 손익 절대액 (분배금 포함)', '10']]) await page.getByRole('textbox', { name, exact: true }).fill(amount)
  await page.getByRole('button', { name: '실제 원인 분류 저장', exact: true }).click()
  await expect(page.getByText('기초 순자산 차이 100원 + 이번 달 변동 차이 30원 = 월말 전체 차이 130원.', { exact: true })).toBeVisible()
})

test('NTS public worked example is looked up without annual-tax substitution', async ({ page, isMobile }) => {
  await seed(page); await navigate(page, '급여 및 근무', isMobile)
  await page.getByText('상세 설정 · 세금·원천징수·부양가족', { exact: true }).click()
  await page.getByRole('textbox', { name: '원천징수 대상 월 급여 (비과세·제외 학자금 차감 후)', exact: true }).fill('3500000')
  await page.getByLabel('원천징수 지급일', { exact: true }).fill('2026-11-28')
  await page.getByRole('spinbutton', { name: '간이세액표 공제 가족 수 (본인 포함)', exact: true }).fill('4')
  await page.getByRole('spinbutton', { name: '간이세액표 공제 대상 자녀 수', exact: true }).fill('2')
  await page.getByRole('checkbox', { name: '최신 세액표 시행일·가족 자격·자녀 공제 요건을 원문에서 확인했습니다', exact: true }).check()
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: '간이세액표 원천징수 · 공식 구간 조회', exact: true }) })
  await expect(panel.locator('.finance-metric').first()).toContainText('3,510원')
  await page.getByLabel('원천징수 지급일', { exact: true }).fill('2026-02-28')
  await expect(panel.locator('.finance-metric').first()).toContainText('2만 원')
  await page.getByLabel('원천징수 지급일', { exact: true }).fill('2027-01-01')
  await expect(panel.getByRole('alert')).toContainText('적용 기간 밖')
})

test('paired empirical data is persisted and time-split worker does not train on holdout', async ({ page, isMobile }) => {
  await seed(page); await navigate(page, '경제적 자유', isMobile)
  await page.getByRole('button', { name: '확률 경로', exact: true }).click()
  const history = { name: '합성 테스트 관측 (공식 수치 아님)', sourceUrl: 'https://ecos.bok.or.kr/', asOf: '2022-01-01', observations: Array.from({ length: 24 }, (_, i) => ({ month: shiftMonth('2020-01', i), investmentPriceReturn: i < 12 ? 1 : -10, propertyPriceReturn: 0, variableRateDelta: 0 })) }
  await page.getByLabel('월별 시장 과거 JSON', { exact: true }).setInputFiles({ name: 'test-history.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(history)) })
  await page.getByRole('spinbutton', { name: '과거 재표집 연속 블록 길이', exact: true }).fill('3')
  await page.getByLabel('과거 검증 학습 마지막 월', { exact: true }).fill('2020-12')
  await page.getByRole('button', { name: '시간 분할 백테스트 실행', exact: true }).click()
  await expect(page.getByText(/학습 12개월.*p10~p90 포함: 아니오/)).toBeVisible()
})

test('official statistics fetch uses a public profile and never sends personal wealth', async ({ page, isMobile }) => {
  await seed(page)
  await page.route('http://127.0.0.1:8788/**', async route => {
    const url = new URL(route.request().url())
    const benchmark = { title: 'API 테스트용 (실제 통계 아님)', sourceUrl: 'https://kosis.kr/', referenceDate: '2026-01-01', publishedDate: '2026-11-01', population: 'household', group: '테스트용 가구', statistic: 'median', metric: 'netWorth', valueWon: 123, sampleSize: null }
    const body = url.pathname.endsWith('-profiles') ? { profiles: [{ id: 'public-test', name: benchmark.title, group: benchmark.group, referenceDate: benchmark.referenceDate }] } : { benchmark, fetchedAt: '2026-11-28' }
    if (!url.pathname.endsWith('-profiles')) expect([...url.searchParams.keys()]).toEqual(['profile'])
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  })
  await navigate(page, '경제적 자유', isMobile); await page.getByRole('button', { name: '재무 지표', exact: true }).click()
  await page.getByRole('button', { name: '서버 공식 통계 목록 조회', exact: true }).click()
  await page.getByRole('button', { name: 'KOSIS 원문 수치 불러오기', exact: true }).click()
  await expect(page.getByText(/공식 API 값 조회 완료/)).toBeVisible()
  await expect(page.getByRole('textbox', { name: '중복 제거한 가구 현재 순자산 (개인 자산과 구분)', exact: true })).toBeVisible()
})

test('hypothetical policy probabilities must be entered rather than fabricated', async ({ page, isMobile }) => {
  await seed(page); await navigate(page, '경제적 자유', isMobile)
  await page.getByRole('button', { name: '확률 경로', exact: true }).click()
  await page.getByRole('spinbutton', { name: '확률 경로 수', exact: true }).fill('10')
  for (const name of ['금융투자·연금 연 변동성', '부동산 연 변동성', '금융·부동산 로그수익 상관계수', '변동 대출 금리 수준 표준편차', '금리 충격 월 지속계수']) await page.getByRole('spinbutton', { name, exact: true }).fill('0')
  await page.getByText('분배금·생활비·가상 정책 시나리오 불확실성', { exact: true }).click()
  await page.getByRole('button', { name: '가상 정책 확률 시나리오 추가', exact: true }).click()
  await page.getByRole('button', { name: '확률 시뮬레이션 실행', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('합계를 100%')
  await page.getByRole('spinbutton', { name: '새 가상 정책 가정 확률', exact: true }).fill('100')
  await page.getByRole('button', { name: '확률 시뮬레이션 실행', exact: true }).click()
  await expect(page.getByText('10 / 10', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
