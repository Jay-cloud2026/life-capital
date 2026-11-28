export const DEPENDENT_SOURCE = 'https://nts.go.kr/nts/na/ntt/selectNttInfo.do?nttSn=1348212'
export type Relationship = 'spouse' | 'ancestor' | 'descendant' | 'sibling'
export interface DependentInput {
  relationship: Relationship; age: number | null; disabled: boolean | null
  wagesOnly: boolean | null; annualIncome: number | null; grossWages: number | null
  supported: boolean | null; claimedElsewhere: boolean | null
}
export function checkDependentEligibility(input: DependentInput) {
  const failed: string[] = []; const missing: string[] = []
  if (!['spouse', 'ancestor', 'descendant', 'sibling'].includes(input.relationship)) throw new Error('가족 관계를 확인하세요.')
  for (const key of ['disabled', 'wagesOnly', 'supported', 'claimedElsewhere'] as const) {
    if (input[key] !== null && typeof input[key] !== 'boolean') throw new Error('확인 여부를 확인하세요.')
  }
  for (const amount of [input.annualIncome, input.grossWages]) if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0)) throw new Error('소득은 0 이상의 원 단위로 입력하세요.')
  if (input.age !== null && (!Number.isInteger(input.age) || input.age < 0 || input.age > 130)) throw new Error('과세기간 기준 나이를 확인하세요.')
  if (input.claimedElsewhere === true) failed.push('다른 납세자와 중복 공제할 수 없습니다.')
  if (input.claimedElsewhere === null) missing.push('다른 납세자의 공제 여부')
  if (input.relationship !== 'spouse') {
    if (input.supported === false) failed.push('생계를 같이하는 부양 요건을 충족하지 않습니다.')
    if (input.supported === null) missing.push('동거·생계 및 별거 예외 요건')
    const agePass = input.age !== null && (input.relationship === 'ancestor' ? input.age >= 60 : input.relationship === 'descendant' ? input.age <= 20 : input.age <= 20 || input.age >= 60)
    if (!agePass && input.disabled !== true) {
      if (input.age === null || input.disabled === null) missing.push('나이 또는 세법상 장애인 요건')
      else failed.push('관계별 나이 요건을 충족하지 않습니다.')
    }
  }
  if (input.wagesOnly === null) missing.push('근로소득만 있는지 여부')
  else {
    const amount = input.wagesOnly ? input.grossWages : input.annualIncome
    if (amount === null) missing.push(input.wagesOnly ? '연간 총급여' : '연간 소득금액 합계 (퇴직·양도소득 포함)')
    else if (amount > (input.wagesOnly ? 5000000 : 1000000)) failed.push('소득 요건을 초과합니다. 장애인도 소득 요건은 적용됩니다.')
  }
  return { status: failed.length ? 'ineligible' as const : missing.length ? 'unknown' as const : 'eligible' as const,
    failed, missing, deduction: failed.length ? 0 : missing.length ? null : 1500000 }
}
