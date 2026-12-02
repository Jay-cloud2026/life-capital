import { useState } from 'react'
import { CheckField, DecimalField, newId, SelectField, TextField } from '../components/FinanceFields'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import { economyFields, type EconomyRates, type ProjectionSettings } from '../domain/wealth'
import { validMonth } from '../storage/financeValidation'
import AssumptionField, { assumptionExamples } from '../components/AssumptionField'

export function RateFields({ rates, onChange, omitBase = false }: {
  rates: EconomyRates; onChange: (rates: EconomyRates) => void; omitBase?: boolean
}) {
  return <div className="form-grid">{(Object.keys(economyFields) as (keyof EconomyRates)[])
    .filter(key => !omitBase || key !== 'salary' && key !== 'inflation')
    .map(key => <AssumptionField key={key} {...economyFields[key]} value={rates[key] ?? null} alwaysEditable
      examples={key === 'investment' ? assumptionExamples.investment : key === 'salary' ? assumptionExamples.salary
        : key === 'variableLoan' ? assumptionExamples.interest : assumptionExamples.inflation}
      onChange={value => {
        const next = { ...rates }
        if (value === null) delete next[key]
        else next[key] = value
        onChange(next)
      }} />)}</div>
}

export default function EconomySettings({ config, onChange }: {
  config: ProjectionSettings; onChange: (patch: Partial<ProjectionSettings>) => boolean
}) {
  type Year = NonNullable<ProjectionSettings['economyYears']>[number]
  type Change = NonNullable<ProjectionSettings['salaryChanges']>[number]
  const [year, setYear] = useState<Year | null>(null)
  const [change, setChange] = useState<Change | null>(null)
  const years = config.economyYears ?? []
  const changes = config.salaryChanges ?? []
  const duplicateYear = year && years.some(item => item.id !== year.id && item.year === year.year)
  return <>
    <AdvancedSettings label="경제 환경·연도별 변경">
      <p className="small-note">입력한 공통값은 개별 자산 수익률과 변동금리를 대체합니다. 고정 대출은 약정 금리를 유지합니다. 연도별 값은 해당 해에만 공통값보다 우선합니다.</p>
      <RateFields omitBase rates={config.economy ?? {}} onChange={economy => { onChange({ economy }) }} />
      <CheckField label="기본 생활비를 물가 상승률에 연동" checked={!!config.expensesFollowInflation} onChange={expensesFollowInflation => { onChange({ expensesFollowInflation }) }} />
      <p className="small-note">상세 지출은 수입 및 지출 화면에서 항목마다 물가·월세 연동 또는 직접 상승률을 선택합니다.</p>
      <div className="button-row"><button className="button secondary" onClick={() => setYear({ id: newId(), year: Number(config.startMonth.slice(0, 4)), rates: {} })}>연도별 가정 추가</button></div>
      {[...years].sort((a, b) => a.year - b.year).map(item => <div key={item.id} className="button-row">
        <span>{item.year}년 · {Object.entries(item.rates).map(([key, value]) => `${economyFields[key as keyof EconomyRates].label} ${value}%`).join(' · ')}</span>
        <button className="text-button" onClick={() => setYear(item)}>수정</button>
        <button className="text-button" aria-label={`${item.year}년 가정 삭제`} onClick={() => onChange({ economyYears: years.filter(entry => entry.id !== item.id) })}>삭제</button>
      </div>)}
    </AdvancedSettings>
    <AdvancedSettings label="승진·이직">
      <p className="small-note">지정한 월부터 기본 급여에 한 번 적용합니다. 예: 2030년 3월 이직으로 10% 인상. 이후에는 일반 상승률을 이어 적용합니다.</p>
      <button className="button secondary" onClick={() => setChange({ id: newId(), month: config.startMonth, kind: 'promotion', percent: 0 })}>급여 변경 추가</button>
      {[...changes].sort((a, b) => a.month.localeCompare(b.month)).map(item => <div key={item.id} className="button-row">
        <span>{item.month} · {item.kind === 'promotion' ? '승진' : '이직'} · {item.percent}%</span>
        <button className="text-button" onClick={() => setChange(item)}>수정</button>
        <button className="text-button" aria-label={`${item.month} ${item.kind === 'promotion' ? '승진' : '이직'} 삭제`} onClick={() => onChange({ salaryChanges: changes.filter(entry => entry.id !== item.id) })}>삭제</button>
      </div>)}
    </AdvancedSettings>
    {year && <Modal title="연도별 경제 가정" onClose={() => setYear(null)} wide><form onSubmit={event => {
      event.preventDefault()
      if (!duplicateYear && Object.keys(year.rates).length && onChange({ economyYears: [...years.filter(item => item.id !== year.id), year] })) setYear(null)
    }}><div className="form-body">
      <DecimalField label="적용 연도" unit="년" min={1900} max={9999} value={year.year} onChange={value => setYear({ ...year, year: value ?? 0 })} />
      {duplicateYear && <p className="negative" role="alert">이미 등록된 연도입니다. 기존 가정을 수정하세요.</p>}
      <RateFields rates={year.rates} onChange={rates => setYear({ ...year, rates })} />
    </div><div className="modal-footer"><button className="button primary" disabled={!!duplicateYear || !Number.isInteger(year.year) || year.year < 1900 || !Object.keys(year.rates).length}>연도별 가정 저장</button></div></form></Modal>}
    {change && <Modal title="승진·이직 급여 변경" onClose={() => setChange(null)}><form onSubmit={event => {
      event.preventDefault()
      if (validMonth(change.month) && onChange({ salaryChanges: [...changes.filter(item => item.id !== change.id), change] })) setChange(null)
    }}><div className="form-body">
      <SelectField label="급여 변경 이유" value={change.kind} onChange={kind => setChange({ ...change, kind: kind as Change['kind'] })}><option value="promotion">승진</option><option value="job">이직</option></SelectField>
      <TextField type="month" label="급여 변경 월" value={change.month} onChange={month => setChange({ ...change, month })} />
      <DecimalField label="급여 변화율" min={-100} value={change.percent} onChange={value => setChange({ ...change, percent: value ?? 0 })} />
    </div><div className="modal-footer"><button className="button primary">급여 변경 저장</button></div></form></Modal>}
  </>
}
