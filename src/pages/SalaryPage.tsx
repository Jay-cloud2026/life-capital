import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import type { Bonus, FinanceData, PayRule, SalarySettings, WorkEntry } from '../domain/finance'
import type { Profile } from '../domain/types'
import { calculateBonus, calculateSalary, calculateWork, hourlyRate, shiftMonth, solveExtraHours, workResult } from '../engines/salary'
import { calculateYear } from '../engines/cashflow'
import { exactMoney, money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings, SettingsEditor } from '../components/SettingsEditor'
import { CheckField, DecimalField, FinanceMetric, MoneyField, newId, PrivacyCover, SelectField, TextField, thisMonth } from '../components/FinanceFields'
import { validDate, validMonth } from '../storage/financeValidation'
import TaxEstimatePanel from './TaxEstimatePanel'
import WorkOptimizerPanel from './WorkOptimizerPanel'
import WorkSchedulePanel from './WorkSchedulePanel'
import WithholdingPanel from './WithholdingPanel'
import DependentEligibilityPanel from './DependentEligibilityPanel'

type Props = { finance: FinanceData; profile: Profile; hidden: boolean; onChange: (value: FinanceData) => boolean; onEditProfile: () => void }
const tabs = [['pay', '급여 기준'], ['work', '추가 근무'], ['bonus', '성과급'], ['strategy', '근무 전략']] as const
const basisOptions = <><option value="fixed">고정 금액</option><option value="hourly">시급 × 시간</option><option value="basePercent">월 기본급 비율</option><option value="annualPercent">계약 연봉 비율</option></>

