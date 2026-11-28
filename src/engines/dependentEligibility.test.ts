import { describe, expect, it } from 'vitest'
import { checkDependentEligibility, type DependentInput } from './dependentEligibility'
const base: DependentInput = { relationship: 'ancestor', age: 60, disabled: false, wagesOnly: false, annualIncome: 1000000, grossWages: null, supported: true, claimedElsewhere: false }
describe('2025 basic dependent deduction screening', () => {
  it('accepts inclusive income and age boundaries', () => {
    expect(checkDependentEligibility(base).deduction).toBe(1500000)
    expect(checkDependentEligibility({ ...base, wagesOnly: true, grossWages: 5000000 }).status).toBe('eligible')
    expect(checkDependentEligibility({ ...base, annualIncome: 1000001 }).status).toBe('ineligible')
    expect(checkDependentEligibility({ ...base, wagesOnly: true, grossWages: 5000001 }).status).toBe('ineligible')
  })
  it('does not waive income for disability or impose an age requirement on spouse', () => {
    expect(checkDependentEligibility({ ...base, age: 30, disabled: true }).status).toBe('eligible')
    expect(checkDependentEligibility({ ...base, age: 30, disabled: true, annualIncome: 1000001 }).status).toBe('ineligible')
    expect(checkDependentEligibility({ ...base, relationship: 'spouse', age: null, disabled: null, supported: null }).status).toBe('eligible')
  })
  it('never converts unknown income or duplicate claims into eligibility', () => {
    expect(checkDependentEligibility({ ...base, annualIncome: null }).status).toBe('unknown')
    expect(checkDependentEligibility({ ...base, claimedElsewhere: null }).status).toBe('unknown')
    expect(checkDependentEligibility({ ...base, claimedElsewhere: true }).status).toBe('ineligible')
  })
  it('handles descendants and siblings separately and rejects invalid values', () => {
    expect(checkDependentEligibility({ ...base, relationship: 'descendant', age: 20 }).status).toBe('eligible')
    expect(checkDependentEligibility({ ...base, relationship: 'descendant', age: 21 }).status).toBe('ineligible')
    expect(checkDependentEligibility({ ...base, relationship: 'sibling', age: 59 }).status).toBe('ineligible')
    expect(() => checkDependentEligibility({ ...base, annualIncome: NaN })).toThrow()
    expect(() => checkDependentEligibility({ ...base, age: -1 })).toThrow()
  })
})
