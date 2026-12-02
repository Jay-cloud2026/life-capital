import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import type { Bonus, FinanceData, PayRule, SalarySettings, WorkEntry } from '../domain/finance'
import type { Profile } from '../domain/types'
import type { WealthData } from '../domain/wealth'
import { additionalWorkHours, calculateBonus, calculateSalary, calculateWork, hourlyRate, salaryBasis, shiftMonth, solveExtraHours } from '../engines/salary'
import { ledgerYear } from '../engines/financialLedger'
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
import MonthlyWorkForm from './MonthlyWorkForm'
import { payrollHistory } from '../engines/payrollImport'
import { payrollFields, payrollKinds, type PayrollField } from '../domain/payroll'
import './salary.css'

type Props = { finance: FinanceData; profile: Profile; wealth: WealthData; hidden: boolean; onChange: (value: FinanceData) => boolean; onEditProfile: () => void; onGrowthSettings: () => void; onImport: () => void }
const tabs = [['pay', '급여 설정'], ['work', '월별 근무'], ['bonus', '성과급'], ['strategy', '근무 전략']] as const
const modeLabels = { direct: '실수령액 직접 입력', gross: '월급제 (기존 설정)', monthly: '월급제', annual: '연봉제', hourly: '시급제', detailed: '상세 급여명세서' }
const basisOptions = <><option value="fixed">고정 금액</option><option value="hourly">시급 × 시간</option><option value="basePercent">월 기본급 비율</option><option value="annualPercent">계약 연봉 비율</option></>

