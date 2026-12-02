import { useMemo, useState } from 'react'
import type { Apartment, PricePoint } from '../domain/housing'
import type { UserData } from '../domain/types'
import type { HousingStrategy, HousingTransaction } from '../domain/transactions'
import { shareOf } from '../domain/ownedProperty'
import { financialOverview } from '../engines/financialLedger'
import { assessHousingLoans, bankRates, compareMortgage, houseCount, knownRegulatedAtPurchase, mortgageDebt, policyCheckedOn, policySources, type RepaymentYears } from '../engines/housingPolicy'
import { acquisitionPlan, ACQUISITION_SOURCE, brokerCeiling, BROKER_SOURCE, CAPITAL_GAINS_SOURCE, FIRST_HOME_SOURCE, ONE_HOME_SOURCE, salePlan, type Answer } from '../engines/propertyTax'
import { shiftMonth } from '../engines/salary'
import { favoriteReference } from '../lib/propertyFavorites'
import { districts } from '../domain/propertyRegions'
import { money } from '../lib/format'
import { DecimalField, MoneyField, newId, SelectField, TextField, todayLocal } from '../components/FinanceFields'
import { AdvancedSettings } from '../components/SettingsEditor'

function Question({ label, value, onChange }: { label: string; value: Answer; onChange: (value: Answer) => void }) {
  return <SelectField label={label} value={value} onChange={value => onChange(value as Answer)}>
    <option value="">잘 모르겠어요</option><option value="yes">네</option><option value="no">아니요</option>
  </SelectField>
}

