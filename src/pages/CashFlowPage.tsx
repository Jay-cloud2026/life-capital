import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { CashRecord, FinanceData, FlowItem } from '../domain/finance'
import type { UserData } from '../domain/types'
import { calculateCashFlow, calculateFlow, calculateYear, flowApplies } from '../engines/cashflow'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import { CheckField, DecimalField, FinanceMetric, MoneyField, newId, PrivacyCover, SelectField, TextField, thisMonth } from '../components/FinanceFields'
import { validDate, validMonth } from '../storage/financeValidation'
import { currentOverrides, runProjection } from '../engines/projection'
import { calculateLoanSchedule } from '../engines/loan'
import { managedPropertyIds, portfolioOperating } from '../engines/ownedProperty'
import type { ProjectionSettings } from '../domain/wealth'

const categories = ['월세', '주거비', '관리비', '생활비', '식비', '통신비', '보험료', '교통비', '자동차', '여행', '쇼핑', '운동 및 취미', '구독', '경조사', '가족 지원', '급여', '성과급', '블로그', '협찬', '제휴 마케팅', '프리랜서', '배당', '예금 이자', '임대 수익', '기타']
const transferLabels = { principal: '대출 원금', deposit: '보증금', saving: '저축 이체', investment: '투자 이체' }
const noLoans = new Set<string>()
type FlowDraft = Omit<FlowItem, 'amount'> & { amount: number | null }
type RecordDraft = Omit<CashRecord, 'amount'> & { amount: number | null }
function todayLocal() {
  const now = new Date()
  return `${thisMonth()}-${String(now.getDate()).padStart(2, '0')}`
}

