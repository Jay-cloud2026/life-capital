import { useState, type ReactNode } from 'react'
import { NumberInput } from './ProfileForm'
import { money } from '../lib/format'

export function DecimalField({ label, value, onChange, unit = '%', max = 100, min = 0, hint = '사용자 지정 기준' }: {
  label: string; value: number | null; onChange: (value: number | null) => void; unit?: string; max?: number; min?: number; hint?: string
}) {
  return <label className="field"><span>{label}</span><div className="input-wrap">
    <input aria-label={label} type="number" step="any" min={min} max={max} value={value ?? ''} placeholder="미입력"
      onChange={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v === null || Number.isFinite(v) && v >= min && v <= max) onChange(v) }} />
    <span>{unit}</span></div><small>{hint}</small></label>
}

export function MoneyField(props: { label: string; value: number | null; onChange: (value: number | null) => void; hint?: string }) {
  return <NumberInput {...props} />
}
export function SignedMoneyField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const [direction, setDirection] = useState(value < 0 ? -1 : 1)
  return <div><SelectField label={`${label} 방향`} value={String(direction)} onChange={v => { const sign = Number(v); setDirection(sign); onChange(Math.abs(value) * sign) }}><option value="1">늘리기 (+)</option><option value="-1">줄이기 (−)</option></SelectField><MoneyField label={label} value={Math.abs(value)} onChange={v => onChange((v ?? 0) * direction)} /></div>
}

export function SelectField({ label, value, onChange, children }: {
  label: string; value: string; onChange: (value: string) => void; children: ReactNode
}) {
  return <label className="field"><span>{label}</span><select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>{children}</select></label>
}

export function TextField({ label, value, onChange, type = 'text', maxLength = 100, required = true, placeholder }: {
  label: string; value: string; onChange: (value: string) => void; type?: string; maxLength?: number; required?: boolean; placeholder?: string
}) {
  return <label className="field"><span>{label}</span><input aria-label={label} type={type} maxLength={maxLength} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} required={required} /></label>
}

export function FinanceMetric({ label, value, hidden, note }: { label: string; value: number | null; hidden: boolean; note?: string }) {
  return <div className="finance-metric"><span>{label}</span><strong>{money(value, hidden)}</strong>{note && <small>{note}</small>}</div>
}

export function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="check-field"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /><span>{label}</span></label>
}

export function PrivacyCover() {
  return <section className="panel planned-panel"><h2>금융정보가 가려져 있습니다</h2><p>화면 상단의 눈 아이콘으로 가리기를 해제하면 설정과 계산 결과를 확인할 수 있습니다.</p></section>
}

export const newId = () => crypto.randomUUID()
export function thisMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}
export function todayLocal() {
  return `${thisMonth()}-${String(new Date().getDate()).padStart(2, '0')}`
}
