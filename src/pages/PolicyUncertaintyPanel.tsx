import type { UserData } from '../domain/types'
import type { SimulationData } from '../domain/simulation'
import { DecimalField, newId, SignedMoneyField, TextField } from '../components/FinanceFields'

export default function PolicyUncertaintyPanel({ user, onChange }: { user: UserData; onChange: (value: SimulationData) => boolean }) {
  const m = user.simulation.analysis.monteCarlo
  const regimes = m.regimes ?? []
  const update = (patch: Partial<typeof m>) => onChange({ ...user.simulation, analysis: { ...user.simulation.analysis, monteCarlo: { ...m, ...patch } } })
  const edit = (id: string, patch: Partial<(typeof regimes)[number]>) => update({ regimes: regimes.map(r => r.id === id ? { ...r, ...patch } : r) })
  return <section className="panel editor-panel"><details><summary>분배금·생활비·가상 정책 시나리오 불확실성</summary>
    <p className="notice">실제 정책의 전망이나 공식 확률이 아닙니다. 사용자가 정의한 가상 정책 묶음을 경로마다 한 번 추첨해 기간 내내 적용합니다. 현재 세법·은행 승인·개인별 세무 결과를 대체하지 않습니다.</p>
    <div className="form-grid"><DecimalField label="분배율 월 상대 충격 표준편차" max={300} value={m.distributionVolatility ?? null} onChange={v => update({ distributionVolatility: v })} />
      <DecimalField label="기본 생활비 월 상대 충격 표준편차" max={300} value={m.expenseVolatility ?? null} onChange={v => update({ expenseVolatility: v })} /></div>
    <p className="small-note">빈칸은 해당 충격 모델을 사용하지 않는다는 뜻입니다. 월 로그정규 수준 배수·기댓값1 보정을 사용하며 가격·금리 충격과 독립입니다. 분배율 충격은 투자/연금 계정, 정책 세율·보수는 일반 금융투자 계정에만 적용됩니다. 생활비 충격은 주거 전략의 별도 교체 주거비에는 적용하지 않습니다.</p>
    <button className="button secondary" disabled={regimes.length >= 10} onClick={() => update({ regimes: [...regimes, { id: newId(), name: '새 가상 정책', probability: null, distributionTax: null, annualFee: null, monthlyIncomeDelta: 0, monthlyExpenseDelta: 0, variableRateDelta: 0 }] })}>가상 정책 확률 시나리오 추가</button>
    {regimes.map(r => <div className="panel editor-panel" key={r.id}><div className="form-grid">
      <TextField label="가상 정책 시나리오 이름" value={r.name} onChange={v => edit(r.id, { name: v })} />
      <DecimalField label={`${r.name} 가정 확률`} value={r.probability} onChange={v => edit(r.id, { probability: v })} />
      <DecimalField label={`${r.name} 일반 투자 분배 과세율 (빈칸은 계정값)`} value={r.distributionTax} onChange={v => edit(r.id, { distributionTax: v })} />
      <DecimalField label={`${r.name} 일반 투자 연 보수율 (빈칸은 계정값)`} value={r.annualFee} onChange={v => edit(r.id, { annualFee: v })} />
      <SignedMoneyField label={`${r.name} 월 세후 수입 변화`} value={r.monthlyIncomeDelta} onChange={v => edit(r.id, { monthlyIncomeDelta: v })} />
      <SignedMoneyField label={`${r.name} 월 생활비 변화`} value={r.monthlyExpenseDelta} onChange={v => edit(r.id, { monthlyExpenseDelta: v })} />
      <DecimalField label={`${r.name} 변동 금리 가산`} unit="%p" min={-100} value={r.variableRateDelta} onChange={v => edit(r.id, { variableRateDelta: v ?? 0 })} />
    </div><button className="text-button" onClick={() => update({ regimes: regimes.filter(v => v.id !== r.id) })}>이 가상 정책 제거</button></div>)}
    {!!regimes.length && <p className="small-note">확률 합계 {regimes.reduce((sum, r) => sum + (r.probability ?? 0), 0)}% · 모든 행을 직접 입력하고 합계를100%로 맞춰야 실행됩니다. 수입·생활비 변화는 고정 명목액입니다. 과세·보수 가정이 투자수익률에 이미 포함됐으면 여기서 중복 적용하지 마세요.</p>}
  </details></section>
}
