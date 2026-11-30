import { lazy, Suspense, useMemo, useState } from 'react'
import { Copy, Plus, Save, Trash2 } from 'lucide-react'
import type { UserData } from '../domain/types'
import { emptyAdjustments, type PredictionSnapshot, type Scenario, type SimulationData } from '../domain/simulation'
import { captureBase, createSnapshot, projectScenario } from '../engines/scenario'
import { projectCurrent } from '../engines/projection'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import { DecimalField, MoneyField, newId, PrivacyCover, SelectField, SignedMoneyField, TextField } from '../components/FinanceFields'

const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
export default function ScenariosPage({ user, hidden, onChange }: { user: UserData; hidden: boolean; onChange: (value: SimulationData) => boolean }) {
  const sim = user.simulation
  const [draft, setDraft] = useState<Scenario | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'scenario' | 'snapshot' | 'rebase'; id: string } | null>(null)
  const [snapshot, setSnapshot] = useState<PredictionSnapshot | null>(null)
  const baseline = useMemo(() => ({ id: 'baseline', name: '기준 시나리오', adjustments: emptyAdjustments() }), [])
  const comparisons = useMemo(() => sim.base ? [baseline, ...sim.scenarios].map(scenario => ({ scenario, result: projectScenario(sim.base!, scenario) })) : [], [sim.base, sim.scenarios, baseline])
  const current = useMemo(() => projectCurrent(user), [user])
  const draftResult = useMemo(() => draft && sim.base ? projectScenario(sim.base, draft) : null, [draft, sim.base])
  const fmt = (value: number | null) => money(value, hidden)
  const baseResult = comparisons[0]?.result
  const baseComplete = baseResult?.rows.length === sim.base?.wealth.projection.months && !baseResult?.failure && !baseResult?.errors.length
  const baselineNetWorth = baseComplete ? baseResult?.rows.at(-1)?.netWorth ?? null : null
  function setBase() {
    onChange({ ...sim, base: captureBase(user) })
    setConfirm(null)
  }
  function saveDraft() {
    if (!draft) return
    const scenarios = sim.scenarios.some(s => s.id === draft.id) ? sim.scenarios.map(s => s.id === draft.id ? draft : s) : [...sim.scenarios, draft]
    if (onChange({ ...sim, scenarios })) setDraft(null)
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <section className="panel editor-panel"><div className="inline-heading"><div><h2>같은 출발점에서, 다른 선택</h2><p className="small-note">기준은 현재 정보의 복사본입니다. 실제 급여·자산·거래를 수정하지 않습니다.</p></div><button className="button secondary" disabled={current.errors.length > 0} onClick={() => sim.base ? setConfirm({ kind: 'rebase', id: '' }) : setBase()}>{sim.base ? '현재 정보로 기준 재설정' : '현재 정보를 비교 기준으로 고정'}</button></div>
      {sim.base ? <div className="loan-highlights"><div><span>공통 시작 월</span><strong>{sim.base.wealth.projection.startMonth}</strong></div><div><span>공통 비교 기간</span><strong>{sim.base.wealth.projection.months}개월</strong></div><div><span>원본과 분리된 시나리오</span><strong>{sim.scenarios.length}개</strong></div></div> : <p className="small-note">먼저 자산·대출·미래 자산의 계산 기준을 입력하세요. 입력이 갖춰지면 비교 기준을 고정할 수 있습니다.</p>}
      {!sim.base && current.errors.map(error => <p key={error} className="small-note">{error}</p>)}
    </section>
    {sim.base && <>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>시나리오 비교</h2><p className="small-note">중단된 경로를 완료된 경로와 같은 기간의 결과처럼 비교하지 않습니다.</p></div><div className="button-row no-margin"><button className="button secondary" disabled={sim.snapshots.length >= 10} onClick={() => onChange({ ...sim, snapshots: [...sim.snapshots, createSnapshot(newId(), `비교 저장본 ${sim.snapshots.length + 1}`, sim.base!, sim.scenarios)] })}><Save size={15} />예측 스냅샷 저장</button><button className="button primary" disabled={sim.scenarios.length >= 20} onClick={() => setDraft({ id: newId(), name: '', adjustments: emptyAdjustments() })}><Plus size={15} />시나리오 추가</button></div></div>
        {comparisons.some(c => c.result.rows.length) && <div className="projection-chart"><Suspense fallback={<div className="chart-loading">비교 차트 불러오는 중…</div>}><ScenarioChart series={comparisons.map(c => ({ id: c.scenario.id, name: c.scenario.name, rows: c.result.rows }))} /></Suspense></div>}
        <div className="table-scroll"><table><thead><tr><th>시나리오</th><th>동일 기간말 순자산</th><th>기준 대비 차이</th><th>누적 추가 근무</th><th>계산 상태</th><th>관리</th></tr></thead><tbody>{comparisons.map(({ scenario, result }) => {
          const complete = result.rows.length === sim.base!.wealth.projection.months && !result.failure && !result.errors.length
          const last = complete ? result.rows.at(-1)?.netWorth ?? null : null
          return <tr key={scenario.id}><td>{scenario.name}</td><td>{fmt(last)}</td><td>{fmt(last !== null && baselineNetWorth !== null ? last - baselineNetWorth : null)}</td><td>{result.extraWorkHours.toLocaleString('ko-KR')}h</td><td>{complete ? '기간 완료' : result.failure ? `${result.failure.month} 중단` : '입력 확인'}<small className="cell-detail">{result.rows.length}개월 계산</small></td><td>{scenario.id !== 'baseline' && <><button className="text-button" onClick={() => setDraft(structuredClone(scenario))}>수정</button><button className="icon-button" aria-label={`${scenario.name} 복제`} disabled={sim.scenarios.length >= 20} onClick={() => onChange({ ...sim, scenarios: [...sim.scenarios, { ...structuredClone(scenario), id: newId(), name: `${scenario.name.slice(0, 90)} 복사` }] })}><Copy size={14} /></button><button className="icon-button" aria-label={`${scenario.name} 시나리오 삭제`} onClick={() => setConfirm({ kind: 'scenario', id: scenario.id })}><Trash2 size={14} /></button></>}</td></tr>
        })}</tbody></table></div>
        {comparisons.flatMap(c => [...c.result.errors, ...c.result.warnings].map(message => <div className="notice" key={`${c.scenario.id}-${message}`}>{c.scenario.name}: {message}</div>))}
        <p className="small-note">추가 근무는 기본 캘린더 외에 매월 반복해 더하는 가정입니다. 지출은 0원 아래로 내려가지 않습니다. 금액 변화는 고정 명목 세후 금액입니다.</p>
      </section>
      <section className="panel editor-panel"><h2>예측 당시의 저장본</h2><p className="small-note">최대 10개. 계산 기준·시나리오·최종 요약을 저장하며 현재 설정을 바꿔도 기존 저장본은 덮어쓰지 않습니다.</p>{sim.snapshots.length ? <div className="snapshot-list">{sim.snapshots.map(p => <div key={p.id}><button className="text-button" onClick={() => setSnapshot(p)}>{p.name}</button><span>{new Date(p.createdAt).toLocaleString('ko-KR')} · 엔진 {p.engineVersion}</span><button className="icon-button" aria-label={`${p.name} 저장본 삭제`} onClick={() => setConfirm({ kind: 'snapshot', id: p.id })}><Trash2 size={14} /></button></div>)}</div> : <p className="empty-copy">저장된 예측이 없습니다.</p>}</section>
    </>}
    {draft && sim.base && <Modal title="가상 시나리오 설정" onClose={() => setDraft(null)} wide><form onSubmit={e => { e.preventDefault(); saveDraft() }}><div className="form-body">
      <TextField label="시나리오 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} />
      <div className="form-grid">
        <SignedMoneyField label="월 순수입 변화" value={draft.adjustments.incomeDelta} onChange={incomeDelta => setDraft({ ...draft, adjustments: { ...draft.adjustments, incomeDelta } })} />
        <SignedMoneyField label="월 생활비 변화" value={draft.adjustments.expenseDelta} onChange={expenseDelta => setDraft({ ...draft, adjustments: { ...draft.adjustments, expenseDelta } })} />
        <DecimalField label="금융투자·연금 가격수익률 변화" unit="%p" min={-100} value={draft.adjustments.investmentReturnDelta} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, investmentReturnDelta: v ?? 0 } })} />
      </div>
      <p className="input-summary" aria-live="polite">동일 기간말 예상 순자산 <strong>{draftResult?.rows.length === sim.base.wealth.projection.months && !draftResult.failure && !draftResult.errors.length ? fmt(draftResult.rows.at(-1)?.netWorth ?? null) : '입력 또는 중단 조건 확인'}</strong></p>
      <AdvancedSettings label="추가 근무·대출 상환"><div className="form-grid">
        <DecimalField label="매월 추가 근무시간" unit="시간" max={744} value={draft.adjustments.additionalWorkHours} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, additionalWorkHours: v ?? 0 } })} />
        <SelectField label="추가 근무 유형" value={draft.adjustments.workTypeId ?? ''} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, workTypeId: v || null } })}><option value="">선택 안 함</option>{sim.base.finance.salary.workTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</SelectField>
        <MoneyField label="매월 추가 원금 상환 변화" value={draft.adjustments.extraRepayment} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, extraRepayment: v ?? 0 } })} />
        <SelectField label="추가 상환할 대출" value={draft.adjustments.loanId ?? ''} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, loanId: v || null } })}><option value="">선택 안 함</option>{sim.base.wealth.loans.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField>
      </div></AdvancedSettings><p className="small-note">변화량 0은 기존 비교 기준을 유지한다는 뜻입니다. 추가 상환은 여유 현금 범위에서 실행합니다.</p>
    </div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button className="button primary" type="submit">시나리오 저장</button></div></form></Modal>}
    {snapshot && <Modal title={snapshot.name} onClose={() => setSnapshot(null)} wide><div className="form-body"><p className="muted">{new Date(snapshot.createdAt).toLocaleString('ko-KR')} · 엔진 {snapshot.engineVersion} · 당시 결과 요약 (재계산하지 않음)</p><div className="table-scroll"><table><thead><tr><th>시나리오</th><th>저장된 마지막 순자산</th><th>완료 개월</th><th>중단 월</th></tr></thead><tbody>{snapshot.summaries.map(r => <tr key={r.id}><td>{r.id === 'baseline' ? '기준' : snapshot.scenarios.find(s => s.id === r.id)?.name ?? r.id}</td><td>{fmt(r.netWorth)}</td><td>{r.completedMonths}</td><td>{r.stopMonth ?? '—'}</td></tr>)}</tbody></table></div><details className="advanced"><summary>당시 계산 가정 확인</summary><pre className="snapshot-json">{JSON.stringify({ base: snapshot.base, scenarios: snapshot.scenarios }, null, 2)}</pre></details></div></Modal>}
    {confirm && <Modal title={confirm.kind === 'rebase' ? '비교 기준을 다시 고정할까요?' : '이 항목을 삭제할까요?'} onClose={() => setConfirm(null)}><div className="form-body"><p>{confirm.kind === 'rebase' ? '현재 실제 입력의 복사본으로 비교 기준이 바뀝니다. 저장된 과거 예측은 바뀌지 않습니다. 필요하면 먼저 스냅샷을 저장하세요.' : '삭제하면 되돌릴 수 없습니다. 실제 금융 기록에는 영향을 주지 않습니다.'}</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setConfirm(null)}>취소</button><button className={`button ${confirm.kind === 'rebase' ? 'primary' : 'danger'}`} onClick={() => { if (confirm.kind === 'rebase') setBase(); else if (onChange(confirm.kind === 'scenario' ? { ...sim, scenarios: sim.scenarios.filter(s => s.id !== confirm.id) } : { ...sim, snapshots: sim.snapshots.filter(s => s.id !== confirm.id) })) setConfirm(null) }}>변경 실행</button></div></Modal>}
  </div>
}
