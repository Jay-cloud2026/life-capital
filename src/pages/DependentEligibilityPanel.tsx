import { useState } from 'react'
import { DecimalField, MoneyField, SelectField } from '../components/FinanceFields'
import { checkDependentEligibility, DEPENDENT_SOURCE, type DependentInput, type Relationship } from '../engines/dependentEligibility'

export default function DependentEligibilityPanel() {
  const [input, setInput] = useState<DependentInput>({ relationship: 'spouse', age: null, disabled: null, wagesOnly: null, annualIncome: null, grossWages: null, supported: null, claimedElsewhere: null })
  const set = (patch: Partial<DependentInput>) => setInput(v => ({ ...v, ...patch }))
  let error = ''
  let result: ReturnType<typeof checkDependentEligibility> | null = null
  try { result = checkDependentEligibility(input) } catch (e) { error = e instanceof Error ? e.message : '입력 오류' }
  const tri = (label: string, key: 'disabled' | 'wagesOnly' | 'supported' | 'claimedElsewhere') => <SelectField label={label} value={input[key] === null ? '' : String(input[key])} onChange={v => set({ [key]: v === '' ? null : v === 'true' })}><option value="">미확인</option><option value="true">예</option><option value="false">아니요</option></SelectField>
  return <section className="panel editor-panel span-columns"><h2>부양가족 기본공제 자격 점검 · 2025 귀속</h2>
    <p className="small-note">2026-01-23 국세청 공개 안내의 2025 귀속 일반 가족 기준입니다. 2026 귀속 확정 판정이나 월 원천징수 가족 수 자동 판정이 아닙니다. 가족 이름·주민번호는 받지 않습니다.</p>
    <div className="form-grid">
      <SelectField label="공제 점검 가족 관계" value={input.relationship} onChange={v => set({ relationship: v as Relationship })}><option value="spouse">배우자</option><option value="ancestor">직계존속</option><option value="descendant">직계비속</option><option value="sibling">형제자매</option></SelectField>
      <DecimalField label="공제 점검 과세기간 기준 만 나이" unit="세" max={130} value={input.age} onChange={age => set({ age })} />
      {tri('세법상 장애인에 해당합니까', 'disabled')}
      {tri('근로소득만 있습니까 (퇴직·양도 등 다른 소득 없음)', 'wagesOnly')}
      {input.wagesOnly === true && <MoneyField label="공제 점검 연간 총급여 (비과세 제외)" value={input.grossWages} onChange={grossWages => set({ grossWages })} />}
      {input.wagesOnly === false && <MoneyField label="공제 점검 연간 소득금액 합계 (수입금액 아님)" value={input.annualIncome} onChange={annualIncome => set({ annualIncome })} />}
      {tri('동거·생계 또는 법정 별거 예외 요건을 확인해 충족합니까', 'supported')}
      {tri('다른 납세자가 이미 이 가족을 기본공제합니까', 'claimedElsewhere')}
    </div>
    {error && <p role="alert">{error}</p>}
    {result && <p className="notice" role="status">{result.status === 'eligible' ? '입력한 일반 요건 충족: 1인 기본공제 150만원 (환급액 아님)' : result.status === 'ineligible' ? `일반 요건 미충족: ${result.failed.join(' ')}` : `판정 보류: ${result.missing.join(' · ')} 확인 필요`}</p>}
    <p className="small-note">장애인은 나이 요건만 면제되며 소득 요건은 유지됩니다. 총급여와 소득금액은 다릅니다. 사망·혼인·이혼 등 연중 변동, 위탁아동·수급자 및 그 밖의 특례는 별도 확인하세요. 공제 인원·급여·신고자료를 자동 변경하지 않으며 입력은 화면 세션에만 유지됩니다. <a href={DEPENDENT_SOURCE} target="_blank" rel="noreferrer">국세청 원문</a></p>
  </section>
}
