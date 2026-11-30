import { lazy, Suspense, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import type { UserData } from '../domain/types'
import type { ProjectionSettings, WealthData } from '../domain/wealth'
import { annualProjection, projectCurrent } from '../engines/projection'
import { money } from '../lib/format'
import { DecimalField, FinanceMetric, MoneyField, PrivacyCover, SelectField, TextField } from '../components/FinanceFields'
import { validMonth } from '../storage/financeValidation'
import { AdvancedSettings, SettingsEditor } from '../components/SettingsEditor'

const ProjectionChart = lazy(() => import('../components/ProjectionChart'))
export default function ProjectionPage({ user, hidden, onChange }: {
  user: UserData; hidden: boolean; onChange: (value: WealthData) => boolean
}) {
  const [offset, setOffset] = useState(0)
  const [detail, setDetail] = useState('annual')
  const result = useMemo(() => projectCurrent(user), [user])
  const annual = useMemo(() => annualProjection(result.rows), [result])
  const config = user.wealth.projection
  const activeHousing = user.simulation.housing.strategies.find(strategy => strategy.id === user.simulation.housing.activeStrategyId)
  const last = result.rows.at(-1)
  const target = user.profile.targetAssets
  const reached = target === null ? null : result.rows.find(row => row.netWorth >= target)
  const alreadyReached = target !== null && result.opening !== null && result.opening.netWorth >= target
  const fmt = (v: number | null) => money(v, hidden)
  const missingAssumptions = [config.salaryGrowthPercent, config.expenseGrowthPercent, config.inflationPercent, config.cashReserve].some(value => value === null)
  function setConfig(patch: Partial<ProjectionSettings>) {
    if (onChange({ ...user.wealth, projection: { ...config, ...patch } })) setOffset(0)
  }
  function downloadCsv() {
    const header = ['month', 'income_krw', 'expenses_krw', 'interest_krw', 'principal_paid_krw', 'contributions_krw', 'unfunded_contributions_krw', 'cash_krw', 'assets_krw', 'debt_krw', 'net_worth_krw', 'real_net_worth_krw']
    const rows = result.rows.map(row => [row.month, row.income, row.expenses, row.interest, row.principalPaid, row.contributions, row.unfundedContributions, row.cash, row.assets, row.debt, row.netWorth, row.realNetWorth].map(value => typeof value === 'number' ? Math.round(value) : value).join(','))
    const url = URL.createObjectURL(new Blob(['\uFEFF', header.join(','), '\n', rows.join('\n')], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = `aftr-projection-${config.startMonth}.csv`; a.click(); URL.revokeObjectURL(url)
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    {activeHousing && <p className="notice subtle">적용한 주거 전략: <strong>{activeHousing.name}</strong> · 가상 거래 {activeHousing.transactions.length}건</p>}
    <SettingsEditor title="미래의 계산 기준" startOpen={missingAssumptions} summary={<>
      <p>{config.startMonth} 시작 · {config.months}개월 · {config.cashFlowMode === 'profile' ? '기본 정보의 월평균 수입·생활비' : '등록한 급여·지출 항목'} 사용</p>
      <p>연 급여 상승률 {config.salaryGrowthPercent === null ? '미입력' : `${config.salaryGrowthPercent}%`} · {last ? `${last.month} 예상 순자산 ${fmt(last.netWorth)}` : '필수 가정을 입력하면 예상 순자산을 표시합니다.'}</p>
    </>}>
    <div className="projection-config">
      <TextField label="시뮬레이션 시작 월" type="month" value={config.startMonth} onChange={v => { if (validMonth(v)) setConfig({ startMonth: v }) }} />
      <DecimalField label="시뮬레이션 기간" unit="개월" min={1} max={1200} value={config.months} onChange={v => { if (v !== null && Number.isInteger(v)) setConfig({ months: v }) }} />
      <SelectField label="미래 현금흐름 기준" value={config.cashFlowMode} onChange={v => setConfig({ cashFlowMode: v as ProjectionSettings['cashFlowMode'] })}><option value="profile">기본 정보의 월평균 수입·생활비</option><option value="finance">급여·근무·성과급·부업·지출 설정</option></SelectField>
    </div>
    <AdvancedSettings label="급여 상승률">
    <DecimalField label="연 기본 급여 상승률" min={-100} value={config.salaryGrowthPercent} onChange={v => setConfig({ salaryGrowthPercent: v })} />
    <div className="settings-presets" aria-label="연 급여 상승률 예시">
      {([['동결', 0], ['완만', 2], ['성장', 4]] as const).map(([label, value]) => <button type="button" key={value} className="button secondary"
        aria-pressed={config.salaryGrowthPercent === value} onClick={() => setConfig({ salaryGrowthPercent: value })}>{label} {value}%</button>)}
    </div>
    <p className="small-note">상승률은 예시이며 직접 바꿀 수 있습니다. 실제 급여 인상을 보장하지 않습니다.</p>
    </AdvancedSettings>
    {missingAssumptions && <div className="button-row"><button type="button" className="button secondary" onClick={() => setConfig({
      salaryGrowthPercent: config.salaryGrowthPercent ?? 0, expenseGrowthPercent: config.expenseGrowthPercent ?? 0,
      inflationPercent: config.inflationPercent ?? 0, cashReserve: config.cashReserve ?? 0,
    })}>미입력 가정에 0 적용</button><p className="small-note">미입력 상승률·물가는 변화 없음(0%), 유지 현금은 0원으로 설정합니다. 기존 값은 유지합니다.</p></div>}
    <AdvancedSettings label="물가·생활비·유지 현금"><div className="projection-config">
      <DecimalField label="연 물가상승률" min={-50} value={config.inflationPercent} onChange={v => setConfig({ inflationPercent: v })} />
      <DecimalField label="연 기본 생활비 상승률" min={-100} value={config.expenseGrowthPercent} onChange={v => setConfig({ expenseGrowthPercent: v })} />
      <MoneyField label="추가상환·투자 전 유지할 현금" value={config.cashReserve} onChange={v => setConfig({ cashReserve: v })} />
    </div><p className="small-note">상세 지출은 항목별 물가상승률을 사용하므로 기본 생활비 상승률을 다시 더하지 않습니다.</p></AdvancedSettings>
    </SettingsEditor>
    {result.errors.map(error => <div className="notice" key={error} role="alert">{error}</div>)}
    {result.failure && <div className="notice failure-notice" role="alert"><strong>{result.failure.month} {result.failure.reason === 'cash' ? '현금 부족으로 계산을 중단했습니다.' : '수치 계산 한도를 초과했습니다.'}</strong>{result.failure.reason === 'cash' && <p>해당 월 필수 생활비·약정 상환을 충족하려면 {fmt(result.failure.shortfall)}이 추가로 필요합니다. 투자자산을 임의로 팔거나 대출을 자동 생성하지 않았습니다.</p>}<p>부족한 월과 그 이후의 자산은 계산 완료 값으로 표시하지 않습니다.</p></div>}
    {result.opening && <>
      <div className="finance-results"><FinanceMetric label={last ? `${last.month} 예상 순자산` : '입력 기초 순자산'} value={last?.netWorth ?? result.opening.netWorth} hidden={hidden} note={`완료 ${result.rows.length} / 요청 ${config.months}개월`} /><FinanceMetric label="물가 반영 실질 순자산" value={last?.realNetWorth ?? result.opening.netWorth} hidden={hidden} note="시작 시점 구매력 기준" /><FinanceMetric label="계산 완료 구간말 현금" value={last?.cash ?? result.opening.cash} hidden={hidden} note="예적금·투자자산을 자동 현금화하지 않음" /><FinanceMetric label="기간 중 누적 운용손익" value={last?.cumulativeInvestmentGain ?? 0} hidden={hidden} note="신규 납입 제외 · 분배금 공제·운용비 반영" /></div>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>내 자산이 향하는 방향</h2><p className="small-note">명목·실질 순자산과 남은 부채. 부족 이후의 경로는 만들지 않습니다.</p></div><button className="button secondary" disabled={!result.rows.length} onClick={downloadCsv}><Download size={15} />월별 결과 CSV</button></div><div className="projection-chart"><Suspense fallback={<div className="chart-loading">예상 차트 불러오는 중…</div>}><ProjectionChart points={[{ month: `${config.startMonth} 기초`, netWorth: result.opening.netWorth, realNetWorth: result.opening.netWorth, debt: result.opening.debt }, ...result.rows]} /></Suspense></div>
        <div className="loan-highlights"><div><span>목표 순자산</span><strong>{fmt(target)}</strong></div><div><span>현재 조건의 목표 도달 월</span><strong>{alreadyReached ? '현재 달성' : reached?.month ?? (target === null ? '목표 미입력' : '계산 구간 내 미도달')}</strong></div><div><span>완료 구간말 주택용 금융 자기자본</span><strong>{fmt(last?.housingEquity ?? null)}</strong></div></div>
        <p className="small-note">주택용 금융 자기자본은 대출 가능액·거래비용·상환능력을 포함한 구매 예산이 아닙니다.</p>
      </section>
      <section className="panel editor-panel"><div className="inline-heading"><h2>계산 내역</h2><div className="segmented"><button className={detail === 'annual' ? 'selected' : ''} aria-pressed={detail === 'annual'} onClick={() => setDetail('annual')}>연도별</button><button className={detail === 'monthly' ? 'selected' : ''} aria-pressed={detail === 'monthly'} onClick={() => setDetail('monthly')}>월별</button></div></div>
        {detail === 'annual' ? <div className="table-scroll"><table><thead><tr><th>연도 / 기간</th><th>예상 나이</th><th>순수입</th><th>생활비</th><th>대출 이자</th><th>상환 원금</th><th>금융자산</th><th>부동산</th><th>대출 잔액</th><th>순자산</th><th>실질 순자산</th></tr></thead><tbody>{annual.map(y => <tr key={y.year}><td>{y.year}<small className="cell-detail">{y.months}개월 집계</small></td><td>{y.closing.age ?? '미입력'}</td><td>{fmt(y.income)}</td><td>{fmt(y.expenses)}</td><td>{fmt(y.interest)}</td><td>{fmt(y.principalPaid)}</td><td>{fmt(y.closing.financialAssets)}</td><td>{fmt(y.closing.propertyAssets)}</td><td>{fmt(y.closing.debt)}</td><td>{fmt(y.closing.netWorth)}</td><td>{fmt(y.closing.realNetWorth)}</td></tr>)}</tbody></table></div> :
          <><div className="table-scroll"><table><thead><tr><th>월</th><th>수입</th><th>생활비</th><th>이자</th><th>상환 원금</th><th>투자 이체</th><th>미납입 투자</th><th>현금</th><th>부채</th><th>순자산</th></tr></thead><tbody>{result.rows.slice(offset, offset + 60).map(r => <tr key={r.month}><td>{r.month}</td><td>{fmt(r.income)}</td><td>{fmt(r.expenses)}</td><td>{fmt(r.interest)}</td><td>{fmt(r.principalPaid)}</td><td>{fmt(r.contributions)}</td><td>{fmt(r.unfundedContributions)}</td><td>{fmt(r.cash)}</td><td>{fmt(r.debt)}</td><td>{fmt(r.netWorth)}</td></tr>)}</tbody></table></div><div className="table-pagination"><span>{result.rows.length ? offset + 1 : 0}–{Math.min(offset + 60, result.rows.length)} / {result.rows.length}개월</span><button className="icon-button" aria-label="예상표 이전 페이지" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 60))}><ChevronLeft size={16} /></button><button className="icon-button" aria-label="예상표 다음 페이지" disabled={offset + 60 >= result.rows.length} onClick={() => setOffset(offset + 60)}><ChevronRight size={16} /></button></div></>}
      </section>
    </>}
    <section className="panel editor-panel"><details><summary className="annual-summary">계산 순서와 가정 확인</summary><ul className="privacy-list projection-assumptions"><li>기초 계정에 가격 수익·분배금·운용비 적용 → 수입 입금 → 적용한 주거 거래 → 생활비·약정 상환 → 여유 현금 내 중도상환 → 계정 순서로 투자 이체.</li><li>월말 납입한 금액은 다음 달부터 수익이 발생합니다. 계좌 이체와 원금 상환은 소비·추가 수입으로 중복 반영하지 않습니다.</li><li>유지 현금은 추가상환·투자에만 적용하며 생활비·약정 상환에는 사용할 수 있습니다. 선택적 추가상환·투자 부족은 축소하며 필수 지출 부족이면 중단합니다.</li><li>급여 상승률은 기본급·고정수당·직접 시급·직접 공제를 같은 비율로 변경하는 단순 가정입니다. 승진·실제 세법·누진세는 반영하지 않습니다. 공식 세무 도구는 급여 화면의 독립 계산기입니다.</li><li>근무와 성과급은 등록된 지급월에만 반영됩니다. 이번 달 근무 패턴을 미래 모든 달로 자동 복제하지 않습니다.</li><li>연금은 인출 조건 전 잠금 상태이며 주택 자기자본에서 제외합니다. 자산의 만기 매각은 자동 실행하지 않습니다. 은퇴/주거 전략의 명시 인출 조건만 적용합니다.</li><li>선택한 인생 이벤트·주거 거래는 현재 경로에 반영됩니다. 확률 분포는 ‘경제적 자유 → 확률 경로’의 별도 가정 계산입니다. 매도 세금은 주거 거래의 직접 입력액이며 법정 확정 계산이 아닙니다. 일할 이자·연체는 미포함입니다.</li><li>예상 나이는 출생월 정보가 없어 경과 12개월마다 증가시키는 근사치입니다. 실제 거래 기록과 예측은 별개입니다.</li></ul></details></section>
  </div>
}
