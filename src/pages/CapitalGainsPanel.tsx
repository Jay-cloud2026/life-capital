import { useState } from 'react'
import { CheckField, DecimalField, MoneyField, SelectField, TextField } from '../components/FinanceFields'
import { CAPITAL_GAINS_SOURCE, estimateStandardCapitalGains } from '../engines/propertyTax'
import { exactMoney } from '../lib/format'

export default function CapitalGainsPanel() {
  const [date, setDate] = useState('')
  const [sale, setSale] = useState<number | null>(null)
  const [cost, setCost] = useState<number | null>(null)
  const [expenses, setExpenses] = useState<number | null>(null)
  const [years, setYears] = useState<number | null>(null)
  const [basic, setBasic] = useState<number | null>(null)
  const [relief, setRelief] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  let result: ReturnType<typeof estimateStandardCapitalGains> | null = null
  let error = ''
  if (confirmed && date && relief && [sale, cost, expenses, years, basic].every(v => v !== null)) {
    try { result = estimateStandardCapitalGains(date, sale!, cost!, expenses!, years!, basic!, relief === 'general', confirmed) }
    catch (e) { error = e instanceof Error ? e.message : '계산 불가' }
  }
  return <section className="panel editor-panel"><h2>부동산 양도소득세 · 일반 과세 산식</h2>
    <p className="notice">만 2년 이상 보유한 등기 부동산의 일반 과세 사례만 계산합니다. 1세대1주택 비과세·고가주택 안분·주택 수/지역 중과·미등기·분양권·상속증여 이월과세·임대 특례는 별도입니다. 해당 여부가 미확인이면 계산하지 마세요.</p>
    <div className="form-grid">
      <TextField label="일반 양도세 양도일" type="date" value={date} onChange={setDate} />
      <MoneyField label="일반 양도세 본인 지분 양도가액" value={sale} onChange={setSale} />
      <MoneyField label="일반 양도세 본인 지분 실제 취득가액" value={cost} onChange={setCost} />
      <MoneyField label="일반 양도세 증빙 확인 필요경비 (취득가액과 중복 제외)" value={expenses} onChange={setExpenses} />
      <DecimalField label="일반 양도세 법정 기산일로 확인한 만 보유연수" min={2} max={100} unit="년" value={years} onChange={setYears} />
      <MoneyField label="해당 연도 같은 자산군에 남은 양도 기본공제 (최대250만원)" value={basic} onChange={setBasic} />
      <SelectField label="일반 양도세 장기보유특별공제 적용 자격" value={relief} onChange={setRelief}><option value="">미확인</option><option value="general">일반 공제 적용 대상 확인</option><option value="none">공제 배제 대상 확인</option></SelectField>
    </div>
    <CheckField label="비과세·고가주택 안분·중과·특례 없이 일반 과세하는 단일 양도임을 확인했습니다" checked={confirmed} onChange={setConfirmed} />
    {error && <p className="notice" role="alert">{error}</p>}
    {result && <div className="notice"><p>양도차익 {exactMoney(result.gain)} · 일반 장기보유 공제율 {result.deductionRate}% · 공제액 {exactMoney(result.longTermDeduction)}.</p><p>과세표준 {exactMoney(result.taxable)} · 국세 산출세액 추정 {exactMoney(result.incomeTax)} (세액공제·감면 전, 지방소득세 별도).</p></div>}
    <p className="small-note">일반 장기보유 공제는 만3년6%부터 매년2%p, 만15년 이상30%입니다. 기본공제250만원을 거래마다 새로 적용하지 않도록 남은 금액을 직접 입력합니다. 다른 양도손익 합산·세액공제·기납부액·지방소득세가 없어 최종 납부액은 아닙니다. 담보대출 상환액은 필요경비로 빼지 마세요. 실제 매도 원장·계정은 자동 변경하지 않습니다. <a href={CAPITAL_GAINS_SOURCE} target="_blank" rel="noreferrer">국세청 계산 흐름</a> · <a href="https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=2311&cntntsId=7710" target="_blank" rel="noreferrer">장기보유 공제율</a> · <a href="https://nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7711&mi=2312" target="_blank" rel="noreferrer">세율</a></p>
  </section>
}
