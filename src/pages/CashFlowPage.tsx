import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { CashRecord, FinanceData, FlowItem } from '../domain/finance'
import type { Profile } from '../domain/types'
import { calculateCashFlow, calculateFlow, calculateYear, flowApplies } from '../engines/cashflow'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import { CheckField, DecimalField, FinanceMetric, MoneyField, newId, PrivacyCover, SelectField, TextField, thisMonth } from '../components/FinanceFields'
import { validDate, validMonth } from '../storage/financeValidation'

const categories = ['주거비', '관리비', '식비', '통신비', '보험료', '교통비', '자동차', '여행', '쇼핑', '운동 및 취미', '구독', '경조사', '가족 지원', '급여', '성과급', '블로그', '협찬', '제휴 마케팅', '프리랜서', '배당', '예금 이자', '임대 수익', '기타']
type FlowDraft = Omit<FlowItem, 'amount'> & { amount: number | null }
type RecordDraft = Omit<CashRecord, 'amount'> & { amount: number | null }
function todayLocal() {
  const now = new Date()
  return `${thisMonth()}-${String(now.getDate()).padStart(2, '0')}`
}

export default function CashFlowPage({ finance, profile, hidden, onChange, onEditProfile }: {
  finance: FinanceData; profile: Profile; hidden: boolean; onChange: (value: FinanceData) => boolean; onEditProfile: () => void
}) {
  const [month, setMonth] = useState(thisMonth)
  const [tab, setTab] = useState('plan')
  const [flow, setFlow] = useState<FlowDraft | null>(null)
  const [record, setRecord] = useState<RecordDraft | null>(null)
  const [error, setError] = useState('')
  const [remove, setRemove] = useState<{ kind: 'flow' | 'actual'; id: string } | null>(null)
  const result = calculateCashFlow(finance, profile, month)
  const year = calculateYear(finance, profile, Number(month.slice(0, 4)))
  const fmt = (value: number | null) => money(value, hidden)
  const records = finance.cashRecords.filter(r => r.date.slice(0, 7) === month).sort((a, b) => b.date.localeCompare(a.date))
  const createFlow = (kind: FlowItem['kind']) => {
    setError('')
    setFlow({
      id: newId(), name: '', kind, category: kind === 'income' ? '기타' : '식비', amount: null,
      costs: 0, tax: 0, hours: 0, inKind: false, replacementCost: 0, frequency: 'monthly',
      startMonth: month, endMonth: null, annualGrowthPercent: 0,
    })
  }
  function saveFlow() {
    if (!flow || flow.amount === null) return
    if (!validMonth(flow.startMonth) || flow.endMonth && !validMonth(flow.endMonth)) { setError('시작·종료 월을 확인하세요.'); return }
    if (onChange({ ...finance, flows: [...finance.flows.filter(f => f.id !== flow.id), { ...flow, amount: flow.amount }] })) setFlow(null)
  }
  function saveRecord() {
    if (!record || record.amount === null) return
    if (!validDate(record.date) || record.date > todayLocal()) { setError('실제 기록은 오늘 또는 과거 날짜만 입력할 수 있습니다.'); return }
    if (onChange({ ...finance, cashRecords: [...finance.cashRecords, { ...record, amount: record.amount }] })) setRecord(null)
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <div className="finance-controls"><div className="page-tabs"><button className={tab === 'plan' ? 'selected' : ''} aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>예상 수입·지출</button><button className={tab === 'actual' ? 'selected' : ''} aria-pressed={tab === 'actual'} onClick={() => setTab('actual')}>실제 거래 기록</button></div><label className="month-picker"><span>기준 월</span><input aria-label="현금흐름 기준 월" type="month" value={month} onChange={e => { if (validMonth(e.target.value)) setMonth(e.target.value) }} /></label></div>
    <div className="finance-results">
      <FinanceMetric label="예상 월 수입" value={result.income} hidden={hidden} note="급여 계산 결과 + 현금 부업 순수익" />
      <FinanceMetric label="예상 월 생활비" value={result.expenses} hidden={hidden} note="현물의 예정 지출 대체액 차감 후" />
      <FinanceMetric label="예상 생활비 차감 잉여" value={result.surplus} hidden={hidden} note="대출 원리금·투자 이체 전" />
      <FinanceMetric label="현물에 의한 예정 지출 절감" value={result.replacement} hidden={hidden} note="현금 수입 아님 · 생활비를 초과해 차감하지 않음" />
    </div>
    <div className="notice subtle">급여는 ‘급여 및 근무’에서 계산됩니다. 같은 급여·성과급을 추가 수입으로 다시 등록하지 마세요. 실제 거래 기록은 예상값·자산 잔액에 자동 합산하지 않습니다.</div>
    {tab === 'plan' ? <>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>생활비 기준</h2><p className="small-note">기존 생활비와 상세 지출은 중복 합산하지 않습니다.</p></div></div>
        <SelectField label="생활비 계산 기준" value={finance.expenseMode} onChange={expenseMode => onChange({ ...finance, expenseMode: expenseMode as FinanceData['expenseMode'] })}><option value="profile">기본 정보의 월평균 생활비만 사용</option><option value="items">아래 상세 지출 항목만 사용</option></SelectField>
        <p className="input-summary">{finance.expenseMode === 'profile' ? '기본 정보의 월평균 생활비' : '선택 월의 상세 지출 합계'}<strong>{fmt(finance.expenseMode === 'profile' ? profile.monthlyExpenses : finance.flows.filter(f => f.kind === 'expense').reduce((sum, f) => sum - calculateFlow(f, month).cash, 0))}</strong></p>
        {finance.expenseMode === 'profile' && <button className="button secondary" onClick={onEditProfile}>기본 정보의 생활비 수정</button>}
        <p className="small-note">홈 반영 {finance.enabled ? '켜짐' : '꺼짐'} · 급여 및 근무의 급여 설정에서 변경합니다.</p>
      </section>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>추가 수입 및 부업</h2><p className="small-note">매출 − 운영 비용 − 직접 입력 세금. 현물과 현금을 구분합니다.</p></div><button className="button primary" onClick={() => createFlow('income')}><Plus size={15} />수입원 추가</button></div>
        <FlowTable kind="income" items={finance.flows} month={month} fmt={fmt} onEdit={item => { setError(''); setFlow({ ...item }) }} onRemove={id => setRemove({ kind: 'flow', id })} />
      </section>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>상세 지출</h2><p className="small-note">월간·연간 반복 및 일회성. 대출 원금·계좌 이체는 소비로 등록하지 마세요.</p></div><button className="button secondary" onClick={() => createFlow('expense')}><Plus size={15} />지출 추가</button></div>
        {finance.expenseMode === 'profile' && <p className="notice">현재는 기본 정보 생활비를 사용합니다. 아래 지출은 저장만 되며 합계에 추가하지 않습니다.</p>}
        <FlowTable kind="expense" items={finance.flows} month={month} fmt={fmt} onEdit={item => { setError(''); setFlow({ ...item }) }} onRemove={id => setRemove({ kind: 'flow', id })} />
      </section>
      <section className="panel editor-panel"><h2>{month.slice(0, 4)}년 예상 현금흐름</h2><p className="small-note">현재 급여 기준을 모든 달에 적용합니다. 과거 월의 실제 수입을 재현하는 값이 아닙니다.</p><div className="monthly-flow-chart" aria-label="연간 월별 예상 수입과 지출">
        {year.months.map(m => {
          const max = Math.max(...year.months.flatMap(item => [Math.max(0, item.income ?? 0), item.expenses ?? 0]), 1)
          return <div className="monthly-flow-column" key={m.month}><div className="monthly-flow-bars" title={`${m.month} 예상 수입 ${fmt(m.income)} · 지출 ${fmt(m.expenses)}`}><span style={{ height: `${Math.max(0, m.income ?? 0) / max * 100}%` }} /><span className="expense-column" style={{ height: `${(m.expenses ?? 0) / max * 100}%` }} /></div><small>{Number(m.month.slice(5))}월</small></div>
        })}
      </div><div className="chart-legend"><span className="legend-dot" />예상 수입 <span className="legend-dot expense-dot" />예상 지출 <span className="chart-caption">음수 수입은 표에서 확인</span></div><div className="table-scroll"><table><thead><tr><th>월</th><th>예상 수입</th><th>예상 생활비</th><th>예상 잉여</th></tr></thead><tbody>{year.months.map(m => <tr key={m.month}><td>{m.month}</td><td>{fmt(m.income)}</td><td>{fmt(m.expenses)}</td><td>{fmt(m.surplus)}</td></tr>)}</tbody></table></div></section>
    </> : <section className="panel editor-panel"><div className="inline-heading"><div><h2>직접 확인한 실제 거래</h2><p className="small-note">입력된 내역만의 합계입니다. 월 전체 기록이 완전하다는 의미는 아닙니다.</p></div><button className="button primary" onClick={() => { setError(''); setRecord({ id: newId(), date: todayLocal(), kind: 'expense', category: '기타', amount: null, note: '' }) }}><Plus size={15} />실제 거래 추가</button></div>
      <div className="finance-results compact-results"><FinanceMetric label="기록된 실제 수입" value={result.actualCount ? result.actualIncome : null} hidden={hidden} /><FinanceMetric label="기록된 실제 지출" value={result.actualCount ? result.actualExpenses : null} hidden={hidden} /><FinanceMetric label="기록된 실제 잉여" value={result.actualCount ? result.actualIncome - result.actualExpenses : null} hidden={hidden} /></div>
      {records.length ? <div className="table-scroll"><table><thead><tr><th>날짜</th><th>구분 / 분류</th><th>금액</th><th>메모</th><th>설정</th></tr></thead><tbody>{records.map(r => <tr key={r.id}><td>{r.date}</td><td>{r.kind === 'income' ? '수입' : '지출'} · {r.category}</td><td>{fmt(r.amount)}</td><td>{r.note || '—'}</td><td><button className="icon-button" aria-label={`${r.date} 거래 삭제`} onClick={() => setRemove({ kind: 'actual', id: r.id })}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div> : <p className="empty-copy">이 달의 실제 거래 기록이 없습니다.</p>}
    </section>}

    {flow && <Modal title={flow.kind === 'income' ? '추가 수입 설정' : '지출 설정'} onClose={() => setFlow(null)} wide><form onSubmit={e => { e.preventDefault(); saveFlow() }}><div className="form-body"><div className="form-grid">
      <TextField label="항목 이름" value={flow.name} onChange={name => setFlow({ ...flow, name })} />
      <SelectField label="분류" value={flow.category} onChange={category => setFlow({ ...flow, category })}>{categories.map(c => <option key={c}>{c}</option>)}</SelectField>
      <MoneyField label={flow.kind === 'income' ? '월 매출 또는 지급액' : '지출 금액'} value={flow.amount} onChange={amount => setFlow({ ...flow, amount })} />
      <SelectField label="반복 주기" value={flow.frequency} onChange={frequency => setFlow({ ...flow, frequency: frequency as FlowItem['frequency'] })}><option value="monthly">매월</option><option value="yearly">매년 시작 월</option><option value="once">일회성</option></SelectField>
      <TextField label="시작 월" type="month" value={flow.startMonth} onChange={startMonth => setFlow({ ...flow, startMonth })} />
      </div>
      {flow.amount !== null && validMonth(flow.startMonth) && <p className="input-summary" aria-live="polite">시작 월 예상 순현금 흐름 <strong>{fmt(calculateFlow({ ...flow, amount: flow.amount }, flow.startMonth).cash)}</strong></p>}
      <AdvancedSettings label="기간·성장률·비용"><div className="form-grid">
        <label className="field"><span>종료 월 (선택)</span><input aria-label="종료 월" type="month" value={flow.endMonth ?? ''} onChange={e => setFlow({ ...flow, endMonth: e.target.value || null })} /></label>
        <DecimalField label={flow.kind === 'income' ? '연 수입 성장률' : '연 지출 물가상승률'} value={flow.annualGrowthPercent} min={-99} max={1000} onChange={v => setFlow({ ...flow, annualGrowthPercent: v ?? 0 })} /></div>
      {flow.kind === 'income' && <><div className="form-grid"><MoneyField label="운영 비용" value={flow.costs} onChange={v => setFlow({ ...flow, costs: v ?? 0 })} /><MoneyField label="직접 입력 세금" value={flow.tax} onChange={v => setFlow({ ...flow, tax: v ?? 0 })} /><DecimalField label="월 투자 시간" value={flow.hours} unit="시간" max={744} onChange={v => setFlow({ ...flow, hours: v ?? 0 })} /></div><CheckField label="현물 협찬 (현금 수입에 더하지 않음)" checked={flow.inKind} onChange={inKind => setFlow({ ...flow, inKind })} />{flow.inKind && <MoneyField label="원래 지출 예정이었던 대체 비용" value={flow.replacementCost} onChange={v => setFlow({ ...flow, replacementCost: v ?? 0 })} />}<p className="small-note">현물은 가치와 대체 비용 중 작은 값만 생활비에서 차감합니다. 현물에도 운영 비용·세금은 현금 지출로 반영합니다.</p></>}
      <p className="small-note">성장률·비용·세금 기본값은 0입니다. 성장률은 비용·세금에도 복리 적용하며 현물 가치는 고정입니다.</p></AdvancedSettings>{error && <p role="alert" className="negative">{error}</p>}</div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setFlow(null)}>취소</button><button type="submit" className="button primary" disabled={flow.amount === null}>수입·지출 저장</button></div></form></Modal>}
    {record && <Modal title="실제 거래 기록" onClose={() => setRecord(null)}><form onSubmit={e => { e.preventDefault(); saveRecord() }}><div className="form-body"><TextField label="거래 날짜" type="date" value={record.date} onChange={date => setRecord({ ...record, date })} /><SelectField label="거래 구분" value={record.kind} onChange={kind => setRecord({ ...record, kind: kind as CashRecord['kind'] })}><option value="income">수입</option><option value="expense">지출</option></SelectField><SelectField label="거래 분류" value={record.category} onChange={category => setRecord({ ...record, category })}>{categories.map(c => <option key={c}>{c}</option>)}</SelectField><MoneyField label="실제 거래 금액" value={record.amount} onChange={amount => setRecord({ ...record, amount })} /><label className="field"><span>메모 (선택)</span><input aria-label="거래 메모" maxLength={300} value={record.note} onChange={e => setRecord({ ...record, note: e.target.value })} /></label>{error && <p role="alert" className="negative">{error}</p>}</div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setRecord(null)}>취소</button><button type="submit" className="button primary" disabled={record.amount === null}>실제 거래 저장</button></div></form></Modal>}
    {remove && <Modal title="이 내역을 삭제할까요?" onClose={() => setRemove(null)}><div className="form-body"><p>삭제 후 되돌릴 수 없습니다. 자산 잔액에는 영향을 주지 않습니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setRemove(null)}>취소</button><button className="button danger" onClick={() => { if (onChange(remove.kind === 'flow' ? { ...finance, flows: finance.flows.filter(f => f.id !== remove.id) } : { ...finance, cashRecords: finance.cashRecords.filter(r => r.id !== remove.id) })) setRemove(null) }}>삭제 실행</button></div></Modal>}
  </div>
}

