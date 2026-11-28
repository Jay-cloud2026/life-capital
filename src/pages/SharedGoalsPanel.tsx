import { useEffect, useRef, useState } from 'react'
import type { UserData } from '../domain/types'
import type { MultiGoalResult } from '../engines/multiGoal'
import { CheckField, MoneyField } from '../components/FinanceFields'
import { money } from '../lib/format'
import GoalPlanningPanel from './GoalPlanningPanel'

export default function SharedGoalsPanel({ user }: { user: UserData }) {
  const [maximum, setMaximum] = useState<number | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<{ signature: string; result: MultiGoalResult } | null>(null)
  const worker = useRef<Worker | null>(null)
  const signature = JSON.stringify([user.profile, user.finance, user.wealth, user.simulation.goals, user.simulation.events, user.simulation.applyEvents, user.simulation.housing, maximum])
  const result = saved?.signature === signature ? saved.result : null
  useEffect(() => () => worker.current?.terminate(), [])
  function cancel() { worker.current?.terminate(); worker.current = null; setBusy(false) }
  function run() {
    if (maximum === null || !accepted) return
    cancel(); setBusy(true)
    const job = new Worker(new URL('../workers/multiGoal.worker.ts', import.meta.url), { type: 'module' })
    worker.current = job
    job.onmessage = (e: MessageEvent<MultiGoalResult>) => { setSaved({ signature, result: e.data }); cancel() }
    job.onerror = () => { setSaved({ signature, result: { status: 'invalid', monthlyIncome: null, totalWithdrawals: 0, completedMonths: 0, stopMonth: null, reason: '공유 목표 계산 작업을 시작하지 못했습니다.' } }); cancel() }
    job.postMessage({ user, maximum })
  }
  return <section className="panel editor-panel"><h2>여러 목적 출금 · 공유 예산 역산</h2>
    <p className="notice">아래 개별 목표는 순자산 도달점입니다. 이 도구에서만 각 목표 금액을 목표 월에 외부로 소비·출금하는 별도 가정으로 비교합니다. 같은 자금을 두 번 쓰지 않으며, 실제 계정과 개별 목표 정의는 변경하지 않습니다.</p>
    <MoneyField label="모든 목적을 위한 공유 월 추가 세후 수입 한도" value={maximum} onChange={setMaximum} />
    <CheckField label="모든 등록 목표를 목적 월에 실제 소비·출금하는 비교 가정에 동의" checked={accepted} onChange={setAccepted} />
    <div className="button-row"><button className="button primary" disabled={!accepted || maximum === null || busy || user.simulation.goals.length === 0} onClick={run}>공유 예산 역산</button>{busy && <button className="button secondary" onClick={cancel}>공유 계산 중단</button>}</div>
    <p className="small-note">전체 목표를 동시에 충족하는 해를 찾습니다. 우선순위에 따라 낮은 목표를 몰래 제외하지 않습니다. 개별 추가 수입 한도 대신 위 공유 한도를 사용합니다. 기존 현금·월 수입·필수지출·대출·주거 전략은 동일 원장에 반영하며 투자자산을 임의 현금화하지 않습니다. 실질 목표는 목표 월의 명목액으로 환산합니다. 계산 후 가정 변경 시 다시 실행하세요.</p>
    {saved && !result && <p className="small-note">입력이 변경됐습니다. 다시 계산하세요.</p>}
    {accepted && result && <><p className="notice" role="status">{result.reason}</p><div className="loan-highlights"><div><span>공통 필요 월 추가 수입</span><strong>{money(result.monthlyIncome)}</strong></div><div><span>모든 목적 출금 합계</span><strong>{money(result.totalWithdrawals)}</strong></div><div><span>계산 완료 개월 / 중단 월</span><strong>{result.completedMonths}개월 / {result.stopMonth ?? '없음'}</strong></div></div></>}
    {accepted && maximum !== null && <GoalPlanningPanel user={user} maximum={maximum} />}
  </section>
}
