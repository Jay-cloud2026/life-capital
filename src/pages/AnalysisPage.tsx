import { lazy, Suspense, useMemo, useState } from 'react'
import type { UserData } from '../domain/types'
import type { SimulationData } from '../domain/simulation'
import type { AnalysisSettings } from '../domain/analysis'
import { financialHealth, runRetirement, runStress } from '../engines/analysis'
import { shiftMonth } from '../engines/salary'
import { money } from '../lib/format'
import { CheckField, DecimalField, FinanceMetric, MoneyField, PrivacyCover } from '../components/FinanceFields'
import { AdvancedSettings, SettingsEditor } from '../components/SettingsEditor'
const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
const MonteCarloPanel = lazy(() => import('./MonteCarloPanel'))
const PensionPanel = lazy(() => import('./PensionPanel'))
const HouseholdPanel = lazy(() => import('./HouseholdPanel'))
const BenchmarkPanel = lazy(() => import('./BenchmarkPanel'))
const AttributionPanel = lazy(() => import('./AttributionPanel'))

export default function AnalysisPage({ user, hidden, onChange }: { user: UserData; hidden: boolean; onChange: (value: SimulationData) => boolean }) {
  const [tab, setTab] = useState('retirement')
  const a = user.simulation.analysis
  const retirement = useMemo(() => tab === 'retirement' ? runRetirement(user) : null, [user, tab])
  const stress = useMemo(() => tab === 'stress' ? runStress(user) : null, [user, tab])
  const health = useMemo(() => financialHealth(user), [user])
  const setAnalysis = (patch: Partial<AnalysisSettings>) => onChange({ ...user.simulation, analysis: { ...a, ...patch } })
  const fmt = (v: number | null) => money(v, hidden)
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <div className="page-tabs analysis-tabs">{[['retirement', '은퇴 시뮬레이션'], ['stress', '스트레스 테스트'], ['probability', '확률 경로'], ['household', '배우자 합산'], ['health', '재무 지표'], ['accuracy', '예측과 실제']].map(([id, name]) => <button key={id} className={tab === id ? 'selected' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>)}</div>
    {tab === 'probability' && <Suspense fallback={<div className="chart-loading">확률 모델 불러오는 중…</div>}><MonteCarloPanel user={user} onChange={onChange} /></Suspense>}
    {tab === 'household' && <Suspense fallback={<p>가구 비교 불러오는 중…</p>}><HouseholdPanel user={user} /></Suspense>}
    {tab === 'retirement' && <>
      <SettingsEditor title="일을 그만둔 이후의 현금흐름" startOpen={!a.retirementMonth} summary={<p>은퇴 월 {a.retirementMonth ?? '미입력'} · 월 생활비 {fmt(a.retirementExpenses)} · 월 연금 {fmt(a.monthlyPension)}</p>}><div className="projection-config">
        <label className="field"><span>은퇴 월</span><input aria-label="은퇴 월" type="month" value={a.retirementMonth ?? ''} onChange={e => setAnalysis({ retirementMonth: e.target.value || null })} /></label>
        <MoneyField label="은퇴 첫달 월 생활비" value={a.retirementExpenses} onChange={v => setAnalysis({ retirementExpenses: v })} /><MoneyField label="은퇴 후 월 세후 연금 합계" value={a.monthlyPension} onChange={v => setAnalysis({ monthlyPension: v })} />
        <DecimalField label="필요 자산 산정 연 인출률" value={a.withdrawalPercent} onChange={v => setAnalysis({ withdrawalPercent: v })} />
      </div><AdvancedSettings label="연금 시작·은퇴 후 수익과 비용"><div className="projection-config">
        <label className="field"><span>외부 연금 수령 시작 월 (빈칸은 은퇴 월)</span><input aria-label="외부 연금 수령 시작 월" type="month" value={a.pensionStartMonth ?? ''} onChange={e => setAnalysis({ pensionStartMonth: e.target.value || null })} /></label>
        <DecimalField label="은퇴 후 투자·연금 연 가격수익률" min={-100} value={a.retirementReturnPercent} onChange={v => setAnalysis({ retirementReturnPercent: v })} />
        <DecimalField label="은퇴 생활비 연 상승률" min={-50} value={a.retirementInflationPercent} onChange={v => setAnalysis({ retirementInflationPercent: v })} />
        <DecimalField label="금융자산 인출·현금화 비용률" value={a.liquidationFeePercent} onChange={v => setAnalysis({ liquidationFeePercent: v })} />
      </div></AdvancedSettings><p className="small-note">필요 자산은 연 생활비에서 연금을 차감한 뒤 인출률로 나눈 간이값입니다. 은퇴 가정은 다른 화면의 실제 데이터를 바꾸지 않습니다.</p></SettingsEditor>
      {retirement?.error && <div className="notice">{retirement.error}</div>}
      {retirement?.projection && <><div className="finance-results"><FinanceMetric label="단순 인출률 기준 필요 자산" value={retirement.requiredCapital} hidden={hidden} note="생활비와 연금 차액 기준 · 은퇴 보장 아님" /><FinanceMetric label="완료 구간말 예상 순자산" value={retirement.projection.rows.at(-1)?.netWorth ?? null} hidden={hidden} /><div className="finance-metric"><span>필수 지출 충족 계산 개월</span><strong>{retirement.projection.rows.length}<em>개월</em></strong><small>은퇴 전 포함 · 설정한 전체 기간 기준</small></div><div className="finance-metric"><span>첫 필수 현금 부족</span><strong>{retirement.projection.failure?.month ?? (retirement.projection.errors.length ? '입력 확인' : '계산 기간 내 없음')}</strong><small>자산 고갈과 현금 접근 제한을 구분해야 합니다</small></div></div>
        {retirement.projection.errors.map(e => <div className="notice" key={e}>{e}</div>)}
        {retirement.projection.failure && <div className="notice" role="alert">{retirement.projection.failure.month} 필수 자금 부족. 해당 월부터 결과를 중단했습니다. 잠긴 연금·부동산은 자동 매도하지 않습니다.</div>}
        <section className="panel editor-panel"><h2>은퇴 가정의 자산 경로</h2><div className="projection-chart"><Suspense fallback={<div className="chart-loading">은퇴 경로 계산 중…</div>}><ScenarioChart series={[{ id: 'retirement', name: '은퇴 가정 순자산', rows: retirement.projection.rows }]} /></Suspense></div></section></>}
      <div className="notice subtle">은퇴 후 정기 투자 납입을 중단하고, 필수 지출이 부족할 때만 인출 가능한 금융 계정을 목록 순서로 현금화합니다. 잠긴 연금·부동산·임차 보증금은 제외합니다. 현금화 비용은 자산 손익에 한 번만 반영합니다. 은퇴 후 가격수익률은 분배금 제외이며 기존 분배율은 유지됩니다. 외부 연금은 은퇴 후이면서 입력한 수령 시작 월부터 일정하게 지급됩니다. 단순 필요 자산 지표는 연금 수령 전 공백을 포함하지 않으므로 월별 경로도 확인하세요.</div>
      <Suspense fallback={<p>연금 계산기 불러오는 중…</p>}><PensionPanel /></Suspense>
    </>}
    {tab === 'stress' && <>
      <section className="panel editor-panel"><h2>여러 충격을 동시에 적용</h2><p className="small-note">0은 충격 없음입니다. 시작 월에 가격 충격·목돈 비용을 적용하며 실제 기록을 수정하지 않습니다.</p><div className="projection-config">
        <DecimalField label="기본 급여 중단 기간" unit="개월" max={1200} value={a.stress.incomePauseMonths} onChange={v => { if (v !== null && Number.isInteger(v)) setAnalysis({ stress: { ...a.stress, incomePauseMonths: v } }) }} />
        <DecimalField label="금융투자 가격 충격" min={-100} max={0} value={a.stress.investmentShockPercent} onChange={v => setAnalysis({ stress: { ...a.stress, investmentShockPercent: v ?? 0 } })} />
        <DecimalField label="부동산 가격 충격" min={-100} max={0} value={a.stress.propertyShockPercent} onChange={v => setAnalysis({ stress: { ...a.stress, propertyShockPercent: v ?? 0 } })} />
        <DecimalField label="변동 대출 금리 가산" unit="%p" value={a.stress.loanRateDelta} onChange={v => setAnalysis({ stress: { ...a.stress, loanRateDelta: v ?? 0 } })} hint="고정금리 대출의 약정 금리는 유지합니다." />
      </div><AdvancedSettings label="일회성 지출·물가·성과급·부업"><div className="projection-config">
        <MoneyField label="시작 월 갑작스러운 목돈 지출" value={a.stress.oneOffExpense} onChange={v => setAnalysis({ stress: { ...a.stress, oneOffExpense: v ?? 0 } })} />
        <DecimalField label="물가·기본 생활비 상승률 가산" unit="%p" value={a.stress.inflationDelta} onChange={v => setAnalysis({ stress: { ...a.stress, inflationDelta: v ?? 0 } })} />
        <DecimalField label="현금 부업 매출 감소율" value={a.stress.sideIncomeCutPercent} onChange={v => setAnalysis({ stress: { ...a.stress, sideIncomeCutPercent: v ?? 0 } })} />
      </div><CheckField label="별도로 등록한 성과급 전부 미지급" checked={a.stress.bonusCancelled} onChange={v => setAnalysis({ stress: { ...a.stress, bonusCancelled: v } })} /><p className="small-note">부업·성과급 충격은 미래 현금흐름 기준이 상세 설정일 때 반영됩니다. 계약 급여에 포함된 성과급은 분리되지 않습니다. 물가 충격은 기본 생활비와 상세 지출의 개별·물가 연동 상승률에 적용합니다.</p></AdvancedSettings></section>
      {stress && <><div className="finance-results"><FinanceMetric label="시작 시점 가격 하락액" value={stress.immediateLoss} hidden={hidden} /><FinanceMetric label="동일 기간말 기준 순자산" value={stress.baseline.rows.length === user.wealth.projection.months ? stress.baseline.rows.at(-1)?.netWorth ?? null : null} hidden={hidden} /><FinanceMetric label="동일 기간말 위기 순자산" value={stress.stressed.rows.length === user.wealth.projection.months ? stress.stressed.rows.at(-1)?.netWorth ?? null : null} hidden={hidden} /><div className="finance-metric"><span>위기 시 첫 필수 현금 부족</span><strong>{stress.stressed.failure?.month ?? (stress.stressed.errors.length ? '입력 확인' : '계산 기간 내 없음')}</strong><small>부족 이후 결과를 연장하지 않습니다</small></div></div>{stress.stressed.errors.map(e => <div className="notice" key={e}>{e}</div>)}<section className="panel editor-panel"><h2>기준 vs 위기 경로</h2><div className="projection-chart"><Suspense fallback={<div className="chart-loading">위기 경로 계산 중…</div>}><ScenarioChart series={[{ id: 'base', name: '기준', rows: stress.baseline.rows }, { id: 'stress', name: '복합 위기', rows: stress.stressed.rows }]} /></Suspense></div></section></>}
    </>}
    {tab === 'health' && <section className="panel editor-panel"><h2>근거를 공개하는 재무 지표</h2><div className="table-scroll"><table><thead><tr><th>지표</th><th>계산값</th><th>계산 기준</th></tr></thead><tbody>{[
      ['생활비 차감 잉여율', health.savingRate, '%', '(월 순수입−생활비)÷월 순수입; 대출·투자 전'],
      ['자산 대비 부채 비율', health.debtRatio, '%', '총부채÷총자산'],
      ['월 순수입 대비 대출 상환', health.debtServiceRatio, '%', '시작 월 예정 상환액÷월 순수입'],
      ['현금 생활비 유지 개월', health.emergencyMonths, '개월', '현금÷월 생활비; 계정 모드에서는 입출금 현금만'],
    ].map(([label, value, unit, formula]) => <tr key={String(label)}><td>{label}</td><td>{value === null ? '미계산' : `${Number(value).toFixed(1)}${unit}`}</td><td>{formula}</td></tr>)}</tbody></table></div><p className="small-note">분모 0 또는 정보 누락 시 계산하지 않습니다. 임의의 건강 점수·자산 백분위를 만들지 않습니다. 공식 연령/가구 통계가 연결되지 않아 통계 비교는 미제공입니다.</p></section>}
    {tab === 'health' && <Suspense fallback={<p>통계 비교기 불러오는 중…</p>}><BenchmarkPanel user={user} /></Suspense>}
    {tab === 'accuracy' && <section className="panel editor-panel"><h2>당시 예측과 실제 자산 기록</h2><p className="small-note">저장본의 기준 시나리오 마지막 계산 월과 동일 월의 사용자 실제 자산 기록만 비교합니다. 과거 설정·결과는 재계산하거나 덮어쓰지 않습니다.</p><div className="table-scroll"><table><thead><tr><th>저장본 / 엔진</th><th>비교 월</th><th>당시 예상 순자산</th><th>실제 기록 순자산</th><th>실제 − 예상</th></tr></thead><tbody>{user.simulation.snapshots.map(snapshot => {
      const baseline = snapshot.summaries.find(s => s.id === 'baseline')
      const month = baseline && baseline.completedMonths > 0 ? shiftMonth(snapshot.base.wealth.projection.startMonth, baseline.completedMonths - 1) : null
      const actual = user.records.find(r => r.month === month)
      const actualNet = actual ? actual.assets - actual.debt : null
      return <tr key={snapshot.id}><td>{snapshot.name}<small className="cell-detail">{snapshot.engineVersion}</small></td><td>{month ?? '계산 월 없음'}</td><td>{fmt(baseline?.netWorth ?? null)}</td><td>{fmt(actualNet)}</td><td>{fmt(actualNet !== null && baseline?.netWorth !== null && baseline?.netWorth !== undefined ? actualNet - baseline.netWorth : null)}</td></tr>
    })}</tbody></table></div>{!user.simulation.snapshots.length && <p className="empty-copy">시나리오 비교에서 예측 스냅샷을 저장하면 여기에 표시됩니다.</p>}<p className="small-note">아래 월별 원인 분해는 상세가 보존된 새 스냅샷만 지원합니다. 옛 요약 저장본의 상세를 현재 값으로 추정하지 않습니다.</p></section>}
    <p className="dashboard-disclaimer">확률 경로는 입력한 분포·가정에 따른 결과이며 실제 성공률이 아닙니다. 공식 연령대 통계는 확보된 자료만 비교할 수 있습니다.</p>
    {tab === 'accuracy' && <Suspense fallback={<p>오차 분석기 불러오는 중…</p>}><AttributionPanel user={user} onChange={onChange} /></Suspense>}
  </div>
}