export default function SalaryPage({ finance, profile, hidden, onChange, onEditProfile }: Props) {
  const [tab, setTab] = useState<string>('pay')
  const [month, setMonth] = useState(thisMonth)
  const [rule, setRule] = useState<PayRule | null>(null)
  const [work, setWork] = useState<WorkEntry | null>(null)
  const [bonus, setBonus] = useState<Bonus | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'rule' | 'work' | 'bonus'; id: string } | null>(null)
  const [error, setError] = useState('')
  const [target, setTarget] = useState<number | null>(null)
  const [strategyHours, setStrategyHours] = useState<number | null>(null)
  const s = finance.salary
  const result = calculateSalary(s, profile, month)
  const year = calculateYear(finance, profile, Number(month.slice(0, 4)))
  const setSalary = (patch: Partial<SalarySettings>) => onChange({ ...finance, salary: { ...s, ...patch } })
  const moneyValue = (value: number | null) => money(value, hidden)
  const monthEntries = s.workEntries.filter(e => e.date.slice(0, 7) === month).sort((a, b) => a.date.localeCompare(b.date))
  const first = new Date(`${month}-01T12:00:00`)
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const strategyType = s.workTypes[0]
  const requiredHours = target !== null && strategyType ? solveExtraHours(target, strategyType, s) : null
  const activeBonus = s.bonuses.filter(b => b.payMonth.slice(0, 4) === month.slice(0, 4)).sort((a, b) => a.payMonth.localeCompare(b.payMonth))
  const bonusPreview = bonus && calculateBonus(bonus, 'neutral', s, profile)
  const newBonus = () => setBonus({ id: newId(), name: '', payMonth: month, basis: 'fixed', conservative: null, neutral: null, optimistic: null, withholdingPercent: null, probabilityPercent: null, confirmed: false })
  const bonusTable = <div className="table-scroll"><table><thead><tr><th>항목 / 구분</th><th>지급월</th><th>세전</th><th>세후 추정</th><th>설정</th></tr></thead><tbody>{activeBonus.map(b => {
    const payout = calculateBonus(b, s.bonusScenario, s, profile)
    return <tr key={b.id}><td>{b.name} <span className="tag">{b.confirmed ? '확정 입력' : '예상'}</span><small className="cell-detail">지급 가능성 {b.probabilityPercent === null ? '미입력' : `${b.probabilityPercent}%`}</small></td><td>{b.payMonth}</td><td>{moneyValue(payout.gross)}</td><td>{moneyValue(payout.net)}</td><td><button className="text-button" onClick={() => setBonus({ ...b })}>수정</button><button className="icon-button" aria-label={`${b.name} 삭제`} onClick={() => setDeleteTarget({ kind: 'bonus', id: b.id })}><Trash2 size={14} /></button></td></tr>
  })}</tbody></table></div>
  const newWork = (day = '01') => {
    setError('')
    setWork({ id: newId(), date: `${month}-${day}`, payMonth: month, typeId: s.workTypes[0]?.id ?? '', hours: 1 })
  }
  function saveWork() {
    if (!work || !validDate(work.date) || !validMonth(work.payMonth)) { setError('날짜와 급여 반영 월을 확인하세요.'); return }
    if (setSalary({ workEntries: [...s.workEntries.filter(e => e.id !== work.id), work] })) setWork(null)
  }
  function remove() {
    if (!deleteTarget) return
    if (deleteTarget.kind === 'rule') setSalary({ rules: s.rules.filter(r => r.id !== deleteTarget.id) })
    if (deleteTarget.kind === 'work') setSalary({ workEntries: s.workEntries.filter(r => r.id !== deleteTarget.id) })
    if (deleteTarget.kind === 'bonus') setSalary({ bonuses: s.bonuses.filter(r => r.id !== deleteTarget.id) })
    setDeleteTarget(null)
  }
  if (hidden) return <PrivacyCover />

  return <div className="finance-workspace">
    <div className="finance-controls"><div className="page-tabs" aria-label="급여 세부 메뉴">{tabs.map(([id, title]) => <button key={id} className={tab === id ? 'selected' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{title}</button>)}</div>
      <label className="month-picker"><span>계산 월</span><input aria-label="급여 계산 월" type="month" value={month} onChange={e => { if (validMonth(e.target.value)) setMonth(e.target.value) }} /></label>
    </div>
    <div className="finance-results">
      <FinanceMetric label="월 예상 실수령액" value={result.net} hidden={hidden} note="사용자 입력 공제 기준 · 확정 급여 아님" />
      <FinanceMetric label="급여 반영 추가 근무 수당" value={result.overtimeNet} hidden={hidden} note={`세전 ${moneyValue(result.overtimeGross)} · 지급 기준`} />
      <FinanceMetric label="해당 월 성과급 실수령 추정" value={result.bonusNet} hidden={hidden} note="선택 시나리오 · 확률 가중 없음" />
      <div className="finance-metric"><span>이번 달 실제 배치한 추가 근무</span><strong>{result.hoursWorked.toLocaleString('ko-KR')}<em>시간</em></strong><small>급여 반영 월과 실제 근무 월은 구분됩니다</small></div>
    </div>
    {result.warnings.map(warning => <div className="notice" key={warning}>{warning}</div>)}
    <div className="notice subtle">급여에는 직접 입력한 공제액 및 추가 수입 공제율을 사용합니다. 아래 2026 추정 계산기는 독립 도구이며 급여에 자동 적용하지 않습니다.</div>

    {tab === 'pay' && <div className="finance-columns">
      <SettingsEditor title="내 급여 계산 방식" startOpen={result.baseNet === null} summary={<p>기본 세후 급여 <strong>{moneyValue(result.baseNet)}</strong> · {s.mode === 'direct' ? '기본 정보 사용' : s.mode === 'gross' ? '세전 급여에서 직접 공제' : '급여명세서 사용'} · 홈 반영 {finance.enabled ? '켜짐' : '꺼짐'}</p>}>
        <SelectField label="급여 계산 모드" value={s.mode} onChange={mode => setSalary({ mode: mode as SalarySettings['mode'] })}><option value="direct">월 실수령액 직접 입력</option><option value="gross">월 세전 급여 + 직접 공제</option><option value="detailed">상세 급여명세서</option></SelectField>
        {s.mode === 'direct' ? <><button type="button" className="button secondary" onClick={onEditProfile}>기본 정보의 실수령액 수정</button><CheckField label="직접 입력액에 추가근무 수당·성과급이 이미 포함됨 (중복 합산 방지)" checked={s.directIncludesExtras} onChange={v => setSalary({ directIncludesExtras: v })} /></> : <>
          <MoneyField label={s.mode === 'gross' ? '월 세전 급여' : '월 기본급'} value={s.mode === 'gross' ? s.monthlyGross : s.baseSalary} onChange={v => setSalary(s.mode === 'gross' ? { monthlyGross: v } : { baseSalary: v })} />
          <SelectField label="월 기본 급여 공제 방식" value={s.deductionMode} onChange={v => setSalary({ deductionMode: v as SalarySettings['deductionMode'] })}><option value="total">공제 총액 직접 입력</option><option value="items">공제 항목별 입력</option></SelectField>
          {s.deductionMode === 'total' && <MoneyField label="월 기본 급여 공제 총액" value={s.monthlyDeductions} onChange={v => setSalary({ monthlyDeductions: v })} />}
        </>}
        <CheckField label="급여·부업·지출 계산값을 홈 대시보드에 적용" checked={finance.enabled} onChange={enabled => onChange({ ...finance, enabled })} />
        <AdvancedSettings label="공제 항목·통상시급·수당">
          {s.mode !== 'direct' && s.deductionMode === 'items' && <>
            {s.deductionItems.map(item => <div className="deduction-row" key={item.id}><MoneyField label={item.name} value={item.amount} onChange={amount => setSalary({ deductionItems: s.deductionItems.map(d => d.id === item.id ? { ...d, amount } : d) })} /><button className="icon-button" aria-label={`${item.name} 공제 삭제`} onClick={() => setSalary({ deductionItems: s.deductionItems.filter(d => d.id !== item.id) })}><Trash2 size={14} /></button></div>)}
            <button className="button secondary" onClick={() => setSalary({ deductionItems: [...s.deductionItems, ...['근로소득세', '지방소득세', '국민연금', '건강보험', '장기요양보험', '고용보험', '기타 공제'].filter(name => !s.deductionItems.some(d => d.name === name)).map(name => ({ id: newId(), name, amount: null }))] })}>기본 공제 항목 추가</button>
            <p className="small-note">각 항목의 명세서상 실제 공제액을 입력하세요. 공제가 없으면 0을 명시합니다.</p>
          </>}
      <h3>통상임금 및 추가 수입 공제</h3><p className="small-note">시급 직접 입력이 통상임금÷기준시간보다 우선합니다.</p><div className="form-grid">
        {s.mode !== 'detailed' && <MoneyField label="월 기본급 (성과급 기준)" value={s.baseSalary} onChange={baseSalary => setSalary({ baseSalary })} />}
        <MoneyField label="통상시급 직접 입력" value={s.ordinaryHourly} onChange={v => setSalary({ ordinaryHourly: v })} />
        <MoneyField label="월 통상임금" value={s.ordinaryWage} onChange={v => setSalary({ ordinaryWage: v })} />
        <DecimalField label="월 기준 근로시간" unit="시간" max={744} value={s.standardHours} onChange={v => setSalary({ standardHours: v })} />
        <DecimalField label="추가 근무 예상 공제율" value={s.extraDeductionPercent} onChange={v => setSalary({ extraDeductionPercent: v })} />
        <DecimalField label="월 추가 근무 한도" unit="시간" max={744} value={s.monthlyWorkLimit} onChange={v => setSalary({ monthlyWorkLimit: v })} />
      </div><p className="input-summary">적용 통상시급 <strong>{moneyValue(hourlyRate(s))}</strong></p><p className="small-note">추가 수입 공제율이 비어 있으면 세후 수당을 계산하지 않습니다. 공제가 없으면 0%를 입력하세요.</p>
      {s.mode === 'detailed' && <section className="panel editor-panel span-columns"><div className="inline-heading"><div><h2>상세 급여 항목</h2><p className="small-note">기본급에 아래 항목을 더합니다. 연봉 비율은 월 지급액 기준이며 12로 나누지 않습니다.</p></div><button className="button secondary" onClick={() => setRule({ id: newId(), name: '', basis: 'fixed', value: null, hours: null, taxFree: false })}><Plus size={15} />급여 항목 추가</button></div>
        {s.rules.length ? <div className="table-scroll"><table><thead><tr><th>항목</th><th>산정 기준</th><th>월 금액</th><th>설정</th></tr></thead><tbody>{result.ruleResults.map(r => <tr key={r.id}><td>{r.name} {r.taxFree && <span className="tag">비과세 분류</span>}</td><td>{r.basis === 'fixed' ? '고정' : r.basis === 'hourly' ? '시급 × 시간' : r.basis === 'basePercent' ? '기본급 비율' : '연봉 비율'}</td><td title={r.amount === null ? '' : exactMoney(r.amount)}>{moneyValue(r.amount)}</td><td><button className="text-button" onClick={() => setRule({ ...r })}>수정</button><button className="icon-button" aria-label={`${r.name} 삭제`} onClick={() => setDeleteTarget({ kind: 'rule', id: r.id })}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div> : <p className="small-note">고정 수당·직급 수당·교대 수당·비과세 수당 등을 자유롭게 추가하세요.</p>}
      </section>}
        </AdvancedSettings>
      </SettingsEditor>
      <div className="panel editor-panel"><h2>세무 참고 도구</h2><AdvancedSettings label="세금·원천징수·부양가족">
        <TaxEstimatePanel month={month} />
        <WithholdingPanel />
        <DependentEligibilityPanel />
      </AdvancedSettings></div>
    </div>}

    {tab === 'work' && <>
      <section className="panel editor-panel"><div className="inline-heading"><div><h2>월별 추가 근무 캘린더</h2><p className="small-note">동일 시간을 중복 등록하지 마세요. 중복 가산은 근무 유형의 가산 설정으로 처리합니다.</p></div><button className="button primary" onClick={() => newWork()}><Plus size={15} />근무 추가</button></div>
        <div className="calendar-title"><button className="icon-button" aria-label="이전 달" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} /></button><strong>{month}</strong><button className="icon-button" aria-label="다음 달" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={18} /></button></div>
        <div className="work-calendar">{['일', '월', '화', '수', '목', '금', '토'].map((day, i) => <div className="calendar-weekday" key={i}>{day}</div>)}{Array.from({ length: first.getDay() }, (_, i) => <div key={`blank-${i}`} className="calendar-blank" />)}{Array.from({ length: days }, (_, i) => {
          const day = String(i + 1).padStart(2, '0')
          const entries = monthEntries.filter(e => e.date.endsWith(`-${day}`))
          return <button key={day} className={`calendar-day ${entries.length ? 'has-work' : ''}`} aria-label={`${month}-${day} 근무 추가`} onClick={() => newWork(day)}><span>{i + 1}</span>{entries.length > 0 && <strong>{entries.reduce((sum, e) => sum + e.hours, 0)}h</strong>}</button>
        })}</div>
        {monthEntries.length > 0 && <div className="table-scroll"><table><thead><tr><th>근무일 / 유형</th><th>시간</th><th>지급월</th><th>세후 추정</th><th>설정</th></tr></thead><tbody>{monthEntries.map(entry => <tr key={entry.id}><td>{entry.date}<small className="cell-detail">{s.workTypes.find(t => t.id === entry.typeId)?.name}</small></td><td>{entry.hours}h</td><td>{entry.payMonth}</td><td>{moneyValue(workResult(entry, s).net)}</td><td><button className="text-button" onClick={() => { setError(''); setWork({ ...entry }) }}>수정</button><button className="icon-button" aria-label={`${entry.date} 근무 삭제`} onClick={() => setDeleteTarget({ kind: 'work', id: entry.id })}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div>}
      </section>
      <section className="panel editor-panel"><h2>근무수당 설정</h2><AdvancedSettings label="근무 유형별 가산 규칙"><div className="inline-heading"><h3>근무 유형별 가산 규칙</h3><button className="button secondary" onClick={() => setSalary({ workTypes: [...s.workTypes, { id: newId(), name: '사용자 지정', hourlyBase: null, premiumPercent: null, overlapPercent: 0, stackPremiums: true, legalPremiumPercent: null }] })}><Plus size={15} />유형 추가</button></div><p className="small-note">회사 가산율과 법정 참고값을 별도로 입력합니다.</p>
        {s.workTypes.map(type => <details className="work-type" key={type.id}><summary><span>{type.name}</span><span>가산 {type.premiumPercent === null ? '미입력' : `${type.premiumPercent}%`}<ChevronRight size={14} /></span></summary><div className="form-grid">
          <TextField label={`${type.name} 유형 이름`} value={type.name} onChange={name => setSalary({ workTypes: s.workTypes.map(t => t.id === type.id ? { ...t, name } : t) })} />
          <MoneyField label={`${type.name} 개별 기본시급`} value={type.hourlyBase} hint="미입력 시 공통 통상시급 적용" onChange={hourlyBase => setSalary({ workTypes: s.workTypes.map(t => t.id === type.id ? { ...t, hourlyBase } : t) })} />
          <DecimalField label={`${type.name} 회사 가산율`} max={1000} value={type.premiumPercent} onChange={premiumPercent => setSalary({ workTypes: s.workTypes.map(t => t.id === type.id ? { ...t, premiumPercent } : t) })} />
          <DecimalField label={`${type.name} 중복 추가 가산율`} max={1000} value={type.overlapPercent} onChange={v => setSalary({ workTypes: s.workTypes.map(t => t.id === type.id ? { ...t, overlapPercent: v ?? 0 } : t) })} />
          <DecimalField label={`${type.name} 법정 가산율 참고값`} max={1000} value={type.legalPremiumPercent} onChange={legalPremiumPercent => setSalary({ workTypes: s.workTypes.map(t => t.id === type.id ? { ...t, legalPremiumPercent } : t) })} />
        </div><CheckField label="중복 가산율 합산 (해제 시 두 가산율 중 큰 값만 적용)" checked={type.stackPremiums} onChange={stackPremiums => setSalary({ workTypes: s.workTypes.map(t => t.id === type.id ? { ...t, stackPremiums } : t) })} /><p className="small-note">세전 = 시급 × 시간 × (1 + 적용 가산율/100). 기본급은 한 번만 지급합니다. 법정 참고값은 계산에 더하지 않습니다.</p></details>)}
      </AdvancedSettings></section>
    </>}

    {tab === 'bonus' && <section className="panel editor-panel"><div className="inline-heading"><div><h2>성과급 및 비정기 수입</h2><p className="small-note">{month.slice(0, 4)}년 등록 {activeBonus.length}건 · 지급월별 적용</p></div>{activeBonus.length === 0 && <button className="button primary" onClick={newBonus}><Plus size={15} />성과급 추가</button>}</div>
      <SelectField label="성과급 계산 시나리오" value={s.bonusScenario} onChange={v => setSalary({ bonusScenario: v as SalarySettings['bonusScenario'] })}><option value="conservative">보수적</option><option value="neutral">중립적</option><option value="optimistic">낙관적</option></SelectField>
      <p className="small-note">확정 항목은 중립 입력액을 모든 시나리오에 적용합니다. 지급 가능성은 참고 정보이며 합계에 확률을 곱하지 않습니다.</p>
      {activeBonus.length === 1 && bonusTable}
      {activeBonus.length > 0 && <AdvancedSettings label="복수 성과급 관리">
        {activeBonus.length > 1 && bonusTable}
        <button className="button secondary" onClick={newBonus}><Plus size={15} />성과급 추가</button>
      </AdvancedSettings>}
    </section>}

    {tab === 'strategy' && <div className="finance-columns"><section className="panel editor-panel"><h2>추가 소득에서 근무시간 역산</h2><p className="small-note">첫 번째 근무 유형 ({strategyType?.name ?? '미설정'})의 시급·가산·공제율로 계산합니다.</p><MoneyField label="추가로 벌고 싶은 월 세후 금액" value={target} onChange={setTarget} /><div className="solver-result"><span>필요 추가 근무시간</span><strong>{requiredHours === null ? '계산 불가' : `${requiredHours}시간`}</strong></div>{requiredHours !== null && s.monthlyWorkLimit !== null && requiredHours > Math.max(0, s.monthlyWorkLimit - result.hoursWorked) && <p className="notice">현재 근무에 더하면 설정한 월 한도를 초과합니다.</p>}<p className="small-note">미입력·세후 시급 0원 이하이면 역산하지 않습니다. 현재 소득의 누진세 변화는 반영하지 않습니다.</p></section>
      <section className="panel editor-panel"><h2>내가 정하는 근무 전략</h2><DecimalField label="비교할 월 추가 근무시간" value={strategyHours} max={744} unit="시간" onChange={setStrategyHours} />
         <div className="table-scroll"><table><thead><tr><th>전략</th><th>추가 시간</th><th>월 추가 세후</th></tr></thead><tbody>{[0, ...(strategyHours === null ? [] : [strategyHours])].map((hours, i) => <tr key={i}><td>{i === 0 ? '추가 근무 없음' : '사용자 지정'}</td><td>{hours}h</td><td>{moneyValue(hours === 0 ? 0 : strategyType ? calculateWork(strategyType, hours, s).net : null)}</td></tr>)}</tbody></table></div><p className="small-note">아래에서 유형별 가용 시간 안의 최소 시간·최대 수입 배분을 계산합니다. 장기 자산 비교는 시나리오의 추가 근무 설정을 사용하세요.</p>
       </section><WorkOptimizerPanel settings={s} worked={result.hoursWorked} /><WorkSchedulePanel settings={s} /></div>}

    <section className="panel editor-panel"><details><summary className="annual-summary">연간 예상 현금흐름과 추가 근무 집계 <ChevronRight size={15} /></summary><div className="finance-results compact-results"><FinanceMetric label="연간 예상 수입" value={year.income} hidden={hidden} note="현재 월 급여 기준을 12개월 적용 + 지급월별 수입" /><FinanceMetric label="연간 예상 생활비 차감 잉여" value={year.surplus} hidden={hidden} note="대출 상환·투자 이체 전" /><FinanceMetric label="연간 추가 근무 세후 추정" value={year.overtimeNet} hidden={hidden} note={`${year.workHours}시간 · 근무 발생 연도 기준 시간`} /></div><div className="table-scroll"><table><thead><tr><th>월</th><th>수입</th><th>지출</th><th>잉여</th></tr></thead><tbody>{year.months.map(m => <tr key={m.month}><td>{m.month}</td><td>{moneyValue(m.income)}</td><td>{moneyValue(m.expenses)}</td><td>{moneyValue(m.surplus)}</td></tr>)}</tbody></table></div></details></section>

    {rule && <Modal title="급여 항목 설정" onClose={() => setRule(null)}><form onSubmit={e => { e.preventDefault(); if (setSalary({ rules: [...s.rules.filter(r => r.id !== rule.id), rule] })) setRule(null) }}><div className="form-body"><TextField label="급여 항목 이름" value={rule.name} onChange={name => setRule({ ...rule, name })} /><SelectField label="급여 항목 산정 방식" value={rule.basis} onChange={v => setRule({ ...rule, basis: v as PayRule['basis'], value: null })}>{basisOptions}</SelectField>{rule.basis === 'fixed' || rule.basis === 'hourly' ? <MoneyField label={rule.basis === 'hourly' ? '항목 시급' : '항목 금액'} value={rule.value} onChange={value => setRule({ ...rule, value })} /> : <DecimalField label="항목 지급 비율" max={10000} value={rule.value} onChange={value => setRule({ ...rule, value })} />}{rule.basis === 'hourly' && <DecimalField label="항목 산정 시간" max={744} unit="시간" value={rule.hours} onChange={hours => setRule({ ...rule, hours })} />}<CheckField label="비과세 분류 (공제는 직접 입력)" checked={rule.taxFree} onChange={taxFree => setRule({ ...rule, taxFree })} /></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setRule(null)}>취소</button><button className="button primary" type="submit">항목 저장</button></div></form></Modal>}
    {work && <Modal title="추가 근무 설정" onClose={() => setWork(null)}><form onSubmit={e => { e.preventDefault(); saveWork() }}><div className="form-body"><div className="form-grid"><TextField label="근무 날짜" type="date" value={work.date} onChange={date => setWork({ ...work, date })} /><TextField label="급여 반영 월" type="month" value={work.payMonth} onChange={payMonth => setWork({ ...work, payMonth })} /></div><SelectField label="근무 유형" value={work.typeId} onChange={typeId => setWork({ ...work, typeId })}>{s.workTypes.map(t => <option value={t.id} key={t.id}>{t.name}</option>)}</SelectField><DecimalField label="추가 근무시간" max={24} unit="시간" value={work.hours} onChange={hours => setWork({ ...work, hours: hours ?? 0 })} /><p className="small-note">같은 시간의 야간·휴일 가산은 별도 시간으로 중복 등록하지 말고 유형별 중복 가산율을 설정하세요.</p>{error && <p className="negative" role="alert">{error}</p>}</div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setWork(null)}>취소</button><button className="button primary" type="submit" disabled={work.hours <= 0}>근무 저장</button></div></form></Modal>}
    {bonus && <Modal title="성과급 설정" onClose={() => setBonus(null)}><form onSubmit={e => { e.preventDefault(); if (!validMonth(bonus.payMonth)) return; if (setSalary({ bonuses: [...s.bonuses.filter(b => b.id !== bonus.id), bonus] })) setBonus(null) }}><div className="form-body"><TextField label="성과급 이름" value={bonus.name} onChange={name => setBonus({ ...bonus, name })} /><TextField label="성과급 지급월" type="month" value={bonus.payMonth} onChange={payMonth => setBonus({ ...bonus, payMonth })} /><SelectField label="성과급 지급 기준" value={bonus.basis} onChange={v => setBonus({ ...bonus, basis: v as Bonus['basis'], conservative: null, neutral: null, optimistic: null })}><option value="fixed">고정 금액</option><option value="basePercent">월 기본급 비율</option><option value="annualPercent">계약 연봉 비율</option></SelectField>
      {bonus.basis === 'fixed' ? <MoneyField label="중립적 지급액" value={bonus.neutral} onChange={neutral => setBonus({ ...bonus, neutral })} /> : <DecimalField label="중립적 지급률" max={10000} value={bonus.neutral} onChange={neutral => setBonus({ ...bonus, neutral })} />}
      <DecimalField label="성과급 예상 공제율" value={bonus.withholdingPercent} onChange={withholdingPercent => setBonus({ ...bonus, withholdingPercent })} />
      <p className="input-summary" aria-live="polite">중립 기준 세전 {moneyValue(bonusPreview?.gross ?? null)} · 예상 세후 {moneyValue(bonusPreview?.net ?? null)}</p>
      {bonus.basis !== 'fixed' && <p className="small-note">{bonus.basis === 'annualPercent' ? `기본 정보의 계약 연봉 ${moneyValue(profile.annualSalary)}` : `급여 설정의 월 기본급 ${moneyValue(s.baseSalary)}`}을 기준으로 합니다.</p>}
      <AdvancedSettings label="지급 범위·확정 여부">
        {(['conservative', 'optimistic'] as const).map((key, i) => bonus.basis === 'fixed'
          ? <MoneyField key={key} label={`${['보수적', '낙관적'][i]} 지급액`} value={bonus[key]} onChange={v => setBonus({ ...bonus, [key]: v })} />
          : <DecimalField key={key} label={`${['보수적', '낙관적'][i]} 지급률`} max={10000} value={bonus[key]} onChange={v => setBonus({ ...bonus, [key]: v })} />)}
        <DecimalField label="성과급 지급 가능성" value={bonus.probabilityPercent} onChange={probabilityPercent => setBonus({ ...bonus, probabilityPercent })} />
        <CheckField label="지급액 확정 (중립 입력값 사용)" checked={bonus.confirmed} onChange={confirmed => setBonus({ ...bonus, confirmed })} />
        <p className="small-note">비어 있는 시나리오는 지급액을 추정하지 않습니다. 지급 가능성은 일반 급여 합계에 곱하지 않습니다.</p>
      </AdvancedSettings></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setBonus(null)}>취소</button><button className="button primary" type="submit">성과급 저장</button></div></form></Modal>}
    {deleteTarget && <Modal title="이 항목을 삭제할까요?" onClose={() => setDeleteTarget(null)}><div className="form-body"><p>급여 시뮬레이션에서 삭제됩니다. 실제 자산 기록은 바뀌지 않습니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setDeleteTarget(null)}>취소</button><button className="button danger" onClick={remove}>삭제 실행</button></div></Modal>}
  </div>
}