export default function SalaryPage({ finance, profile, wealth, hidden, onChange, onEditProfile, onGrowthSettings, onImport }: Props) {
  const [tab, setTab] = useState<string>('pay')
  const [month, setMonth] = useState(thisMonth)
  const [rule, setRule] = useState<PayRule | null>(null)
  const [work, setWork] = useState<WorkEntry | null>(null)
  const [bonus, setBonus] = useState<Bonus | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'rule' | 'work' | 'bonus'; id: string } | null>(null)
  const [error, setError] = useState('')
  const [target, setTarget] = useState<number | null>(null)
  const [strategyHours, setStrategyHours] = useState<number | null>(null)
  const [showCompany, setShowCompany] = useState(false)
  const [removePayroll, setRemovePayroll] = useState('')
  const payroll = finance.payroll ?? []
  const history = payrollHistory(payroll)
  const s = finance.salary
  const result = calculateSalary(s, profile, month)
  const basis = salaryBasis(s, profile)
  const year = ledgerYear({ finance, profile, wealth }, Number(month.slice(0, 4)))
  const setSalary = (patch: Partial<SalarySettings>) => onChange({ ...finance, salary: { ...s, ...patch } })
  const moneyValue = (value: number | null) => money(value, hidden)
  const monthEntries = s.workEntries.filter(e => e.date.slice(0, 7) === month).sort((a, b) => a.date.localeCompare(b.date))
  const first = new Date(`${month}-01T12:00:00`)
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const strategyType = s.workTypes[0]
  const requiredHours = target !== null && strategyType ? solveExtraHours(target, strategyType, s, month) : null
  const activeBonus = s.bonuses.filter(b => b.payMonth.slice(0, 4) === month.slice(0, 4)).sort((a, b) => a.payMonth.localeCompare(b.payMonth))
  const bonusPreview = bonus && calculateBonus(bonus, 'neutral', s, profile)
  const newBonus = (reference: number | null = null) => setBonus({ id: newId(), name: reference === null ? '' : '과거 평균 성과급 가정', payMonth: month, basis: 'fixed', conservative: reference, neutral: reference, optimistic: reference, withholdingPercent: null, probabilityPercent: null, confirmed: false, includedInBase: false })
  const bonusTable = <div className="table-scroll"><table><thead><tr><th>항목 / 구분</th><th>지급월</th><th>세전</th><th>세후 추정</th><th>설정</th></tr></thead><tbody>{activeBonus.map(b => {
    const payout = calculateBonus(b, s.bonusScenario, s, profile)
    return <tr key={b.id}><td>{b.name} <span className="tag">{b.confirmed ? '확정' : '예상'}</span>{(b.includedInBase || result.extrasIncluded) && <small className="cell-detail">급여에 이미 포함 · 추가 합산 안 함</small>}</td><td>{b.payMonth}</td><td>{moneyValue(payout.gross)}</td><td>{moneyValue(payout.net)}</td><td><button className="text-button" onClick={() => setBonus({ ...b })}>수정</button><button className="icon-button" aria-label={`${b.name} 삭제`} onClick={() => setDeleteTarget({ kind: 'bonus', id: b.id })}><Trash2 size={14} /></button></td></tr>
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
    <section className="panel editor-panel">
      <div className="inline-heading"><div><h2>급여 서류로 자동 등록</h2><p className="small-note">브라우저에서 읽고 확인한 금액만 저장합니다.</p></div>
        <button className="button secondary" type="button" onClick={onImport}>서류로 자동 등록</button></div>
      {!!payroll.length && <AdvancedSettings label="과거 급여·성과급 기록">
        <p>연평균 급여 증가율 {history.growth === null ? '자료 부족' : `${history.growth.toFixed(2)}%`} · 연간 평균 성과급 {moneyValue(history.averageBonus)}</p>
        <p className="small-note">완료된 연도의 연간 총급여 또는 12개월 명세서를 비교합니다. 원천징수 총급여에 월 급여를 더하지 않습니다. 성과급은 연간 확인값으로 평균을 계산합니다.</p>
        <div className="button-row"><button type="button" className="text-button" onClick={onGrowthSettings}>미래 자산의 급여 가정 수정</button>
          {history.averageBonus !== null && <button type="button" className="text-button" onClick={() => newBonus(history.averageBonus)}>과거 평균으로 성과급 가정 만들기</button>}</div>
        <div className="table-scroll"><table><thead><tr><th>연도</th><th>실제 연간 총급여</th><th>계약 연봉</th><th>확인한 성과급</th><th>월 명세서</th></tr></thead><tbody>
          {history.totals.map(row => <tr key={row.year}><td>{row.year}</td><td>{moneyValue(row.gross)}</td><td>{moneyValue(row.contract)}</td>
            <td>{moneyValue(row.bonus)}{row.bonus !== null && !row.bonusComplete && ' · 일부'}</td><td>{row.months}개월</td></tr>)}
        </tbody></table></div>
        {payroll.map(record => <details key={record.fingerprint} className="advanced"><summary>{record.period} · {payrollKinds[record.kind]}</summary>
          <dl>{(Object.entries(record.values) as [PayrollField, number][]).map(([field, value]) => <div key={field}><dt>{payrollFields[field]}</dt><dd>{moneyValue(value)}</dd></div>)}</dl>
          <button className="text-button" type="button" onClick={() => setRemovePayroll(record.fingerprint)}>이 급여 서류 기록 삭제</button>
        </details>)}
      </AdvancedSettings>}
    </section>
    <div className="finance-controls"><div className="page-tabs" aria-label="급여 세부 메뉴">{tabs.map(([id, title]) => <button key={id} className={tab === id ? 'selected' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{title}</button>)}</div>
      <label className="month-picker"><span>계산 월</span><input aria-label="급여 계산 월" type="month" value={month} onChange={e => { if (validMonth(e.target.value)) setMonth(e.target.value) }} /></label>
    </div>
    {removePayroll && <Modal title="이 급여 기록을 삭제할까요?" onClose={() => setRemovePayroll('')}>
      <div className="form-body"><p>서류에서 저장한 과거 기록을 지웁니다. 이미 선택해 적용한 월급 기준과 미래 가정은 기존 설정에서 따로 수정할 수 있어요.</p></div>
      <div className="modal-footer"><button className="button danger" type="button" onClick={() => {
        if (onChange({ ...finance, payroll: payroll.filter(record => record.fingerprint !== removePayroll) })) setRemovePayroll('')
      }}>급여 기록 삭제</button></div>
    </Modal>}
    <div className="finance-results">
      <FinanceMetric label="월 예상 실수령액" value={result.net} hidden={hidden} note={`성과급 포함 · 일반 급여 세후 ${moneyValue(result.regularNet)}`} />
      <FinanceMetric label="월 예상 급여 · 세전" value={result.regularGross} hidden={hidden} note="기본급 + 수당 · 성과급 별도" />
      <FinanceMetric label="연간 예상 급여·성과급" value={year.salaryGross ?? year.salaryNet} hidden={hidden} note={`${month.slice(0, 4)}년 · ${year.salaryGross !== null ? '세전' : '세후'} · 부업 제외`} />
      <FinanceMetric label="이달 성과급 · 세전" value={result.bonusGross} hidden={hidden} note={`예상·확정 등록액 · 세후 ${moneyValue(result.bonusNet)}`} />
    </div>
    {result.warnings.map(warning => <div className="notice" key={warning}>{warning}</div>)}
    <section className="panel editor-panel"><details><summary className="annual-summary">월 급여 계산 내역 <ChevronRight size={15} /></summary>
      <dl className="salary-breakdown">
        <div><dt>기본 급여{s.mode === 'hourly' ? ` · ${result.regularHours ?? '미입력'}시간` : s.mode === 'annual' ? ' · 계약 연봉 ÷ 12' : ''}</dt><dd>{moneyValue(s.mode === 'direct' ? result.baseNet : result.contractGross)}</dd></div>
        {result.ruleResults.filter(rule => rule.applied || rule.includedInBase).map(rule => <div key={rule.id}><dt>{rule.name}{rule.includedInBase && ' · 이미 포함'}</dt><dd>{moneyValue(rule.amount)}</dd></div>)}
        <div><dt>추가 근무수당 합계 · 세전{result.workIncluded && ' · 이미 포함'}</dt><dd>{moneyValue(result.overtimeGross)}</dd></div>
        {s.workTypes.map(type => {
          const items = result.work.filter(item => item.entry.typeId === type.id)
          if (!items.length) return null
          const recorded = items.reduce((sum, item) => sum + item.entry.hours, 0)
          const paid = items.reduce((sum, item) => sum + item.eligible, 0)
          const { rate, multiplier } = items[0]
          const gross = items.some(item => item.gross === null) ? null : items.reduce((sum, item) => sum + (item.gross ?? 0), 0)
          return <div className="salary-breakdown-item" key={type.id}><dt>{type.name} · {recorded.toLocaleString('ko-KR')}시간 중 {paid.toLocaleString('ko-KR')}시간 지급
            <small className="cell-detail">{rate !== null && multiplier !== null ? `${exactMoney(rate)} × ${paid.toLocaleString('ko-KR')}시간 × ${multiplier}배` : '시급·배율 설정 확인'}</small></dt><dd>{moneyValue(gross)}</dd></div>
        })}
        {s.mode !== 'direct' && <div><dt>기본 급여 공제</dt><dd>{moneyValue(result.deductions)}</dd></div>}
        {result.bonuses.map(b => <div key={b.id}><dt>{b.name} · {b.confirmed ? '확정' : '예상'}{(result.extrasIncluded || b.includedInBase) && ' · 이미 포함'}</dt><dd>{moneyValue(b.net)} <small>세후</small></dd></div>)}
        <div><dt>입금 예상액</dt><dd><strong>{moneyValue(result.net)}</strong></dd></div>
      </dl>
      <p className="small-note">세후 금액은 입력한 공제액과 수당·성과급 공제율로 추정합니다. 공제액을 모르면 세전 금액부터 확인하세요.</p>
    </details></section>

    {tab === 'pay' && <div className="finance-columns">
      <SettingsEditor title="내 급여 계산 방식" summary={<p>{modeLabels[s.mode]} · 기본 급여 <strong>{moneyValue(s.mode === 'direct' ? result.baseNet : result.contractGross)}</strong> · 홈과 미래 자산에 자동 반영</p>}>
        <SelectField label="급여 계산 모드" value={s.mode} onChange={mode => setSalary({ mode: mode as SalarySettings['mode'] })}>
          {(['direct', 'annual', 'monthly', 'hourly', 'detailed', ...(s.mode === 'gross' ? ['gross' as const] : [])] as const).map(mode => <option key={mode} value={mode}>{modeLabels[mode]}</option>)}
        </SelectField>
        {s.mode === 'direct' ? <><button type="button" className="button secondary" onClick={onEditProfile}>기본 정보의 실수령액 수정</button><CheckField label="직접 입력액에 추가근무 수당·성과급이 이미 포함됨 (중복 합산 방지)" checked={s.directIncludesExtras} onChange={v => setSalary({ directIncludesExtras: v })} /></> : <>
          {s.mode === 'annual' && <MoneyField label="계약 연봉" value={basis.annual} hint="예: 6,000만 원 ÷ 12 = 월 500만 원" onChange={annualGross => setSalary({ annualGross })} />}
          {(s.mode === 'monthly' || s.mode === 'gross') && <MoneyField label="월 세전 급여" value={s.monthlyGross} hint="매달 받는 계약 금액. 포함된 수당은 다시 더하지 않습니다." onChange={monthlyGross => setSalary({ monthlyGross })} />}
          {s.mode === 'detailed' && <MoneyField label="월 기본급" value={s.baseSalary} onChange={baseSalary => setSalary({ baseSalary })} />}
          {s.mode === 'hourly' && <><MoneyField label="통상시급 직접 입력" value={s.ordinaryHourly} hint="예: 15,000원 × 160시간 = 240만 원. 기준급에서 구하려면 상세 설정을 여세요." onChange={ordinaryHourly => setSalary({ ordinaryHourly, hourlySource: 'direct' })} />
            <DecimalField label="월 기준 근로시간" unit="시간" max={744} value={s.standardHours} onChange={standardHours => setSalary({ standardHours })} hint="월별 실제 시간을 아직 입력하지 않았을 때 사용할 예상 시간" /></>}
          {s.deductionMode === 'total' && <MoneyField label="월 기본 급여 공제 총액" value={s.monthlyDeductions} hint="명세서의 세금·보험료 합계. 모르면 비워 두고 세전 금액부터 확인하세요." onChange={v => setSalary({ monthlyDeductions: v })} />}
          {s.deductionMode === 'percent' && <DecimalField label="기본 급여 예상 공제율" value={s.deductionPercent ?? null} onChange={deductionPercent => setSalary({ deductionPercent })} hint="예: 세전 300만 원에 10%를 입력하면 30만 원 공제. 실제 세금과 보험료는 달라질 수 있습니다." />}
        </>}
        <AdvancedSettings label="공제 항목·통상시급·수당">
          {s.mode !== 'direct' && <SelectField label="월 기본 급여 공제 방식" value={s.deductionMode} onChange={v => setSalary({ deductionMode: v as SalarySettings['deductionMode'] })}><option value="total">공제 총액 직접 입력</option><option value="percent">예상 공제율 사용</option><option value="items">공제 항목별 입력</option></SelectField>}
          {s.mode !== 'direct' && s.deductionMode === 'items' && <>
            {s.deductionItems.map(item => <div className="deduction-row" key={item.id}><MoneyField label={item.name} value={item.amount} onChange={amount => setSalary({ deductionItems: s.deductionItems.map(d => d.id === item.id ? { ...d, amount } : d) })} /><button className="icon-button" aria-label={`${item.name} 공제 삭제`} onClick={() => setSalary({ deductionItems: s.deductionItems.filter(d => d.id !== item.id) })}><Trash2 size={14} /></button></div>)}
            <button className="button secondary" onClick={() => setSalary({ deductionItems: [...s.deductionItems, ...['근로소득세', '지방소득세', '국민연금', '건강보험', '장기요양보험', '고용보험', '기타 공제'].filter(name => !s.deductionItems.some(d => d.name === name)).map(name => ({ id: newId(), name, amount: null }))] })}>기본 공제 항목 추가</button>
            <p className="small-note">각 항목의 명세서상 실제 공제액을 입력하세요. 공제가 없으면 0을 명시합니다.</p>
          </>}
       <h3>기준 시급과 수당 공제</h3><div className="form-grid">
         {['direct', 'gross', 'monthly'].includes(s.mode) && <MoneyField label="월 기본급 (성과급 기준)" value={s.baseSalary} onChange={baseSalary => setSalary({ baseSalary })} />}
         <SelectField label="기준 시급 입력 방식" value={s.hourlySource ?? (s.ordinaryHourly !== null ? 'direct' : 'derived')} onChange={v => setSalary({ hourlySource: v as 'direct' | 'derived' })}><option value="direct">시급 직접 입력</option><option value="derived">기준급 ÷ 기준시간</option></SelectField>
         {s.mode !== 'hourly' && s.hourlySource !== 'derived' && <MoneyField label="통상시급 직접 입력" value={s.ordinaryHourly} onChange={ordinaryHourly => setSalary({ ordinaryHourly, hourlySource: 'direct' })} />}
         {s.hourlySource !== 'direct' && <MoneyField label="월 시급 산정 기준급" value={s.ordinaryWage} hint="예: 300만 원 ÷ 200시간 = 시급 15,000원" onChange={ordinaryWage => setSalary({ ordinaryWage })} />}
         {s.mode !== 'hourly' && s.hourlySource !== 'direct' && <DecimalField label="월 기준 근로시간" unit="시간" max={744} value={s.standardHours} onChange={v => setSalary({ standardHours: v })} />}
        <DecimalField label="추가 근무 예상 공제율" value={s.extraDeductionPercent} onChange={v => setSalary({ extraDeductionPercent: v })} />
        <DecimalField label="월 추가 근무 한도" unit="시간" max={744} value={s.monthlyWorkLimit} onChange={v => setSalary({ monthlyWorkLimit: v })} />
       </div><p className="input-summary">적용 통상시급 <strong>{moneyValue(hourlyRate(s))}</strong></p><p className="small-note">추가 수입 공제율이 비어 있으면 세후 수당을 계산하지 않습니다. 공제가 없으면 0%를 입력하세요.</p>
       {!result.extrasIncluded && <CheckField label="추가 근무수당이 계약 급여에 이미 포함됨" checked={!!s.includesWork} onChange={includesWork => setSalary({ includesWork })} />}
       {s.mode !== 'direct' && s.mode !== 'detailed' && <CheckField label="별도 월 수당 추가 계산" checked={!!s.applyRules} onChange={applyRules => setSalary({ applyRules })} />}
       {(s.mode === 'detailed' || (s.mode !== 'direct' && s.applyRules)) && <section className="panel editor-panel span-columns"><div className="inline-heading"><div><h2>상세 급여 항목</h2><p className="small-note">등록한 수당을 월 지급액으로 계산합니다. 연봉 6,000만 원의 1%라면 월 60만 원입니다.</p></div><button className="button secondary" onClick={() => setRule({ id: newId(), name: '', basis: 'fixed', value: null, hours: null, taxFree: false, growsWithSalary: false })}><Plus size={15} />급여 항목 추가</button></div>
        {s.rules.length ? <div className="table-scroll"><table><thead><tr><th>항목</th><th>산정 기준</th><th>월 금액</th><th>설정</th></tr></thead><tbody>{result.ruleResults.map(r => <tr key={r.id}><td>{r.name} {r.taxFree && <span className="tag">비과세 분류</span>}</td><td>{r.basis === 'fixed' ? '고정' : r.basis === 'hourly' ? '시급 × 시간' : r.basis === 'basePercent' ? '기본급 비율' : '연봉 비율'}</td><td title={r.amount === null ? '' : exactMoney(r.amount)}>{moneyValue(r.amount)}</td><td><button className="text-button" onClick={() => setRule({ ...r })}>수정</button><button className="icon-button" aria-label={`${r.name} 삭제`} onClick={() => setDeleteTarget({ kind: 'rule', id: r.id })}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div> : <p className="small-note">고정 수당·직급 수당·교대 수당·비과세 수당 등을 자유롭게 추가하세요.</p>}
      </section>}
        </AdvancedSettings>
      </SettingsEditor>
      <div className="panel editor-panel"><h2>세무 참고 도구</h2><AdvancedSettings label="세금·원천징수·부양가족">
        <p className="small-note">아래 도구는 참고용입니다. 계산한 세금은 급여에 자동 적용되지 않습니다.</p>
        <TaxEstimatePanel month={month} />
        <WithholdingPanel />
        <DependentEligibilityPanel />
      </AdvancedSettings><button className="text-button" onClick={onGrowthSettings}>미래 자산에서 연봉 상승률 설정</button></div>
      <section className="panel editor-panel span-columns"><h2>회사 근무수당 규칙</h2><p className="small-note">한 번 정하면 모든 월의 근무 기록에 적용됩니다. 예를 들어 평일 연장에 14.4시간과 1.5배(가산 50%)를 설정하면, 20시간 근무 시 5.6시간만 지급 대상입니다.</p><AdvancedSettings label="근무 유형별 가산 규칙" startOpen={showCompany}><button className="button secondary" onClick={() => setSalary({ workTypes: [...s.workTypes, { id: newId(), name: '사용자 지정', hourlyBase: null, premiumPercent: null, overlapPercent: 0, stackPremiums: true, legalPremiumPercent: null }] })}><Plus size={15} />유형 추가</button>
        {s.workTypes.map(type => {
          const update = (patch: Partial<typeof type>) => setSalary({ workTypes: s.workTypes.map(t => t.id === type.id ? { ...t, ...patch } : t) })
          return <details className="work-type" key={type.id}><summary><span>{type.name}</span><span>{type.premiumPercent === null ? '미설정' : `가산 ${type.premiumPercent}%`}<ChevronRight size={14} /></span></summary><div className="form-grid">
            <TextField label={`${type.name} 유형 이름`} value={type.name} onChange={name => update({ name })} />
            <DecimalField label={`${type.name} 회사 가산율`} max={1000} value={type.premiumPercent} onChange={premiumPercent => update({ premiumPercent })} hint="0% = 기준 시급 1배, 50% = 1.5배" />
            <DecimalField label={`${type.name} 월 지급 기준시간`} max={744} unit="시간" value={type.thresholdHours ?? null} onChange={thresholdHours => update({ thresholdHours: thresholdHours ?? 0 })} hint="비우거나 0이면 첫 시간부터 지급합니다." />
            <DecimalField label={`${type.name} 중복 추가 가산율`} max={1000} value={type.overlapPercent} onChange={v => update({ overlapPercent: v ?? 0 })} hint="예: 연장+야간이 겹치는 시간에 야간 50% 추가" />
            <MoneyField label={`${type.name} 개별 기본시급`} value={type.hourlyBase} hint="비우면 급여 설정의 기준 시급 사용" onChange={hourlyBase => update({ hourlyBase })} />
            <DecimalField label={`${type.name} 법정 가산율 참고값`} max={1000} value={type.legalPremiumPercent} onChange={legalPremiumPercent => update({ legalPremiumPercent })} hint="참고용이며 지급액에 반영하지 않습니다." />
          </div><CheckField label="중복 가산율 합산 (해제 시 두 가산율 중 큰 값만 적용)" checked={type.stackPremiums} onChange={stackPremiums => update({ stackPremiums })} />
          <CheckField label="기본 시급분은 이미 지급되어 가산분만 추가" checked={!!type.premiumOnly} onChange={premiumOnly => update({ premiumOnly })} />
          <p className="small-note">겹치는 시간은 ‘연장+야간’처럼 별도 유형을 만들어 그 유형에만 한 번 입력하세요. 기준시간은 근무한 달과 유형별로 적용됩니다.</p></details>
        })}
      </AdvancedSettings></section>
    </div>}

    {tab === 'work' && <>
      <MonthlyWorkForm key={month} month={month} settings={s}
        onSave={record => {
          const other = (s.monthlyWork ?? []).filter(item => item.month !== month)
          return setSalary({ monthlyWork: record.regularHours !== null || Object.keys(record.extra).length ? [...other, record] : other })
        }}
        onSettings={() => { setShowCompany(true); setTab('pay') }} />
      <section className="panel editor-panel"><AdvancedSettings label="일별 근무 캘린더"><div className="inline-heading"><div><h2>월별 추가 근무 캘린더</h2><p className="small-note">근무 날짜와 지급월을 다르게 기록할 때 사용하세요.</p></div><button className="button primary" onClick={() => newWork()}><Plus size={15} />근무 추가</button></div>
        <div className="calendar-title"><button className="icon-button" aria-label="이전 달" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} /></button><strong>{month}</strong><button className="icon-button" aria-label="다음 달" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={18} /></button></div>
        <div className="work-calendar">{['일', '월', '화', '수', '목', '금', '토'].map((day, i) => <div className="calendar-weekday" key={i}>{day}</div>)}{Array.from({ length: first.getDay() }, (_, i) => <div key={`blank-${i}`} className="calendar-blank" />)}{Array.from({ length: days }, (_, i) => {
          const day = String(i + 1).padStart(2, '0')
          const entries = monthEntries.filter(e => e.date.endsWith(`-${day}`))
          return <button key={day} className={`calendar-day ${entries.length ? 'has-work' : ''}`} aria-label={`${month}-${day} 근무 추가`} onClick={() => newWork(day)}><span>{i + 1}</span>{entries.length > 0 && <strong>{entries.reduce((sum, e) => sum + e.hours, 0)}h</strong>}</button>
        })}</div>
        {monthEntries.length > 0 && <div className="table-scroll"><table><thead><tr><th>근무일 / 유형</th><th>시간</th><th>지급월</th><th>설정</th></tr></thead><tbody>{monthEntries.map(entry => <tr key={entry.id}><td>{entry.date}<small className="cell-detail">{s.workTypes.find(t => t.id === entry.typeId)?.name}{Object.hasOwn(s.monthlyWork?.find(item => item.month === month)?.extra ?? {}, entry.typeId) && ' · 월 합계 사용 중'}</small></td><td>{entry.hours}h</td><td>{entry.payMonth}</td><td><button className="text-button" onClick={() => { setError(''); setWork({ ...entry }) }}>수정</button><button className="icon-button" aria-label={`${entry.date} 근무 삭제`} onClick={() => setDeleteTarget({ kind: 'work', id: entry.id })}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div>}
      </AdvancedSettings></section>
    </>}

    {tab === 'bonus' && <section className="panel editor-panel"><div className="inline-heading"><div><h2>성과급</h2><p className="small-note">{month.slice(0, 4)}년 등록 {activeBonus.length}건 · 지급월의 현금흐름에 반영</p></div><button className="button primary" onClick={() => newBonus()}><Plus size={15} />성과급 추가</button></div>
      {activeBonus.length > 0 && bonusTable}
      {activeBonus.length > 0 && <AdvancedSettings label="성과급 시나리오">
      <SelectField label="성과급 계산 시나리오" value={s.bonusScenario} onChange={v => setSalary({ bonusScenario: v as SalarySettings['bonusScenario'] })}><option value="conservative">보수적</option><option value="neutral">중립적</option><option value="optimistic">낙관적</option></SelectField>
      <p className="small-note">확정 항목은 중립 입력액을 모든 시나리오에 적용합니다. 지급 가능성은 참고 정보이며 합계에 확률을 곱하지 않습니다.</p>
      </AdvancedSettings>}
    </section>}

    {tab === 'strategy' && <div className="finance-columns"><section className="panel editor-panel"><h2>추가 소득에서 근무시간 역산</h2><p className="small-note">첫 번째 근무 유형 ({strategyType?.name ?? '미설정'})의 시급·가산·공제율로 계산합니다.</p><MoneyField label="추가로 벌고 싶은 월 세후 금액" value={target} onChange={setTarget} /><div className="solver-result"><span>필요 추가 근무시간</span><strong>{requiredHours === null ? '계산 불가' : `${requiredHours}시간`}</strong></div>{requiredHours !== null && s.monthlyWorkLimit !== null && requiredHours > Math.max(0, s.monthlyWorkLimit - result.hoursWorked) && <p className="notice">현재 근무에 더하면 설정한 월 한도를 초과합니다.</p>}<p className="small-note">미입력·세후 시급 0원 이하이면 역산하지 않습니다. 현재 소득의 누진세 변화는 반영하지 않습니다.</p></section>
      <section className="panel editor-panel"><h2>내가 정하는 근무 전략</h2><DecimalField label="비교할 월 추가 근무시간" value={strategyHours} max={744} unit="시간" onChange={setStrategyHours} />
          <div className="table-scroll"><table><thead><tr><th>전략</th><th>추가 시간</th><th>월 추가 세후</th></tr></thead><tbody>{[0, ...(strategyHours === null ? [] : [strategyHours])].map((hours, i) => <tr key={i}><td>{i === 0 ? '추가 근무 없음' : '사용자 지정'}</td><td>{hours}h</td><td>{moneyValue(hours === 0 ? 0 : strategyType ? calculateWork(strategyType, additionalWorkHours(s, strategyType, month, hours), s).net : null)}</td></tr>)}</tbody></table></div><p className="small-note">이미 기록한 근무시간에 추가할 때의 수당입니다. 아래 배분·일정 도구는 기준시간이 없는 유형을 지원합니다.</p>
       </section><WorkOptimizerPanel settings={s} worked={result.hoursWorked} /><WorkSchedulePanel settings={s} /></div>}

    <section className="panel editor-panel"><details><summary className="annual-summary">연간 예상 현금흐름과 추가 근무 집계 <ChevronRight size={15} /></summary><div className="finance-results compact-results"><FinanceMetric label="연간 예상 수입" value={year.income} hidden={hidden} note="현재 월 급여 기준을 12개월 적용 + 지급월별 수입" /><FinanceMetric label="연간 예상 생활비 차감 잉여" value={year.surplus} hidden={hidden} note="대출 상환·투자 이체 전" /><FinanceMetric label="연간 추가 근무 세후 추정" value={year.overtimeNet} hidden={hidden} note={`${year.workHours}시간 · 근무 발생 연도 기준 시간`} /></div><div className="table-scroll"><table><thead><tr><th>월</th><th>수입</th><th>지출</th><th>잉여</th></tr></thead><tbody>{year.months.map(m => <tr key={m.month}><td>{m.month}</td><td>{moneyValue(m.income)}</td><td>{moneyValue(m.expenses)}</td><td>{moneyValue(m.surplus)}</td></tr>)}</tbody></table></div></details></section>

    {rule && <Modal title="급여 항목 설정" onClose={() => setRule(null)}><form onSubmit={e => { e.preventDefault(); if (setSalary({ rules: [...s.rules.filter(r => r.id !== rule.id), rule] })) setRule(null) }}><div className="form-body"><TextField label="급여 항목 이름" value={rule.name} onChange={name => setRule({ ...rule, name })} /><SelectField label="급여 항목 산정 방식" value={rule.basis} onChange={v => setRule({ ...rule, basis: v as PayRule['basis'], value: null })}>{basisOptions}</SelectField>{rule.basis === 'fixed' || rule.basis === 'hourly' ? <MoneyField label={rule.basis === 'hourly' ? '항목 시급' : '항목 금액'} value={rule.value} onChange={value => setRule({ ...rule, value })} /> : <DecimalField label="항목 지급 비율" max={10000} value={rule.value} onChange={value => setRule({ ...rule, value })} />}{rule.basis === 'hourly' && <DecimalField label="항목 산정 시간" max={744} unit="시간" value={rule.hours} onChange={hours => setRule({ ...rule, hours })} />}
      <CheckField label="계약 급여에 이미 포함된 수당" checked={!!rule.includedInBase} onChange={includedInBase => setRule({ ...rule, includedInBase })} />
      {(rule.basis === 'fixed' || rule.basis === 'hourly') && <CheckField label="미래 계산에서 급여 상승률에 연동" checked={rule.growsWithSalary !== false} onChange={growsWithSalary => setRule({ ...rule, growsWithSalary })} />}
      <CheckField label="비과세 분류 (공제는 직접 입력)" checked={rule.taxFree} onChange={taxFree => setRule({ ...rule, taxFree })} /></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setRule(null)}>취소</button><button className="button primary" type="submit">항목 저장</button></div></form></Modal>}
    {work && <Modal title="추가 근무 설정" onClose={() => setWork(null)}><form onSubmit={e => { e.preventDefault(); saveWork() }}><div className="form-body"><div className="form-grid"><TextField label="근무 날짜" type="date" value={work.date} onChange={date => setWork({ ...work, date })} /><TextField label="급여 반영 월" type="month" value={work.payMonth} onChange={payMonth => setWork({ ...work, payMonth })} /></div><SelectField label="근무 유형" value={work.typeId} onChange={typeId => setWork({ ...work, typeId })}>{s.workTypes.map(t => <option value={t.id} key={t.id}>{t.name}</option>)}</SelectField><DecimalField label="추가 근무시간" max={24} unit="시간" value={work.hours} onChange={hours => setWork({ ...work, hours: hours ?? 0 })} /><p className="small-note">같은 시간의 야간·휴일 가산은 별도 시간으로 중복 등록하지 말고 유형별 중복 가산율을 설정하세요.</p>{error && <p className="negative" role="alert">{error}</p>}</div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setWork(null)}>취소</button><button className="button primary" type="submit" disabled={work.hours <= 0}>근무 저장</button></div></form></Modal>}
    {bonus && <Modal title="성과급 설정" onClose={() => setBonus(null)}><form onSubmit={e => { e.preventDefault(); if (!validMonth(bonus.payMonth)) return; if (setSalary({ bonuses: [...s.bonuses.filter(b => b.id !== bonus.id), bonus] })) setBonus(null) }}><div className="form-body"><TextField label="성과급 이름" placeholder="예: OPI, TAI" value={bonus.name} onChange={name => setBonus({ ...bonus, name })} /><TextField label="성과급 지급월" type="month" value={bonus.payMonth} onChange={payMonth => setBonus({ ...bonus, payMonth })} /><SelectField label="성과급 지급 기준" value={bonus.basis} onChange={v => setBonus({ ...bonus, basis: v as Bonus['basis'], conservative: null, neutral: null, optimistic: null })}><option value="fixed">고정 금액</option><option value="basePercent">월 기본급 비율</option><option value="annualPercent">연봉 비율</option></SelectField>
       <SelectField label="성과급 상태" value={bonus.confirmed ? 'confirmed' : 'expected'} onChange={v => setBonus({ ...bonus, confirmed: v === 'confirmed' })}><option value="expected">예상</option><option value="confirmed">확정</option></SelectField>
       {bonus.basis === 'fixed' ? <MoneyField label="지급액" value={bonus.neutral} onChange={neutral => setBonus({ ...bonus, neutral })} /> : <DecimalField label="지급률" max={10000} value={bonus.neutral} onChange={neutral => setBonus({ ...bonus, neutral })} hint={bonus.basis === 'annualPercent' ? '예: 연봉 6,000만 원의 10% = 600만 원' : '예: 월 기본급 300만 원의 50% = 150만 원'} />}
       <DecimalField label="성과급 예상 공제율" value={bonus.withholdingPercent} onChange={withholdingPercent => setBonus({ ...bonus, withholdingPercent })} hint="실수령액 추정에 사용합니다. 모르면 비워 두세요." />
       <CheckField label="계약 급여에 이미 포함된 성과급" checked={!!bonus.includedInBase} onChange={includedInBase => setBonus({ ...bonus, includedInBase })} />
       {bonus.includedInBase && <p className="small-note">이 항목은 기록에만 표시합니다. 실제 별도 입금액을 반영하려면 기본 급여에서 이 금액을 빼고 별도 성과급으로 등록하세요.</p>}
      <p className="input-summary" aria-live="polite">중립 기준 세전 {moneyValue(bonusPreview?.gross ?? null)} · 예상 세후 {moneyValue(bonusPreview?.net ?? null)}</p>
       {bonus.basis !== 'fixed' && <p className="small-note">{bonus.basis === 'annualPercent' ? `연봉 ${moneyValue(basis.annual)}` : `월 기본급 ${moneyValue(basis.monthly)}`}을 기준으로 합니다.</p>}
       <AdvancedSettings label="지급 범위·가능성">
        {(['conservative', 'optimistic'] as const).map((key, i) => bonus.basis === 'fixed'
          ? <MoneyField key={key} label={`${['보수적', '낙관적'][i]} 지급액`} value={bonus[key]} onChange={v => setBonus({ ...bonus, [key]: v })} />
          : <DecimalField key={key} label={`${['보수적', '낙관적'][i]} 지급률`} max={10000} value={bonus[key]} onChange={v => setBonus({ ...bonus, [key]: v })} />)}
        <DecimalField label="성과급 지급 가능성" value={bonus.probabilityPercent} onChange={probabilityPercent => setBonus({ ...bonus, probabilityPercent })} />
        <p className="small-note">비어 있는 시나리오는 지급액을 추정하지 않습니다. 지급 가능성은 일반 급여 합계에 곱하지 않습니다.</p>
      </AdvancedSettings></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setBonus(null)}>취소</button><button className="button primary" type="submit">성과급 저장</button></div></form></Modal>}
    {deleteTarget && <Modal title="이 항목을 삭제할까요?" onClose={() => setDeleteTarget(null)}><div className="form-body"><p>급여 시뮬레이션에서 삭제됩니다. 실제 자산 기록은 바뀌지 않습니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setDeleteTarget(null)}>취소</button><button className="button danger" onClick={remove}>삭제 실행</button></div></Modal>}
  </div>
}
