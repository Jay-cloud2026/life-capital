import { useState } from 'react'
import { DecimalField, SelectField } from './FinanceFields'

export const assumptionExamples = {
  interest: [4, 5, 6], ltv: [40, 60, 70], years: [10, 15, 20, 30],
  salary: [0, 2, 4], inflation: [0, 2, 3], investment: [0, 3, 5, 7],
} as const

export default function AssumptionField({ label, value, onChange, examples, unit = '%', automatic = '기존 설정 사용',
  recommended, min = 0, max = 100, integer = false, alwaysEditable = false }: {
  label: string; value: number | null; onChange: (value: number | null) => void; examples: readonly number[]
  unit?: string; automatic?: string; recommended?: number; min?: number; max?: number; integer?: boolean; alwaysEditable?: boolean
}) {
  const [direct, setDirect] = useState(false)
  const choice = direct || value !== null && !examples.includes(value) ? 'custom' : value === null ? 'auto' : String(value)
  return <div>
    <SelectField label={`${label} 선택`} value={choice} onChange={next => {
      setDirect(next === 'custom')
      if (next !== 'custom') onChange(next === 'auto' ? null : Number(next))
    }}>
      <option value="auto">{automatic}</option>
      {examples.filter(example => example >= min && example <= max).map(example => <option key={example} value={example}>
        {example}{unit} · {example === recommended ? '비교 추천' : '예시 가정'}
      </option>)}
      <option value="custom">기타 · 직접 입력</option>
    </SelectField>
    {(choice === 'custom' || alwaysEditable) && <DecimalField label={label} value={value} min={min} max={max} unit={unit}
      onChange={next => { if (!integer || next === null || Number.isInteger(next)) { setDirect(true); onChange(next) } }} hint="시뮬레이션 가정 · 공식 수치와 별도" />}
  </div>
}
