import { occupancyLabels, type Occupancy, type PropertyUse } from '../domain/ownedProperty'
import { MoneyField, SelectField, TextField } from '../components/FinanceFields'

export default function PropertyUseFields({ value, onChange }: { value: PropertyUse; onChange: (patch: Partial<PropertyUse>) => void }) {
  const rented = value.occupancy === 'jeonse' || value.occupancy === 'monthly'
  return <div className="form-grid">
    <SelectField label="이용 형태" value={value.occupancy} onChange={selection => {
      const occupancy = selection as Occupancy
      const lease = occupancy === 'jeonse' || occupancy === 'monthly'
      onChange({ occupancy, tenantDeposit: lease ? value.tenantDeposit : 0, monthlyRent: occupancy === 'monthly' ? value.monthlyRent : 0,
        leaseEndMonth: lease ? value.leaseEndMonth : null })
    }}>{Object.entries(occupancyLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
    {rented && <>
      <MoneyField label="임차인에게 반환할 보증금" value={value.tenantDeposit} onChange={v => onChange({ tenantDeposit: v ?? 0 })} hint="본인이 실제 반환해야 하는 금액. 자산이 아닌 부채입니다." />
      {value.occupancy === 'monthly' && <MoneyField label="월 임대수입" value={value.monthlyRent} onChange={v => onChange({ monthlyRent: v ?? 0 })} hint="보증금을 제외한 본인 몫의 월세" />}
      <TextField label="임대 종료·보증금 반환 월 (선택)" type="month" required={false} value={value.leaseEndMonth ?? ''} onChange={v => onChange({ leaseEndMonth: v || null })} />
    </>}
  </div>
}
