import type { UserData } from '../domain/types'
import type { PredictionSnapshot } from '../domain/simulation'
import { shiftMonth } from './salary'

export function attributeMonth(user: UserData, snapshot: PredictionSnapshot, month: string) {
  const expected = snapshot.monthlyBaseline?.find(r => r.month === month)
  const actual = user.records.find(r => r.month === month)
  const previous = user.records.find(r => r.month === shiftMonth(month, -1))
  const audit = user.simulation.actualAudits?.find(a => a.month === month)
  if (!expected || !actual || !previous || !audit) return null
  const actualOpening = previous.assets - previous.debt
  const actualClosing = actual.assets - actual.debt
  const actualDelta = actualClosing - actualOpening
  const expectedDelta = expected.netWorth - expected.openingNetWorth
  const expectedOther = expectedDelta - expected.income + expected.expenses + expected.interest - expected.investmentGain
  const actualOther = actualDelta - audit.income + audit.expenses + audit.interest - audit.investmentGain
  const components = [
    { label: '급여·부업 등 수입 차이', value: audit.income - expected.income },
    { label: '생활 소비 차이 (증가 시 음수)', value: expected.expenses - audit.expenses },
    { label: '대출 이자 차이 (증가 시 음수)', value: expected.interest - audit.interest },
    { label: '투자·평가 손익 차이', value: audit.investmentGain - expected.investmentGain },
    { label: '미분류·기타 변동 차이', value: actualOther - expectedOther },
  ]
  return {
    components, actualOther, expectedOther,
    openingDifference: actualOpening - expected.openingNetWorth,
    closingDifference: actualClosing - expected.netWorth,
    changeDifference: actualDelta - expectedDelta,
  }
}
