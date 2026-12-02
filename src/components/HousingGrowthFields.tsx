import type { HousingAssumptions } from '../domain/transactions'
import AssumptionField, { assumptionExamples } from './AssumptionField'

const growthFields = [
  { key: 'salary', label: '연봉 상승률', min: -99, recommended: 2 },
  { key: 'inflation', label: '물가 상승률', min: -50, recommended: 2 },
  { key: 'investment', label: '투자 수익률', min: -100, recommended: 5 },
] as const

export default function HousingGrowthFields({ value, onChange }: {
  value: HousingAssumptions; onChange: (value: HousingAssumptions) => void
}) {
  return growthFields.map(({ key, label, min, recommended }) =>
    <AssumptionField key={key} label={label} value={value[key] ?? null}
      examples={assumptionExamples[key]} recommended={recommended} min={min}
      automatic="자동 · 내 기존 가정 사용" onChange={rate => {
        const next = { ...value }
        if (rate === null) delete next[key]
        else next[key] = rate
        onChange(next)
      }} />)
}
