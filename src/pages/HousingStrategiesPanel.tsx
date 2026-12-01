import { lazy, Suspense, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react'
import type { UserData } from '../domain/types'
import type { SimulationData } from '../domain/simulation'
import type { HousingStrategy, HousingTransaction } from '../domain/transactions'
import type { Loan } from '../domain/wealth'
import { officialSaleSource } from '../domain/propertyMarket'
import { latestPrice } from '../engines/housing'
import { currentOverrides, runProjection } from '../engines/projection'
import { shiftMonth } from '../engines/salary'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import { CheckField, DecimalField, MoneyField, newId, SelectField, TextField } from '../components/FinanceFields'

const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
const labels = { buy: '주택 매수', sell: '주택 매도', leaseIn: '전월세 입주', leaseOut: '보증금 반환' }
type Draft = HousingTransaction & { loanAmount: number; loanRate: number | null; loanMonths: number; loanFee: number; loanMethod: Loan['method']; loanRateType: Loan['rateType'] }
export default function HousingStrategiesPanel({ user, onChange }: { user: UserData; onChange: (value: SimulationData) => boolean }) {
  const sim = user.simulation; const housing = sim.housing
  const strategies = housing.strategies ?? []
  const [selected, setSelected] = useState('')
  const [strategyDraft, setStrategyDraft] = useState<{ id: string; name: string } | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [removing, setRemoving] = useState<{ strategy: string; transaction?: string } | null>(null)
  const strategy = strategies.find(s => s.id === selected) ?? strategies[0]
  const comparisons = useMemo(() => {
    const options = currentOverrides(user)
    return [{ id: 'baseline', name: '주거 거래 없이 유지', transactions: [] }, ...strategies].map(s => ({
      strategy: s, result: runProjection(user, { ...options, transactions: s.transactions }),
    }))
  }, [user, strategies])
  const fmt = (value: number | null) => money(value)
  const updateHousing = (patch: Partial<typeof housing>) => onChange({ ...sim, housing: { ...housing, ...patch } })
  const updateStrategy = (value: HousingStrategy) => updateHousing({ strategies: strategies.map(s => s.id === value.id ? value : s) })
  function newTransaction() {
    const id = newId()
    setDraft({
      id, month: user.wealth.projection.startMonth, kind: 'buy', accountId: `home-${id}`, name: '',
      price: null, costs: 0, saleTax: 0, annualGrowthPercent: 0, newLoan: null, closeLoanIds: [],
      fundingAccountIds: [], liquidationFeePercent: 0, reserve: 0,
      primaryResidence: true, replacesMonthlyHousingCost: 0, monthlyHousingCost: 0,
      annualHousingCostGrowthPercent: 0, loanAmount: 0, loanRate: null, loanMonths: 360, loanFee: 0, loanMethod: 'annuity', loanRateType: 'fixed',
    })
  }
  function edit(t: HousingTransaction) {
    setDraft({
      ...structuredClone(t), loanAmount: t.newLoan?.balance ?? 0, loanRate: t.newLoan?.annualRate ?? null,
      loanMonths: t.newLoan?.remainingMonths ?? 360, loanFee: t.newLoan?.prepaymentFeePercent ?? 0,
      loanMethod: t.newLoan?.method ?? 'annuity',
      loanRateType: t.newLoan?.rateType ?? 'fixed',
    })
  }
  function saveTransaction() {
    if (!draft || !strategy || draft.loanAmount > 0 && draft.loanRate === null) return
    const { loanAmount, loanRate, loanMonths, loanFee, loanMethod, loanRateType, ...t } = draft
    const acquiring = t.kind === 'buy' || t.kind === 'leaseIn'
    const newLoan: Loan | null = acquiring && loanAmount > 0 ? {
      id: t.newLoan?.id ?? `loan-${t.id}`, name: `${t.name} 대출`, kind: t.kind === 'buy' ? '주택담보대출' : '전세대출',
      originalPrincipal: loanAmount, balance: loanAmount, firstPaymentMonth: shiftMonth(t.month, 1),
      remainingMonths: loanMonths, annualRate: loanRate!, rateType: loanRateType, rateChanges: [],
      method: loanMethod, graceMonths: 0, extraMonthly: 0, extraPayments: [],
      prepaymentFeePercent: loanFee, prepaymentMode: 'reducePayment',
    } : null
    const transaction = { ...t, newLoan }
    const transactions = strategy.transactions.some(v => v.id === t.id)
      ? strategy.transactions.map(v => v.id === t.id ? transaction : v) : [...strategy.transactions, transaction]
    if (updateStrategy({ ...strategy, transactions })) setDraft(null)
  }
  const availableProperties = [
    ...user.wealth.accounts.filter(a => a.kind === 'property' || a.kind === 'leaseDeposit').map(a => ({ id: a.id, name: a.name })),
    ...(strategy?.transactions.filter(t => t.kind === 'buy' || t.kind === 'leaseIn').map(t => ({ id: t.accountId, name: t.name })) ?? []),
  ].filter((a, i, all) => all.findIndex(x => x.id === a.id) === i)
  const officialQuotes = housing.apartments.flatMap(apartment => {
    const point = latestPrice({ ...apartment, prices: apartment.prices.filter(price => price.source === officialSaleSource) })
    return point ? [{ apartment, point }] : []
  })
  return <div className="finance-workspace">
    <section className="panel editor-panel"><div className="inline-heading"><div><h2>주거 전략 · 매수와 갈아타기</h2><p className="small-note">같은 출발 자산·기간으로 월세/전세·지금/나중 매수·단계별 매도 후 매수를 비교합니다. 실제 계정은 수정하지 않습니다.</p></div><button className="button primary" disabled={strategies.length >= 20} onClick={() => setStrategyDraft({ id: newId(), name: '' })}><Plus size={15} />주거 전략 추가</button></div>
      <SelectField label="미래 자산에 적용할 주거 전략" value={housing.activeStrategyId ?? ''} onChange={v => updateHousing({ activeStrategyId: v || null })}><option value="">적용 안 함 (거래 없는 기준)</option>{strategies.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}</SelectField>
      <p className="small-note">신규 대출은 차입 현금과 부채를 동시에 생성합니다. 원금 상환은 소비가 아닙니다. 보증금은 자산이며 매수는 현금→부동산 전환입니다. 세금·중개·이사 비용은 직접 입력한 가정이며 실제 세법/은행 승인 자동 계산이 아닙니다.</p>
      {comparisons.some(c => c.result.rows.length) && <div className="projection-chart"><Suspense fallback={<div className="chart-loading">주거 전략 비교 중…</div>}><ScenarioChart series={comparisons.map(c => ({ id: c.strategy.id, name: c.strategy.name, rows: c.result.rows }))} /></Suspense></div>}
      <div className="table-scroll"><table><thead><tr><th>전략</th><th>5년 순자산</th><th>10년 순자산</th><th>20년 순자산</th><th>기간말 순자산</th><th>기간말 유동자산</th><th>총 이자</th><th>거래 비용</th><th>상태</th></tr></thead><tbody>{comparisons.map(({ strategy: s, result }) => {
        const complete = result.rows.length === user.wealth.projection.months && !result.errors.length && !result.failure
        return <tr key={s.id}><td>{s.name}</td>{[5, 10, 20].map(year => <td key={year}>{fmt(result.rows[year * 12 - 1]?.netWorth ?? null)}</td>)}<td>{fmt(complete ? result.rows.at(-1)!.netWorth : null)}</td><td>{fmt(complete ? result.rows.at(-1)!.liquidAssets : null)}</td><td>{fmt(result.rows.reduce((sum, r) => sum + r.interest, 0))}</td><td>{fmt(result.rows.reduce((sum, r) => sum + r.housingCosts, 0))}</td><td>{complete ? '기간 완료' : result.failure ? `${result.failure.month} 현금 부족` : result.errors[0] ?? '계산 전'}<small className="cell-detail">{result.rows.length}개월 계산</small></td></tr>
      })}</tbody></table></div><p className="small-note">미완료 경로의 누적 이자·비용은 완료 월까지만 집계합니다. 유동자산은 인출 조건 기준이며 최종 주택 매도 후 자금이 아닙니다. 매도 후 가용 자금을 비교하려면 종료 월에 매도 거래를 추가하세요.</p>
    </section>
    {strategy && <section className="panel editor-panel"><div className="inline-heading"><SelectField label="편집할 주거 전략" value={strategy.id} onChange={setSelected}>{strategies.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField><div className="button-row no-margin"><button className="button secondary" onClick={() => setStrategyDraft({ id: strategy.id, name: strategy.name })}>이름 수정</button><button className="button secondary" disabled={strategies.length >= 20} onClick={() => { const copy = { ...structuredClone(strategy), id: newId(), name: `${strategy.name.slice(0, 90)} 복사` }; if (updateHousing({ strategies: [...strategies, copy] })) setSelected(copy.id) }}><Copy size={14} />전략 복제</button><button className="button primary" onClick={newTransaction}><Plus size={14} />주거 거래 추가</button><button className="icon-button" aria-label="선택 주거 전략 삭제" onClick={() => setRemoving({ strategy: strategy.id })}><Trash2 size={15} /></button></div></div>
      <p className="small-note">같은 달에는 아래 목록 순서대로 거래합니다. 갈아타기는 매도/보증금 반환을 먼저, 새 매수/입주를 나중에 두세요. 매도 시 해당 전략에서 생성된 주택 대출은 자동 상환합니다.</p>
      {strategy.transactions.map((t, index) => <div className="property-row" key={t.id}><div><strong>{t.month} · {labels[t.kind]} · {t.name}</strong><p>{t.price === null ? '거래월 예상 평가액으로 반환/매도' : fmt(t.price)} · 직접 입력 비용 {fmt(t.costs)} · 세금 {fmt(t.saleTax)}</p></div><button className="text-button" onClick={() => edit(t)}>수정</button>{[-1, 1].map(direction => <button key={direction} className="icon-button" aria-label={`${t.name} 거래 ${direction < 0 ? '위로' : '아래로'}`} disabled={index + direction < 0 || index + direction >= strategy.transactions.length} onClick={() => { const transactions = [...strategy.transactions]; const other = index + direction; [transactions[index], transactions[other]] = [transactions[other], transactions[index]]; updateStrategy({ ...strategy, transactions }) }}>{direction < 0 ? <ArrowUp size={13} /> : <ArrowDown size={13} />}</button>)}<button className="icon-button" aria-label={`${t.name} 거래 삭제`} onClick={() => setRemoving({ strategy: strategy.id, transaction: t.id })}><Trash2 size={14} /></button></div>)}
      {!strategy.transactions.length && <p className="empty-copy">거래가 없는 전략은 현재 주거·투자 상태를 유지합니다. 전세는 입주/반환, 갈아타기는 매수/매도를 조합해 등록하세요.</p>}
    </section>}
    {strategyDraft && <Modal title="주거 전략 설정" onClose={() => setStrategyDraft(null)}><form onSubmit={e => { e.preventDefault(); const found = strategies.find(s => s.id === strategyDraft.id); const updated = found ? strategies.map(s => s.id === found.id ? { ...s, name: strategyDraft.name } : s) : [...strategies, { ...strategyDraft, transactions: [] }]; if (updateHousing({ strategies: updated })) { setSelected(strategyDraft.id); setStrategyDraft(null) } }}><div className="form-body"><TextField label="주거 전략 이름" value={strategyDraft.name} onChange={name => setStrategyDraft({ ...strategyDraft, name })} /></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setStrategyDraft(null)}>취소</button><button className="button primary" type="submit">주거 전략 저장</button></div></form></Modal>}
    {draft && <Modal title="가상 주거 거래" onClose={() => setDraft(null)} wide><form onSubmit={e => { e.preventDefault(); saveTransaction() }}><div className="form-body"><div className="form-grid">
      <SelectField label="주거 거래 종류" value={draft.kind} onChange={v => { const acquiring = v === 'buy' || v === 'leaseIn'; setDraft({ ...draft, kind: v as Draft['kind'], accountId: acquiring ? `home-${draft.id}` : availableProperties[0]?.id ?? '', newLoan: null }) }}>{Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</SelectField>
      <TextField label="주거 거래 월" type="month" value={draft.month} onChange={month => setDraft({ ...draft, month })} />
      <TextField label="주거 거래 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} />
      {(draft.kind === 'sell' || draft.kind === 'leaseOut') && <SelectField label="매도·반환 대상 자산" value={draft.accountId} onChange={accountId => setDraft({ ...draft, accountId })}><option value="">대상 선택</option>{availableProperties.map(a => <option value={a.id} key={a.id}>{a.name}</option>)}</SelectField>}
      <MoneyField label={draft.kind === 'buy' || draft.kind === 'leaseIn' ? '매수 가격·보증금' : '매도·반환 금액 (빈칸이면 거래월 평가액)'} value={draft.price} onChange={price => setDraft({ ...draft, price })} />
    </div>
    {draft.kind === 'buy' && officialQuotes.length > 0 && <details className="advanced">
      <summary>관심 아파트 실거래가 사용</summary>
      <SelectField label="가져올 관심 아파트 실거래가" value="" onChange={id => {
        const quote = officialQuotes.find(({ apartment }) => apartment.id === id)
        if (!quote) return
        const label = `${quote.apartment.name} ${quote.apartment.area}㎡`
        setDraft({ ...draft, price: quote.point.price, name: draft.name || `${label.slice(0, 74)} (${quote.point.date} 실거래 기준)` })
      }}>
        <option value="">기준 실거래 선택</option>
        {officialQuotes.map(({ apartment, point }) => <option key={apartment.id} value={apartment.id}>{apartment.name} · {apartment.area}㎡ · {point.date} · {fmt(point.price)}</option>)}
      </SelectField>
      <p className="small-note">선택한 과거 계약 금액을 이 가상 매수의 가정값으로 복사합니다. 저장 후 적용할 주거 전략을 선택하면 미래 자산에 반영됩니다.</p>
    </details>}
    <AdvancedSettings label="거래 비용·현금 유지"><div className="form-grid">
      <MoneyField label="주거 거래 비용 합계" value={draft.costs} onChange={v => setDraft({ ...draft, costs: v ?? 0 })} />
      {(draft.kind === 'sell' || draft.kind === 'leaseOut') && <MoneyField label="직접 입력 매도·반환 세금" value={draft.saleTax} onChange={v => setDraft({ ...draft, saleTax: v ?? 0 })} />}
      {draft.kind === 'buy' && <DecimalField label="매수 후 주택 연 가격상승률" min={-100} max={1000} value={draft.annualGrowthPercent} onChange={v => setDraft({ ...draft, annualGrowthPercent: v ?? 0 })} />}
      <MoneyField label="거래 후 유지할 현금" value={draft.reserve} onChange={v => setDraft({ ...draft, reserve: v ?? 0 })} />
      <DecimalField label="선택 금융계정 현금화 비용률" value={draft.liquidationFeePercent} onChange={v => setDraft({ ...draft, liquidationFeePercent: v ?? 0 })} />
    </div><p className="small-note">비용·세금·유지 현금 미입력 시 0원, 가격 상승률과 현금화 비용률은 0%를 적용합니다.</p></AdvancedSettings>
    <details className="advanced"><summary>거래 자금에 사용할 계정 선택</summary><p className="small-note">현금만으로 부족할 때 선택한 순서대로 금융자산을 현금화합니다. 아무것도 선택하지 않으면 임의 매도하지 않습니다. 연금·부동산·보증금은 제외합니다.</p>{user.wealth.accounts.filter(a => !['cash', 'property', 'leaseDeposit', 'pension'].includes(a.kind)).map(a => <CheckField key={a.id} label={`${a.name} 주택 자금 사용`} checked={draft.fundingAccountIds.includes(a.id)} onChange={checked => setDraft({ ...draft, fundingAccountIds: checked ? [...draft.fundingAccountIds, a.id] : draft.fundingAccountIds.filter(id => id !== a.id) })} />)}</details>
    {(draft.kind === 'buy' || draft.kind === 'leaseIn') && <><details className="advanced"><summary>신규 주택·전세 대출</summary><div className="form-grid"><MoneyField label="신규 주거 대출 금액" value={draft.loanAmount} onChange={v => setDraft({ ...draft, loanAmount: v ?? 0 })} /><DecimalField label="신규 주거 대출 연 금리" value={draft.loanRate} onChange={loanRate => setDraft({ ...draft, loanRate })} /><DecimalField label="신규 주거 대출 기간" min={1} max={1200} unit="개월" value={draft.loanMonths} onChange={v => { if (v !== null && Number.isInteger(v)) setDraft({ ...draft, loanMonths: v }) }} /><DecimalField label="신규 대출 중도상환 수수료율" value={draft.loanFee} onChange={v => setDraft({ ...draft, loanFee: v ?? 0 })} /><SelectField label="신규 주거 대출 상환 방식" value={draft.loanMethod} onChange={v => setDraft({ ...draft, loanMethod: v as Loan['method'] })}><option value="annuity">원리금균등</option><option value="equalPrincipal">원금균등</option><option value="interestOnly">만기일시</option></SelectField></div><p className="small-note">첫 약정 상환은 거래 다음 달입니다. 신규 대출 0원은 대출 없음 가정입니다. 입력은 은행 승인이나 법정 한도 검증을 대신하지 않습니다.</p></details>
      <CheckField label="실거주 전환 (기존 생활비의 주거 항목을 대체)" checked={draft.primaryResidence} onChange={primaryResidence => setDraft({ ...draft, primaryResidence })} />
       {draft.loanAmount > 0 && <SelectField label="신규 주거 대출 금리 유형" value={draft.loanRateType} onChange={value => setDraft({ ...draft, loanRateType: value as Loan['rateType'] })}><option value="fixed">고정 금리</option><option value="variable">변동 금리 (경제 가정 연동)</option></SelectField>}
       {draft.primaryResidence && <><div className="form-grid">
         <SelectField label="대체할 기존 주거 지출" value={draft.replacesExpenseId ?? ''} onChange={value => setDraft({ ...draft, replacesExpenseId: value || null })}>
           <option value="">직접 금액 지정</option>
           {draft.replacesExpenseId && !user.finance.flows.some(flow => flow.id === draft.replacesExpenseId) && <option value={draft.replacesExpenseId}>삭제된 지출 항목</option>}
           {user.finance.flows.filter(flow => flow.kind === 'expense' && !flow.linkedLoanId).map(flow => <option value={flow.id} key={flow.id}>{flow.name}</option>)}
         </SelectField>
         {!draft.replacesExpenseId && <MoneyField label="거래 월 기준 기존 생활비에서 제외할 주거비" value={draft.replacesMonthlyHousingCost} onChange={v => setDraft({ ...draft, replacesMonthlyHousingCost: v ?? 0 })} />}
         <MoneyField label="새 월세·관리·주택 유지비" value={draft.monthlyHousingCost} onChange={v => setDraft({ ...draft, monthlyHousingCost: v ?? 0 })} /><DecimalField label="대체 주거비 연 상승률" min={-99} value={draft.annualHousingCostGrowthPercent} onChange={v => setDraft({ ...draft, annualHousingCostGrowthPercent: v ?? 0 })} />
       </div>{draft.replacesExpenseId && <p className="small-note">미래 현금흐름이 상세 지출을 사용할 때 해당 항목의 월별 금액을 자동으로 제외합니다.</p>}</>}
    </>}
    {(draft.kind === 'sell' || draft.kind === 'leaseOut') && <details className="advanced"><summary>현재 보유 주택 매도 시 상환할 기존 대출</summary>{user.wealth.loans.map(l => <CheckField key={l.id} label={`${l.name} 매도 시 상환`} checked={draft.closeLoanIds.includes(l.id)} onChange={checked => setDraft({ ...draft, closeLoanIds: checked ? [...draft.closeLoanIds, l.id] : draft.closeLoanIds.filter(id => id !== l.id) })} />)}<p className="small-note">전략에서 새로 빌린 주거 대출은 해당 자산 매도 시 자동 상환합니다. 매도 월 이자와 입력 중도상환 수수료도 반영합니다.</p></details>}
    <p className="small-note">같은 달 목록 순서대로 실행하며 필수 자금이 모자라면 그 달 전체를 확정하지 않습니다. 비용/세금 0원은 무비용·무과세라는 사용자 가정입니다.</p></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button className="button primary" type="submit" disabled={((draft.kind === 'buy' || draft.kind === 'leaseIn') && draft.price === null) || draft.loanAmount > 0 && draft.loanRate === null}>주거 거래 저장</button></div></form></Modal>}
    {removing && <Modal title="주거 시뮬레이션 항목을 삭제할까요?" onClose={() => setRemoving(null)}><div className="form-body"><p>실제 금융정보와 과거 예측 스냅샷은 바꾸지 않습니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setRemoving(null)}>취소</button><button className="button danger" onClick={() => { const target = strategies.find(s => s.id === removing.strategy); const ok = removing.transaction && target ? updateStrategy({ ...target, transactions: target.transactions.filter(t => t.id !== removing.transaction) }) : updateHousing({ strategies: strategies.filter(s => s.id !== removing.strategy), activeStrategyId: housing.activeStrategyId === removing.strategy ? null : housing.activeStrategyId }); if (ok) setRemoving(null) }}>주거 항목 삭제 실행</button></div></Modal>}
  </div>
}
