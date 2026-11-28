import { useState } from 'react'
import type { UserData } from '../domain/types'
import type { SimulationData } from '../domain/simulation'
import { attributeMonth } from '../engines/attribution'
import { MoneyField, SelectField } from '../components/FinanceFields'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'

export default function AttributionPanel({ user, onChange }: { user: UserData; onChange: (value: SimulationData) => boolean }) {
  const snapshots = user.simulation.snapshots.filter(s => s.monthlyBaseline?.length)
  const [selected, setSelected] = useState('')
  const snapshot = snapshots.find(s => s.id === selected) ?? snapshots[0]
  const [month, setMonth] = useState('')
  const m = snapshot?.monthlyBaseline?.some(r => r.month === month) ? month : snapshot?.monthlyBaseline?.[0]?.month ?? ''
  const [draft, setDraft] = useState<{ income: number | null; incomeSign: string; expenses: number | null; interest: number | null; gain: number | null; sign: string } | null>(null)
  const result = snapshot && m ? attributeMonth(user, snapshot, m) : null
  const fmt = (v: number) => money(v)
  return <section className="panel editor-panel"><h2>월별 예측 오차 · 원인 분해</h2>
    <p className="small-note">새로 저장한 스냅샷은 당시 월별 수입·소비·이자·손익·순자산을 함께 보존합니다. 옛 저장본에 없는 상세값을 현재 엔진으로 재생성하지 않습니다. 실제 월말 순자산 두 달과 사용자가 확인한 원인 분류가 모두 있어야 분해합니다.</p>
    {snapshot ? <><div className="form-grid"><SelectField label="월별 오차 비교 스냅샷" value={snapshot.id} onChange={setSelected}>{snapshots.map(s => <option key={s.id} value={s.id}>{s.name} · {s.engineVersion}</option>)}</SelectField><SelectField label="월별 오차 비교 월" value={m} onChange={setMonth}>{snapshot.monthlyBaseline!.map(r => <option key={r.month} value={r.month}>{r.month}</option>)}</SelectField></div>
      <button className="button secondary" onClick={() => { const a = user.simulation.actualAudits?.find(a => a.month === m); setDraft({ income: a ? Math.abs(a.income) : null, incomeSign: a && a.income < 0 ? '-1' : '1', expenses: a?.expenses ?? null, interest: a?.interest ?? null, gain: a ? Math.abs(a.investmentGain) : null, sign: a && a.investmentGain < 0 ? '-1' : '1' }) }}>해당 월 실제 원인 분류 입력·수정</button>
      {result ? <><div className="table-scroll"><table><thead><tr><th>변동 원인</th><th>예측 대비 순자산 기여 차이</th></tr></thead><tbody>{result.components.map(c => <tr key={c.label}><td>{c.label}</td><td>{fmt(c.value)}</td></tr>)}</tbody></table></div><p className="notice">기초 순자산 차이 {fmt(result.openingDifference)} + 이번 달 변동 차이 {fmt(result.changeDifference)} = 월말 전체 차이 {fmt(result.closingDifference)}.</p><p className="small-note">실제 미분류/기타 {fmt(result.actualOther)} · 예측 기타 {fmt(result.expectedOther)}. 증여·출금·세금·수수료·누락/분류 오류 등이 잔차에 포함될 수 있습니다. 이를 투자 수익이나 특정 원인으로 임의 배분하지 않습니다.</p></> : <p className="notice">해당 월과 직전 월의 실제 자산 기록 및 실제 원인 분류가 필요합니다. 미입력은 0원으로 추정하지 않습니다.</p>}
    </> : <p className="empty-copy">월별 상세가 있는 새 예측 스냅샷을 먼저 저장하세요.</p>}
    {draft && <Modal title={`${m} 실제 원인 분류`} onClose={() => setDraft(null)}><form onSubmit={e => {
      e.preventDefault()
      if ([draft.income, draft.expenses, draft.interest, draft.gain].some(v => v === null)) return
      const audit = { id: m, month: m, income: draft.income! * Number(draft.incomeSign), expenses: draft.expenses!, interest: draft.interest!, investmentGain: draft.gain! * Number(draft.sign) }
      if (onChange({ ...user.simulation, actualAudits: [...(user.simulation.actualAudits ?? []).filter(a => a.month !== m), audit] })) setDraft(null)
    }}><div className="form-body"><p className="notice">월말 자산 기록은 바꾸지 않습니다. 생활 소비에 대출 원금·투자 납입을 넣지 마세요. 투자 분배금은 손익에 한 번만 포함하고 급여 수입과 중복하지 마세요.</p>
      <MoneyField label="실제 월 급여·부업 순수입 (투자 손익 제외)" value={draft.income} onChange={v => setDraft({ ...draft, income: v })} />
      <SelectField label="실제 월 순수입 방향" value={draft.incomeSign} onChange={v => setDraft({ ...draft, incomeSign: v })}><option value="1">양수 또는 0</option><option value="-1">음수 순수입 (사업 손실 등)</option></SelectField>
      <MoneyField label="실제 월 생활 소비 (이자·원금·투자 제외)" value={draft.expenses} onChange={v => setDraft({ ...draft, expenses: v })} />
      <MoneyField label="실제 월 대출 이자" value={draft.interest} onChange={v => setDraft({ ...draft, interest: v })} />
      <SelectField label="실제 투자·평가 손익 방향" value={draft.sign} onChange={v => setDraft({ ...draft, sign: v })}><option value="1">수익 또는 0</option><option value="-1">손실</option></SelectField>
      <MoneyField label="실제 투자·평가 손익 절대액 (분배금 포함)" value={draft.gain} onChange={v => setDraft({ ...draft, gain: v })} />
      <p className="small-note">금액이 없으면 0을 직접 입력하세요. 실제 합계와 맞지 않는 부분은 기타 잔차로 공개합니다.</p>
    </div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button className="button primary" disabled={[draft.income, draft.expenses, draft.interest, draft.gain].some(v => v === null)}>실제 원인 분류 저장</button></div></form></Modal>}
  </section>
}
