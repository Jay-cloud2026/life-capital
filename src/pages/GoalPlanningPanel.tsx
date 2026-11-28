import { useEffect, useRef, useState } from 'react'
import type { UserData } from '../domain/types'
import type { GoalPlanningResult } from '../engines/goalPlanning'
import { money } from '../lib/format'

export default function GoalPlanningPanel({ user, maximum }: { user: UserData; maximum: number }) {
  const worker = useRef<Worker | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [saved, setSaved] = useState<{ signature: string; result: GoalPlanningResult } | null>(null)
  const signature = JSON.stringify([user, maximum])
  const result = saved?.signature === signature ? saved.result : null
  const names = (ids: string[]) => ids.map(id => user.simulation.goals.find(g => g.id === id)?.name ?? id).join(', ') || '목적 출금 없음'
  useEffect(() => () => worker.current?.terminate(), [])
  function cancel() { worker.current?.terminate(); worker.current = null; setBusy(false) }
  function run(mode: 'priority' | 'frontier') {
    cancel(); setBusy(true); setProgress('계산 중…')
    const job = new Worker(new URL('../workers/planning.worker.ts', import.meta.url), { type: 'module' }); worker.current = job
    job.onmessage = e => {
      if (e.data.type === 'progress') { setProgress(`${e.data.done} / ${e.data.total} 부분집합 확인`); return }
      setSaved({ signature, result: e.data.result }); cancel()
    }
    job.onerror = () => { setProgress('계산 작업 오류 · 다시 실행하세요.'); cancel() }
    job.postMessage({ user, maximum, mode })
  }
  return <div className="finance-workspace"><h3>우선순위 선택과 정확한 파레토 비교</h3>
    <p className="small-note">위 목적 출금 동의와 공유 한도 {money(maximum)}를 사용합니다. 목표를 실제로 삭제·수정하지 않습니다. 우선순위 계획은 숫자가 낮은 목표부터 가능한 항목을 채택하며 같은 순위는 날짜·ID 순서입니다. 탈락한 목표도 명시합니다.</p>
    <div className="button-row"><button className="button secondary" disabled={busy} onClick={() => run('priority')}>우선순위 내 목표 선택</button><button className="button secondary" disabled={busy} onClick={() => run('frontier')}>정확 파레토 프런티어 계산</button>{busy && <button className="button secondary" onClick={cancel}>목표 계획 중단</button>}</div>
    <p className="small-note" role="status">{busy ? progress : saved && !result ? '입력 변경됨 · 다시 계산하세요' : '프런티어: 최대 8개 목표의 모든 부분집합을 공통 종료 월까지 비교'}</p>
    <p className="small-note">프런티어의 목적은 월 추가 수입 최소화·달성 목표 수 최대화·우선순위 점수 합 최대화입니다. 점수는 목표별 101−순위이며 사회적 가치나 성공 확률이 아닙니다. 선택한 목표를 제외한 소비는 하지 않는 비교 가정입니다. 일정/소득/수익률 자체의 최적해가 아닌, 입력한 모델의 목표 부분집합 경계입니다.</p>
    {result?.errors.map(e => <p role="alert" className="notice" key={e}>{e}</p>)}
    {result?.selected && <p className="notice">채택: {names(result.selected.ids)} · 공통 필요 월 추가 수입 {money(result.selected.income)}. 보류: {names(result.deferred)}.</p>}
    {!!result?.frontier.length && <div className="table-scroll"><table><thead><tr><th>채택 목표</th><th>필요 월 추가 수입</th><th>달성 수</th><th>우선순위 점수</th><th>목적 출금 합계</th></tr></thead><tbody>{result.frontier.map((p, i) => <tr key={i}><td>{names(p.ids)}</td><td>{money(p.income)}</td><td>{p.count}</td><td>{p.priorityScore}</td><td>{money(p.withdrawals)}</td></tr>)}</tbody></table></div>}
  </div>
}
