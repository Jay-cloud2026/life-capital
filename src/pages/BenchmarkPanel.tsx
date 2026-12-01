import { useRef, useState } from 'react'
import type { UserData } from '../domain/types'
import { parseBenchmark, type Benchmark } from '../storage/benchmark'
import { resolveBalances } from '../engines/financialLedger'
import { CheckField, MoneyField } from '../components/FinanceFields'
import { money } from '../lib/format'
import OfficialStatisticsPanel from './OfficialStatisticsPanel'

export default function BenchmarkPanel({ user }: { user: UserData }) {
  const file = useRef<HTMLInputElement>(null)
  const [benchmark, setBenchmark] = useState<Benchmark | null>(null)
  const [error, setError] = useState('')
  const [compatible, setCompatible] = useState(false)
  const [household, setHousehold] = useState<number | null>(null)
  const balances = resolveBalances(user.profile, user.wealth)
  const own = balances.assetMissing || balances.debtsIncomplete ? null : balances.netWorth
  const comparison = benchmark?.population === 'household' ? household : own
  return <section className="panel editor-panel"><h2>출처 있는 통계와 비교 · 사용자 검증 자료</h2>
    <OfficialStatisticsPanel onLoad={value => { setBenchmark(value); setCompatible(false); setHousehold(null); setError('') }} />
    <p className="small-note">검증하지 않은 평균·중앙값·자산 백분위를 제공하지 않습니다. 공식 통계표를 확인하고 docs/BENCHMARKS.md 형식의 JSON으로 옮겨 불러오세요. 출처 도메인·형식을 검증하지만 원문 수치의 진위·최신 여부는 자동 검증하지 않습니다. 자료는 이 화면에서만 유지됩니다.</p>
    <input hidden ref={file} type="file" accept=".json,application/json" aria-label="출처 있는 순자산 통계 JSON" onChange={async e => {
      const selected = e.target.files?.[0]; e.target.value = ''
      if (!selected) return
      try {
        if (selected.size > 100000) throw new Error('통계 JSON은 100KB 이하만 지원합니다.')
        const parsed = parseBenchmark(JSON.parse(await selected.text()))
        setBenchmark(parsed); setCompatible(false); setHousehold(null); setError('')
      } catch (e) { setError(e instanceof Error ? e.message : '통계 자료를 읽지 못했습니다.') }
    }} />
    <button className="button secondary" onClick={() => file.current?.click()}>검증할 통계 JSON 불러오기</button>
    {error && <p className="notice" role="alert">{error}</p>}
    {benchmark && <><p><strong>{benchmark.title}</strong> · {benchmark.group} · {benchmark.population === 'household' ? '가구' : '개인'} 순자산 {benchmark.statistic === 'mean' ? '평균' : '중앙값'} {money(benchmark.valueWon)}</p><p className="small-note">기준일 {benchmark.referenceDate} / 발표일 {benchmark.publishedDate} / 표본 수 {benchmark.sampleSize ?? '자료 미제공'}. <a href={benchmark.sourceUrl} target="_blank" rel="noreferrer">사용자 지정 공식 출처 열기</a></p>
      {benchmark.population === 'household' && <MoneyField label="중복 제거한 가구 현재 순자산 (개인 자산과 구분)" value={household} onChange={setHousehold} />}
      <CheckField label="원문 수치·원 단위·기준일·연령/가구 집단·자산 정의가 비교 가능한지 확인했습니다" checked={compatible} onChange={setCompatible} />
      {compatible && comparison !== null && <div className="solver-result"><span>{benchmark.population === 'household' ? '직접 입력 가구 순자산' : '현재 개인 순자산'} − 선택 통계값</span><strong>{money(comparison - benchmark.valueWon)}</strong></div>}
      <p className="notice">평균이나 중앙값 하나로 내 자산의 상위 비율·백분위·미래 성공률을 추론할 수 없습니다. 개인과 가구 수치는 직접 혼용하지 않습니다. 시점과 표본 정의가 다르면 단순 차액도 유의해서 해석하세요.</p></>}
  </section>
}
