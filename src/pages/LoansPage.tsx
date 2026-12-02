import { lazy, Suspense, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import type { Loan, WealthData } from '../domain/wealth'
import { calculateLoanSchedule } from '../engines/loan'
import { managedProperties, tenantLiability } from '../engines/ownedProperty'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import { validMonth } from '../storage/financeValidation'
import { CheckField, DecimalField, FinanceMetric, MoneyField, newId, PrivacyCover, SelectField, TextField, thisMonth } from '../components/FinanceFields'

const ProjectionChart = lazy(() => import('../components/ProjectionChart'))
type Draft = Omit<Loan, 'balance' | 'annualRate'> & { balance: number | null; annualRate: number | null }
const methodLabel = { annuity: '원리금균등', equalPrincipal: '원금균등', interestOnly: '만기일시' }
export default function LoansPage({ wealth, hidden, onChange, onHousing }: {
  wealth: WealthData; hidden: boolean; onChange: (value: WealthData) => boolean; onHousing: () => void
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [selected, setSelected] = useState('')
  const [removing, setRemoving] = useState<string | null>(null)
  const [offset, setOffset] = useState(0)
  const selectedLoan = wealth.loans.find(l => l.id === selected) ?? wealth.loans[0]
  const schedule = selectedLoan ? calculateLoanSchedule(selectedLoan) : []
  const allSchedules = wealth.loans.map(calculateLoanSchedule)
  const registeredDebt = wealth.loans.reduce((sum, l) => sum + l.balance, 0)
  const rentalLiability = tenantLiability(managedProperties(wealth.accounts))
  const interest = allSchedules.flat().reduce((sum, r) => sum + r.interest, 0)
  const fees = allSchedules.flat().reduce((sum, r) => sum + r.fee, 0)
  const draftPayment = draft && draft.balance !== null && draft.annualRate !== null
    && draft.graceMonths < draft.remainingMonths && validMonth(draft.firstPaymentMonth)
    ? calculateLoanSchedule({ ...draft, balance: draft.balance, annualRate: draft.annualRate })[0]?.payment ?? 0 : null
  const fmt = (value: number | null) => money(value, hidden)
  function add() {
    setDraft({
      id: newId(), name: '', kind: '신용대출', originalPrincipal: null, balance: null,
      firstPaymentMonth: wealth.projection.startMonth || thisMonth(), remainingMonths: 360,
      annualRate: null, rateType: 'fixed', rateChanges: [], method: 'annuity',
      graceMonths: 0, extraMonthly: 0, extraPayments: [], prepaymentFeePercent: 0,
      prepaymentMode: 'reducePayment',
    })
  }
  function save() {
    if (!draft || draft.balance === null || draft.annualRate === null) return
    const loan = { ...draft, balance: draft.balance, annualRate: draft.annualRate }
    const loans = wealth.loans.some(l => l.id === loan.id) ? wealth.loans.map(l => l.id === loan.id ? loan : l) : [...wealth.loans, loan]
    if (onChange({ ...wealth, loans })) { setSelected(loan.id); setOffset(0); setDraft(null) }
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <div className="finance-controls"><div><div className="eyebrow">DEBT, WITH A CLEAR PLAN</div><p className="small-note">남은 대출과 실제 월 부담을 분리해서 살펴봅니다.</p></div><button className="button primary" onClick={add}><Plus size={15} />대출 추가</button></div>
    <div className="finance-results"><FinanceMetric label="등록 대출 잔액" value={registeredDebt} hidden={hidden} /><FinanceMetric label="예상 총 남은 이자" value={interest} hidden={hidden} note="입력 금리 경로·중도상환 반영" /><FinanceMetric label="예상 중도상환 수수료" value={fees} hidden={hidden} note="사용자 고정 수수료율 가정" /><div className="finance-metric"><span>등록 대출 수</span><strong>{wealth.loans.length}<em>건</em></strong><small>잔액은 현재 보유 부채이며 신규 수입이 아닙니다</small></div></div>
    <section className="panel editor-panel"><h2>부채 집계 기준</h2>
      <p className="small-note">대출을 등록하면 기존 총부채 요약 대신 등록한 대출의 잔액과 약정 상환을 홈·현금흐름·미래 자산에 자동 반영합니다.</p>
      <p className="small-note">새로 받을 주택 대출은 아직 보유 부채가 아닙니다. <button className="text-button" onClick={onHousing}>내 집 계획에서 조건 비교</button></p>
      {!wealth.loans.length && <CheckField label="등록 대출 없음 (이전 부채 요약 대신 0원 적용)" checked={wealth.useLoans} onChange={useLoans => onChange({ ...wealth, useLoans })} />}
      {rentalLiability > 0 && <p className="input-summary">임차인 보증금 반환 의무 <strong>{fmt(rentalLiability)}</strong><small>대출 잔액과 구분되며 총부채에 자동 반영합니다.</small></p>}
    </section>
    <section className="panel editor-panel"><h2>보유 대출</h2>{wealth.loans.length ? <div className="table-scroll"><table><thead><tr><th>대출 / 유형</th><th>현재 잔액</th><th>금리</th><th>잔여 기간</th><th>관리</th></tr></thead><tbody>{wealth.loans.map(l => <tr key={l.id}><td><button className="text-button" onClick={() => { setSelected(l.id); setOffset(0) }}>{l.name}</button><small className="cell-detail">{l.kind} · {methodLabel[l.method]}</small></td><td>{fmt(l.balance)}</td><td>{l.annualRate}% · {l.rateType === 'fixed' ? '고정' : '입력 변동경로'}</td><td>{l.remainingMonths}개월</td><td><button className="text-button" onClick={() => setDraft(structuredClone(l))}>수정</button><button className="icon-button" aria-label={`${l.name} 대출 삭제`} onClick={() => setRemoving(l.id)}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div> : <p className="empty-copy">아직 등록된 대출이 없습니다. 보유 부채가 있으면 남은 상환 조건을 입력하세요.</p>}</section>
    {selectedLoan && <section className="panel editor-panel"><div className="inline-heading"><div><h2>{selectedLoan.name} 상환 스케줄</h2><p className="small-note">모든 약정 상환과 추가 상환이 가능하다는 가정입니다. 현금 부족 여부는 미래 자산에서 별도로 검증합니다.</p></div><SelectField label="상환표 대출 선택" value={selectedLoan.id} onChange={id => { setSelected(id); setOffset(0) }}>{wealth.loans.map(l => <option value={l.id} key={l.id}>{l.name}</option>)}</SelectField></div>
      <div className="loan-highlights"><div><span>첫 월 예상 상환액</span><strong>{fmt(schedule[0]?.payment ?? 0)}</strong></div><div><span>예상 완납 월</span><strong>{schedule.at(-1)?.balance === 0 ? schedule.at(-1)?.month : selectedLoan.balance === 0 ? '잔액 없음' : '미완납'}</strong></div><div><span>선택 대출 총 이자</span><strong>{fmt(schedule.reduce((sum, r) => sum + r.interest, 0))}</strong></div></div>
      {schedule.length > 0 && <div className="projection-chart"><Suspense fallback={<p className="chart-loading">상환 차트 불러오는 중…</p>}><ProjectionChart loan points={schedule.map(r => ({ month: r.month, debt: r.balance }))} /></Suspense></div>}
      <div className="balance-milestones">{[1, 3, 5, 10, 20].map(year => <div key={year}><span>{year}년 상환 후 잔액</span><strong>{fmt(schedule[year * 12 - 1]?.balance ?? schedule.at(-1)?.balance ?? selectedLoan.balance)}</strong></div>)}</div>
      <div className="table-scroll"><table><thead><tr><th>상환 월</th><th>적용 금리</th><th>약정 원금</th><th>이자</th><th>추가 원금</th><th>수수료</th><th>총 상환액</th><th>잔액</th></tr></thead><tbody>{schedule.slice(offset, offset + 60).map(r => <tr key={r.month}><td>{r.month}</td><td>{r.rate}%</td><td>{fmt(r.principal)}</td><td>{fmt(r.interest)}</td><td>{fmt(r.extra)}</td><td>{fmt(r.fee)}</td><td>{fmt(r.payment)}</td><td>{fmt(r.balance)}</td></tr>)}</tbody></table></div>
      <div className="table-pagination"><span>{schedule.length ? offset + 1 : 0}–{Math.min(offset + 60, schedule.length)} / {schedule.length}개월</span><button className="icon-button" aria-label="상환표 이전 페이지" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 60))}><ChevronLeft size={16} /></button><button className="icon-button" aria-label="상환표 다음 페이지" disabled={offset + 60 >= schedule.length} onClick={() => setOffset(offset + 60)}><ChevronRight size={16} /></button></div>
    </section>}
    <div className="notice subtle">첫 상환월은 입력 잔액 기준 남은 상환의 시작 월입니다. 그 전에는 잔액만 유지합니다. 금리는 연 명목금리/12로 이자를 계산하며 일할 계산·실제 납입일·연체·수수료 면제기간은 미반영입니다. 중도상환수수료는 입력한 고정 비율 가정입니다.</div>
    {draft && <Modal title="대출 상환 조건" onClose={() => setDraft(null)} wide><form onSubmit={e => { e.preventDefault(); save() }}><div className="form-body"><div className="form-grid">
      <TextField label="대출 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} />
      <MoneyField label="현재 대출 잔액" value={draft.balance} onChange={balance => setDraft({ ...draft, balance })} />
      <DecimalField label="남은 대출 기간" unit="개월" max={1200} min={1} value={draft.remainingMonths} onChange={v => { if (v !== null && Number.isInteger(v)) setDraft({ ...draft, remainingMonths: v }) }} />
      <DecimalField label="대출 연 금리" value={draft.annualRate} onChange={annualRate => setDraft({ ...draft, annualRate })} />
      <SelectField label="상환 방식" value={draft.method} onChange={v => setDraft({ ...draft, method: v as Loan['method'] })}><option value="annuity">원리금균등</option><option value="equalPrincipal">원금균등</option><option value="interestOnly">만기일시</option></SelectField>
    </div><p className="input-summary" aria-live="polite">첫 달 예상 납입 <strong>{fmt(draftPayment)}</strong></p>
    <p className="small-note">첫 상환 {draft.firstPaymentMonth} · {draft.rateType === 'fixed' ? '고정금리' : '변동금리'} · 거치 {draft.graceMonths}개월</p>
    <AdvancedSettings label="상환 시작·금리·중도상환"><div className="form-grid">
      <SelectField label="대출 유형" value={draft.kind} onChange={kind => setDraft({ ...draft, kind })}>{['주택담보대출', '신용대출', '전세대출', '집단대출', '정책대출', '자동차 할부', '기타'].map(kind => <option key={kind}>{kind}</option>)}</SelectField>
      <MoneyField label="최초 대출금 (참고)" value={draft.originalPrincipal} onChange={originalPrincipal => setDraft({ ...draft, originalPrincipal })} />
      <TextField label="남은 첫 상환월" type="month" value={draft.firstPaymentMonth} onChange={firstPaymentMonth => setDraft({ ...draft, firstPaymentMonth })} />
      <SelectField label="금리 방식" value={draft.rateType} onChange={v => setDraft({ ...draft, rateType: v as Loan['rateType'] })}><option value="fixed">고정금리</option><option value="variable">변동금리 (경로 직접 입력)</option></SelectField>
      <DecimalField label="남은 거치기간" unit="개월" max={1199} value={draft.graceMonths} onChange={v => { if (v !== null && Number.isInteger(v)) setDraft({ ...draft, graceMonths: v }) }} />
      <MoneyField label="매월 추가 원금 상환" value={draft.extraMonthly} onChange={v => setDraft({ ...draft, extraMonthly: v ?? 0 })} /><DecimalField label="중도상환 수수료율" value={draft.prepaymentFeePercent} onChange={v => setDraft({ ...draft, prepaymentFeePercent: v ?? 0 })} /><SelectField label="중도상환 후 처리" value={draft.prepaymentMode} onChange={v => setDraft({ ...draft, prepaymentMode: v as Loan['prepaymentMode'] })}><option value="reducePayment">남은 만기 유지 · 월 납입액 감소</option><option value="shortenTerm">기존 납입 기준 유지 · 만기 단축</option></SelectField>
    </div><p className="small-note">상환표는 잔여 원금과 잔여 기간에서 시작합니다. 최초 대출금은 참고 정보이며 수입으로 더하지 않습니다. 금리 변경 시 원리금균등 납입액은 남은 계약 기간으로 다시 계산합니다.</p>
      {draft.rateType === 'variable' && <details className="advanced"><summary>월별 금리 변경 경로</summary>{draft.rateChanges.map(change => <div className="schedule-input-row" key={change.id}><TextField label="금리 변경 월" type="month" value={change.month} onChange={month => setDraft({ ...draft, rateChanges: draft.rateChanges.map(r => r.id === change.id ? { ...r, month } : r) })} /><DecimalField label="변경 연 금리" value={change.annualRate} onChange={v => setDraft({ ...draft, rateChanges: draft.rateChanges.map(r => r.id === change.id ? { ...r, annualRate: v ?? 0 } : r) })} /><button type="button" className="icon-button" aria-label="금리 변경 삭제" onClick={() => setDraft({ ...draft, rateChanges: draft.rateChanges.filter(r => r.id !== change.id) })}><Trash2 size={14} /></button></div>)}<button type="button" className="button secondary" onClick={() => setDraft({ ...draft, rateChanges: [...draft.rateChanges, { id: newId(), month: draft.firstPaymentMonth, annualRate: draft.annualRate ?? 0 }] })}><Plus size={14} />금리 변경 추가</button></details>}
      <details className="advanced"><summary>일회성 목돈 중도상환</summary>{draft.extraPayments.map(payment => <div className="schedule-input-row" key={payment.id}><TextField label="중도상환 월" type="month" value={payment.month} onChange={month => setDraft({ ...draft, extraPayments: draft.extraPayments.map(p => p.id === payment.id ? { ...p, month } : p) })} /><MoneyField label="목돈 상환액" value={payment.amount} onChange={v => setDraft({ ...draft, extraPayments: draft.extraPayments.map(p => p.id === payment.id ? { ...p, amount: v ?? 0 } : p) })} /><button type="button" className="icon-button" aria-label="목돈 상환 삭제" onClick={() => setDraft({ ...draft, extraPayments: draft.extraPayments.filter(p => p.id !== payment.id) })}><Trash2 size={14} /></button></div>)}<button type="button" className="button secondary" onClick={() => setDraft({ ...draft, extraPayments: [...draft.extraPayments, { id: newId(), month: draft.firstPaymentMonth, amount: 0 }] })}><Plus size={14} />목돈 상환 추가</button></details>
    </AdvancedSettings></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button type="submit" className="button primary" disabled={draft.balance === null || draft.annualRate === null}>대출 저장</button></div></form></Modal>}
    {removing && <Modal title="대출을 삭제할까요?" onClose={() => setRemoving(null)}><div className="form-body"><p>대출 기반 집계 중이면 부채도 달라집니다. 실제 원금 상환으로 기록하지 않습니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setRemoving(null)}>취소</button><button className="button danger" onClick={() => { if (onChange({ ...wealth, loans: wealth.loans.filter(l => l.id !== removing) })) { setRemoving(null); setOffset(0) } }}>대출 삭제 실행</button></div></Modal>}
  </div>
}