function FlowTable({ kind, items, month, fmt, onEdit, onRemove }: {
  kind: FlowItem['kind']; items: FlowItem[]; month: string; fmt: (value: number | null) => string
  onEdit: (item: FlowItem) => void; onRemove: (id: string) => void
}) {
  const filtered = items.filter(i => i.kind === kind)
  return filtered.length ? <div className="table-scroll"><table><thead><tr><th>항목 / 주기</th><th>선택 월 현금 {kind === 'income' ? '순수익' : '지출'}</th>{kind === 'income' && <th>시간당 순수익</th>}<th>설정</th></tr></thead><tbody>{filtered.map(item => {
    const r = calculateFlow(item, month)
    return <tr key={item.id}><td>{item.name} <span className="tag">{item.inKind ? '현물' : item.frequency === 'monthly' ? '매월' : item.frequency === 'yearly' ? '매년' : '일회성'}</span><small className="cell-detail">{item.category} · {flowApplies(item, month) ? '이번 달 반영' : '이번 달 미반영'}</small></td><td>{fmt(kind === 'income' ? r.cash : -r.cash)}</td>{kind === 'income' && <td>{item.inKind || r.hours <= 0 ? '—' : fmt(r.cash / r.hours)}</td>}<td><button className="text-button" onClick={() => onEdit(item)}>수정</button><button className="icon-button" aria-label={`${item.name} 삭제`} onClick={() => onRemove(item.id)}><Trash2 size={14} /></button></td></tr>
  })}</tbody></table></div> : <p className="empty-copy">등록된 {kind === 'income' ? '추가 수입' : '상세 지출'} 항목이 없습니다.</p>
}
