import { useEffect, useRef, useState } from 'react'
import type { UserData } from '../domain/types'
import type { SimulationData } from '../domain/simulation'
import type { MonteCarloSettings } from '../domain/monteCarlo'
import type { MonteCarloResult } from '../engines/monteCarlo'
import { CheckField, DecimalField, FinanceMetric } from '../components/FinanceFields'
import EmpiricalPanel from './EmpiricalPanel'
import PolicyUncertaintyPanel from './PolicyUncertaintyPanel'

export default function MonteCarloPanel({ user, onChange }: { user: UserData; onChange: (value: SimulationData) => boolean }) {
  const settings = user.simulation.analysis.monteCarlo
  const worker = useRef<Worker | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<{ signature: string; result: MonteCarloResult } | null>(null)
  const signature = JSON.stringify([user.profile, user.finance, user.wealth, user.simulation.applyEvents, user.simulation.events, user.simulation.housing, settings])
  const result = saved?.signature === signature ? saved.result : null
  const setSettings = (patch: Partial<MonteCarloSettings>) => onChange({ ...user.simulation, analysis: { ...user.simulation.analysis, monteCarlo: { ...settings, ...patch } } })
  useEffect(() => () => worker.current?.terminate(), [])
  function cancel() { worker.current?.terminate(); worker.current = null; setBusy(false) }
  function run() {
    cancel(); setError(''); setProgress(0); setBusy(true)
    const job = new Worker(new URL('../workers/monteCarlo.worker.ts', import.meta.url), { type: 'module' })
    worker.current = job
    job.onmessage = (event: MessageEvent<{ type: string; completed?: number; message?: string; result?: MonteCarloResult }>) => {
      if (event.data.type === 'progress') { setProgress(event.data.completed ?? 0); return }
      if (event.data.type === 'result') setSaved({ signature, result: event.data.result! })
      else setError(event.data.message ?? '계산 오류')
      job.terminate(); worker.current = null; setBusy(false)
    }
    job.onerror = () => { setError('계산 작업을 실행하지 못했습니다.'); cancel() }
    job.postMessage(user)
  }
  const percentage = (value: number | null) => value === null || !result ? '미계산' : `${(value / result.requested * 100).toFixed(1)}% (${value}/${result.requested})`
  return <div className="finance-workspace">
    <EmpiricalPanel user={user} onChange={onChange} />
    <PolicyUncertaintyPanel user={user} onChange={onChange} />
    <section className="panel editor-panel"><h2>가정으로부터 생성하는 확률 경로</h2><p className="small-note">미래를 보장하는 성공률이 아닙니다. 평균 가격수익률은 각 계정·매수 설정을 사용하고, 입력한 변동성·상관관계·금리 모델로 경로를 생성합니다.</p><div className="projection-config">
      <DecimalField label="확률 경로 수" unit="개" min={1} max={2000} value={settings.paths} onChange={v => { if (v !== null && Number.isInteger(v)) setSettings({ paths: v }) }} />
      <DecimalField label="재현용 난수 시드" unit="seed" min={1} max={4294967295} value={settings.seed} onChange={v => { if (v !== null && Number.isInteger(v)) setSettings({ seed: v }) }} />
      <DecimalField label="금융투자·연금 연 변동성" max={300} value={settings.investmentVolatility} onChange={investmentVolatility => setSettings({ investmentVolatility })} />
      <DecimalField label="부동산 연 변동성" max={300} value={settings.propertyVolatility} onChange={propertyVolatility => setSettings({ propertyVolatility })} />
      <DecimalField label="금융·부동산 로그수익 상관계수" unit="ρ" min={-1} max={1} value={settings.correlation} onChange={correlation => setSettings({ correlation })} />
      <DecimalField label="변동 대출 금리 수준 표준편차" unit="%p" value={settings.rateVolatility} onChange={rateVolatility => setSettings({ rateVolatility })} />
      <DecimalField label="금리 충격 월 지속계수" unit="계수" max={1} value={settings.ratePersistence} onChange={ratePersistence => setSettings({ ratePersistence })} />
    </div><CheckField label="미확정 성과급 지급 확률·삼각분포 반영" checked={settings.sampleBonuses} onChange={sampleBonuses => setSettings({ sampleBonuses })} /><p className="small-note">성과급은 입력 지급 가능성의 베르누이 및 보수/중립/낙관 삼각분포를 사용합니다. 확정 지급액은 변하지 않습니다. 미입력 확률을 임의 생성하지 않습니다.</p><div className="button-row"><button className="button primary" disabled={busy} onClick={run}>확률 시뮬레이션 실행</button>{busy && <button className="button secondary" onClick={cancel}>계산 중단</button>}<span className="small-note" role="status">{busy ? `${progress} / ${settings.paths} 경로 계산 중` : saved && !result ? '입력 변경됨 · 다시 계산하세요' : '최대 50년 · 2,000경로 · 별도 Worker 실행'}</span></div></section>
    {error && <div className="notice" role="alert">{error}</div>}
    {result?.errors.map(e => <div className="notice" role="alert" key={e}>{e}</div>)}
    {result && !result.errors.length && <>
      <div className="finance-results"><FinanceMetric label="완주 경로 순자산 하위 10%" value={result.p10} hidden={false} /><FinanceMetric label="완주 경로 순자산 중앙값" value={result.median} hidden={false} /><FinanceMetric label="완주 경로 순자산 상위 10%" value={result.p90} hidden={false} /><div className="finance-metric"><span>완주 경로 / 전체 경로</span><strong>{result.completed} / {result.requested}</strong><small>중단 경로를 0원 자산으로 만들지 않음</small></div></div>
      <section className="panel editor-panel"><h2>모델 조건에서의 경로 비율</h2><div className="loan-highlights"><div><span>기간말 목표 순자산 충족 · 전체 경로 기준</span><strong>{percentage(result.targetHits)}</strong></div><div><span>필수 현금 부족 발생</span><strong>{percentage(result.cashFailures)}</strong></div><div><span>수치 한도·기타 모델 중단</span><strong>{percentage(result.modelFailures)}</strong></div></div><p className="notice">자산 분위수는 현금 부족 없이 완주한 경로만의 조건부 분포입니다. 실패 경로를 제외했으므로 이를 전체 미래 자산 분포나 안전한 하한으로 해석하면 안 됩니다. 현금 부족 비율을 반드시 함께 확인하세요.</p></section>
    </>}
    <section className="panel editor-panel"><details><summary className="annual-summary">분포·상관관계·재현성 가정</summary><ul className="privacy-list"><li>투자/연금과 부동산 가격은 월 로그정규 충격. 연 변동성을 √12로 나누고 기댓값 보정 드리프트를 적용합니다.</li><li>계정별 사용자 평균 가격수익률은 유지합니다. 분배금은 기존 설정대로이며 가격 수익과 중복하지 않습니다.</li><li>같은 자산군은 공통 충격, 두 자산군 사이 로그수익 상관계수는 입력 ρ입니다. 모든 자산 간 상관행렬을 추정한 모델은 아닙니다.</li><li>변동 대출 금리는 정규 AR(1) 수준 충격으로 기본 경로에 가산, 0~100%로 제한합니다. 고정 대출은 충격을 받지 않습니다.</li><li>계약된 미래 매수가·매도 세금은 고정 사용자 입력입니다. 매수 이후 평가액과 평가액 기준 매도만 확률적으로 달라집니다.</li><li>같은 입력·시드·엔진 버전은 같은 결과를 생성합니다. 실제 시장 분포를 학습·백테스트한 예측 모델이 아닙니다.</li></ul></details></section>
  </div>
}
