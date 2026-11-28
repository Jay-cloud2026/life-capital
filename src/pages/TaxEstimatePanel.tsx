import { useState } from 'react'
import { estimateAnnualTax, estimateEmployeeInsurance, estimateEmploymentInsurance, TAX_SOURCES } from '../engines/tax'
import { FinanceMetric, MoneyField } from '../components/FinanceFields'
import { money } from '../lib/format'

export default function TaxEstimatePanel({ month }: { month: string }) {
  const [gross, setGross] = useState<number | null>(null)
  const [deductions, setDeductions] = useState<number | null>(null)
  const [credits, setCredits] = useState<number | null>(null)
  const [pensionBase, setPensionBase] = useState<number | null>(null)
  const [healthBase, setHealthBase] = useState<number | null>(null)
  const [employmentBase, setEmploymentBase] = useState<number | null>(null)
  const supported = month.startsWith('2026-')
  const tax = supported && gross !== null && deductions !== null && credits !== null ? estimateAnnualTax(2026, gross, deductions, credits) : null
  const insurance = supported && pensionBase !== null && healthBase !== null ? estimateEmployeeInsurance(month, pensionBase, healthBase) : null
  return <section className="panel editor-panel span-columns"><h2>2026 세금·직장 보험료 추정</h2>
    <p className="notice">급여에 자동 적용하지 않는 독립 계산기입니다. 입력은 이 화면에서만 유지됩니다. 연간 결정세액과 월 간이세액표 원천징수액은 다릅니다. 실제 공제액은 위 명세서 입력을 사용하세요.</p>
    {!supported && <p role="alert" className="notice">계산 월을 2026년으로 선택하세요. 확인하지 않은 연도에 현재 요율을 적용하지 않습니다.</p>}
    <div className="form-grid">
      <MoneyField label="연간 총급여 (비과세 제외)" value={gross} onChange={setGross} />
      <MoneyField label="연간 소득공제 합계 (근로소득공제 제외)" value={deductions} onChange={setDeductions} />
      <MoneyField label="연간 기타 세액공제 합계 (근로소득세액공제 제외)" value={credits} onChange={setCredits} />
      <MoneyField label="신고된 국민연금 기준소득월액" value={pensionBase} onChange={setPensionBase} />
      <MoneyField label="신고된 건강보험 보수월액" value={healthBase} onChange={setHealthBase} />
      <MoneyField label="고용보험 대상 월 보수 (가입 근로자)" value={employmentBase} onChange={setEmploymentBase} />
    </div>
    <p className="small-note">공제가 없으면 0을 입력하세요. 인적·연금보험료·특별·그 밖의 소득공제는 요건과 한도 확인 후 합계 입력합니다. 기타 세액공제·감면은 자동 판정하지 않습니다. 보수 외 보험료·정산·가입/면제 판정은 미포함입니다. 미가입·면제 대상에게 가입자 하한을 적용하면 안 되므로 실제 고지액을 사용하세요. 고용보험은 일반 가입 근로자 본인 부담 0.9%이며 대상 보수를 직접 입력합니다.</p>
    <div className="finance-results compact-results">
      <FinanceMetric label="연간 국세 소득세 추정" value={tax?.incomeTax ?? null} hidden={false} note="지방소득세 제외 · 연말정산 확정 아님" />
      <FinanceMetric label="월 국민연금 본인 부담 추정" value={insurance?.pension ?? null} hidden={false} note="가입 대상인 사업장가입자 · 4.75%" />
      <FinanceMetric label="월 건강보험 본인 부담 추정" value={insurance?.health ?? null} hidden={false} note="7.19%의 절반 · 2026 상하한 적용" />
      <FinanceMetric label="월 장기요양 본인 부담 단순 추정" value={insurance?.care ?? null} hidden={false} note="건강보험료 × 0.9448 / 7.19" />
      <FinanceMetric label="월 고용보험 본인 부담 추정" value={supported && employmentBase !== null ? estimateEmploymentInsurance(month, employmentBase) : null} hidden={false} note="일반 가입 근로자 · 대상 보수 × 0.9%" />
    </div>
    {tax && <p className="small-note">근로소득공제 {money(tax.deduction)} → 과세표준 {money(tax.taxable)} → 산출세액 {money(tax.calculated)} → 근로소득세액공제 {money(tax.earnedCredit)}. 소수점 원 단위는 추정 계산이며 신고 시 절사 규정과 다를 수 있습니다.</p>}
    {insurance && <p className="small-note">연금 상하한·천원 미만 절사 후 기준소득월액 {money(insurance.pensionIncome)}. 납부예외·미가입은 이 계산 대상이 아닙니다. 0을 입력해도 가입자 하한을 적용합니다.</p>}
    <details><summary>공식 출처 · 2026-11-28 확인</summary><ul>{TAX_SOURCES.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a></li>)}</ul><p className="small-note">국세청 공개 표 확인 시점 기준. 국민연금 상하한은 2026년 1~6월 40만~637만 원, 7~12월 41만~659만 원입니다. 건강보험 보수월액 보험료는 노사 합계 기준 하한20,160원·상한9,183,480원의 절반을 본인 부담으로 계산합니다. 보험 고지의 원단위 처리·정산은 별도 확인하세요.</p></details>
  </section>
}
