import { lazy, Suspense, useMemo, useState } from 'react'
import { Copy, Plus, Save, Trash2 } from 'lucide-react'
import type { UserData } from '../domain/types'
import { emptyAdjustments, type PredictionSnapshot, type Scenario, type SimulationData } from '../domain/simulation'
import { applyCurrentFinances, captureBase, createSnapshot, projectScenario } from '../engines/scenario'
import { projectCurrent } from '../engines/projection'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import { DecimalField, MoneyField, newId, PrivacyCover, SelectField, SignedMoneyField, TextField } from '../components/FinanceFields'
import StrategySettings, { overAllocated } from './StrategySettings'
import './salary.css'

const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
export default function ScenariosPage({ user, hidden, onChange }: { user: UserData; hidden: boolean; onChange: (value: SimulationData) => boolean }) {
  const sim = user.simulation
  const [draft, setDraft] = useState<Scenario | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'scenario' | 'snapshot' | 'rebase'; id: string } | null>(null)
  const [snapshot, setSnapshot] = useState<PredictionSnapshot | null>(null)
  const [horizon, setHorizon] = useState<number | null>(null)
  const [timelineId, setTimelineId] = useState('baseline')
  const [useLatest, setUseLatest] = useState(false)
  const comparisonBase = useMemo(() => sim.base && useLatest ? applyCurrentFinances(sim.base, user) : sim.base, [sim.base, useLatest, user])
  const months = horizon ?? sim.base?.wealth.projection.months
  const baseline = useMemo(() => ({ id: 'baseline', name: '기준 시나리오', adjustments: emptyAdjustments() }), [])
  const comparisons = useMemo(() => comparisonBase ? [baseline, ...sim.scenarios].map(scenario => ({ scenario, result: projectScenario(comparisonBase, scenario, months) })) : [], [comparisonBase, sim.scenarios, baseline, months])
  const current = useMemo(() => projectCurrent(user), [user])
  const draftResult = useMemo(() => draft && comparisonBase && !overAllocated(draft.adjustments.allocation) ? projectScenario(comparisonBase, draft, months) : null, [draft, comparisonBase, months])
  const fmt = (value: number | null) => money(value, hidden)
  const baseResult = comparisons[0]?.result
  const baseComplete = baseResult?.rows.length === months && !baseResult?.failure && !baseResult?.errors.length
  const baselineNetWorth = baseComplete ? baseResult?.rows.at(-1)?.netWorth ?? null : null
  const timeline = (sim.scenarios.find(scenario => scenario.id === timelineId) ?? baseline).adjustments
  const milestones = [
    ...(timeline.events ?? sim.base?.events ?? []).map(event => ({ key: `event-${event.id}`, month: event.startMonth, name: event.name })),
    ...(timeline.housing?.transactions ?? sim.base?.transactions ?? []).map(transaction => ({ key: `housing-${transaction.id}`, month: transaction.month, name: transaction.name })),
  ].sort((a, b) => a.month.localeCompare(b.month))
  function setBase() {
    onChange({ ...sim, base: captureBase(user) })
    setConfirm(null)
  }
  function saveDraft() {
    if (!draft || overAllocated(draft.adjustments.allocation)) return
    const scenarios = sim.scenarios.some(s => s.id === draft.id) ? sim.scenarios.map(s => s.id === draft.id ? draft : s) : [...sim.scenarios, draft]
    if (onChange({ ...sim, scenarios })) setDraft(null)
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    {!sim.base && <section className="panel editor-panel"><div className="inline-heading"><div><h2>같은 출발점에서, 다른 선택</h2><p className="small-note">현재 급여·자산·대출을 복사해 비교합니다. 전략을 바꿔도 실제 데이터는 그대로 유지됩니다.</p></div><button className="button secondary" disabled={current.errors.length > 0} onClick={setBase}>현재 정보를 비교 기준으로 고정</button></div>
      {current.errors.map(error => <p key={error} className="small-note">{error}</p>)}
    </section>}
    {sim.base && comparisonBase && <>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>시나리오 비교</h2><p className="small-note">같은 출발 자산과 기간을 사용하는 가상 예측입니다. 도중에 중단된 전략의 기간말 금액은 비워 둡니다.</p></div><div className="button-row no-margin"><button className="button secondary" disabled={sim.snapshots.length >= 10} onClick={() => {
        const base = comparisonBase
        const selectedBase = { ...base, wealth: { ...base.wealth, projection: { ...base.wealth.projection, months: months ?? base.wealth.projection.months } } }
        onChange({ ...sim, snapshots: [...sim.snapshots, createSnapshot(newId(), `비교 저장본 ${sim.snapshots.length + 1}`, selectedBase, sim.scenarios)] })
      }}><Save size={15} />예측 스냅샷 저장</button><button className="button primary" disabled={sim.scenarios.length >= 20} onClick={() => setDraft({ id: newId(), name: '', adjustments: emptyAdjustments() })}><Plus size={15} />시나리오 추가</button></div></div>
        <div className="page-tabs" aria-label="비교 기간">{([[null, `기준 ${sim.base.wealth.projection.months}개월`], [60, '5년'], [120, '10년'], [240, '20년']] as const).map(([value, label]) =>
          <button key={label} className={horizon === value ? 'selected' : ''} aria-pressed={horizon === value} onClick={() => setHorizon(value)}>{label}</button>)}</div>
        <div className="segmented" aria-label="비교에 사용할 재무정보"><button aria-pressed={!useLatest} className={!useLatest ? 'selected' : ''} onClick={() => setUseLatest(false)}>저장 당시 정보</button>
          <button aria-pressed={useLatest} className={useLatest ? 'selected' : ''} onClick={() => setUseLatest(true)}>최신 재무정보로 다시 계산</button></div>
        <p className="small-note">{sim.base.wealth.projection.startMonth} 출발 · {months}개월 비교 · 저장된 전략 {sim.scenarios.length}개
          {useLatest && ' · 최신 잔액과 급여·지출만 적용했습니다. 저장한 경제 가정과 이벤트·전략은 그대로입니다.'}</p>
        {comparisons.some(c => c.result.rows.length) && <div className="projection-chart"><Suspense fallback={<div className="chart-loading">비교 차트 불러오는 중…</div>}><ScenarioChart series={comparisons.map(c => ({ id: c.scenario.id, name: c.scenario.name, rows: c.result.rows }))} /></Suspense></div>}
        <div className="table-scroll"><table><thead><tr><th>시나리오</th><th>기간말 순자산</th><th>실질 구매력</th><th>기간말 부채</th><th>월말 현금흐름</th><th>누적 대출이자</th><th>계산 상태</th><th>관리</th></tr></thead><tbody>{comparisons.map(({ scenario, result }) => {
          const complete = result.rows.length === months && !result.failure && !result.errors.length
          const last = complete ? result.rows.at(-1) : undefined
          return <tr key={scenario.id}><td>{scenario.name}</td><td>{fmt(last?.netWorth ?? null)}{last && baselineNetWorth !== null && <small className="cell-detail">기준 대비 {fmt(last.netWorth - baselineNetWorth)}</small>}</td><td>{fmt(last?.realNetWorth ?? null)}</td><td>{fmt(last?.debt ?? null)}</td><td>{fmt(last?.cashFlow ?? null)}</td><td>{fmt(result.rows.length ? result.rows.reduce((total, row) => total + row.interest, 0) : null)}</td><td>{complete ? '기간 완료' : result.failure ? `${result.failure.month} ${result.failure.reason === 'cash' ? '자금 부족' : '계산 한도'}` : '입력 확인'}<small className="cell-detail">{result.rows.length}개월 계산{result.extraWorkHours > 0 && ` · 추가 근무 ${result.extraWorkHours.toLocaleString('ko-KR')}h`}</small></td><td>{scenario.id !== 'baseline' && <><button className="text-button" onClick={() => setDraft(structuredClone(scenario))}>수정</button><button className="icon-button" aria-label={`${scenario.name} 복제`} disabled={sim.scenarios.length >= 20} onClick={() => onChange({ ...sim, scenarios: [...sim.scenarios, { ...structuredClone(scenario), id: newId(), name: `${scenario.name.slice(0, 90)} 복사` }] })}><Copy size={14} /></button><button className="icon-button" aria-label={`${scenario.name} 시나리오 삭제`} onClick={() => setConfirm({ kind: 'scenario', id: scenario.id })}><Trash2 size={14} /></button></>}</td></tr>
        })}</tbody></table></div>
        {comparisons.flatMap(c => [...c.result.errors, ...c.result.warnings].map(message => <div className="notice" key={`${c.scenario.id}-${message}`}>{c.scenario.name}: {message}</div>))}
        <p className="small-note">추가 근무는 기본 캘린더 외에 매월 반복해 더하는 가정입니다. 지출은 0원 아래로 내려가지 않습니다. 금액 변화는 고정 명목 세후 금액입니다.</p>
        <AdvancedSettings label="보수적·기본·낙관적 예시">
          <p className="small-note">기준 대비 연 투자 수익률 −2%p / 0%p / +2%p로 시작합니다. 예측치가 아닌 비교용 예시이며 저장 전에 바꿀 수 있습니다.</p>
          <div className="button-row">{([['보수적', -2], ['기본', 0], ['낙관적', 2]] as const).map(([name, investmentReturnDelta]) =>
            <button key={name} disabled={sim.scenarios.length >= 20} className="button secondary" onClick={() => setDraft({ id: newId(), name, adjustments: { ...emptyAdjustments(), investmentReturnDelta } })}>{name} 예시</button>)}</div>
        </AdvancedSettings>
        <AdvancedSettings label="전략별 인생 타임라인">
          <SelectField label="타임라인의 전략" value={timelineId} onChange={setTimelineId}>{[baseline, ...sim.scenarios].map(scenario => <option key={scenario.id} value={scenario.id}>{scenario.name}</option>)}</SelectField>
          {milestones.length ? <ul>{milestones.map(item => <li key={item.key}>{item.month} · {item.name}</li>)}</ul> : <p className="small-note">이 전략에 등록된 이벤트 또는 주거 거래가 없습니다.</p>}
        </AdvancedSettings>
        <AdvancedSettings label="비교 시작점 관리">
          <p className="small-note">저장한 전략은 {sim.base.wealth.projection.startMonth}에 시작하는 같은 급여·자산·대출의 복사본을 사용합니다.</p>
          <button className="button secondary" disabled={current.errors.length > 0} onClick={() => setConfirm({ kind: 'rebase', id: '' })}>현재 정보로 기준 재설정</button>
        </AdvancedSettings>
      </section>
      <section className="panel editor-panel"><h2>예측 당시의 저장본</h2><p className="small-note">최대 10개. 계산 기준·시나리오·최종 요약을 저장하며 현재 설정을 바꿔도 기존 저장본은 덮어쓰지 않습니다.</p>{sim.snapshots.length ? <div className="snapshot-list">{sim.snapshots.map(p => <div key={p.id}><button className="text-button" onClick={() => setSnapshot(p)}>{p.name}</button><span>{new Date(p.createdAt).toLocaleString('ko-KR')} · 엔진 {p.engineVersion}</span><button className="icon-button" aria-label={`${p.name} 저장본 삭제`} onClick={() => setConfirm({ kind: 'snapshot', id: p.id })}><Trash2 size={14} /></button></div>)}</div> : <p className="empty-copy">저장된 예측이 없습니다.</p>}</section>
    </>}
    {draft && comparisonBase && <Modal title="가상 시나리오 설정" onClose={() => setDraft(null)} wide><form onSubmit={e => { e.preventDefault(); saveDraft() }}><div className="form-body">
      <TextField label="시나리오 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} />
      <div className="form-grid">
        <SignedMoneyField label="월 순수입 변화" value={draft.adjustments.incomeDelta} onChange={incomeDelta => setDraft({ ...draft, adjustments: { ...draft.adjustments, incomeDelta } })} />
        <SignedMoneyField label="월 생활비 변화" value={draft.adjustments.expenseDelta} onChange={expenseDelta => setDraft({ ...draft, adjustments: { ...draft.adjustments, expenseDelta } })} />
        <DecimalField label="금융투자·연금 가격수익률 변화" unit="%p" min={-100} value={draft.adjustments.investmentReturnDelta} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, investmentReturnDelta: v ?? 0 } })} />
      </div>
      <p className="input-summary" aria-live="polite">동일 기간말 예상 순자산 <strong>{draftResult && draftResult.rows.length === months && !draftResult.failure && !draftResult.errors.length ? fmt(draftResult.rows.at(-1)?.netWorth ?? null) : '입력 또는 중단 조건 확인'}</strong></p>
      <StrategySettings value={draft.adjustments} base={comparisonBase} user={user} onChange={patch => setDraft({ ...draft, adjustments: { ...draft.adjustments, ...patch } })} />
      <AdvancedSettings label="추가 근무·대출 상환"><div className="form-grid">
        <DecimalField label="매월 추가 근무시간" unit="시간" max={744} value={draft.adjustments.additionalWorkHours} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, additionalWorkHours: v ?? 0 } })} />
         <SelectField label="추가 근무 유형" value={draft.adjustments.workTypeId ?? ''} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, workTypeId: v || null } })}><option value="">선택 안 함</option>{comparisonBase.finance.salary.workTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</SelectField>
         {!draft.adjustments.allocation && <><MoneyField label="매월 추가 원금 상환 변화" value={draft.adjustments.extraRepayment} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, extraRepayment: v ?? 0 } })} />
         <SelectField label="추가 상환할 대출" value={draft.adjustments.loanId ?? ''} onChange={v => setDraft({ ...draft, adjustments: { ...draft.adjustments, loanId: v || null } })}><option value="">선택 안 함</option>{comparisonBase.wealth.loans.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField></>}
      </div></AdvancedSettings><p className="small-note">변화량 0은 기존 비교 기준을 유지한다는 뜻입니다. 추가 상환은 여유 현금 범위에서 실행합니다.</p>
    </div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button className="button primary" type="submit" disabled={overAllocated(draft.adjustments.allocation)}>시나리오 저장</button></div></form></Modal>}
    {snapshot && <Modal title={snapshot.name} onClose={() => setSnapshot(null)} wide><div className="form-body"><p className="muted">{new Date(snapshot.createdAt).toLocaleString('ko-KR')} · 엔진 {snapshot.engineVersion} · 당시 결과 요약 (재계산하지 않음)</p><div className="table-scroll"><table><thead><tr><th>시나리오</th><th>저장된 마지막 순자산</th><th>완료 개월</th><th>중단 월</th></tr></thead><tbody>{snapshot.summaries.map(r => <tr key={r.id}><td>{r.id === 'baseline' ? '기준' : snapshot.scenarios.find(s => s.id === r.id)?.name ?? r.id}</td><td>{fmt(r.netWorth)}</td><td>{r.completedMonths}</td><td>{r.stopMonth ?? '—'}</td></tr>)}</tbody></table></div><details className="advanced"><summary>당시 계산 가정 확인</summary><pre className="snapshot-json">{JSON.stringify({ base: snapshot.base, scenarios: snapshot.scenarios }, null, 2)}</pre></details></div></Modal>}
    {confirm && <Modal title={confirm.kind === 'rebase' ? '비교 기준을 다시 고정할까요?' : '이 항목을 삭제할까요?'} onClose={() => setConfirm(null)}><div className="form-body"><p>{confirm.kind === 'rebase' ? '현재 실제 입력의 복사본으로 비교 기준이 바뀝니다. 저장된 과거 예측은 바뀌지 않습니다. 필요하면 먼저 스냅샷을 저장하세요.' : '삭제하면 되돌릴 수 없습니다. 실제 금융 기록에는 영향을 주지 않습니다.'}</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setConfirm(null)}>취소</button><button className={`button ${confirm.kind === 'rebase' ? 'primary' : 'danger'}`} onClick={() => { if (confirm.kind === 'rebase') setBase(); else if (onChange(confirm.kind === 'scenario' ? { ...sim, scenarios: sim.scenarios.filter(s => s.id !== confirm.id) } : { ...sim, snapshots: sim.snapshots.filter(s => s.id !== confirm.id) })) setConfirm(null) }}>변경 실행</button></div></Modal>}
  </div>
}
