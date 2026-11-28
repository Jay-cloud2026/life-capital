import { useState } from 'react'
import { estimatePrivatePension } from '../engines/pension'
import { DecimalField, FinanceMetric, MoneyField } from '../components/FinanceFields'
import NationalPensionPanel from './NationalPensionPanel'

export default function PensionPanel() {
  const [current, setCurrent] = useState<number | null>(null)
  const [monthly, setMonthly] = useState<number | null>(null)
  const [months, setMonths] = useState<number | null>(null)
  const [savingReturn, setSavingReturn] = useState<number | null>(null)
  const [payoutMonths, setPayoutMonths] = useState<number | null>(null)
  const [payoutReturn, setPayoutReturn] = useState<number | null>(null)
  const ready = [current, monthly, months, savingReturn, payoutMonths, payoutReturn].every(v => v !== null)
  const result = ready ? estimatePrivatePension(current!, monthly!, months!, savingReturn!, payoutMonths!, payoutReturn!) : null
  return <><NationalPensionPanel /><section className="panel editor-panel"><h2>개인연금 · 확정기여 적립/인출 가정</h2><div className="form-grid">
    <MoneyField label="개인연금 현재 평가액" value={current} onChange={setCurrent} />
    <MoneyField label="개인연금 매월 말 납입액" value={monthly} onChange={setMonthly} />
    <DecimalField label="개인연금 추가 적립 기간" unit="개월" max={1200} value={months} onChange={v => { if (v === null || Number.isInteger(v)) setMonths(v) }} />
    <DecimalField label="개인연금 적립기 연 수익률" min={-99} value={savingReturn} onChange={setSavingReturn} />
    <DecimalField label="개인연금 인출 기간" unit="개월" min={1} max={1200} value={payoutMonths} onChange={v => { if (v === null || Number.isInteger(v)) setPayoutMonths(v) }} />
    <DecimalField label="개인연금 인출기 연 수익률" min={-99} value={payoutReturn} onChange={setPayoutReturn} />
  </div><div className="finance-results compact-results"><FinanceMetric label="개인연금 인출 시작 예상 적립금" value={result?.accumulated ?? null} hidden={false} /><FinanceMetric label="개인연금 월 정액 인출 추정 (세전)" value={result?.monthlyPayout ?? null} hidden={false} /></div>
    <p className="small-note">월말 납입·월말 인출, 연 복리수익률의 월 환산, 인출기 말 잔고 0 가정입니다. 수익률은 비용 차감 후·세전 기준으로 입력하세요. 세금·세액공제·중도인출 규제·종신 보장은 반영하지 않습니다. 이 독립 계산기는 연금 계정 납입이나 은퇴 소득을 자동 변경하지 않으며 입력은 화면을 떠나면 초기화됩니다.</p>
    <p className="notice">국민연금공단의 확정 조회 결과와 위 이력 계산을 대조한 뒤 세후 금액과 수령 시작 월을 은퇴 설정에 직접 입력하세요. 이미 자산으로 포함한 개인연금을 외부 연금 수입에도 넣으면 이중 계산입니다. 해당 계정 인출과 외부 연금 수입 중 한 방식만 사용하세요.</p>
  </section></>
}
