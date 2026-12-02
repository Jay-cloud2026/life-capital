import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { Apartment, LoanOffer } from '../domain/housing'
import type { PropertyPrice } from '../domain/propertyPrice'
import type { planningPrices } from '../lib/planningPrices'
import type { readPropertyCache } from '../lib/propertyApi'
import type { UserData } from '../domain/types'
import type { HousingAssumptions, HousingStrategy, HousingTransaction } from '../domain/transactions'
import { shareOf } from '../domain/ownedProperty'
import { financialOverview } from '../engines/financialLedger'
import { assessHousingLoans, collateralProducts, compareMortgage, compareQuotedLoan, houseCount, knownRegulatedAtPurchase, mortgageDebt, policyCheckedOn, policySources, type CollateralProduct } from '../engines/housingPolicy'
import { acquisitionPlan, ACQUISITION_SOURCE, brokerCeiling, BROKER_SOURCE, CAPITAL_GAINS_SOURCE, FIRST_HOME_SOURCE, ONE_HOME_SOURCE, salePlan, type Answer } from '../engines/propertyTax'
import { shiftMonth } from '../engines/salary'
import { favoriteReference } from '../lib/propertyFavorites'
import { districts } from '../domain/propertyRegions'
import { money } from '../lib/format'
import { DecimalField, MoneyField, newId, SelectField, TextField, todayLocal } from '../components/FinanceFields'
import { AdvancedSettings } from '../components/SettingsEditor'
import AssumptionField, { assumptionExamples } from '../components/AssumptionField'
import HousingGrowthFields from '../components/HousingGrowthFields'
import { planWithoutPurchase, projectHomePlan, purchaseTiming } from '../engines/homePlan'
import { validDate } from '../storage/financeValidation'
import { annuityPayment } from '../engines/loan'
import PropertyPricePanel, { PriceDetails } from './PropertyPricePanel'

const ProjectionChart = lazy(() => import('../components/ProjectionChart'))

function Question({ label, value, onChange }: { label: string; value: Answer; onChange: (value: Answer) => void }) {
  return <SelectField label={label} value={value} onChange={value => onChange(value as Answer)}>
    <option value="">잘 모르겠어요</option><option value="yes">네</option><option value="no">아니요</option>
  </SelectField>
}

