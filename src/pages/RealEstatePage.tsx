import { lazy, Suspense, useMemo, useState } from 'react'
import type { UserData } from '../domain/types'
import type { OwnedPropertySeed } from '../domain/ownedProperty'
import type { Apartment, HousingSettings } from '../domain/housing'
import { apartmentKey, normalizedName, observeApartment, officialSaleSource, type ApartmentReference, type PropertyPage } from '../domain/propertyMarket'
import type { SimulationData } from '../domain/simulation'
import type { HousingStrategy } from '../domain/transactions'
import { housingBudget, priceAt } from '../engines/housing'
import { usesRegisteredLoans } from '../engines/financialLedger'
import { annuityPayment, calculateLoanSchedule } from '../engines/loan'
import { currentOverrides, runProjection } from '../engines/projection'
import { monthIndex, salaryBasis, shiftMonth } from '../engines/salary'
import { money } from '../lib/format'
import { cacheFavoriteTrades, readPropertyCache } from '../lib/propertyApi'
import { favoriteReference } from '../lib/propertyFavorites'
import { planningPrices } from '../lib/planningPrices'
import { priceLabels } from '../domain/propertyPrice'
import { districts } from '../domain/propertyRegions'
import { AdvancedSettings, SettingsEditor } from '../components/SettingsEditor'
import { DecimalField, MoneyField, newId, PrivacyCover, SelectField, TextField } from '../components/FinanceFields'
import HomePlanPanel from './HomePlanPanel'
import AssumptionField, { assumptionExamples } from '../components/AssumptionField'
const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
const HousingStrategiesPanel = lazy(() => import('./HousingStrategiesPanel'))
const OfficialPropertyPanel = lazy(() => import('./OfficialPropertyPanel'))
const WatchlistPage = lazy(() => import('./WatchlistPage'))
const PropertyTaxPanel = lazy(() => import('./PropertyTaxPanel'))
const CapitalGainsPanel = lazy(() => import('./CapitalGainsPanel'))
export default function RealEstatePage({ user, mode, hidden, onChange, onOwn, marketSearch, onMarket, onHousing, upgrade, onProfile, onFinance, onApplyPlan }: {
  user: UserData; mode: 'market' | 'apartments' | 'housing'; hidden: boolean
  onChange: (value: SimulationData) => boolean; onOwn: (seed: OwnedPropertySeed) => void
  marketSearch?: Apartment; onMarket: (apartment?: Apartment) => void; onHousing: (upgrade: boolean) => void; upgrade: boolean
  onProfile: () => void; onFinance: (page: 'assets' | 'cashflow' | 'loans' | 'projection') => void
  onApplyPlan: (plan: HousingStrategy) => boolean
}) {
  const sim = user.simulation; const housing = sim.housing; const settings = housing.settings
  const [selected, setSelected] = useState('')
  const [comparisonId, setComparisonId] = useState('')
  const [customGrowth, setCustomGrowth] = useState<number | null>(null)
  const [budgetScenario, setBudgetScenario] = useState('base')
  const [sellingId, setSellingId] = useState(() => {
    const owned = user.wealth.accounts.filter(account => account.ownedProperty)
    return upgrade && owned.length === 1 ? owned[0].id : ''
  })
  const [error, setError] = useState('')
  const [priceCache, setPriceCache] = useState(readPropertyCache)
  const apartment = housing.apartments.find(a => a.id === selected) ?? housing.apartments.find(a => a.id === settings.targetApartmentId) ?? housing.apartments[0]
  const alternate = housing.apartments.find(a => a.id === comparisonId && a.id !== apartment?.id)
  const scenarios = [
    { id: 'down', label: '하락', rate: -3 },
    { id: 'low', label: '보수적', rate: apartment?.lowGrowth ?? null },
    { id: 'base', label: '기준', rate: apartment?.baseGrowth ?? null },
    { id: 'high', label: '낙관적', rate: apartment?.highGrowth ?? null },
    { id: 'custom', label: '직접 설정', rate: customGrowth },
  ]
  const activeScenario = scenarios.find(item => item.id === budgetScenario)!
  const prices = useMemo(() => mode === 'housing' && apartment ? planningPrices(apartment, user.wealth.accounts, priceCache) : null, [mode, apartment, user.wealth.accounts, priceCache])
  const quote = prices?.selected ?? null
  const alternateQuote = useMemo(() => mode === 'housing' && alternate ? planningPrices(alternate, user.wealth.accounts, priceCache).selected : null, [mode, alternate, user.wealth.accounts, priceCache])
  const quotePoint = quote && { ...quote, id: 'selected-price', date: quote.date ?? `${user.wealth.projection.startMonth}-01`, cancelled: false }
  const pricedApartment = apartment && quotePoint ? { ...apartment, prices: [quotePoint] } : null
  const annualSalary = salaryBasis(user.finance.salary, user.profile).annual
  const registeredService = useMemo(() => {
    if (mode !== 'housing' || !usesRegisteredLoans(user.wealth) && user.profile.debt !== 0) return null
    const start = user.wealth.projection.startMonth
    const end = shiftMonth(start, 12)
    const closingLoans = new Set(user.wealth.accounts.find(account => account.id === sellingId)?.ownedProperty?.loanIds)
    return Math.round(user.wealth.loans.filter(loan => !closingLoans.has(loan.id)).reduce((sum, loan) => sum + calculateLoanSchedule(loan)
      .filter(row => row.month >= start && row.month < end).reduce((annual, row) => annual + row.principal + row.interest, 0), 0))
  }, [mode, sellingId, user.profile.debt, user.wealth])
  const budgetSettings = {
    ...settings,
    annualIncome: settings.annualIncome ?? annualSalary,
    annualExistingService: settings.annualExistingService ?? registeredService,
  }
  const projection = useMemo(() => !hidden && mode === 'housing' ? runProjection(user, { ...currentOverrides(user), transactions: [], housingAssumptions: undefined }) : null, [user, mode, hidden])
  const comparison = pricedApartment && projection ? projection.rows.map(r => {
    const price = priceAt(pricedApartment, r.month, activeScenario.rate)
    const sale = r.propertyPositions.find(item => item.accountId === sellingId)
    const budget = price === null || sellingId && !sale ? null
      : housingBudget(budgetSettings, r.housingEquity, r.income - (sale?.rent ?? 0), Math.max(0, r.expenses - (sale?.costs ?? 0)), price, sale?.saleProceeds)
    return { row: r, price, budget, sale }
  }) : []
  const firstPossible = comparison.find(c => c.budget?.feasible)
  const purchase = firstPossible?.budget
  const targetMonth = settings.purchaseAge != null && user.profile.age !== null
    ? shiftMonth(user.wealth.projection.startMonth, Math.max(0, settings.purchaseAge - user.profile.age) * 12) : null
  const target = comparison.find(item => item.row.month === targetMonth)
  const purchaseDates = [{ label: '시작 월말', item: comparison[0] }, ...(targetMonth ? [{ label: '희망 나이', item: target }] : [])]
  const shortfall = (item: typeof target) => item?.budget?.requiredEquity != null
    ? Math.max(0, item.budget.requiredEquity - item.row.housingEquity) : null
  const monthsToTarget = targetMonth ? monthIndex(targetMonth) - monthIndex(user.wealth.projection.startMonth) + 1 : 0
  const equityGap = shortfall(target)
  const fmt = (value: number | null) => money(value, hidden)
  const setHousing = (patch: Partial<typeof housing>) => onChange({ ...sim, housing: { ...housing, ...patch } })
  const setSetting = (patch: Partial<HousingSettings>) => setHousing({ settings: { ...settings, ...patch } })
  const favoriteKeys = new Set(housing.apartments.flatMap(item => {
    const reference = favoriteReference(item)
    return reference ? [apartmentKey(reference)] : []
  }))
  function toggleFavorite(reference: ApartmentReference, address: string, pages: PropertyPage[]) {
    setError('')
    const key = apartmentKey(reference)
    const linked = housing.apartments.find(item => {
      const stored = favoriteReference(item)
      return stored && apartmentKey(stored) === key
    })
    if (linked && !marketSearch) return setHousing({ apartments: housing.apartments.filter(item => item.id !== linked.id) }) ? 'removed' : null
    if (marketSearch && (linked && linked.id !== marketSearch.id || marketSearch.area !== reference.area
      || normalizedName(marketSearch.name) !== normalizedName(reference.name))) {
      setError('이미 관심 목록에 있거나 기존 기록과 단지명·전용면적이 다릅니다. 기존 기록은 유지했습니다.')
      return null
    }
    const found = marketSearch ? housing.apartments.find(item => item.id === marketSearch.id)
      : housing.apartments.find(item => item.name === reference.name && item.area === reference.area && item.address === address)
    const prices = new Map(found?.prices.map(point => [point.id, point]))
    const row = observeApartment(pages, reference).filter(item => item.kind === 'trade').flatMap(item => item.rows)
      .filter(row => !row.cancelled).sort((a, b) => b.date.localeCompare(a.date))[0]
    if (row && prices.size < 1000) {
      const id = `official:${row.date}:${row.price}:${row.floor ?? 'unknown'}:1`
      prices.set(id, { id, date: row.date, price: row.price, source: officialSaleSource, cancelled: false })
    }
    const { area, ...market } = reference
    const entry: Apartment = {
      id: found?.id ?? newId(), name: reference.name, address, area, prices: [...prices.values()], market,
      dataKind: found?.dataKind ?? 'official', updatedAt: new Date().toISOString(),
      lowGrowth: found ? found.lowGrowth : 0, baseGrowth: found ? found.baseGrowth : 2, highGrowth: found ? found.highGrowth : 4,
    }
    const ok = setHousing({ apartments: found ? housing.apartments.map(a => a.id === found.id ? entry : a) : [...housing.apartments, entry] })
    if (ok) {
      cacheFavoriteTrades([reference], pages)
      if (marketSearch) onMarket()
    }
    return ok ? 'saved' : null
  }
  function registerApartment(reference: ApartmentReference, pages: PropertyPage[]) {
    const { region, neighborhood, lot, name, area } = reference
    const district = districts.find(item => item.code === region)
    if (!district) return false
    setError('')
    const market = neighborhood && lot ? { region, neighborhood, lot, name } : undefined
    const address = [district.name, neighborhood, lot].filter(Boolean).join(' ')
    const found = housing.apartments.find(item => {
      const existing = favoriteReference(item)
      if (existing && market) return apartmentKey(existing) === apartmentKey(reference)
      return (existing?.region ?? item.region) === region && item.area === area && normalizedName(item.name) === normalizedName(name)
        && (!existing || item.address === address)
    })
    const entry: Apartment = {
      id: found?.id ?? newId(), name, address, region, area, prices: [], dataKind: 'user',
      updatedAt: new Date().toISOString(), lowGrowth: null, baseGrowth: null, highGrowth: null,
      ...found, ...(market ? { market, address } : {}),
    }
    if (!setHousing({ apartments: found ? housing.apartments.map(item => item.id === entry.id ? entry : item) : [...housing.apartments, entry],
      settings: { ...settings, targetApartmentId: entry.id } })) return false
    if (market) cacheFavoriteTrades([reference], pages)
    return true
  }
  if (hidden) return <PrivacyCover />
  if (mode === 'market') return <>
    {marketSearch && <p className="notice subtle">이전 기록을 연결하려면 같은 단지와 전용면적을 찾은 뒤 하트를 누르세요.</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    <Suspense fallback={<p>부동산 시장을 불러오는 중…</p>}><OfficialPropertyPanel key={user.profile.personal?.markets.join(',') ?? ''} preferredRegions={user.profile.personal?.markets} onToggleFavorite={toggleFavorite}
      onRegister={registerApartment} onPlan={() => onHousing(false)} favoriteKeys={favoriteKeys} onOwn={onOwn}
      initialSearch={marketSearch ? { ...marketSearch, reference: favoriteReference(marketSearch) } : undefined} /></Suspense>
  </>
  if (mode === 'apartments') return <Suspense fallback={<p>관심 아파트를 불러오는 중…</p>}>
    <WatchlistPage apartments={housing.apartments} accounts={user.wealth.accounts} onChange={apartments => setHousing({ apartments })} onOwn={onOwn} onMarket={onMarket}
      onHousing={(target, upgrade) => { if (setSetting({ targetApartmentId: target.id })) onHousing(upgrade) }} />
  </Suspense>
  return <div className="finance-workspace">
    <HomePlanPanel key={user.profile.personal ? JSON.stringify(user.profile.personal) : ''} user={user} apartment={apartment} prices={prices}
      priceCache={priceCache} onPriceCache={setPriceCache} onPrice={planningPrice => !!apartment && setHousing({
        apartments: housing.apartments.map(item => item.id === apartment.id ? { ...item, planningPrice } : item),
      })} sellingId={sellingId}
      onSelect={id => { if (setSetting({ targetApartmentId: id })) setSelected(id) }} onSell={setSellingId} onMarket={() => onMarket()}
      onProfile={onProfile} onFinance={onFinance} onApply={onApplyPlan} onOffers={loanOffers => setHousing({ loanOffers })} />
    <AdvancedSettings label="기존 세금 산식으로 직접 계산">
      <Suspense fallback={<p>취득세 계산기 불러오는 중…</p>}><PropertyTaxPanel /></Suspense>
      <Suspense fallback={<p>양도세 계산기 불러오는 중…</p>}><CapitalGainsPanel /></Suspense>
    </AdvancedSettings>
    {apartment && <section className="panel editor-panel">
      <h2>관심 아파트 · 가격 시나리오</h2>
      <SelectField label="분석할 단지 및 전용면적" value={apartment.id} onChange={setSelected}>{housing.apartments.map(a => <option value={a.id} key={a.id}>{a.name} · {a.area}㎡</option>)}</SelectField>
       <p className="small-note">기준 기록: {quote?.date ?? '미입력'} · {fmt(quote?.price ?? null)} · {quote ? priceLabels[quote.kind] : '출처 미입력'}</p>
      {housing.apartments.length > 1 && <SelectField label="비교할 관심 아파트" value={alternate?.id ?? ''} onChange={setComparisonId}><option value="">선택 안 함</option>
        {housing.apartments.filter(a => a.id !== apartment.id).map(a => <option key={a.id} value={a.id}>{a.name} · {a.area}㎡</option>)}
      </SelectField>}
      {alternate && <p className="small-note">{alternate.name} · {alternate.area}㎡ · {alternateQuote?.date ?? '날짜 미입력'} · {fmt(alternateQuote?.price ?? null)}. 전용면적·기준일이 서로 다를 수 있습니다.</p>}
      <details><summary>상승률과 기간별 예상 가격</summary>
        <div className="form-grid">{(['lowGrowth', 'baseGrowth', 'highGrowth'] as const).map((key, i) => <DecimalField key={key} label={`${['보수적', '기준', '낙관적'][i]} 연 가격 상승률`} min={-99} max={100} value={apartment[key]} onChange={v => setHousing({ apartments: housing.apartments.map(a => a.id === apartment.id ? { ...a, [key]: v } : a) })} />)}
          <DecimalField label="직접 설정 연 가격 상승률" min={-99} max={100} value={customGrowth} onChange={setCustomGrowth} />
        </div>
        <div className="table-scroll"><table><thead><tr><th>가정 (연)</th>{[1, 3, 5, 10, 20].map(year => <th key={year}>{year}년 후</th>)}</tr></thead><tbody>
          {scenarios.map(({ id, label, rate }) => <tr key={id}><th>{label} {rate === null ? '' : `${rate}%`}</th>{[1, 3, 5, 10, 20].map(year => <td key={year}>{fmt(quote && rate !== null ? quote.price * (1 + rate / 100) ** year : null)}</td>)}</tr>)}
        </tbody></table></div>
        <p className="small-note">가격 기록일부터의 복리 가정입니다. 과거 상승률이 미래에도 이어진다는 보장은 없습니다.</p>
      </details>
    </section>}
    {mode === 'housing' && <>
       <SettingsEditor title="상세 대출·비용 가정" summary={<>
         <p>연 소득 {fmt(budgetSettings.annualIncome)} · {settings.months}개월 · 금리 {settings.annualRate === null ? '미입력' : `${settings.annualRate}%`}</p>
        <p>규제와 비용은 사용자 가정이며 금융기관 승인 한도가 아닙니다.</p>
      </>}><div className="projection-config">
         <MoneyField label="대출 심사 가정 연 세전 소득" value={settings.annualIncome} onChange={v => setSetting({ annualIncome: v })} />
         <AssumptionField label="LTV 가정" value={settings.ltv} examples={assumptionExamples.ltv} alwaysEditable onChange={ltv => setSetting({ ltv })} />
         <AssumptionField label="주택대출 연 금리" value={settings.annualRate} examples={assumptionExamples.interest} recommended={5} alwaysEditable onChange={annualRate => setSetting({ annualRate })} />
         <AssumptionField label="주택대출 기간" max={600} min={1} unit="개월" examples={[120, 240, 360]} recommended={360} integer alwaysEditable value={settings.months} onChange={v => setSetting({ months: v ?? 360 })} />
      </div>
        {annualSalary !== null && <p className="small-note">소득을 비우면 등록한 계약 연봉 {fmt(annualSalary)}을 자동 적용합니다.</p>}
      <AdvancedSettings label="소득 한도·기존 부채·취득비용"><div className="projection-config">
        {(['dsr', 'dti', 'stressRateAdd', 'acquisitionPercent', 'brokerPercent', 'liquidationCostPercent'] as const).map((key, i) => <DecimalField key={key} label={['DSR 가정', 'DTI 가정', '스트레스 금리 가산', '취득세 가정률', '중개 비용률', '금융자산 현금화 비용률'][i]} max={key === 'brokerPercent' ? 10 : 100} value={settings[key]} onChange={v => setSetting({ [key]: v })} />)}
        {(['annualExistingService', 'annualExistingMortgageService', 'annualOtherDebtInterest', 'fixedCosts', 'reserve'] as const).map((key, i) => <MoneyField key={key} label={['기존 전체 대출 연 원리금', '기존 주담대 연 원리금', '기타 대출 연 이자', '등기·이사·인테리어 등 고정 비용', '매수 후 유지할 비상금'][i]} value={settings[key]} onChange={v => setSetting({ [key]: v })} />)}
        <TextField label="규제 가정 기준일" type="date" value={settings.ruleAsOf} onChange={v => setSetting({ ruleAsOf: v })} /><TextField label="규제 가정 출처" value={settings.ruleSource} onChange={v => setSetting({ ruleSource: v })} />
        </div>
         {registeredService !== null && <p className="small-note">기존 전체 대출 연 원리금을 비우면 등록한 대출의 12개월 상환액 {fmt(registeredService)}을 자동 적용합니다.{sellingId && ' 매도와 함께 정리할 연결 대출은 제외합니다.'}</p>}
        <p className="small-note">미입력 규제·비용은 임의로 추정하지 않습니다. 적용할 비용·기존 채무가 없으면 0을 입력하세요. DSR은 총원리금, DTI는 기존 주담대 원리금과 기타 부채 이자를 차감합니다.</p></AdvancedSettings>
      </SettingsEditor>
       {projection?.errors.map(e => <div className="notice" key={e}>{e}</div>)}
      <section className="panel editor-panel"><h2>내 자산 vs 관심 아파트</h2>
         <p className="small-note">주거 거래를 실행하기 전의 자산 경로를 기준으로 비교합니다. 출생월을 저장하지 않아 희망 나이는 시작 월부터 1년 단위로 환산합니다.</p>
         <div className="form-grid">
           <SelectField label="매수 목표 아파트" value={apartment?.id ?? ''} onChange={id => { if (setSetting({ targetApartmentId: id })) setSelected(id) }}>
             {!housing.apartments.length && <option value="">관심 아파트에 먼저 저장하세요</option>}
             {housing.apartments.map(item => <option key={item.id} value={item.id}>{item.name} · {item.area}㎡</option>)}
           </SelectField>
           {user.wealth.accounts.some(account => account.ownedProperty) && <SelectField label="갈아타기 전에 매도할 보유 부동산" value={sellingId} onChange={setSellingId}>
             <option value="">기존 보유 부동산 유지</option>
             {user.wealth.accounts.filter(account => account.ownedProperty).map(account => <option key={account.id} value={account.id}>{account.name}{account.ownedProperty?.unitLabel ? ` · ${account.ownedProperty.unitLabel}` : ''}</option>)}
           </SelectField>}
           <DecimalField label="매수 희망 나이" unit="세" min={1} max={120} value={settings.purchaseAge ?? null}
             onChange={value => { if (value === null || Number.isInteger(value)) setSetting({ purchaseAge: value }) }}
             hint={user.profile.age === null ? '기본 정보에 현재 나이를 입력해야 시점을 계산할 수 있습니다.' : '비우면 가장 빠른 예상 매수 시점만 표시합니다.'} />
         </div>
         {sellingId && <p className="notice subtle">각 월말 대출 잔액·임차 보증금·입력한 매도세금과 비용을 뺀 금액으로 비교합니다. 대출 심사의 기존 원리금 가정에는 매도 후에도 남는 부채를 입력하세요. 거래 순서와 실제 현금 부족은 아래 주거 전략에서 확인할 수 있습니다.</p>}
        <SelectField label="구매 가능 시점을 비교할 가격 시나리오" value={budgetScenario} onChange={setBudgetScenario}>
          {scenarios.map(item => <option key={item.id} value={item.id}>{item.label}{item.rate === null ? ' (상승률 미입력)' : ` (${item.rate}%/년)`}</option>)}
        </SelectField>
        {comparison.some(c => c.budget) ? <>
          <div className="loan-highlights">
            <div><span>월말 구매 조건 첫 충족</span><strong>{firstPossible?.row.month ?? '계산 구간 내 미충족'}</strong></div>
             {purchase && <>
              <div><span>최소 필요 자기자본</span><strong>{fmt(purchase.requiredEquity)}</strong></div>
              <div><span>예상 필요 대출</span><strong>{fmt(purchase.loanNeeded)}</strong></div>
               <div><span>예상 신규 월 상환액</span><strong>{fmt(purchase.monthlyPayment)}</strong></div>
               {firstPossible.sale && <div><span>보유 주택 매도 후 확보 예상액</span><strong>{fmt(firstPossible.sale.saleProceeds)}</strong></div>}
            </>}
           </div>
           {targetMonth && <p className="small-note">희망 시점 {targetMonth}{target?.budget ? '' : '은 계산 구간 밖이거나 평가 가정이 부족합니다.'}</p>}
           <div className="table-scroll"><table><thead><tr><th>매수 시점</th><th>예상 가격</th>{sellingId && <th>매도 순수입</th>}<th>{sellingId ? '매도 외 필요 자기자본' : '필요 자기자본'}</th><th>예상 필요 대출</th><th>자기자본 부족</th></tr></thead><tbody>
             {purchaseDates.map(({ label, item }) => <tr key={label}><td>{label}{item && <small className="cell-detail">{item.row.month}</small>}</td>
               <td>{fmt(item?.price ?? null)}</td>{sellingId && <td>{fmt(item?.sale?.saleProceeds ?? null)}</td>}<td>{fmt(item?.budget?.requiredEquity ?? null)}</td>
               <td>{fmt(item?.budget?.loanNeeded ?? null)}</td><td>{fmt(shortfall(item))}</td></tr>)}
           </tbody></table></div>
           {target?.budget && !target.budget.feasible && <p className="notice">희망 월에는 매수 조건을 충족하지 못합니다. 월 저축액을 높이거나 매수 시점을 늦추고, 주거 전략에서 월세 유지·전세 전환과 비교할 수 있습니다.</p>}
           {equityGap !== null && equityGap > 0 && monthsToTarget > 0 && <p className="small-note">희망 월까지 월 <strong>{fmt(Math.ceil(equityGap / monthsToTarget))}</strong>을 더 모으면 현재 가정의 자기자본 차이를 메웁니다. 추가 저축의 수익과 대출 조건 변화는 이 금액에 포함하지 않았습니다.</p>}
          <div className="projection-chart"><Suspense fallback={<div className="chart-loading">구매 예산 비교 중…</div>}><ScenarioChart series={[
            { id: 'asset', name: '예상 매수용 자산', rows: comparison.map(c => ({ month: c.row.month, netWorth: c.row.housingEquity })) },
             { id: 'required', name: sellingId ? '매도 외 필요 자기자본' : '필요 자기자본', rows: comparison.flatMap(c => c.budget?.requiredEquity != null ? [{ month: c.row.month, netWorth: c.budget.requiredEquity }] : []) },
            { id: 'price', name: `${activeScenario.label} 예상 가격`, rows: comparison.flatMap(c => c.price === null ? [] : [{ month: c.row.month, netWorth: c.price }]) },
          ]} /></Suspense></div>
          {purchase && firstPossible && <details><summary>매수 후 순자산과 대출 조건 비교</summary>
            <div className="loan-highlights">
              <div><span>예상 취득 부대비용</span><strong>{fmt(purchase.transactionCosts)}</strong></div>
              <div><span>매수 후 가용 잔여 자산</span><strong>{fmt(purchase.remainingEmergency)}</strong></div>
              <div><span>월 소득 대비 신규 상환액</span><strong>{firstPossible.row.income > 0 ? `${(purchase.monthlyPayment / firstPossible.row.income * 100).toFixed(1)}%` : '비교 불가'}</strong></div>
               <div><span>거래 전 → 직후 예상 순자산</span><strong>{fmt(firstPossible.row.netWorth)} → {fmt(firstPossible.row.netWorth - purchase.transactionCosts - purchase.liquidationCost
                 - (firstPossible.sale ? firstPossible.sale.value - firstPossible.sale.balance - firstPossible.sale.deposit - firstPossible.sale.saleProceeds : 0))}</strong></div>
            </div>
            <div className="table-scroll"><table><thead><tr><th>기간 / 연 금리</th><th>원리금균등 · 월</th><th>원금균등 · 첫 달</th></tr></thead><tbody>
              {[{ months: settings.months, rate: settings.annualRate! },
                { months: settings.months, rate: settings.annualRate! + 1 },
                { months: settings.months <= 480 ? settings.months + 120 : settings.months - 120, rate: settings.annualRate! }].map(({ months, rate }) =>
                <tr key={`${months}:${rate}`}><td>{months}개월 / {rate}%</td><td>{fmt(annuityPayment(purchase.loanNeeded, rate, months))}</td><td>{fmt(purchase.loanNeeded / months + purchase.loanNeeded * rate / 1200)}</td></tr>)}
            </tbody></table></div>
            <p className="small-note">동일 대출 원금을 비교합니다. 원금균등은 이후 이자가 줄어듭니다. 순자산은 매수 직후 예상 주택가와 대출을 함께 반영합니다.</p>
          </details>}
        </> : <p className="empty-copy">관심 아파트·상승률·대출·비용 가정과 미래 자산 입력을 갖추면 비교합니다.</p>}
        <p className="small-note">현금화 비용·취득 및 거래 비용·비상금·LTV·소득 한도·월 상환능력을 함께 확인합니다. 시점은 금융기관 승인이나 확정 구매일을 뜻하지 않습니다.</p>
      </section>
       <div id="housing-strategies" tabIndex={-1}><Suspense fallback={<div className="chart-loading">주거 거래 편집기 불러오는 중…</div>}><HousingStrategiesPanel user={user} onChange={onChange} /></Suspense></div>
    </>}
  </div>
}
