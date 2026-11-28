import { useEffect, useRef, useState } from 'react'
import type { UserData } from '../domain/types'
import type { SimulationData } from '../domain/simulation'
import { parseHistory } from '../storage/historyValidation'
import type { BacktestResult } from '../engines/empirical'
import { DecimalField, SelectField, TextField } from '../components/FinanceFields'

export default function EmpiricalPanel({ user, onChange }: { user: UserData; onChange: (value: SimulationData) => boolean }) {
  const m = user.simulation.analysis.monteCarlo
  const [error, setError] = useState('')
  const [cutoff, setCutoff] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<{ signature: string; result: BacktestResult } | null>(null)
  const file = useRef<HTMLInputElement>(null); const worker = useRef<Worker | null>(null)
  const signature = JSON.stringify([m.history, m.bootstrapBlockMonths, m.paths, m.seed, cutoff])
  const result = saved?.signature === signature ? saved.result : null
  const update = (patch: Partial<typeof m>) => onChange({ ...user.simulation, analysis: { ...user.simulation.analysis, monteCarlo: { ...m, ...patch } } })
  useEffect(() => () => worker.current?.terminate(), [])
  const cancel = () => { worker.current?.terminate(); worker.current = null; setBusy(false) }
  return <section className="panel editor-panel"><h2>과거 관측 · 블록 재표집과 시간 분할 검증</h2>
    <p className="notice">가짜 과거 수익률이나 통계를 내장하지 않았습니다. 공식 가격지수의 월별 수익률·금리 변화로 준비한 JSON만 사용합니다. 형식/출처 도메인 검증은 원문 수치의 진위 검증이 아닙니다. docs/MARKET-HISTORY.md를 확인하세요.</p>
    <div className="form-grid"><SelectField label="확률 가격·금리 분포 모델" value={m.distribution ?? 'lognormal'} onChange={v => update({ distribution: v as 'lognormal' | 'bootstrap' })}><option value="lognormal">사용자 변동성 · 로그정규/AR(1)</option><option value="bootstrap">과거 관측 · 쌍별 이동 블록 재표집</option></SelectField>
      <DecimalField label="과거 재표집 연속 블록 길이" unit="개월" min={1} max={1200} value={m.bootstrapBlockMonths ?? 12} onChange={v => { if (v !== null && Number.isInteger(v)) update({ bootstrapBlockMonths: v }) }} /></div>
    <button className="button secondary" onClick={() => file.current?.click()}>공식 출처 월별 시장 JSON 불러오기</button>
    <input hidden ref={file} type="file" accept=".json,application/json" aria-label="월별 시장 과거 JSON" onChange={async e => {
      const selected = e.target.files?.[0]; e.target.value = ''
      if (!selected) return
      try { if (selected.size > 500000) throw new Error('과거 자료는 500KB 이하만 지원합니다.'); const history = parseHistory(JSON.parse(await selected.text())); if (update({ history })) setError('') }
      catch (e) { setError(e instanceof Error ? e.message : '시장 자료 가져오기 실패') }
    }} />
    {error && <p className="notice" role="alert">{error}</p>}
    {m.history && <><p className="small-note">{m.history.name} · {m.history.observations[0].month}~{m.history.observations.at(-1)!.month} ({m.history.observations.length}개월) · 자료 기준일 {m.history.asOf} · <a href={m.history.sourceUrl} target="_blank" rel="noreferrer">사용자 확인 공식 원문</a></p><button className="text-button" onClick={() => update({ history: null, distribution: 'lognormal' })}>저장된 과거 자료 제거</button></>}
    <p className="small-note">미래 자산 계산에서는 계정의 사용자 평균 가격수익률을 유지하고, 과거 가격수익 배수를 표본 산술평균으로 나눈 상대 충격을 재표집합니다. 금융/부동산/금리 변화를 같은 월 쌍으로 뽑고 블록 내 월 순서를 유지합니다. 금리는 표본 평균 월 변화 차감 후 누적하여 ±100%p 제한합니다. 별도 변동성·상관/AR 입력은 재표집 모드에서 사용하지 않습니다. 학습 자료는 미래 자산 시작 월보다 이전이어야 합니다.</p>
    <h3>과거 분할 검증 · 금융 가격 수익률</h3>
    <TextField label="과거 검증 학습 마지막 월" type="month" value={cutoff} onChange={setCutoff} required={false} />
    <div className="button-row"><button className="button secondary" disabled={!m.history || !cutoff || busy} onClick={() => {
      cancel(); setBusy(true)
      const job = new Worker(new URL('../workers/backtest.worker.ts', import.meta.url), { type: 'module' }); worker.current = job
      job.onmessage = e => { setSaved({ signature, result: e.data }); cancel() }
      job.onerror = () => { setError('과거 검증 Worker 오류'); cancel() }
      job.postMessage({ history: m.history, cutoff, block: m.bootstrapBlockMonths ?? 12, paths: m.paths, seed: m.seed })
    }}>시간 분할 백테스트 실행</button>{busy && <button className="button secondary" onClick={cancel}>백테스트 중단</button>}</div>
    {saved && !result && <p className="small-note">검증 조건이 변경됐습니다. 다시 실행하세요.</p>}
    {result?.errors.map(e => <p className="notice" role="alert" key={e}>{e}</p>)}
    {result && !result.errors.length && <p className="notice">학습 {result.trainMonths}개월 / 미사용 검증 {result.holdoutMonths}개월. 실제 검증 누적 가격 수익률 {result.actualReturn!.toFixed(2)}% · 학습 재표집 p10 {result.p10!.toFixed(2)}% / 중앙 {result.median!.toFixed(2)}% / p90 {result.p90!.toFixed(2)}%. 실제값의 p10~p90 포함: {result.inside80 ? '예' : '아니오'}.</p>}
    <p className="small-note">시간 분할 검증은 학습 이후 관측을 모델 추정에 쓰지 않습니다. 가격 수익률만의 단일 구간 검증이며 배당·세금·거래비용·개인 현금흐름·부동산 거래를 포함한 실투자 성과가 아닙니다. 한 번의 구간 포함 여부를 80% 적중률이나 향후 성능 보장으로 해석하지 마세요.</p>
  </section>
}