export default function CashFlowPage({ user, hidden, onChange, onEditProfile }: {
  user: UserData; hidden: boolean; onChange: (value: FinanceData) => boolean; onEditProfile: () => void
}) {
  const { finance, profile, wealth } = user
  const economy = wealth.projection
  const [month, setMonth] = useState(thisMonth)
  const [tab, setTab] = useState('plan')
  const [flow, setFlow] = useState<FlowDraft | null>(null)
  const [record, setRecord] = useState<RecordDraft | null>(null)
  const [error, setError] = useState('')
  const [remove, setRemove] = useState<{ kind: 'flow' | 'actual'; id: string } | null>(null)
  const loanIds = wealth.useLoans ? new Set(wealth.loans.map(loan => loan.id)) : noLoans
  const propertyIds = managedPropertyIds(wealth)
  const year = calculateYear(finance, profile, Number(month.slice(0, 4)), economy, loanIds, propertyIds)
  const plan = useMemo(() => hidden ? null : runProjection(
    { ...user, wealth: { ...wealth, projection: { ...economy, cashFlowMode: 'finance' } } }, currentOverrides(user),
  ), [hidden, user, wealth, economy])
  const schedules = useMemo(() => !hidden && wealth.useLoans ? wealth.loans.map(calculateLoanSchedule) : [], [hidden, wealth])
  const budgets = year.months.map(item => {
    const forecast = plan?.rows.find(row => row.month === item.month)
    const scheduled = schedules.flatMap(schedule => schedule.filter(row => row.month === item.month))
    const interest = forecast?.interest ?? scheduled.reduce((sum, row) => sum + row.interest, 0)
    const principal = forecast?.principalPaid ?? scheduled.reduce((sum, row) => sum + row.principal + row.extra, 0)
    const costs = forecast ? forecast.loanFees + forecast.housingCosts : scheduled.reduce((sum, row) => sum + row.fee, 0)
    const propertyOperating = portfolioOperating(wealth, item.month)
    const expenseBase = forecast?.expenses ?? (item.expenses === null ? null : item.expenses + propertyOperating.costs)
    const expenses = expenseBase === null ? null : expenseBase + interest + costs
    const income = forecast?.income ?? (item.income === null ? null : item.income + propertyOperating.rent)
    const surplus = income === null || expenses === null ? null : income - expenses - principal
    return { month: item.month, forecast, interest, principal, costs, expenseBase, expenses, income, surplus,
      rent: forecast?.propertyRent ?? propertyOperating.rent, propertyCosts: forecast?.propertyOperatingCosts ?? propertyOperating.costs,
      deposit: forecast?.depositTransfer ?? propertyOperating.depositReturns }
  })
  const result = year.months[Number(month.slice(5)) - 1] ?? calculateCashFlow(finance, profile, month, economy, loanIds)
  const { forecast, interest, principal, costs, expenseBase, expenses, income, surplus, rent, propertyCosts, deposit } = budgets[Number(month.slice(5)) - 1]
  const savingRate = income !== null && income > 0 && expenses !== null ? (income - expenses) / income * 100 : null
  const chartMaximum = Math.max(1, ...budgets.flatMap(item => [item.income ?? 0, item.expenses ?? 0]))
  const fmt = (value: number | null) => money(value, hidden)
  const records = finance.cashRecords.filter(r => r.date.slice(0, 7) === month).sort((a, b) => b.date.localeCompare(a.date))
  const createFlow = (kind: FlowItem['kind']) => {
    setError('')
    setFlow({
      id: newId(), name: '', kind, category: kind === 'income' ? '기타' : '식비', amount: null,
      costs: 0, tax: 0, hours: 0, inKind: false, replacementCost: 0, frequency: 'monthly',
      startMonth: month, endMonth: null, annualGrowthPercent: 0, startDate: `${month}-01`, endDate: null,
    })
  }
  function saveFlow() {
    if (!flow || flow.amount === null) return
    if (!validMonth(flow.startMonth) || flow.endMonth && !validMonth(flow.endMonth)
      || flow.startDate && !validDate(flow.startDate) || flow.endDate && (!validDate(flow.endDate) || flow.endDate < (flow.startDate ?? `${flow.startMonth}-01`))) {
      setError('시작일·종료일을 확인하세요.'); return
    }
    if (onChange({ ...finance, flows: [...finance.flows.filter(f => f.id !== flow.id), { ...flow, amount: flow.amount }] })) setFlow(null)
  }
  function saveRecord() {
    if (!record || record.amount === null) return
    if (!validDate(record.date) || record.date > todayLocal()) { setError('실제 기록은 오늘 또는 과거 날짜만 입력할 수 있습니다.'); return }
    if (onChange({ ...finance, cashRecords: [...finance.cashRecords.filter(row => row.id !== record.id), { ...record, amount: record.amount }] })) setRecord(null)
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <div className="finance-controls"><div className="page-tabs"><button className={tab === 'plan' ? 'selected' : ''} aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>예상 수입·지출</button><button className={tab === 'actual' ? 'selected' : ''} aria-pressed={tab === 'actual'} onClick={() => setTab('actual')}>실제 거래 기록</button></div><label className="month-picker"><span>기준 월</span><input aria-label="현금흐름 기준 월" type="month" value={month} onChange={e => { if (validMonth(e.target.value)) setMonth(e.target.value) }} /></label></div>
    <div className="finance-results">
      <FinanceMetric label="월 순수입" value={income} hidden={hidden} note="급여 실수령 추정 + 별도 수입" />
      <FinanceMetric label="월 총지출" value={expenses} hidden={hidden} note={`생활비 ${fmt(expenseBase)} + 이자 ${fmt(interest)}${costs ? ` + 비용 ${fmt(costs)}` : ''}`} />
      <FinanceMetric label="월 잉여금" value={surplus} hidden={hidden} note={`원금 ${fmt(principal)} 상환 후 · 보증금 및 투자 이체 전`} />
      <div className="finance-metric"><span>예상 저축률</span><strong>{savingRate === null ? '미입력' : `${savingRate.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%`}</strong><small>소득에서 소비와 이자를 뺀 비율 · 원금 상환 포함</small></div>
    </div>
    {tab === 'plan' && <details className="panel editor-panel"><summary className="annual-summary">대출·주거·자산 이체 내역</summary>
      <p className="small-note">{forecast ? '미래 자산의 대출과 적용 중인 주거 계획을 연결했습니다.' : '이 달의 통합 예측이 없어 현재 대출 약정표를 사용합니다. 예상 주거 거래는 포함되지 않습니다.'}</p>
      <p>대출 원금 {fmt(principal)} · 이자 {fmt(interest)} · 보증금 순이체 {fmt(deposit)}{forecast && ` · 저축·투자 이체 ${fmt(forecast.contributions)} · 주거 거래비용 ${fmt(forecast.housingCosts)}`}</p>
      {(rent > 0 || propertyCosts > 0) && <p>보유 부동산 월 임대료 {fmt(rent)} · 보유세 및 유지비 {fmt(propertyCosts)}</p>}
    </details>}
    <div className="notice subtle">급여·성과급은 급여 설정에서 자동으로 가져옵니다. 상세 지출에서 기존 원리금 항목을 등록한 대출에 연결하면 중복을 막을 수 있습니다. 기본 정보의 월평균 생활비는 원리금을 제외한 금액을 사용하세요.</div>
    {tab === 'plan' ? <>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>생활비 기준</h2><p className="small-note">기존 생활비와 상세 지출은 중복 합산하지 않습니다.</p></div></div>
        <SelectField label="생활비 계산 기준" value={finance.expenseMode} onChange={expenseMode => onChange({ ...finance, expenseMode: expenseMode as FinanceData['expenseMode'] })}><option value="profile">기본 정보의 월평균 생활비만 사용</option><option value="items">아래 상세 지출 항목만 사용</option></SelectField>
        <p className="input-summary">{finance.expenseMode === 'profile' ? '기본 정보의 월평균 생활비' : '선택 월의 상세 지출 합계'}<strong>{fmt(finance.expenseMode === 'profile' ? profile.monthlyExpenses : finance.flows.filter(f => f.kind === 'expense' && !loanIds.has(f.linkedLoanId ?? '') && !propertyIds.has(f.linkedPropertyId ?? '')).reduce((sum, f) => sum - calculateFlow(f, month, economy).cash, 0))}</strong></p>
        {finance.expenseMode === 'profile' && <button className="button secondary" onClick={onEditProfile}>기본 정보의 생활비 수정</button>}
        <p className="small-note">홈 반영 {finance.enabled ? '켜짐' : '꺼짐'} · 급여 및 근무의 급여 설정에서 변경합니다.</p>
      </section>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>추가 수입 및 부업</h2><p className="small-note">매출 − 운영 비용 − 직접 입력 세금. 현물과 현금을 구분합니다.</p></div><button className="button primary" onClick={() => createFlow('income')}><Plus size={15} />수입원 추가</button></div>
        <FlowTable kind="income" items={finance.flows} month={month} economy={economy} propertyIds={propertyIds} fmt={fmt} onEdit={item => { setError(''); setFlow({ ...item }) }} onRemove={id => setRemove({ kind: 'flow', id })} />
      </section>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>상세 지출</h2><p className="small-note">월간·연간 반복 및 일회성. 대출 원금·계좌 이체는 소비로 등록하지 마세요.</p></div><button className="button secondary" onClick={() => createFlow('expense')}><Plus size={15} />지출 추가</button></div>
        {finance.expenseMode === 'profile' && <p className="notice">현재는 기본 정보 생활비를 사용합니다. 아래 지출은 저장만 되며 합계에 추가하지 않습니다.</p>}
        <FlowTable kind="expense" items={finance.flows} month={month} economy={economy} loanIds={loanIds} propertyIds={propertyIds} fmt={fmt} onEdit={item => { setError(''); setFlow({ ...item }) }} onRemove={id => setRemove({ kind: 'flow', id })} />
      </section>
      <section className="panel editor-panel"><h2>{month.slice(0, 4)}년 예상 현금흐름</h2><p className="small-note">통합 예측이 가능한 달은 주거·대출 변화를 적용합니다. 그 외에는 현재 급여와 대출 약정표를 사용합니다.</p><div className="monthly-flow-chart" aria-label="연간 월별 예상 수입과 지출">
        {budgets.map(m => <div className="monthly-flow-column" key={m.month}><div className="monthly-flow-bars" title={`${m.month} 예상 수입 ${fmt(m.income)} · 지출 ${fmt(m.expenses)}`}><span style={{ height: `${Math.max(0, m.income ?? 0) / chartMaximum * 100}%` }} /><span className="expense-column" style={{ height: `${(m.expenses ?? 0) / chartMaximum * 100}%` }} /></div><small>{Number(m.month.slice(5))}월</small></div>)}
      </div><div className="chart-legend"><span className="legend-dot" />예상 수입 <span className="legend-dot expense-dot" />예상 지출</div><div className="table-scroll"><table><thead><tr><th>월</th><th>예상 수입</th><th>총지출</th><th>원금 상환</th><th>예상 잉여</th></tr></thead><tbody>{budgets.map(m => <tr key={m.month}><td>{m.month}{!m.forecast && <small className="cell-detail">약정 기준</small>}</td><td>{fmt(m.income)}</td><td>{fmt(m.expenses)}</td><td>{fmt(m.principal)}</td><td>{fmt(m.surplus)}</td></tr>)}</tbody></table></div></section>
    </> : <section className="panel editor-panel"><div className="inline-heading"><div><h2>직접 확인한 실제 거래</h2><p className="small-note">입력된 내역만의 합계입니다. 월 전체 기록이 완전하다는 의미는 아닙니다.</p></div><button className="button primary" onClick={() => { setError(''); setRecord({ id: newId(), date: todayLocal(), kind: 'expense', category: '기타', amount: null, note: '' }) }}><Plus size={15} />실제 거래 추가</button></div>
      <div className="finance-results compact-results"><FinanceMetric label="기록된 실제 수입" value={result.actualCount ? result.actualIncome : null} hidden={hidden} /><FinanceMetric label="기록된 실제 지출" value={result.actualCount ? result.actualExpenses : null} hidden={hidden} /><FinanceMetric label="기록된 실제 잉여" value={result.actualCount ? result.actualIncome - result.actualExpenses : null} hidden={hidden} /><FinanceMetric label="기록된 자산 순이체" value={result.actualCount ? result.actualTransfers : null} hidden={hidden} /></div>
      {records.length ? <div className="table-scroll"><table><thead><tr><th>날짜</th><th>구분 / 분류</th><th>금액</th><th>메모</th><th>설정</th></tr></thead><tbody>{records.map(r => <tr key={r.id}><td>{r.date}</td><td>{r.transfer ? transferLabels[r.transfer] : `${r.kind === 'income' ? '수입' : '지출'} · ${r.category}`}</td><td>{fmt(r.amount)}</td><td>{r.note || '—'}</td><td><button className="icon-button" aria-label={`${r.date} 거래 삭제`} onClick={() => setRemove({ kind: 'actual', id: r.id })}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div> : <p className="empty-copy">이 달의 실제 거래 기록이 없습니다.</p>}
    </section>}

    {flow && <Modal title={flow.kind === 'income' ? '추가 수입 설정' : '지출 설정'} onClose={() => setFlow(null)} wide><form onSubmit={e => { e.preventDefault(); saveFlow() }}><div className="form-body"><div className="form-grid">
      <TextField label="항목 이름" value={flow.name} onChange={name => setFlow({ ...flow, name })} />
      <SelectField label="분류" value={flow.category} onChange={category => setFlow({ ...flow, category })}>{categories.map(c => <option key={c}>{c}</option>)}</SelectField>
      <MoneyField label={flow.kind === 'income' ? '월 매출 또는 지급액' : '지출 금액'} value={flow.amount} onChange={amount => setFlow({ ...flow, amount })} />
      <SelectField label="반복 주기" value={flow.frequency} onChange={frequency => setFlow({ ...flow, frequency: frequency as FlowItem['frequency'] })}><option value="monthly">매월</option><option value="yearly">매년 시작 월</option><option value="once">일회성</option></SelectField>
      <TextField label="시작일" type="date" value={flow.startDate ?? `${flow.startMonth}-01`} onChange={startDate => setFlow({ ...flow, startDate, startMonth: startDate.slice(0, 7) })} />
      </div>
      {flow.amount !== null && validMonth(flow.startMonth) && <p className="input-summary" aria-live="polite">시작 월 예상 순현금 흐름 <strong>{fmt(calculateFlow({ ...flow, amount: flow.amount }, flow.startMonth).cash)}</strong></p>}
      <AdvancedSettings label="기간·성장률·비용"><div className="form-grid">
        <TextField label="종료일 (선택)" type="date" required={false} value={flow.endDate ?? (flow.endMonth ? `${flow.endMonth}-${new Date(Number(flow.endMonth.slice(0, 4)), Number(flow.endMonth.slice(5)), 0).getDate()}` : '')} onChange={value => setFlow({ ...flow, endDate: value || null, endMonth: value.slice(0, 7) || null })} />
        {flow.kind === 'expense' && <SelectField label="지출 상승 기준" value={flow.growthSource ?? 'custom'} onChange={value => setFlow({ ...flow, growthSource: value as FlowItem['growthSource'] })}><option value="custom">직접 지정</option><option value="inflation">공통 물가에 연동</option><option value="rent">공통 월세 상승률에 연동</option></SelectField>}
        {flow.kind === 'expense' && wealth.loans.length > 0 && <SelectField label="같은 원리금을 계산하는 대출" value={flow.linkedLoanId ?? ''} onChange={value => setFlow({ ...flow, linkedLoanId: value || null })}><option value="">연결 안 함</option>{wealth.loans.map(loan => <option value={loan.id} key={loan.id}>{loan.name}</option>)}</SelectField>}
        {wealth.accounts.some(item => item.ownedProperty) && <SelectField label="같은 임대료·보유비를 계산하는 부동산" value={flow.linkedPropertyId ?? ''} onChange={value => setFlow({ ...flow, linkedPropertyId: value || null })}>
          <option value="">연결 안 함</option>{wealth.accounts.filter(item => item.ownedProperty).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </SelectField>}
        {(!flow.growthSource || flow.growthSource === 'custom') && <DecimalField label={flow.kind === 'income' ? '연 수입 성장률' : '연 지출 상승률'} value={flow.annualGrowthPercent} min={-99} max={1000} onChange={v => setFlow({ ...flow, annualGrowthPercent: v ?? 0 })} />}</div>
      {flow.kind === 'income' && <><div className="form-grid"><MoneyField label="운영 비용" value={flow.costs} onChange={v => setFlow({ ...flow, costs: v ?? 0 })} /><MoneyField label="직접 입력 세금" value={flow.tax} onChange={v => setFlow({ ...flow, tax: v ?? 0 })} /><DecimalField label="월 투자 시간" value={flow.hours} unit="시간" max={744} onChange={v => setFlow({ ...flow, hours: v ?? 0 })} /></div><CheckField label="현물 협찬 (현금 수입에 더하지 않음)" checked={flow.inKind} onChange={inKind => setFlow({ ...flow, inKind })} />{flow.inKind && <MoneyField label="원래 지출 예정이었던 대체 비용" value={flow.replacementCost} onChange={v => setFlow({ ...flow, replacementCost: v ?? 0 })} />}<p className="small-note">현물은 가치와 대체 비용 중 작은 값만 생활비에서 차감합니다. 현물에도 운영 비용·세금은 현금 지출로 반영합니다.</p></>}
      <p className="small-note">성장률·비용·세금 기본값은 0입니다. 성장률은 비용·세금에도 복리 적용하며 현물 가치는 고정입니다.</p></AdvancedSettings>{error && <p role="alert" className="negative">{error}</p>}</div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setFlow(null)}>취소</button><button type="submit" className="button primary" disabled={flow.amount === null}>수입·지출 저장</button></div></form></Modal>}
    {record && <Modal title="실제 거래 기록" onClose={() => setRecord(null)}><form onSubmit={e => { e.preventDefault(); saveRecord() }}><div className="form-body"><TextField label="거래 날짜" type="date" value={record.date} onChange={date => setRecord({ ...record, date })} />
      <SelectField label="거래 성격" value={record.transfer ?? ''} onChange={value => setRecord({ ...record, transfer: (value || undefined) as CashRecord['transfer'] })}>
        <option value="">일반 수입·소비</option>{Object.entries(transferLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </SelectField>
      <SelectField label="거래 구분" value={record.kind} onChange={kind => setRecord({ ...record, kind: kind as CashRecord['kind'] })}><option value="income">{record.transfer ? '들어온 이체·반환' : '수입'}</option><option value="expense">{record.transfer ? '나간 이체·납부' : '지출'}</option></SelectField>
      {!record.transfer && <SelectField label="거래 분류" value={record.category} onChange={category => setRecord({ ...record, category })}>{categories.map(c => <option key={c}>{c}</option>)}</SelectField>}
      <MoneyField label="실제 거래 금액" value={record.amount} onChange={amount => setRecord({ ...record, amount })} /><label className="field"><span>메모 (선택)</span><input aria-label="거래 메모" maxLength={300} value={record.note} onChange={e => setRecord({ ...record, note: e.target.value })} /></label>{error && <p role="alert" className="negative">{error}</p>}</div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setRecord(null)}>취소</button><button type="submit" className="button primary" disabled={record.amount === null}>실제 거래 저장</button></div></form></Modal>}
    {remove && <Modal title="이 내역을 삭제할까요?" onClose={() => setRemove(null)}><div className="form-body"><p>삭제 후 되돌릴 수 없습니다. 자산 잔액에는 영향을 주지 않습니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setRemove(null)}>취소</button><button className="button danger" onClick={() => { if (onChange(remove.kind === 'flow' ? { ...finance, flows: finance.flows.filter(f => f.id !== remove.id) } : { ...finance, cashRecords: finance.cashRecords.filter(r => r.id !== remove.id) })) setRemove(null) }}>삭제 실행</button></div></Modal>}
  </div>
}

function FlowTable({ kind, items, month, economy, loanIds = noLoans, propertyIds, fmt, onEdit, onRemove }: {
  kind: FlowItem['kind']; items: FlowItem[]; month: string; fmt: (value: number | null) => string
  economy: ProjectionSettings
  loanIds?: ReadonlySet<string>
  propertyIds: ReadonlySet<string>
  onEdit: (item: FlowItem) => void; onRemove: (id: string) => void
}) {
  const filtered = items.filter(i => i.kind === kind)
  return filtered.length ? <div className="table-scroll"><table><thead><tr><th>항목 / 주기</th><th>선택 월 현금 {kind === 'income' ? '순수익' : '지출'}</th>{kind === 'income' && <th>시간당 순수익</th>}<th>설정</th></tr></thead><tbody>{filtered.map(item => {
    const r = calculateFlow(item, month, economy)
    const linked = item.linkedPropertyId && propertyIds.has(item.linkedPropertyId) ? '보유 부동산 설정으로 대체'
      : item.linkedLoanId && loanIds.has(item.linkedLoanId) ? '대출 약정으로 대체' : null
    return <tr key={item.id}><td>{item.name} <span className="tag">{item.inKind ? '현물' : item.frequency === 'monthly' ? '매월' : item.frequency === 'yearly' ? '매년' : '일회성'}</span><small className="cell-detail">{item.category} · {linked ?? (flowApplies(item, month) ? '이번 달 반영' : '이번 달 미반영')}</small></td><td>{linked ? '—' : fmt(kind === 'income' ? r.cash : -r.cash)}</td>{kind === 'income' && <td>{linked || item.inKind || r.hours <= 0 ? '—' : fmt(r.cash / r.hours)}</td>}<td><button className="text-button" onClick={() => onEdit(item)}>수정</button><button className="icon-button" aria-label={`${item.name} 삭제`} onClick={() => onRemove(item.id)}><Trash2 size={14} /></button></td></tr>
  })}</tbody></table></div> : <p className="empty-copy">등록된 {kind === 'income' ? '추가 수입' : '상세 지출'} 항목이 없습니다.</p>
}