export default function HomePlanPanel({ user, apartment, prices, priceCache, onPriceCache, onPrice, sellingId, onSelect, onSell, onMarket, onProfile, onFinance, onApply, onOffers }: {
  user: UserData; apartment?: Apartment; prices: ReturnType<typeof planningPrices> | null; sellingId: string
  priceCache: ReturnType<typeof readPropertyCache>; onPriceCache: (cache: ReturnType<typeof readPropertyCache>) => void; onPrice: (value: PropertyPrice) => boolean
  onSelect: (id: string) => void; onSell: (id: string) => void; onMarket: () => void; onProfile: () => void
  onFinance: (page: 'assets' | 'cashflow' | 'loans' | 'projection') => void
  onApply: (plan: HousingStrategy) => boolean
  onOffers: (offers: LoanOffer[]) => boolean
}) {
  const today = todayLocal()
  const [date, setDate] = useState(today)
  const [yearsInput, setYears] = useState<number | null>(null)
  const [bankRate, setBankRate] = useState<number | null>(null)
  const [ltv, setLtv] = useState<number | null>(null)
  const [quotedBankRate, setQuotedBankRate] = useState<number | null>(null)
  const [loanId, setLoanId] = useState('bank')
  const [offerName, setOfferName] = useState('')
  const [offerRate, setOfferRate] = useState<number | null>(null)
  const [offerCap, setOfferCap] = useState<number | null>(null)
  const [offerConfirmed, setOfferConfirmed] = useState<Answer>('')
  const [assumptions, setAssumptions] = useState<HousingAssumptions>({})
  const [runId, setRunId] = useState('')
  const [savedSignature, setSavedSignature] = useState('')
  const resultRef = useRef<HTMLElement>(null)
  const inputRef = useRef<HTMLHeadingElement>(null)
  const [ordinary, setOrdinary] = useState<Answer>('')
  const [discount, setDiscount] = useState<Answer>('')
  const [saleOrdinary, setSaleOrdinary] = useState<Answer>('')
  const [residence, setResidence] = useState('')
  const [otherSales, setOtherSales] = useState<Answer>('')
  const [otherCosts, setOtherCosts] = useState<number | null>(null)
  const [salePrice, setSalePrice] = useState<number | null>(null)
  const [collateral, setCollateral] = useState<Partial<Record<CollateralProduct, number>>>({})
  const [actualBroker, setActualBroker] = useState<number | null>(null)
  const [manualRegion, setManualRegion] = useState('')
  const [saleBrokerOverride, setSaleBrokerOverride] = useState<number | null>(null)
  const [buyExtra, setBuyExtra] = useState<number | null>(null)
  const [replaceExpense, setReplaceExpense] = useState('')
  const [afterHousingCost, setAfterHousingCost] = useState<number | null>(null)
  const [otherAmount, setOtherAmount] = useState<number | null>(null)
  const [otherRate, setOtherRate] = useState<number | null>(null)
  const [otherMonths, setOtherMonths] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [includeSale, setIncludeSale] = useState(false)
  const [applyDiscount, setApplyDiscount] = useState(false)
  const [futureAccepted, setFutureAccepted] = useState(false)
  const housing = user.simulation.housing
  const offers = housing.loanOffers ?? []
  const storedOffer = offers.find(item => `offer:${item.id}` === loanId)
  const years = storedOffer?.years ?? yearsInput ?? 30
  const holdings = user.wealth.accounts.filter(account => account.ownedProperty)
  const selectedAccount = holdings.find(account => account.id === sellingId)
  const owned = selectedAccount?.ownedProperty
  const currentPrice = salePrice ?? owned?.currentPrice ?? null
  const priceBasis = prices?.selected ?? null
  const price = priceBasis?.price ?? null
  const automaticRegion = apartment && (favoriteReference(apartment)?.region ?? apartment.region)
  const region = automaticRegion || manualRegion
  const homes = houseCount(user)
  const needsFutureConsent = date > today || date > '2026-12-31'
  const loanAsOf = date > '2026-12-31' && futureAccepted ? policyCheckedOn : date
  const loan = apartment ? assessHousingLoans(user, { region, price, area: apartment.area, collateral }, loanAsOf, years, quotedBankRate ?? bankRate ?? 5, includeSale && !!owned) : null
  const hasCollateral = (id: string): id is CollateralProduct => collateralProducts.some(item => item === id)
  function collateralFor(id: string) {
    const value = hasCollateral(id) ? collateral[id] : undefined
    // For policy purchase loans keep LTV within the smaller of purchase and evaluation.
    return value !== undefined && price !== null && ['hf', 'didimdol', 'newlywed', 'baby'].includes(id)
      ? Math.min(price, value) : value ?? price
  }
  const existing = useMemo(() => mortgageDebt(user, today.slice(0, 7), includeSale ? sellingId : ''), [user, today, sellingId, includeSale])
  const overview = useMemo(() => financialOverview(user, today.slice(0, 7)), [user, today])
  const monthlyRoom = overview.budget.surplus === null ? null : Math.max(0, overview.budget.surplus - (includeSale ? owned?.monthlyRent ?? 0 : 0))
  const rawCash = user.wealth.accounts.some(account => account.kind === 'cash') ? overview.cash : null
  const reserve = user.wealth.projection.cashReserve ?? 0
  const available = rawCash === null ? null : rawCash - reserve
  const first = user.profile.personal?.firstHome ?? ''
  const tax = acquisitionPlan({ price, area: apartment?.area ?? null, region, date,
    homes: includeSale && owned && homes === '1' ? '0' : homes, share: 100, ordinary, first, qualify: discount })
  const sale = owned && currentPrice ? salePlan({
    acquired: owned.acquiredOn, sold: date, price: currentPrice, cost: owned.purchasePrice, share: owned.sharePercent,
    homes, ordinary: saleOrdinary, residence, otherSales, expenses: owned.acquisitionTax + owned.acquisitionBrokerage + (otherCosts ?? 0),
    regulatedAtPurchase: knownRegulatedAtPurchase(owned.market?.region, owned.acquiredOn),
  }) : null
  const saleTax = sale?.total ?? null
  const saleBroker = saleBrokerOverride ?? (owned && currentPrice ? (owned.saleCosts > 0 ? owned.saleCosts : owned.sharePercent === 100 ? brokerCeiling(currentPrice, owned.market?.region) : null) : null)
  const saleNet = owned && saleTax !== null && saleBroker !== null && currentPrice !== null
    ? shareOf(currentPrice, owned.sharePercent) - saleTax - saleBroker - owned.tenantDeposit
      - user.wealth.loans.filter(loan => owned.loanIds.includes(loan.id)).reduce((sum, loan) => sum + loan.balance, 0) : null
  const broker = actualBroker ?? ('high' in tax ? tax.brokerage : null)
  const purchaseTax = 'high' in tax ? applyDiscount && tax.confirmed ? tax.high : tax.before : null
  const totalCost = purchaseTax !== null && broker !== null ? purchaseTax + broker + (buyExtra ?? 0) : null
  const proceeds = includeSale ? saleNet : 0
  const cash = available === null || proceeds === null ? null : available + proceeds
  const product = loan?.products.find(item => item.id === (storedOffer ? 'custom' : loanId))
  const shownProduct = product && ltv !== null && !product.requiresTerms ? { ...product, ltv } : product
  const quoted = !!product?.requiresTerms
  const termsAllowed = !!product && product.status !== '일반 조건 벗어남' && (['custom', 'workplace'].includes(product.id)
    || loanAsOf >= '2026-12-01' && loanAsOf <= '2026-12-31' && (product.id === 'balance' || [10, 15, 20, 30].includes(years)))
  const rate = quoted ? storedOffer?.rate ?? offerRate : shownProduct?.rate ?? null
  const productCap = ['didimdol', 'newlywed', 'baby'].includes(loanId) ? product?.cap : undefined
  const cap = storedOffer?.cap ?? (offerCap === null ? null : Math.min(offerCap, productCap ?? Infinity))
  const assumedRatio = storedOffer ? storedOffer.ltv : ltv ?? product?.ltv ?? null
  const quoteRatio = productCap === undefined ? assumedRatio : Math.min(assumedRatio ?? 100, product?.ltv ?? 100)
  const comparison = shownProduct && loan && price && rate !== null ? quoted ?
    termsAllowed && offerConfirmed === 'yes' ? compareQuotedLoan({ rate, cap, ratio: quoteRatio }, price, years, monthlyRoom, cash, totalCost, collateralFor(shownProduct.id) ?? price) : null
    : compareMortgage(shownProduct, price, shownProduct.id === 'bank' ? loan.personalIncome : loan.familyIncome, existing, years, monthlyRoom, cash, totalCost, collateralFor(shownProduct.id) ?? price) : null
  const purchaseCashOnly = loanId === 'cash'
  const beforeCosts = price !== null && totalCost !== null ? price + totalCost : null
  const limit = purchaseCashOnly ? 0 : comparison?.sustainable ?? null
  const requiredEquity = beforeCosts !== null && limit !== null ? Math.max(0, beforeCosts - limit) : null
  const month = date.slice(0, 7)
  const currentMonth = today.slice(0, 7)
  const baseline = useMemo(() => runId ? planWithoutPurchase(user, assumptions) : null, [user, assumptions, runId])
  const timing = baseline && validDate(date) && proceeds !== null
    ? purchaseTiming(baseline, currentMonth, month, rawCash, requiredEquity === null ? null : Math.max(0, requiredEquity + reserve - proceeds)) : null
  const transactionCash = timing?.targetCash != null && proceeds !== null ? timing.targetCash + proceeds - reserve : null
  const needed = purchaseCashOnly ? 0 : comparison?.needed ?? null
  const shortfall = requiredEquity === null || cash === null ? null : Math.max(0, Math.ceil(requiredEquity - cash))
  const targetShortfall = requiredEquity === null || transactionCash === null ? null : Math.max(0, Math.ceil(requiredEquity - transactionCash))
  const forecastEnd = shiftMonth(user.wealth.projection.startMonth, user.wealth.projection.months - 1)
  const dateOutsideForecast = !validDate(date) || month < currentMonth || month < user.wealth.projection.startMonth || month > forecastEnd
  const missing = [
    !apartment ? '관심 아파트를 선택하세요. 시장에서 실거래가 없어도 등록할 수 있어요.'
      : price === null ? '구매가격을 선택하거나 직접 입력하세요.' : '',
    purchaseTax === null ? tax.message : '',
    broker === null ? '중개비를 확인하지 못했어요. 알려진 약정 비용이 있으면 상세에 입력하세요.' : '',
    rawCash === null ? '자산 및 투자에서 바로 쓸 수 있는 입출금 잔액을 등록하세요.' : '',
    dateOutsideForecast ? `거래일은 이번 달부터 ${forecastEnd}까지의 예측 구간 안으로 선택하세요.` : '',
    needsFutureConsent && !futureAccepted ? '거래일의 기준은 확인이 필요해요. 현재 기준이 유지된다는 가정을 선택하거나 거래일을 바꿔 주세요.' : '',
    includeSale && proceeds === null ? '매도 예상 세금과 내 부담 거래비를 확인해야 매도 자금을 넣을 수 있어요.' : '',
    !purchaseCashOnly && limit === null ? !product || product.status === '일반 조건 벗어남' ? '이 목적에 사용 가능한 대출을 선택하세요.'
      : quoted ? '대출 한도·금리와 구입에 쓰는 조건을 확인하거나 다른 상품을 선택하세요.'
      : '대출 카드의 확인 항목을 확인하세요. 등록한 세전 소득, 생활비와 기존 대출 상환 정보가 있어야 한도를 계산해요.' : '',
  ].filter((value): value is string => !!value)
  function transaction(id: string, kind: 'buy' | 'sell', name: string, accountId: string): HousingTransaction {
    return { id, month, kind, name: name.slice(0, 100), accountId, price: null, costs: 0, saleTax: 0, annualGrowthPercent: 0, newLoan: null, closeLoanIds: [],
      fundingAccountIds: [], liquidationFeePercent: 0, reserve: 0, primaryResidence: false, replacesMonthlyHousingCost: 0, monthlyHousingCost: 0, annualHousingCostGrowthPercent: 0 }
  }
  function makePlan(id: string, sellOnly = false): HousingStrategy | null {
    const transactions: HousingTransaction[] = []
    if ((includeSale || sellOnly) && owned && selectedAccount && currentPrice && saleTax !== null && saleBroker !== null) {
      transactions.push({ ...transaction(`${id}-sell`, 'sell', selectedAccount.name, selectedAccount.id), price: shareOf(currentPrice, owned.sharePercent), costs: saleBroker, saleTax })
    }
    if (!sellOnly && !missing.length && apartment && priceBasis && price && totalCost !== null && transactionCash !== null && limit !== null) {
      const buy = transaction(`${id}-buy`, 'buy', apartment.name, `home-${id}`)
      const amount = Math.min(limit, Math.max(0, Math.ceil(price + totalCost - transactionCash)))
      const newLoan = amount > 0 && product && rate !== null ? {
        id: `loan-${id}`, name: storedOffer?.name ?? product.name, kind: product.id === 'workplace' ? '사내대출' : product.id === 'custom' ? '기타' : '주택담보대출',
        balance: amount, originalPrincipal: amount,
        firstPaymentMonth: shiftMonth(month, 1), remainingMonths: years * 12, annualRate: rate,
        rateType: 'fixed' as const, rateChanges: [], method: 'annuity' as const, graceMonths: 0, extraMonthly: 0, extraPayments: [],
        prepaymentFeePercent: 0, prepaymentMode: 'reducePayment' as const,
      } : null
      const appliedCollateral = product && hasCollateral(product.id) ? collateralFor(product.id) : null
      transactions.push({ ...buy, price, priceBasis, costs: totalCost, newLoan, reserve, annualGrowthPercent: apartment.baseGrowth ?? 0,
        ...(newLoan && appliedCollateral !== null && product ? { collateral: { price: appliedCollateral, assumed: !collateral[product.id as CollateralProduct] } } : {}),
        primaryResidence: !!replaceExpense || afterHousingCost !== null,
        replacesExpenseId: replaceExpense || null, monthlyHousingCost: afterHousingCost ?? 0 })
    }
    if (!transactions.length || (!sellOnly && transactions.at(-1)?.kind !== 'buy')) return null
    const name = `${transactions.length > 1 ? '갈아타기' : sellOnly ? '집 팔기' : '집 사기'} · ${transactions.at(-1)!.name}`.slice(0, 100)
    return { id, name, transactions, assumptions }
  }
  const plan = runId ? makePlan(runId) : null
  const planSignature = plan ? JSON.stringify(plan) : ''
  const preview = useMemo(() => plan && baseline ? projectHomePlan(user, plan, baseline) : null,
    // The signature is stable when only presentation state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, planSignature, baseline])
  const buy = plan?.transactions.find(item => item.kind === 'buy')
  const nextMonth = preview?.result.rows.find(row => row.month === shiftMonth(month, 1))
  const chosenPayment = buy?.newLoan ? annuityPayment(buy.newLoan.balance, buy.newLoan.annualRate, buy.newLoan.remainingMonths) : buy ? 0 : null
  const housingExpenses = user.finance.flows.filter(flow => flow.kind === 'expense' && !flow.linkedLoanId && !flow.linkedPropertyId
    && ['월세', '주거비', '관리비'].includes(flow.category))
  useEffect(() => { if (runId) { resultRef.current?.focus({ preventScroll: true }); resultRef.current?.scrollIntoView({ block: 'start' }) } }, [runId])
  function savePlan(value: HousingStrategy | null) {
    if (!value) return
    const signature = JSON.stringify(value)
    if (signature === savedSignature) return
    const id = newId()
    if (onApply({ ...value, id })) {
      setSavedSignature(signature)
      setMessage(`‘${value.name}’ 전략을 저장했습니다. 미래 자산에 적용했어요.`)
    }
  }
  return <section className="panel editor-panel" aria-label="내 집 계획">
    <span className="eyebrow">HOME PLAN</span><h2 ref={inputRef} tabIndex={-1}>이 집을 사려면 얼마가 필요할까요?</h2>
    <p>저장한 아파트를 고르면 최근 가격과 내 재무정보를 연결합니다. 이 화면의 대출과 세금은 예상이며 실제 승인·납부액은 달라질 수 있어요.</p>
    <div className="form-grid">
      <SelectField label="구매할 아파트" value={apartment?.id ?? ''} onChange={id => { onSelect(id); setCollateral({}); setActualBroker(null); setManualRegion(''); setOrdinary(''); setApplyDiscount(false) }}>
        <option value="" disabled={housing.apartments.length > 0}>아파트를 먼저 저장해 주세요</option>
        {housing.apartments.map(item => <option key={item.id} value={item.id}>{item.name} · {item.area}㎡</option>)}
      </SelectField>
      <TextField label="예상 거래일" value={date} type="date" onChange={value => { setDate(value); setFutureAccepted(false) }} />
    </div>
    <div className="button-row"><button className="button secondary" onClick={onMarket}>시장으로 가서 찾기</button>
      <button className="button secondary" onClick={onProfile}>내 프로필 확인</button></div>
    {apartment && <p className="input-summary">{apartment.address} · 전용 {apartment.area}㎡</p>}
    {apartment && prices && <PropertyPricePanel key={apartment.id} apartment={apartment} prices={prices} cache={priceCache} onCache={onPriceCache} onSelect={onPrice} />}
    {apartment && !automaticRegion && <SelectField label="아파트가 있는 시·군·구" value={manualRegion} onChange={setManualRegion}>
      <option value="">잘 모르겠어요</option>{districts.map(item => <option key={item.code} value={item.code}>{item.province} {item.label}</option>)}
    </SelectField>}
    <p className="small-note">등록한 값: 세전 연 소득 {money(loan?.personalIncome ?? null)}{loan?.reportedIncomeYear && ` (${loan.reportedIncomeYear}년 원천징수 총급여 참고)`} · 입출금 잔액 {money(rawCash)} · 매달 남는 돈 {money(overview.budget.surplus)}{reserve > 0 && ` · 유지할 비상금 ${money(reserve)}`}</p>
    {(available === null || overview.budget.surplus === null || existing === null) && <div className="button-row">
      {available === null && <button className="text-button" onClick={() => onFinance('assets')}>쓸 수 있는 입출금 잔액 등록</button>}
      {overview.budget.surplus === null && <button className="text-button" onClick={() => onFinance('cashflow')}>매달 들어오고 나가는 돈 확인</button>}
      {existing === null && <button className="text-button" onClick={() => onFinance('loans')}>기존 대출이나 ‘대출 없음’ 등록</button>}
    </div>}
    <h3>1. 대출 비교</h3>
    {apartment && <p className="small-note">{price === null ? '가격 없이도 상품 조건을 볼 수 있어요. 금액 한도는 구매가격을 선택한 뒤 표시됩니다.' : '기관이 확인한 담보가격을 입력하지 않은 상품은 예상 매매가격으로 담보가를 가정한 비교입니다.'}</p>}
    {loan && <AdvancedSettings label="기관에서 안내한 상품별 담보가격">
      <p>금융기관에 확인한 평가액이 있는 상품만 입력하세요. 과거 실거래, 분양가, 공시가격이 심사에 자동 적용되지는 않습니다.</p>
      <div className="form-grid">{loan.products.flatMap(item => {
        const id = item.id
        return hasCollateral(id) ? [<MoneyField key={id} label={`${item.name} 심사용 담보가격`} value={collateral[id] ?? null}
          onChange={amount => setCollateral(previous => ({ ...previous, [id]: amount && amount > 0 ? amount : undefined }))} />] : []
      })}</div>
      <p className="small-note">보금자리론·디딤돌은 기관 기준에 따라 시세정보, 공시가격, 자격을 갖춘 신규 입주 단지의 분양가, 감정평가액 등을 확인합니다. 구입용 비교는 매매가격보다 높게 담보를 반영하지 않습니다.{' '}
        <a href={policySources.hfAppraisal} target="_blank" rel="noreferrer">보금자리론 평가 기준</a> · <a href={policySources.didimdolAppraisal} target="_blank" rel="noreferrer">디딤돌 평가 기준</a>
      </p>
    </AdvancedSettings>}
    {loanAsOf !== date && <p className="notice">미래에 적용될 기준은 아직 알 수 없어, 현재 확인된 대출 조건과 금리를 가상 비교에 사용합니다.</p>}
    <div className="form-grid">
      <AssumptionField label="몇 년에 걸쳐 갚을까요?" value={yearsInput} onChange={setYears}
        examples={assumptionExamples.years} recommended={30} min={1} max={50} integer unit="년" automatic="자동 · 30년 비교 예시" />
      <AssumptionField label="은행 금리 비교 예시" value={bankRate} onChange={setBankRate}
        examples={assumptionExamples.interest} recommended={5} max={30} automatic="자동 · 연 5% 비교 예시" />
    </div>
    {loan ? <div className="form-grid guided-loans">{loan.products.slice(0, 2).map(item => {
      const result = price && compareMortgage(item, price, item.id === 'bank' ? loan.personalIncome : loan.familyIncome, existing, years, monthlyRoom, cash, totalCost, collateralFor(item.id) ?? price)
      return <div key={item.id}><h4>{item.name}</h4><strong>{item.status}</strong>
        <p className="small-note">{item.reasons.join(' ')}</p>
        {item.rate !== undefined && <p>{item.id === 'bank' ? quotedBankRate === null ? '예시 금리' : '직접 등록한 은행 제안 금리' : '공시 기본 금리'} 연 {item.rate}% · {years}년</p>}
        {item.rateRange && <p>공식 상품 안내 금리 {item.rateRange} · 실제 적용 금리 확인 필요</p>}
        {item.cap !== undefined && item.status !== '일반 조건 벗어남' && <p className="small-note">상품·규제 상한 {money(item.cap)}</p>}
        {result && <p>담보 기준 {money(result.priceLimit)} 이내 · 소득·대출 반영 {money(result.limit)}</p>}
        {price !== null && hasCollateral(item.id) && <p className="small-note">비교에 사용한 담보가격 {money(collateralFor(item.id))} · {collateral[item.id] ? '기관 안내값을 반영한 입력' : '담보가 미확인 · 예상 매매가를 가정'}</p>}
        <AdvancedSettings label="공식 기준과 출처"><p>확인일 {policyCheckedOn}{item.id === 'hf' && ' · 2026년 12월 아낌e 기본금리(우대 제외)'}
          {item.ltv !== undefined && ` · 집값 대비 ${item.ltv}% (LTV)`}{item.ratio !== undefined && ` · 소득 대비 ${item.ratio}% (${item.ratioType?.toUpperCase()})`}
          {item.secondaryDti !== undefined && ` · 주택대출 중심 ${item.secondaryDti}% (DTI)`}
          {item.stress !== undefined && ` · 변동금리 심사 가정 +${item.stress}%p`}</p>
          <p><a href={item.source} target="_blank" rel="noreferrer">공식 상품·규제 기준</a>{item.id === 'hf' && <> · <a href={policySources.hfRates} target="_blank" rel="noreferrer">공시 금리</a></>}
            {item.id === 'bank' && <> · <a href={policySources.regions} target="_blank" rel="noreferrer">지역 지정</a> · <a href={policySources.caps} target="_blank" rel="noreferrer">구입 한도</a> · <a href={policySources.stress} target="_blank" rel="noreferrer">심사용 가산 금리</a></>}</p>
        </AdvancedSettings>
      </div>
    })}</div> : <p className="empty-copy">매매 가격이 있는 관심 아파트를 선택하면 상품 차이를 비교할 수 있어요.</p>}
    {loan && <details className="advanced"><summary>정책·분양·전세·사내대출 모두 비교</summary>
      <p className="small-note">현재 아파트 매매에 바로 쓸 수 있는지 구분했습니다. 개별 단지나 회사에서 확인한 조건은 가상 대출로 비교할 수 있어요.</p>
      <div className="form-grid guided-loans">{loan.products.slice(2).map(item => <div key={item.id}>
        <h4>{item.name}</h4><strong>{item.status}</strong><p>{item.reasons.join(' ')}</p>
        {item.rateRange && <p>공개 금리 범위 {item.rateRange}</p>}
        {item.cap !== undefined && <p>공개 상품 상한 {money(item.cap)} · 개인별 승인액 아님</p>}
        {item.ratio !== undefined && <p>집값 대비 {item.ltv}% · 소득 대비 {item.ratio}% · 일반 10·15·20·30년</p>}
        {item.source && <a href={item.source} target="_blank" rel="noreferrer">공식 안내 · {policyCheckedOn} 확인</a>}
      </div>)}</div>
      <h4>전세·중도금 등 따로 받을 대출의 월 이자 비교</h4>
      <div className="form-grid">
        <MoneyField label="따로 비교할 대출 금액" value={otherAmount} onChange={setOtherAmount} />
        <AssumptionField label="따로 비교할 연 금리" value={otherRate} onChange={setOtherRate} examples={[2.5, 3.5, 5]} max={30} />
        <AssumptionField label="이자만 내는 기간" value={otherMonths} onChange={setOtherMonths} examples={[12, 24, 36]} unit="개월" min={1} max={600} integer />
      </div>
      {otherAmount !== null && otherRate !== null && otherMonths !== null && <p>매달 이자만 {money(otherAmount * otherRate / 1200)} · {otherMonths}개월 이자 합계 {money(otherAmount * otherRate / 1200 * otherMonths)} · 만기 원금 {money(otherAmount)}</p>}
      <p className="small-note">처음에 전액을 빌리고 매달 이자만 낸다는 예시입니다. 실제 분할 실행·보증료·잔금 전환은 포함하지 않으며, 집을 살 자금에는 더하지 않습니다.</p>
      <p><a href="#housing-strategies">전월세 입주·주거 거래 전략 편집으로 이동</a></p>
    </details>}
    {apartment && <AdvancedSettings label="이미 제안받은 은행 금리">
      <DecimalField label="은행이 제안한 연 금리" value={quotedBankRate} max={30} onChange={setQuotedBankRate} />
      <p className="small-note">아직 받은 금리가 없으면 비워 두세요. 선택한 예시만 시뮬레이션에 씁니다. 앞으로 금리가 달라지더라도 이 비교에서는 같은 금리로 계산해요.</p>
    </AdvancedSettings>}
    <h3>2. 집을 살 때 내는 세금</h3>
    <Question label="개인이 일반 아파트를 계약으로 사는 건가요? (상속·증여 제외)" value={ordinary} onChange={setOrdinary} />
    {first === 'yes' && price !== null && price <= 1_200_000_000 && <Question label="성인 대한민국 국민으로 직접 살 집이며, 3년 안에 팔거나 임대할 계획이 없나요?" value={discount} onChange={setDiscount} />}
    {'message' in tax ? <p className="notice">{tax.message}</p> : <div className="notice">
      <p>예상 취득 관련 세금 <strong>{money(tax.low)}{tax.low !== tax.high && ` ~ ${money(tax.high)}`}</strong> · 중개비 {broker === null ? '확인 필요' : money(broker)} {actualBroker === null && broker !== null && '(서울 상한, 부가세 별도)'}</p>
      <p className="small-note">{tax.future && '현재 확인한 법령이 계속된다고 가정했습니다. '}취득세·지방교육세·면적에 따른 농어촌특별세를 포함합니다. 등기·이사 등은 별도예요.</p>
      {tax.confirmed && <Question label="첫 집 감면을 가상 계획에 넣을까요?" value={applyDiscount ? 'yes' : 'no'} onChange={answer => setApplyDiscount(answer === 'yes')} />}
    </div>}
    <AdvancedSettings label="중개비 직접 입력과 세금 기준">
      <div className="form-grid"><MoneyField label="이미 협의한 구매 중개비" value={actualBroker} onChange={setActualBroker} />
        <MoneyField label="이사·등기 등 넣을 추가 비용" value={buyExtra} onChange={setBuyExtra} /></div>
      <p className="small-note">2026-07-01 시행 지방세법 · {policyCheckedOn} 확인 · 한 채도 없는 개인의 일반 매매와 지분 100% 가정. 지방교육세는 감면 전 금액으로 보수적으로 추정합니다.
        {' '}<a href={ACQUISITION_SOURCE} target="_blank" rel="noreferrer">취득세 법령</a> · <a href={FIRST_HOME_SOURCE} target="_blank" rel="noreferrer">첫 집 감면</a> · <a href={BROKER_SOURCE} target="_blank" rel="noreferrer">서울 중개비</a></p>
    </AdvancedSettings>
    {holdings.length > 0 && <>
      <h3>3. 보유한 집을 팔 때</h3>
      <SelectField label="팔 집 선택" value={sellingId} onChange={id => { onSell(id); setResidence(''); setSalePrice(null); setSaleBrokerOverride(null); setIncludeSale(false); setSaleOrdinary(''); setOtherSales(''); setOtherCosts(null) }}>
        <option value="">팔 계획 없음</option>{holdings.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
      </SelectField>
      {owned && <><p>등록 정보: {owned.address || '지역 미등록'} · {owned.area}㎡ · {owned.acquiredOn}에 {money(owned.purchasePrice)}에 구매 · 내 지분 {owned.sharePercent}% · 현재 평가 {money(owned.currentPrice)}</p>
        {owned.acquisitionTax > 0 && <p className="small-note">살 때 낸 것으로 등록한 세금 {money(owned.acquisitionTax)}을 매도 세금 계산에 가져왔어요.</p>}
        <Question label="한국에 사는 가족의 일반 매매인가요? (상속·증여·입주권·임대 특례 없음)" value={saleOrdinary} onChange={setSaleOrdinary} />
        <SelectField label="이 집에 실제로 산 기간" value={residence} onChange={setResidence}><option value="">잘 모르겠어요</option>
          {Array.from({ length: 101 }, (_, i) => <option key={i} value={i}>{i === 0 ? '1년 미만 또는 살지 않았어요' : `${i}년 이상`}</option>)}
        </SelectField>
        {saleTax !== null && saleTax > 0 && <Question label="같은 해에 다른 집이나 토지도 팔았나요?" value={otherSales} onChange={setOtherSales} />}
        {sale && ('message' in sale ? <p className="notice">{sale.message}</p> : <div className="notice"><p>예상 매도 세금 <strong>{money(sale.total)}</strong> · 매도 후 지금 기준 확보 예상액 {money(saleNet)}</p>
          <p className="small-note">{sale.holding}년 보유 · {sale.basis} · 지방소득세 포함{sale.future && ' · 현재 기준이 유지된다는 가정'}</p></div>)}
        <AdvancedSettings label="실제 매도 가격·증빙 비용과 세금 기준"><MoneyField label="가상 매도할 전체 가격 (비우면 평가액)" value={salePrice} onChange={setSalePrice} />
          <MoneyField label="예상 매도 중개비·거래비 (내 부담분)" value={saleBrokerOverride} onChange={setSaleBrokerOverride} />
          <MoneyField label="추가로 증빙할 비용 (등록한 취득 비용 제외)" value={otherCosts} onChange={setOtherCosts} />
          <p>세금은 보수적으로 확인된 비용만 빼며, 집을 팔 때 상환하는 대출은 실제 확보액에서 별도로 뺍니다.
            {' '}<a href={ONE_HOME_SOURCE} target="_blank" rel="noreferrer">국세청 1주택 기준</a> · <a href={CAPITAL_GAINS_SOURCE} target="_blank" rel="noreferrer">국세청 양도세 계산</a></p>
        </AdvancedSettings>
        <div className="button-row">{saleTax !== null && saleBroker !== null && <button type="button" className="button secondary" aria-pressed={includeSale}
          onClick={() => setIncludeSale(value => !value)}>{includeSale ? '매도 자금 반영 중 · 취소' : '판 돈을 다음 집에 쓰기'}</button>}
           <button className="button secondary" disabled={saleTax === null || saleBroker === null || dateOutsideForecast || needsFutureConsent && !futureAccepted}
            onClick={() => savePlan(makePlan(newId(), true))}>매도만 미래 자산에 적용</button></div>
      </>}
    </>}
    <h3>4. 시뮬레이션 조건</h3>
    <SelectField label="가상 계획에 사용할 대출" value={loanId} onChange={value => {
      setLoanId(value); setOfferCap(null); setOfferRate(null); setOfferName(''); setOfferConfirmed('')
    }}>
      <option value="bank">은행 담보대출 예시</option><option value="cash">대출 없이 사기</option>
      {loan?.products.filter(item => item.id !== 'bank').map(item => <option key={item.id} value={item.id}
        disabled={item.status === '일반 조건 벗어남' || !item.requiresTerms && item.id !== 'hf'}>{item.name} · {item.status}</option>)}
      {offers.map(offer => <option key={offer.id} value={`offer:${offer.id}`}>{offer.name} · 저장한 가상 대출</option>)}
    </SelectField>
    {quoted && <div className="notice subtle">
      <p>{product?.reasons.join(' ')} 아래 금액은 직접 입력한 시뮬레이션 조건이며 공식 한도 계산을 대신하지 않습니다.</p>
      {productCap !== undefined && <p className="small-note">공개 상품 상한과 집값 대비 기준을 넘지 않게 제한합니다. 입력한 금리를 기간 내내 유지하는 가정이며, 특례 기간이 끝난 뒤 조건은 반영하지 않습니다.</p>}
      {termsAllowed ? <>
        <Question label="이 대출을 해당 주택 구입에 쓸 수 있다고 가정할까요?" value={offerConfirmed} onChange={setOfferConfirmed} />
        {storedOffer ? <p>저장 조건: 최대 {money(storedOffer.cap)} · 연 {storedOffer.rate}% · {storedOffer.years}년</p> : <div className="form-grid">
          <AssumptionField label="직접 비교할 대출 금리" value={offerRate} onChange={setOfferRate}
            examples={[2, 3, 4, 5, 6]} max={30} automatic="제안받은 금리 또는 예시 선택" />
          <MoneyField label="제안받거나 가정한 대출 금액 상한" value={offerCap} onChange={setOfferCap} />
          {product?.id === 'custom' && <TextField label="내 대출 조건 이름" value={offerName} onChange={setOfferName} required={false} />}
        </div>}
        {product?.id === 'custom' && !storedOffer && <button className="button secondary" disabled={!offerName.trim() || !(offerCap && offerCap > 0) || offerRate === null || offers.length >= 20}
          onClick={() => {
            if (!offerCap || offerRate === null) return
            const id = newId()
            if (onOffers([...offers, { id, name: offerName.trim(), rate: offerRate, cap: offerCap, years, ltv }])) setLoanId(`offer:${id}`)
          }}>내 대출 조건 저장</button>}
        {storedOffer && <button className="text-button" onClick={() => {
          if (onOffers(offers.filter(item => item.id !== storedOffer.id))) setLoanId('custom')
        }}>저장한 가상 대출 삭제</button>}
      </> : <p>이 날짜·기간·용도는 지원 범위 밖이에요. 다른 상품이나 기간을 선택하세요.</p>}
    </div>}
    <AdvancedSettings label="집값 대비 대출·성장률 가정">
      <div className="form-grid">
        <AssumptionField label="집값 대비 대출 비율 가정" value={ltv} onChange={setLtv} examples={assumptionExamples.ltv}
          automatic="자동 · 확인한 상품 기준" />
        <HousingGrowthFields value={assumptions} onChange={setAssumptions} />
      </div>
      <p>바꾼 값은 이 전략에만 적용합니다. 기존 공통 설정과 실제 재무정보는 유지됩니다. 미등록 상승률은 변화 없음으로 시작합니다.</p>
    </AdvancedSettings>
    <AdvancedSettings label="이사한 뒤 달라지는 매달 생활비">
      <p>선택하지 않으면 기존 생활비가 계속된다고 가정합니다. 앞으로 내지 않을 등록 지출이 있다면 그 항목만 선택하세요.</p>
      {housingExpenses.length > 0 && <SelectField label="이사 후 내지 않을 등록 지출" value={replaceExpense} onChange={setReplaceExpense}>
        <option value="">기존 지출 그대로</option>{housingExpenses.map(flow => <option key={flow.id} value={flow.id}>{flow.name} · {money(flow.amount)}</option>)}
      </SelectField>}
      <MoneyField label="새 집에서 추가로 낼 월 관리비 등" value={afterHousingCost} onChange={setAfterHousingCost} />
    </AdvancedSettings>
    {needsFutureConsent && <Question label="현재 확인한 대출·세금 기준이 미래에도 같다고 가정할까요?" value={futureAccepted ? 'yes' : 'no'} onChange={answer => setFutureAccepted(answer === 'yes')} />}
    <button className="button primary" type="button" onClick={() => setRunId(newId())}>{runId ? '다시 시뮬레이션 실행' : '시뮬레이션 실행'}</button>
    {runId && <section className="panel editor-panel home-plan-results" tabIndex={-1} ref={resultRef} aria-label="주택 구매 결과">
      <span className="eyebrow">RESULTS</span>
      <h3>주택 구매 결과</h3>
      <p className="small-note">조건을 바꾸면 결과가 바로 갱신됩니다. 대출 승인이 아닌 자금 계산입니다.</p>
      {priceBasis && <PriceDetails value={priceBasis} />}
      {missing.length > 0 ? <div className="notice" role="status"><strong>계산하려면 아래 항목을 확인해 주세요.</strong><ul>{missing.map(item => <li key={item}>{item}</li>)}</ul></div>
        : <p className="notice" role="status">{shortfall === 0 ? '현재 입력 기준으로 구매 자금이 충분해요.' : `현재는 ${money(shortfall)}이 더 필요해요. 매수 시점을 늦추거나 더 낮은 가격의 집을 비교해 보세요.`}</p>}
      {!missing.length && month !== currentMonth && targetShortfall !== null && <p className="notice">
        {month} 예상: {targetShortfall === 0 ? '계획 자금이 모일 것으로 보여요.' : `${money(targetShortfall)}이 더 필요해요.`}
      </p>}
      <dl className="form-grid home-plan-metrics">
        <div><dt>{ltv === null && !quoted ? '예상 대출 한도' : '직접 가정한 대출 한도'}</dt><dd>{money(purchaseCashOnly ? 0 : comparison?.limit ?? null)}</dd></div>
        <div><dt>생활비 감안 대출 한도</dt><dd>{money(limit)}</dd></div>
        <div><dt>예상 취득세 등</dt><dd>{money(purchaseTax)}</dd></div>
        <div><dt>중개비·추가 비용</dt><dd>{money(broker === null ? null : broker + (buyExtra ?? 0))}</dd></div>
        <div><dt>내가 마련할 돈</dt><dd>{money(requiredEquity)}</dd></div>
        <div><dt>현재 부족 자금</dt><dd>{money(shortfall)}</dd></div>
        <div><dt>선택한 거래월 부족 자금</dt><dd>{money(targetShortfall)}</dd></div>
        <div><dt>지금 산다면 빌려야 할 돈</dt><dd>{money(needed)}</dd></div>
        <div><dt>자금이 처음 충분해지는 달</dt><dd>{timing?.first ?? (requiredEquity !== null && rawCash !== null && baseline?.rows.length ? '계산 구간 내 미확인' : '확인 필요')}</dd></div>
        <div><dt>목표일까지 더 모을 돈 (매달)</dt><dd>{money(timing?.additionalMonthly ?? null)}</dd></div>
      </dl>
      <p className="small-note">구매 가능 시점은 현재 선택한 가격·비용·대출 한도와 매도 예상액을 고정하고, 지금의 수입·생활비로 쌓이는 현금을 비교합니다. 월 추가 저축액은 기존 예상 저축에 더할 금액입니다.</p>
      {!preview && baseline?.errors.map(error => <p className="notice" key={error}>{error}</p>)}
      {!preview && !missing.length && transactionCash === null && <p className="notice">선택한 거래월까지 현금을 예측할 수 없어요. 예측 기간이나 현재 재무정보를 확인해 주세요.</p>}
      {preview && <>
        {preview.result.errors.map(error => <p className="notice" key={error}>{error}</p>)}
        {preview.result.failure && <p className="notice">{preview.result.failure.month}에 {preview.result.failure.reason === 'cash' ? `${money(preview.result.failure.shortfall)}이 부족해 계산이 멈췄어요.` : '금액 계산 한도를 넘었어요.'}</p>}
        <dl className="form-grid home-plan-metrics">
          <div><dt>가상 신규 대출 월 상환액</dt><dd>{money(chosenPayment)}</dd></div>
          <div><dt>구매 다음 달 예상 생활비</dt><dd>{money(nextMonth?.expenses ?? null)}</dd></div>
          <div><dt>대출 상환과 생활비 후 남는 돈</dt><dd>{money(nextMonth ? nextMonth.income - nextMonth.expenses - nextMonth.interest - nextMonth.principalPaid - nextMonth.loanFees : null)}</dd></div>
        </dl>
        {preview.points.length > 0 && <><h4>연도별 자산과 대출</h4><div className="projection-chart" aria-label="연도별 대출 잔액·누적 이자·미래 순자산·실질 구매력">
          <Suspense fallback={<p>그래프 준비 중…</p>}><ProjectionChart points={preview.points} /></Suspense>
        </div><div className="table-scroll"><table><thead><tr><th>연도</th><th>대출 잔액</th><th>누적 이자</th><th>예상 순자산</th><th>현재 돈 가치로 환산</th></tr></thead>
          <tbody>{preview.points.map(point => <tr key={point.month}><td>{point.month.slice(0, 4)}</td><td>{money(point.debt)}</td>
            <td>{money(point.cumulativeInterest)}</td><td>{money(point.netWorth)}</td><td>{money(point.realNetWorth)}</td></tr>)}</tbody></table></div></>}
        <h4>대안과 위험 상황 비교</h4>
        <p className="small-note">각 상황은 따로 적용합니다. 금리는 계약 전 높은 조건, 집값은 구매 다음 달 보유 부동산 전체, 소득은 거래월부터의 가정입니다.</p>
        <div className="table-scroll"><table><thead><tr><th>상황</th><th>마지막 계산 월</th><th>그 달 순자산</th><th>정지 여부</th></tr></thead>
          <tbody>{[{ name: '선택한 계획', result: preview.result }, ...preview.alternatives].map(({ name, result }) => <tr key={name}>
            <td>{name}</td><td>{result.rows.at(-1)?.month ?? '—'}</td><td>{money(result.rows.at(-1)?.netWorth ?? null)}</td>
            <td>{result.failure ? `${result.failure.month} 계산 중지` : result.errors[0] ?? '완료'}</td></tr>)}</tbody></table></div>
      </>}
      <div className="button-row"><button className="button secondary" onClick={() => inputRef.current?.focus()}>조건 바꾸기</button>
        <button className="button primary" disabled={!plan || !preview || preview.result.errors.length > 0 || savedSignature === planSignature}
          onClick={() => savePlan(plan)}>결과를 전략으로 저장</button>
        <a href="#housing-strategies">저장한 전략 편집·비교</a></div>
    </section>}
    {!!message && <p className="notice" role="status">{message} <button className="text-button" onClick={() => onFinance('projection')}>미래 자산 보기</button></p>}
  </section>
}
