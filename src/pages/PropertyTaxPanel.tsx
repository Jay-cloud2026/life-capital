import { useState } from 'react'
import { CheckField, DecimalField, MoneyField, TextField } from '../components/FinanceFields'
import { ACQUISITION_SOURCE, estimateStandardAcquisition } from '../engines/propertyTax'
import { exactMoney } from '../lib/format'

export default function PropertyTaxPanel() {
  const [price, setPrice] = useState<number | null>(null)
  const [share, setShare] = useState<number | null>(null)
  const [date, setDate] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  let result: ReturnType<typeof estimateStandardAcquisition> | null = null
  let error = ''
  if (confirmed && price !== null && share !== null && date) {
    try { result = estimateStandardAcquisition(date, price, share, confirmed) }
    catch (e) { error = e instanceof Error ? e.message : '계산 불가' }
  }
  return <section className="panel editor-panel"><h2>주택 취득세 · 일반세율 본세 계산</h2>
    <p className="notice">지방세법 제11조 제1항 제8호만 계산합니다. 주택 수·조정대상지역·법인·고급주택 중과, 생애최초 등 감면, 지방교육세·농어촌특별세는 이 금액에 포함되지 않습니다. 전체 취득비용이나 납부 확정액이 아닙니다.</p>
    <div className="form-grid">
      <TextField label="취득세 계산 취득일" type="date" value={date} onChange={setDate} />
      <MoneyField label="취득세 계산 전체 주택 취득당시가액 (지분가액 아님)" value={price} onChange={setPrice} />
      <DecimalField label="취득세 계산 취득 지분" min={0.01} max={100} unit="%" value={share} onChange={setShare} />
    </div>
    <CheckField label="유상 주택 취득이며 중과·감면 없이 일반세율을 적용하는 대상임을 확인했습니다" checked={confirmed} onChange={setConfirmed} />
    {error && <p role="alert" className="notice">{error}</p>}
    {result && <p className="notice">일반 취득세율 {result.ratePercent}% · 지분 과세표준 {exactMoney(result.taxBase)} · 취득세 본세 추정 {exactMoney(result.acquisitionTax)}.</p>}
    <p className="small-note">전체 주택 가액으로 세율을 정한 뒤 취득 지분 가액에 적용합니다. 6억 초과~9억 이하는 법정 산식의 소수 다섯째 자리 반올림을 적용합니다(7억원은 1.67%). 확인 법령: 2026-07-01 시행본, 확인일 2026-11-28. 입력은 화면 세션에만 유지하며 거래 비용에 자동 적용하지 않습니다. <a href={ACQUISITION_SOURCE} target="_blank" rel="noreferrer">법령·산식 원문</a></p>
  </section>
}
