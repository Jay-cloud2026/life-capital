import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { Download, Plus, Trash2, Upload } from 'lucide-react'
import type { UserData } from '../domain/types'
import type { OwnedPropertySeed } from '../domain/ownedProperty'
import type { Apartment, HousingSettings } from '../domain/housing'
import { officialSaleSource, type OfficialTrade } from '../domain/propertyMarket'
import type { SimulationData } from '../domain/simulation'
import { housingBudget, latestPrice, priceAt } from '../engines/housing'
import { annuityPayment, calculateLoanSchedule } from '../engines/loan'
import { currentOverrides, runProjection } from '../engines/projection'
import { monthIndex, salaryBasis, shiftMonth } from '../engines/salary'
import { money } from '../lib/format'
import { CSV_HEADER, importPropertyCsv } from '../storage/propertyCsv'
import { Modal } from '../components/Modal'
import { AdvancedSettings, SettingsEditor } from '../components/SettingsEditor'
import { DecimalField, MoneyField, newId, PrivacyCover, SelectField, TextField, thisMonth } from '../components/FinanceFields'
const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
const HousingStrategiesPanel = lazy(() => import('./HousingStrategiesPanel'))
const OfficialPropertyPanel = lazy(() => import('./OfficialPropertyPanel'))
const PropertyTaxPanel = lazy(() => import('./PropertyTaxPanel'))
const CapitalGainsPanel = lazy(() => import('./CapitalGainsPanel'))
type Draft = { id: string; name: string; address: string; area: number | null; price: number | null; date: string; source: string }
const sourceNames = { official: '공식 실거래 저장', csv: 'CSV 입력', user: '사용자 입력' }