export default function HomePlanPanel({ user, apartment, quote, sellingId, onSelect, onSell, onMarket, onProfile, onFinance, onApply }: {
  user: UserData; apartment?: Apartment; quote: PricePoint | null; sellingId: string
  onSelect: (id: string) => void; onSell: (id: string) => void; onMarket: () => void; onProfile: () => void
  onFinance: (page: 'assets' | 'cashflow' | 'loans' | 'projection') => void
  onApply: (plan: HousingStrategy) => boolean
}) {
  const today = todayLocal()
  const [date, setDate] = useState(today)
  const [years, setYears] = useState<RepaymentYears>(30)
  const [bankRate, setBankRate] = useState<number>(5)
  const [quotedBankRate, setQuotedBankRate] = useState<number | null>(null)
  const [loanId, setLoanId] = useState('bank')
  const [ordinary, setOrdinary] = useState<Answer>('')
  const [discount, setDiscount] = useState<Answer>('')
  const [saleOrdinary, setSaleOrdinary] = useState<Answer>('')
  const [residence, setResidence] = useState('')
  const [otherSales, setOtherSales] = useState<Answer>('')
  const [otherCosts, setOtherCosts] = useState<number | null>(null)
  const [salePrice, setSalePrice] = useState<number | null>(null)
  const [buyPrice, setBuyPrice] = useState<number | null>(null)
  const [actualBroker, setActualBroker] = useState<number | null>(null)
  const [manualRegion, setManualRegion] = useState('')
  const [saleBrokerOverride, setSaleBrokerOverride] = useState<number | null>(null)
  const [buyExtra, setBuyExtra] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [includeSale, setIncludeSale] = useState(false)
  const [applyDiscount, setApplyDiscount] = useState(false)
  const [futureAccepted, setFutureAccepted] = useState(false)
  const housing = user.simulation.housing
  const holdings = user.wealth.accounts.filter(account => account.ownedProperty)
  const selectedAccount = holdings.find(account => account.id === sellingId)
  const owned = selectedAccount?.ownedProperty
  const currentPrice = salePrice ?? owned?.currentPrice ?? null
  const price = buyPrice ?? quote?.price ?? null
  const automaticRegion = apartment && favoriteReference(apartment)?.region
  const region = automaticRegion || manualRegion
  const homes = houseCount(user)
  const loanAsOf = date > '2026-12-31' && futureAccepted ? policyCheckedOn : date
  const loan = apartment && price ? assessHousingLoans(user, { region, price, area: apartment.area }, loanAsOf, years, quotedBankRate ?? bankRate, includeSale && !!owned) : null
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
  const totalCost = 'high' in tax && broker !== null ? (applyDiscount && tax.confirmed ? tax.high : tax.before) + broker + (buyExtra ?? 0) : null
  const cash = available === null || includeSale && saleNet === null ? null : available + (includeSale ? saleNet! : 0)
  const product = loan?.products.find(item => item.id === loanId)
  const comparison = product && loan && price ? compareMortgage(product, price, product.id === 'bank' ? loan.personalIncome : loan.familyIncome, existing, years, monthlyRoom, cash, totalCost) : null
  const purchaseCashOnly = loanId === 'cash'
  const needed = purchaseCashOnly ? 0 : comparison?.needed ?? null
  const ready = price !== null && totalCost !== null && cash !== null && (purchaseCashOnly ? cash >= price + totalCost : comparison?.shortfall === 0)
  const month = date.slice(0, 7)
  function transaction(kind: 'buy' | 'sell', name: string, accountId: string): HousingTransaction {
    return { id: newId(), month, kind, name, accountId, price: null, costs: 0, saleTax: 0, annualGrowthPercent: 0, newLoan: null, closeLoanIds: [],
      fundingAccountIds: [], liquidationFeePercent: 0, reserve: 0, primaryResidence: false, replacesMonthlyHousingCost: 0, monthlyHousingCost: 0, annualHousingCostGrowthPercent: 0 }
  }
  function apply(sellOnly = false) {
    const transactions: HousingTransaction[] = []
    if ((includeSale || sellOnly) && owned && selectedAccount && currentPrice && saleTax !== null && saleBroker !== null) {
      transactions.push({ ...transaction('sell', selectedAccount.name, selectedAccount.id), price: shareOf(currentPrice, owned.sharePercent), costs: saleBroker, saleTax })
    }
    if (!sellOnly && apartment && price && ready && needed !== null) {
      const buy = transaction('buy', apartment.name, `home-${newId()}`)
      const newLoan = needed && product?.rate !== undefined ? {
        id: `loan-${newId()}`, name: product.name, kind: '주택담보대출', balance: needed, originalPrincipal: needed,
        firstPaymentMonth: shiftMonth(month, 1), remainingMonths: years * 12, annualRate: product.rate,
        rateType: 'fixed' as const, rateChanges: [], method: 'annuity' as const, graceMonths: 0, extraMonthly: 0, extraPayments: [],
        prepaymentFeePercent: 0, prepaymentMode: 'reducePayment' as const,
      } : null
      transactions.push({ ...buy, price, costs: totalCost!, newLoan, reserve, annualGrowthPercent: apartment.baseGrowth ?? 0 })
    }
    if (!transactions.length || (!sellOnly && transactions.at(-1)?.kind !== 'buy')) return
    const name = `${transactions.length > 1 ? '갈아타기' : sellOnly ? '집 팔기' : '집 사기'} · ${transactions.at(-1)!.name}`.slice(0, 100)
    if (onApply({ id: newId(), name, transactions })) setMessage(`‘${name}’ 전략을 저장했습니다. 미래 자산에 적용했어요.`)
  }
  return <section className="panel editor-panel" aria-label="내 집 계획">
    <span className="eyebrow">HOME PLAN</span><h2>이 집을 사려면 얼마가 필요할까요?</h2>
    <p>저장한 아파트를 고르면 최근 가격과 내 재무정보를 연결합니다. 이 화면의 대출과 세금은 예상이며 실제 승인·납부액은 달라질 수 있어요.</p>
    <div className="form-grid">
      <SelectField label="구매할 아파트" value={apartment?.id ?? ''} onChange={id => { onSelect(id); setBuyPrice(null); setActualBroker(null); setManualRegion(''); setOrdinary(''); setApplyDiscount(false) }}>
        <option value="" disabled={housing.apartments.length > 0}>아파트를 먼저 저장해 주세요</option>
        {housing.apartments.map(item => <option key={item.id} value={item.id}>{item.name} · {item.area}㎡</option>)}
      </SelectField>
      <TextField label="예상 거래일" value={date} type="date" onChange={value => { setDate(value); setFutureAccepted(false) }} />
    </div>
    <div className="button-row"><button className="button secondary" onClick={onMarket}>시장으로 가서 찾기</button>
      <button className="button secondary" onClick={onProfile}>내 프로필 확인</button></div>
    {apartment && <p className="input-summary">최근 저장 가격 <strong>{money(quote?.price ?? null)}</strong> · {quote?.date ?? '매매 자료 없음'} · {apartment.address} · 전용 {apartment.area}㎡</p>}
    {apartment && !automaticRegion && <SelectField label="아파트가 있는 시·군·구" value={manualRegion} onChange={setManualRegion}>
      <option value="">잘 모르겠어요</option>{districts.map(item => <option key={item.code} value={item.code}>{item.province} {item.label}</option>)}
    </SelectField>}
    <p className="small-note">등록한 값: 세전 연 소득 {money(loan?.personalIncome ?? null)} · 입출금 잔액 {money(rawCash)} · 매달 남는 돈 {money(overview.budget.surplus)}{reserve > 0 && ` · 유지할 비상금 ${money(reserve)}`}</p>
    {(available === null || overview.budget.surplus === null || existing === null) && <div className="button-row">
      {available === null && <button className="text-button" onClick={() => onFinance('assets')}>쓸 수 있는 입출금 잔액 등록</button>}
      {overview.budget.surplus === null && <button className="text-button" onClick={() => onFinance('cashflow')}>매달 들어오고 나가는 돈 확인</button>}
      {existing === null && <button className="text-button" onClick={() => onFinance('loans')}>기존 대출이나 ‘대출 없음’ 등록</button>}
    </div>}
    <h3>1. 대출 비교</h3>
    {loanAsOf !== date && <p className="notice">미래에 적용될 기준은 아직 알 수 없어, 현재 확인된 대출 조건과 금리를 가상 비교에 사용합니다.</p>}
    <div className="form-grid">
      <SelectField label="몇 년에 걸쳐 갚을까요?" value={String(years)} onChange={v => setYears(Number(v) as RepaymentYears)}>
        {[10, 15, 20, 30].map(year => <option key={year} value={year}>{year}년{year === 30 ? ' (비교 기본값)' : ''}</option>)}
      </SelectField>
      <SelectField label="은행 금리 비교 예시" value={String(bankRate)} onChange={v => setBankRate(Number(v))}>
        {bankRates.map(rate => <option key={rate} value={rate}>연 {rate}% · 시뮬레이션 가정</option>)}
      </SelectField>
    </div>
    {loan ? <div className="form-grid guided-loans">{loan.products.map(item => {
      const result = price && compareMortgage(item, price, item.id === 'bank' ? loan.personalIncome : loan.familyIncome, existing, years, monthlyRoom, cash, totalCost)
      return <div key={item.id}><h4>{item.name}</h4><strong>{item.status}</strong>
        <p className="small-note">{item.reasons.join(' ')}</p>
        {item.rate !== undefined && <p>{item.id === 'bank' ? quotedBankRate === null ? '예시 금리' : '직접 등록한 은행 제안 금리' : '공시 기본 금리'} 연 {item.rate}% · {years}년</p>}
        {item.rateRange && <p>공식 상품 안내 금리 {item.rateRange} · 실제 적용 금리 확인 필요</p>}
        {item.cap !== undefined && item.status !== '일반 조건 벗어남' && <p className="small-note">상품·규제 상한 {money(item.cap)}</p>}
        {result && <p>담보 기준 {money(result.priceLimit)} 이내 · 소득·대출 반영 {money(result.limit)}</p>}
        <AdvancedSettings label="공식 기준과 출처"><p>확인일 {policyCheckedOn}{item.id === 'hf' && ' · 2026년 12월 아낌e 기본금리(우대 제외)'}
          {item.ltv !== undefined && ` · 집값 대비 ${item.ltv}% (LTV)`}{item.ratio !== undefined && ` · 소득 대비 ${item.ratio}% (${item.ratioType?.toUpperCase()})`}
          {item.secondaryDti !== undefined && ` · 주택대출 중심 ${item.secondaryDti}% (DTI)`}
          {item.stress !== undefined && ` · 변동금리 심사 가정 +${item.stress}%p`}</p>
          <p><a href={item.source} target="_blank" rel="noreferrer">공식 상품·규제 기준</a>{item.id === 'hf' && <> · <a href={policySources.hfRates} target="_blank" rel="noreferrer">공시 금리</a></>}
            {item.id === 'bank' && <> · <a href={policySources.regions} target="_blank" rel="noreferrer">지역 지정</a> · <a href={policySources.caps} target="_blank" rel="noreferrer">구입 한도</a> · <a href={policySources.stress} target="_blank" rel="noreferrer">심사용 가산 금리</a></>}</p>
        </AdvancedSettings>
      </div>
    })}</div> : <p className="empty-copy">매매 가격이 있는 관심 아파트를 선택하면 상품 차이를 비교할 수 있어요.</p>}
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
    <AdvancedSettings label="가격·중개비 직접 입력과 세금 기준">
      <div className="form-grid"><MoneyField label="가상 구매할 가격 (비우면 저장 가격)" value={buyPrice} onChange={setBuyPrice} />
        <MoneyField label="이미 협의한 구매 중개비" value={actualBroker} onChange={setActualBroker} />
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
          <button className="button secondary" disabled={saleTax === null || saleBroker === null || month < user.wealth.projection.startMonth || date > policyCheckedOn && !futureAccepted}
            onClick={() => apply(true)}>매도만 미래 자산에 적용</button></div>
      </>}
    </>}
    <h3>미래 자산에 넣어 보기</h3>
    <SelectField label="가상 계획에 사용할 대출" value={loanId} onChange={setLoanId}>
      <option value="bank">은행 담보대출 예시</option><option value="hf">보금자리론 후보</option><option value="cash">대출 없이 사기</option>
    </SelectField>
    {date > policyCheckedOn && <Question label="현재 확인한 대출·세금 기준이 미래에도 같다고 가정할까요?" value={futureAccepted ? 'yes' : 'no'} onChange={answer => setFutureAccepted(answer === 'yes')} />}
    <p>집값 외 확인한 비용 <strong>{money(totalCost)}</strong> · 빌려야 할 돈 <strong>{money(needed)}</strong> · 매달 갚을 돈 <strong>{money(purchaseCashOnly ? 0 : comparison?.payment ?? null)}</strong></p>
    {comparison?.shortfall ? <p className="notice">현재 가정에서 {money(comparison.shortfall)}이 더 필요해요. 더 모은 뒤 사거나, 다른 가격대의 집과 비교해 보세요.</p> : null}
    <p className="small-note">시뮬레이션에만 저장합니다. 성장률을 설정하지 않았다면 물가·생활비·급여는 변화 없음, 비상금 별도 지정 없음으로 시작합니다. 이사비·등기비·추가 관리비 및 은행별 수수료는 추가비용에 넣을 수 있어요.</p>
    <button className="button primary" disabled={!ready || !month || month < user.wealth.projection.startMonth || date > policyCheckedOn && !futureAccepted}
      onClick={() => apply()}>이 계획을 미래 자산에 적용</button>
    {!!message && <p className="notice" role="status">{message} <button className="text-button" onClick={() => onFinance('projection')}>미래 자산 보기</button></p>}
  </section>
}
