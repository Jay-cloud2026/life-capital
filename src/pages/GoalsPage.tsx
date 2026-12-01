import { useEffect, useRef, useState } from 'react'
import { Plus, Target, Trash2 } from 'lucide-react'
import type { UserData } from '../domain/types'
import type { Goal, SimulationData } from '../domain/simulation'
import type { GoalResult } from '../engines/goal'
import { solveExtraHours, shiftMonth } from '../engines/salary'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import { DecimalField, MoneyField, newId, PrivacyCover, SelectField, TextField } from '../components/FinanceFields'
import SharedGoalsPanel from './SharedGoalsPanel'

type Draft = Omit<Goal, 'target' | 'maxMonthlyIncome'> & { target: number | null; maxMonthlyIncome: number | null }
export default function GoalsPage({ user, hidden, onChange, onHousing }: { user: UserData; hidden: boolean; onChange: (value: SimulationData) => boolean; onHousing: () => void }) {
  const sim = user.simulation
  const [draft, setDraft] = useState<Draft | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, { signature: string; result: GoalResult }>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const fmt = (v: number | null) => money(v, hidden)
  const signature = (goal: Goal) => JSON.stringify(goal.scenarioId
    ? [goal, sim.base, sim.scenarios.find(item => item.id === goal.scenarioId)]
    : [goal, user.profile, user.finance, user.wealth, sim.applyEvents, sim.events, sim.housing])
  useEffect(() => () => workerRef.current?.terminate(), [])
  useEffect(() => { if (hidden) { workerRef.current?.terminate(); setBusy(null) } }, [hidden])
  function calculate(goal: Goal) {
    workerRef.current?.terminate()
    const worker = new Worker(new URL('../workers/goal.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker; setBusy(goal.id)
    worker.onmessage = (event: MessageEvent<GoalResult>) => {
      setResults(prev => ({ ...prev, [goal.id]: { signature: signature(goal), result: event.data } }))
      setBusy(null); worker.terminate(); workerRef.current = null
    }
    worker.onerror = () => {
      setResults(prev => ({ ...prev, [goal.id]: { signature: signature(goal), result: { status: 'invalid', monthlyIncome: null, projectedNetWorth: null, reason: '계산 작업을 실행하지 못했습니다. 다시 시도하세요.' } } }))
      setBusy(null); worker.terminate(); workerRef.current = null
    }
    worker.postMessage({ user, goal })
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <div className="finance-controls"><div><div className="eyebrow">WORK BACKWARD FROM YOUR FUTURE</div><p className="small-note">현금 부족과 상환 의무를 포함해, 목표까지 필요한 추가 세후 수입을 역산합니다.</p></div><button className="button primary" onClick={() => setDraft({ id: newId(), name: '', target: null, targetMonth: shiftMonth(user.wealth.projection.startMonth, 59), basis: 'nominal', maxMonthlyIncome: null, priority: Math.min(100, sim.goals.length + 1) })}><Plus size={15} />목표 추가</button></div>
    <div className="notice subtle">개별 목표는 현재 설정 또는 선택한 재무 전략에서 따로 역산합니다. 여러 목표의 공유 예산은 실제 현재 정보에서 출발하는 별도 계산입니다.
      <div className="button-row"><button className="text-button" onClick={onHousing}>아파트 매수 목표 설정</button></div>
    </div>
    <SharedGoalsPanel user={user} />
    {!sim.goals.length && <section className="panel editor-panel"><div className="empty-state"><Target size={28} /><h3>나에게 중요한 목표부터</h3><p>목표 금액과 날짜, 현실적인 추가 수입 한도를 입력하세요.</p></div></section>}
    {[...sim.goals].sort((a, b) => a.priority - b.priority).map(goal => {
      const saved = results[goal.id]
      const fresh = saved?.signature === signature(goal)
      const result = fresh ? saved.result : null
      const firstType = user.finance.salary.workTypes[0]
      const hours = result?.monthlyIncome !== null && result?.monthlyIncome !== undefined && firstType ? solveExtraHours(result.monthlyIncome, firstType, user.finance.salary) : null
      return <section className="panel editor-panel" key={goal.id}><div className="inline-heading"><div><span className="tag">우선순위 {goal.priority}</span><h2 className="goal-title">{goal.name}</h2><p className="small-note">{goal.targetMonth} · {goal.basis === 'real' ? '시작 시점 구매력' : '명목 자산'} 목표 {fmt(goal.target)}</p></div><div className="button-row no-margin"><button className="button secondary" onClick={() => setDraft({ ...goal })}>수정</button><button className="button primary" disabled={busy !== null} onClick={() => calculate(goal)}>{busy === goal.id ? '계산 중…' : '목표 역산'}</button><button className="icon-button" aria-label={`${goal.name} 목표 삭제`} onClick={() => setRemoving(goal.id)}><Trash2 size={15} /></button></div></div>
        {result ? <><p className="notice">{result.reason}</p><div className="loan-highlights"><div><span>필요 월 추가 세후 수입</span><strong>{fmt(result.monthlyIncome)}</strong></div><div><span>연간 추가 수입 환산</span><strong>{fmt(result.monthlyIncome === null ? null : result.monthlyIncome * 12)}</strong></div><div><span>현재 {firstType?.name ?? '근무'} 시급 기준</span><strong>{hours === null ? '시급·공제 미입력' : `월 ${hours}시간`}</strong></div></div>{hours !== null && user.finance.salary.monthlyWorkLimit !== null && hours > user.finance.salary.monthlyWorkLimit && <p className="notice">현재 시급으로 추가 근무만 하면 사용자 월 한도를 초과합니다. 부업·지출 절감 등 다른 방법이 필요합니다.</p>}</> : <p className="small-note">{saved ? '계산 기준이 변경됐습니다. 다시 역산하면 최신 가정으로 계산합니다.' : '역산 전입니다. 입력 한도 내에서 불가능한 경우 이를 명시합니다.'}</p>}
        {goal.scenarioId && <p className="small-note">계산 전략: {sim.scenarios.find(item => item.id === goal.scenarioId)?.name ?? '다시 선택 필요'}</p>}
        {result?.projectedMonth && <p className="small-note">처음 목표에 도달하는 예상 월 <strong>{result.projectedMonth}</strong>. 월 추가 수입은 지출을 줄여 같은 금액을 더 남기는 방식으로도 시험할 수 있습니다.</p>}
        {result?.status === 'infeasible' && <p className="small-note">{result.projectedNetWorth !== null && `추가 수입 한도를 모두 반영해도 목표에 ${fmt(Math.max(0, goal.target - result.projectedNetWorth))} 부족합니다. `}목표 시점을 늦추거나, 반복 지출과 월 저축 여력을 조정해 다시 계산해 보세요.</p>}
      </section>
    })}
    {draft && <Modal title="목표 자산 설정" onClose={() => setDraft(null)}><form onSubmit={e => { e.preventDefault(); if (draft.target === null || draft.maxMonthlyIncome === null) return; const goal = { ...draft, target: draft.target, maxMonthlyIncome: draft.maxMonthlyIncome }; const goals = sim.goals.some(g => g.id === goal.id) ? sim.goals.map(g => g.id === goal.id ? goal : g) : [...sim.goals, goal]; if (onChange({ ...sim, goals })) setDraft(null) }}><div className="form-body">
      <TextField label="목표 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} />
      <MoneyField label="목표 순자산" value={draft.target} onChange={target => setDraft({ ...draft, target })} />
      <TextField label="목표 월" type="month" value={draft.targetMonth} onChange={targetMonth => setDraft({ ...draft, targetMonth })} />
      <MoneyField label="현실적인 월 추가 수입 한도" value={draft.maxMonthlyIncome} onChange={maxMonthlyIncome => setDraft({ ...draft, maxMonthlyIncome })} />
      <p className="small-note">{draft.basis === 'nominal' ? '목표 월의 명목 금액' : '시작 시점의 구매력 금액'} 기준 · 우선순위 {draft.priority}</p>
       <AdvancedSettings label="구매력·우선순위">
         <SelectField label="목표 계산에 적용할 재무 전략" value={draft.scenarioId ?? ''} onChange={value => setDraft({ ...draft, scenarioId: value || null })}>
           <option value="">현재 미래 자산 설정</option>
           {draft.scenarioId && !sim.scenarios.some(item => item.id === draft.scenarioId) && <option value={draft.scenarioId}>삭제된 전략 · 다시 선택</option>}
           {sim.base && sim.scenarios.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
         </SelectField>
        <SelectField label="목표 금액 기준" value={draft.basis} onChange={v => setDraft({ ...draft, basis: v as Goal['basis'] })}><option value="nominal">목표 월의 명목 금액</option><option value="real">시작 시점 구매력 금액</option></SelectField>
        <DecimalField label="목표 우선순위" min={1} max={100} unit="순위" value={draft.priority} onChange={v => { if (v !== null && Number.isInteger(v)) setDraft({ ...draft, priority: v }) }} />
      </AdvancedSettings><p className="small-note">월 추가 수입 한도는 최대 10억원입니다. 추가 수입은 세후 고정 명목 금액으로 가정합니다.</p>
    </div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button type="submit" className="button primary" disabled={draft.target === null || draft.maxMonthlyIncome === null}>목표 저장</button></div></form></Modal>}
    {removing && <Modal title="목표를 삭제할까요?" onClose={() => setRemoving(null)}><div className="form-body"><p>목표만 삭제되며 실제 금융정보는 바뀌지 않습니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setRemoving(null)}>취소</button><button className="button danger" onClick={() => { if (onChange({ ...sim, goals: sim.goals.filter(g => g.id !== removing) })) setRemoving(null) }}>목표 삭제 실행</button></div></Modal>}
  </div>
}
