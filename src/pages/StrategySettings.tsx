import { CheckField, DecimalField, MoneyField, SelectField } from '../components/FinanceFields'
import { AdvancedSettings } from '../components/SettingsEditor'
import type { AllocationSplit, CashAllocation, ScenarioAdjustments, SimulationBase } from '../domain/simulation'
import type { UserData } from '../domain/types'
import { RateFields } from './EconomySettings'
import { usesRegisteredLoans } from '../engines/financialLedger'

const emptySplit = (): AllocationSplit => ({ saving: 0, investment: 0, debt: 0 })
const newAllocation = (): CashAllocation => ({ monthly: emptySplit(), bonus: emptySplit(), depositId: null, investmentId: null, loanId: null })
export const overAllocated = (allocation?: CashAllocation) =>
  !!allocation && [allocation.monthly, allocation.bonus].some(row => row.saving + row.investment + row.debt > 100 + 1e-8)

export default function StrategySettings({ value, onChange, base, user }: {
  value: ScenarioAdjustments; onChange: (patch: Partial<ScenarioAdjustments>) => void; base: SimulationBase; user: UserData
}) {
  const housing = user.simulation.housing.strategies
  const allocation = value.allocation
  const loans = [
    ...(base.liveSources && usesRegisteredLoans(base.wealth) || base.wealth.useLoans ? base.wealth.loans : []),
    ...(value.housing?.transactions ?? base.transactions ?? []).flatMap(transaction => transaction.newLoan ? [transaction.newLoan] : []),
  ]
  return <>
    <AdvancedSettings label="저축·투자·조기 상환 배분">
      <MoneyField label="전략의 최소 보유 현금" value={value.cashReserve ?? null} hint="비우면 공통 기준 사용. 비상자금으로 남길 금액입니다." onChange={value => onChange({ cashReserve: value ?? undefined })} />
      <CheckField label="고정 납입 대신 남은 현금을 비율로 배분" checked={!!allocation} onChange={enabled => onChange({ allocation: enabled ? newAllocation() : undefined })} />
      {allocation && <>
        <p className="small-note">생활비·약정 원리금·최소 현금을 먼저 확보합니다. 배분하지 않은 비율과 상환하고 남은 돈은 현금으로 유지합니다. 이 전략에서는 기존 투자 납입액과 추가 상환액 대신 아래 비율을 사용합니다.</p>
        {(['monthly', 'bonus'] as const).map((key, index) => <fieldset className="strategy-split" key={key}>
          <legend>{index === 0 ? '일반 월 잉여금' : '별도 지급 성과급'}</legend>
          <div className="form-grid">{([['saving', '저축'], ['investment', '투자'], ['debt', '조기 상환']] as const).map(([kind, label]) =>
            <DecimalField key={kind} label={`${index === 0 ? '월 잉여금' : '성과급'} ${label} 비중`} value={allocation[key][kind]} hint="세후 배분 가능 금액 기준"
              onChange={v => onChange({ allocation: { ...allocation, [key]: { ...allocation[key], [kind]: v ?? 0 } } })} />)}</div>
        </fieldset>)}
        {overAllocated(allocation) && <p className="negative" role="alert">각 배분 합계는 100% 이하여야 합니다.</p>}
        <div className="form-grid">
          <SelectField label="저축 계정" value={allocation.depositId ?? ''} onChange={v => onChange({ allocation: { ...allocation, depositId: v || null } })}><option value="">선택 안 함</option>{base.wealth.accounts.filter(a => a.kind === 'deposit').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectField>
          <SelectField label="투자 계정" value={allocation.investmentId ?? ''} onChange={v => onChange({ allocation: { ...allocation, investmentId: v || null } })}><option value="">선택 안 함</option>{base.wealth.accounts.filter(a => a.kind === 'investment').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectField>
          <SelectField label="비중을 적용할 대출" value={allocation.loanId ?? ''} onChange={v => onChange({ allocation: { ...allocation, loanId: v || null } })}><option value="">선택 안 함</option>{loans.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField>
        </div>
      </>}
    </AdvancedSettings>
    <AdvancedSettings label="경제 환경·위험 가정">
      <p className="small-note">입력한 값만 공통 경제 환경을 바꿉니다. 연도별 가정이 있는 해에는 해당 연도의 설정을 우선합니다.</p>
      <RateFields rates={value.economy ?? {}} onChange={economy => onChange({ economy })} />
      <div className="button-row">
        <button type="button" className="button secondary" onClick={() => onChange({ stress: structuredClone(user.simulation.analysis.stress) })}>경제적 자유의 위험 가정 가져오기</button>
        {value.stress && <button type="button" className="text-button" onClick={() => onChange({ stress: undefined })}>위험 가정 제거</button>}
      </div>
      {value.stress && <p className="small-note">복사된 가정: 소득 중단 {value.stress.incomePauseMonths}개월 · 투자 {value.stress.investmentShockPercent}% · 부동산 {value.stress.propertyShockPercent}% · 변동금리 +{value.stress.loanRateDelta}%p · 물가 +{value.stress.inflationDelta}%p{value.stress.bonusCancelled ? ' · 성과급 미지급' : ''} · 부업 감소 {value.stress.sideIncomeCutPercent}% · 일회성 지출 {value.stress.oneOffExpense.toLocaleString()}원</p>}
    </AdvancedSettings>
    <AdvancedSettings label="주거 계획·인생 이벤트">
      <SelectField label="전략의 주거 계획" value={value.housing === undefined ? 'base' : value.housing.transactions.length === 0 ? 'none' : 'copied'} onChange={v => {
        const picked = housing.find(plan => plan.id === v)
        onChange({ housing: picked ? structuredClone({ name: picked.name, transactions: picked.transactions, assumptions: picked.assumptions }) : v === 'none' ? { name: '주거 변경 없음', transactions: [] } : undefined })
      }}>
        <option value="base">공통 기준의 주거 계획</option><option value="none">주거 변경 없음 · 기존 주거비 유지</option>
        {value.housing?.transactions.length ? <option value="copied">저장된 계획 · {value.housing.name}</option> : null}
        {housing.filter(plan => plan.transactions.length).map(plan => <option key={plan.id} value={plan.id}>{plan.name} 복사</option>)}
      </SelectField>
      <div className="button-row">
        <button type="button" className="button secondary" onClick={() => onChange({ events: structuredClone(user.simulation.events) })}>현재 인생 이벤트 복사</button>
        <button type="button" className="text-button" onClick={() => onChange({ events: [] })}>이벤트 없이 비교</button>
        {value.events && <button type="button" className="text-button" onClick={() => onChange({ events: undefined })}>공통 이벤트로 되돌리기</button>}
      </div>
      <p className="small-note">이벤트 {value.events?.length ?? base.events.length}건과 선택한 주거 거래는 저장 시 이 전략의 가정으로만 사용합니다.</p>
    </AdvancedSettings>
  </>
}