export default function RealEstatePage({ user, mode, hidden, onChange, onOwn }: { user: UserData; mode: 'market' | 'apartments' | 'housing'; hidden: boolean; onChange: (value: SimulationData) => boolean; onOwn: (seed: OwnedPropertySeed) => void }) {
  const sim = user.simulation; const housing = sim.housing; const settings = housing.settings
  const [draft, setDraft] = useState<Draft | null>(null)
  const [selected, setSelected] = useState('')
  const [comparisonId, setComparisonId] = useState('')
  const [customGrowth, setCustomGrowth] = useState<number | null>(null)
  const [budgetScenario, setBudgetScenario] = useState('base')
  const [sellingId, setSellingId] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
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
  const projection = useMemo(() => !hidden && mode === 'housing' ? runProjection(user, { ...currentOverrides(user), transactions: [] }) : null, [user, mode, hidden])
  const comparison = apartment && projection ? projection.rows.map(r => {
    const price = priceAt(apartment, r.month, activeScenario.rate)
    const sale = r.propertyPositions.find(item => item.accountId === sellingId)
    const budget = price === null || sellingId && !sale ? null
      : housingBudget(settings, r.housingEquity, r.income - (sale?.rent ?? 0), Math.max(0, r.expenses - (sale?.costs ?? 0)), price, sale?.saleProceeds)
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
  const annualSalary = salaryBasis(user.finance.salary, user.profile).annual
  const fmt = (value: number | null) => money(value, hidden)
  const setHousing = (patch: Partial<typeof housing>) => onChange({ ...sim, housing: { ...housing, ...patch } })
  const setSetting = (patch: Partial<HousingSettings>) => setHousing({ settings: { ...settings, ...patch } })
  function add() { setError(''); setDraft({ id: newId(), name: '', address: '', area: null, price: null, date: `${thisMonth()}-01`, source: '사용자 입력' }) }
  function saveOfficial(rows: OfficialTrade[], address: string) {
    const first = rows[0]
    if (!first) return false
    const found = housing.apartments.find(a => a.name === first.name && a.address === address && a.area === first.area)
    const prices = new Map(found?.prices.map(point => [point.id, point]))
    const occurrences = new Map<string, number>()
    // Reimporting the same public records updates cancellations instead of duplicating data.
    for (const row of [...rows].sort((a, b) => Number(a.cancelled) - Number(b.cancelled))) {
      const key = `official:${row.date}:${row.price}:${row.floor ?? 'unknown'}`
      const occurrence = (occurrences.get(key) ?? 0) + 1
      occurrences.set(key, occurrence)
      const id = `${key}:${occurrence}`
      prices.set(id, { id, date: row.date, price: row.price, source: officialSaleSource, cancelled: row.cancelled })
    }
    const entry: Apartment = {
      id: found?.id ?? newId(), name: first.name, address, area: first.area, prices: [...prices.values()],
      dataKind: 'official', updatedAt: new Date().toISOString(),
      lowGrowth: found ? found.lowGrowth : 0, baseGrowth: found ? found.baseGrowth : 2, highGrowth: found ? found.highGrowth : 4,
    }
    const ok = setHousing({ apartments: found ? housing.apartments.map(a => a.id === found.id ? entry : a) : [...housing.apartments, entry] })
    if (ok) setSelected(entry.id)
    return ok
  }
  async function importCsv(input?: File) {
    if (!input) return
    try {
      if (input.size > 2_000_000) throw new Error('CSV는 2MB 이하만 지원합니다.')
      const apartments = importPropertyCsv(await input.text(), housing.apartments)
      if (setHousing({ apartments })) setError('')
    } catch (e) { setError(e instanceof Error ? e.message : 'CSV를 읽을 수 없습니다.') }
  }
  if (hidden) return <PrivacyCover />
  if (mode === 'market') return <Suspense fallback={<p>부동산 시장을 불러오는 중…</p>}><OfficialPropertyPanel onSave={saveOfficial} onOwn={onOwn} /></Suspense>
  return <div className="finance-workspace">
    {mode === 'housing' && <Suspense fallback={<p>취득세 계산기 불러오는 중…</p>}><PropertyTaxPanel /></Suspense>}
    {mode === 'housing' && <Suspense fallback={<p>양도세 계산기 불러오는 중…</p>}><CapitalGainsPanel /></Suspense>}
    {mode !== 'housing' && <section className="panel editor-panel"><div className="inline-heading"><h2>관심 단지 · 전용면적별 기록</h2><div className="button-row no-margin"><button className="button secondary" onClick={() => { const url = URL.createObjectURL(new Blob([CSV_HEADER], { type: 'text/csv' })); const a = document.createElement('a'); a.href = url; a.download = 'apartment-template.csv'; a.click(); URL.revokeObjectURL(url) }}><Download size={14} />CSV 양식</button><button className="button secondary" onClick={() => file.current?.click()}><Upload size={14} />CSV 불러오기</button><button className="button primary" onClick={add}><Plus size={14} />단지·가격 등록</button></div></div>
      <input hidden ref={file} aria-label="아파트 CSV 파일" type="file" accept=".csv,text/csv" onChange={e => { void importCsv(e.target.files?.[0]); e.target.value = '' }} />
      <TextField label="등록 단지 검색" value={search} onChange={setSearch} required={false} />
      <p className="small-note">CSV 가격은 원 단위이며 면적별로 분리합니다. 동일 자료 재가져오기는 중복을 제거하고 취소 자료는 가격 기준에서 제외합니다.</p>
      {housing.apartments.filter(a => `${a.name} ${a.address}`.includes(search)).map(a => {
        const latest = latestPrice(a); const valid = a.prices.filter(p => !p.cancelled)
        return <article className="property-row" key={a.id}><div><button className="text-button" onClick={() => setSelected(a.id)}>{a.name} · {a.area}㎡</button><p>{a.address || '주소 미입력'} · {sourceNames[a.dataKind]}</p><p>기준일 {latest?.date ?? '유효 가격 없음'} · 갱신 {new Date(a.updatedAt).toLocaleDateString('ko-KR')} · {valid.length}건{valid.length < 3 ? ' · 데이터 부족' : ''}</p><p>출처: {latest?.source ?? '없음'}</p></div><strong>{fmt(latest?.price ?? null)}</strong><button className="icon-button" aria-label={`${a.name} ${a.area}제곱미터 삭제`} onClick={() => setRemoving(a.id)}><Trash2 size={14} /></button></article>
      })}
      {!housing.apartments.length && <p className="empty-copy">등록된 단지가 없습니다. 임의의 실거래가를 생성하지 않습니다.</p>}
    </section>}
    {apartment && <section className="panel editor-panel">
      <h2>관심 아파트 · 가격 시나리오</h2>
      <SelectField label="분석할 단지 및 전용면적" value={apartment.id} onChange={setSelected}>{housing.apartments.map(a => <option value={a.id} key={a.id}>{a.name} · {a.area}㎡</option>)}</SelectField>
      <p className="small-note">기준 기록: {latestPrice(apartment)?.date ?? '미입력'} · {fmt(latestPrice(apartment)?.price ?? null)} · {latestPrice(apartment)?.source ?? '출처 미입력'}</p>
      {housing.apartments.length > 1 && <SelectField label="비교할 관심 아파트" value={alternate?.id ?? ''} onChange={setComparisonId}><option value="">선택 안 함</option>
        {housing.apartments.filter(a => a.id !== apartment.id).map(a => <option key={a.id} value={a.id}>{a.name} · {a.area}㎡</option>)}
      </SelectField>}
      {alternate && <p className="small-note">{alternate.name} · {alternate.area}㎡ · {latestPrice(alternate)?.date ?? '날짜 미입력'} · {fmt(latestPrice(alternate)?.price ?? null)}. 전용면적·기준일이 서로 다를 수 있습니다.</p>}
      <details><summary>상승률과 기간별 예상 가격</summary>
        <div className="form-grid">{(['lowGrowth', 'baseGrowth', 'highGrowth'] as const).map((key, i) => <DecimalField key={key} label={`${['보수적', '기준', '낙관적'][i]} 연 가격 상승률`} min={-99} max={100} value={apartment[key]} onChange={v => setHousing({ apartments: housing.apartments.map(a => a.id === apartment.id ? { ...a, [key]: v } : a) })} />)}
          <DecimalField label="직접 설정 연 가격 상승률" min={-99} max={100} value={customGrowth} onChange={setCustomGrowth} />
        </div>
        <div className="table-scroll"><table><thead><tr><th>가정 (연)</th>{[1, 3, 5, 10, 20].map(year => <th key={year}>{year}년 후</th>)}</tr></thead><tbody>
          {scenarios.map(({ id, label, rate }) => <tr key={id}><th>{label} {rate === null ? '' : `${rate}%`}</th>{[1, 3, 5, 10, 20].map(year => <td key={year}>{fmt(latestPrice(apartment) && rate !== null ? latestPrice(apartment)!.price * (1 + rate / 100) ** year : null)}</td>)}</tr>)}
        </tbody></table></div>
        <p className="small-note">가격 기록일부터의 복리 가정입니다. 과거 상승률이 미래에도 이어진다는 보장은 없습니다.</p>
      </details>
    </section>}
    {mode === 'housing' && <>
      <SettingsEditor title="대출·비용 가정" startOpen={!settings.ruleAsOf} summary={<>
        <p>연 소득 {fmt(settings.annualIncome)} · {settings.months}개월 · 금리 {settings.annualRate === null ? '미입력' : `${settings.annualRate}%`}</p>
        <p>규제와 비용은 사용자 가정이며 금융기관 승인 한도가 아닙니다.</p>
      </>}><div className="projection-config">
        <MoneyField label="대출 심사 가정 연 세전 소득" value={settings.annualIncome} onChange={v => setSetting({ annualIncome: v })} />
        <DecimalField label="LTV 가정" value={settings.ltv} onChange={ltv => setSetting({ ltv })} />
        <DecimalField label="주택대출 연 금리" value={settings.annualRate} onChange={annualRate => setSetting({ annualRate })} />
        <DecimalField label="주택대출 기간" max={600} min={1} unit="개월" value={settings.months} onChange={v => { if (v !== null && Number.isInteger(v)) setSetting({ months: v }) }} />
      </div>
       {annualSalary !== null && <button type="button" className="button secondary" onClick={() => setSetting({ annualIncome: Math.round(annualSalary) })}>등록한 계약 연봉 가져오기</button>}
      <AdvancedSettings label="소득 한도·기존 부채·취득비용"><div className="projection-config">
        {(['dsr', 'dti', 'stressRateAdd', 'acquisitionPercent', 'brokerPercent', 'liquidationCostPercent'] as const).map((key, i) => <DecimalField key={key} label={['DSR 가정', 'DTI 가정', '스트레스 금리 가산', '취득세 가정률', '중개 비용률', '금융자산 현금화 비용률'][i]} max={key === 'brokerPercent' ? 10 : 100} value={settings[key]} onChange={v => setSetting({ [key]: v })} />)}
        {(['annualExistingService', 'annualExistingMortgageService', 'annualOtherDebtInterest', 'fixedCosts', 'reserve'] as const).map((key, i) => <MoneyField key={key} label={['기존 전체 대출 연 원리금', '기존 주담대 연 원리금', '기타 대출 연 이자', '등기·이사·인테리어 등 고정 비용', '매수 후 유지할 비상금'][i]} value={settings[key]} onChange={v => setSetting({ [key]: v })} />)}
        <TextField label="규제 가정 기준일" type="date" value={settings.ruleAsOf} onChange={v => setSetting({ ruleAsOf: v })} /><TextField label="규제 가정 출처" value={settings.ruleSource} onChange={v => setSetting({ ruleSource: v })} />
        </div>
        {user.wealth.useLoans && <button className="button secondary" type="button" onClick={() => {
          const start = user.wealth.projection.startMonth
          const total = user.wealth.loans.reduce((sum, loan) => sum + calculateLoanSchedule(loan)
            .filter(row => row.month >= start && row.month < shiftMonth(start, 12)).reduce((annual, row) => annual + row.principal + row.interest, 0), 0)
          setSetting({ annualExistingService: Math.round(total) })
        }}>등록한 대출에서 12개월 약정 원리금 가져오기</button>}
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
      <Suspense fallback={<div className="chart-loading">주거 거래 편집기 불러오는 중…</div>}><HousingStrategiesPanel user={user} onChange={onChange} /></Suspense>
    </>}
    {error && <div className="notice" role="alert">{error}</div>}
    {draft && <Modal title="단지·전용면적별 가격 입력" onClose={() => setDraft(null)}><form onSubmit={e => { e.preventDefault(); if (draft.area === null || draft.price === null) return; const found = housing.apartments.find(a => a.name === draft.name && a.address === draft.address && a.area === draft.area); const point = { id: newId(), date: draft.date, price: draft.price, source: draft.source, cancelled: false }; const entry: Apartment = found ? { ...found, prices: [...found.prices, point], updatedAt: new Date().toISOString() } : { id: draft.id, name: draft.name, address: draft.address, area: draft.area, updatedAt: new Date().toISOString(), dataKind: 'user', prices: [point], lowGrowth: null, baseGrowth: null, highGrowth: null }; if (setHousing({ apartments: found ? housing.apartments.map(a => a.id === found.id ? entry : a) : [...housing.apartments, entry] })) { setSelected(entry.id); setDraft(null) } }}><div className="form-body"><TextField label="아파트 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} /><label className="field"><span>주소 (선택)</span><input aria-label="아파트 주소" maxLength={200} value={draft.address} onChange={e => setDraft({ ...draft, address: e.target.value })} /></label><DecimalField label="전용면적" unit="㎡" min={0.01} max={500} value={draft.area} onChange={area => setDraft({ ...draft, area })} /><MoneyField label="직접 확인한 가격" value={draft.price} onChange={price => setDraft({ ...draft, price })} /><TextField label="가격 기준일" type="date" value={draft.date} onChange={date => setDraft({ ...draft, date })} /><TextField label="가격 자료 출처" value={draft.source} onChange={source => setDraft({ ...draft, source })} /></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button type="submit" className="button primary" disabled={draft.area === null || draft.price === null}>단지·가격 저장</button></div></form></Modal>}
    {removing && <Modal title="이 단지·면적 기록을 삭제할까요?" onClose={() => setRemoving(null)}><div className="form-body"><p>해당 면적의 가격 기록도 삭제됩니다. 다른 면적과 금융정보는 유지됩니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setRemoving(null)}>취소</button><button className="button danger" onClick={() => { if (setHousing({ apartments: housing.apartments.filter(a => a.id !== removing) })) setRemoving(null) }}>단지 삭제 실행</button></div></Modal>}
  </div>
}
