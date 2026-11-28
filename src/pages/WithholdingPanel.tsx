import { useRef, useState } from 'react'
import { estimateWithholding, estimateBonusWithholding, NTS_LATEST_TABLE, officialTableForDate, parseWithholdingTable, type WithholdingTable } from '../engines/withholding'
import { CheckField, DecimalField, FinanceMetric, MoneyField, SelectField, TextField } from '../components/FinanceFields'
import { exactMoney } from '../lib/format'

export default function WithholdingPanel() {
  const [customTable, setTable] = useState<WithholdingTable | null>(null)
  const [pay, setPay] = useState<number | null>(null)
  const [date, setDate] = useState('')
  const [family, setFamily] = useState(1)
  const [children, setChildren] = useState(0)
  const [ratio, setRatio] = useState<80 | 100 | 120>(100)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [bonus, setBonus] = useState<number | null>(null)
  const [wages, setWages] = useState<number | null>(null)
  const [months, setMonths] = useState<number | null>(null)
  const [withheld, setWithheld] = useState<number | null>(null)
  const table = customTable ?? officialTableForDate(date) ?? NTS_LATEST_TABLE
  const file = useRef<HTMLInputElement>(null)
  let calculationError = ''
  let result: ReturnType<typeof estimateWithholding> | null = null
  let bonusResult: ReturnType<typeof estimateBonusWithholding> | null = null
  if (confirmed && pay !== null && date) {
    try { result = estimateWithholding(table, date, pay, family, children, ratio) }
    catch (e) { calculationError = e instanceof Error ? e.message : '계산 불가' }
  }
  if (confirmed && date && [bonus, wages, months, withheld].every(v => v !== null)) {
    try { bonusResult = estimateBonusWithholding(table, date, bonus!, wages!, months!, withheld!, family, children, ratio) }
    catch (e) { calculationError = e instanceof Error ? e.message : '상여 계산 불가' }
  }
  return <section className="panel editor-panel span-columns"><h2>간이세액표 원천징수 · 공식 구간 조회</h2>
    <p className="notice">홈택스 공개 엑셀의 전체 구간·가족1~11명 표, 가족11명 초과 및 월급여1천만원 초과 산식을 내장했습니다. 2024.3.1~2026.2.28 표와 2026.3.1 시행 표를 지급일로 선택합니다. 최신 확인일은 2026-11-28이며 이후 지급일은 재확인이 필요합니다. 연간 결정세액과 구분하며 급여에 자동 적용하지 않습니다.</p>
    <p className="small-note">{table.name} · {table.effectiveFrom}~{table.effectiveTo} · <a href={table.sourceUrl} target="_blank" rel="noreferrer">세액표 원문</a>. 사용자 표를 가져오면 형식·출처 도메인만 검증하며 원문 수치는 사용자가 확인해야 합니다. 자녀 적용 연령·소득 요건은 원문을 확인하세요.</p>
    <div className="form-grid"><MoneyField label="원천징수 대상 월 급여 (비과세·제외 학자금 차감 후)" value={pay} onChange={setPay} /><TextField label="원천징수 지급일" type="date" value={date} onChange={setDate} />
      <DecimalField label="간이세액표 공제 가족 수 (본인 포함)" min={1} max={100} unit="명" value={family} onChange={v => { if (v !== null && Number.isInteger(v)) setFamily(v) }} />
      <DecimalField label="간이세액표 공제 대상 자녀 수" max={99} unit="명" value={children} onChange={v => { if (v !== null && Number.isInteger(v)) setChildren(v) }} />
      <SelectField label="원천징수 비율" value={String(ratio)} onChange={v => setRatio(Number(v) as 80 | 100 | 120)}><option value="80">80%</option><option value="100">100%</option><option value="120">120%</option></SelectField></div>
    <CheckField label="최신 세액표 시행일·가족 자격·자녀 공제 요건을 원문에서 확인했습니다" checked={confirmed} onChange={setConfirmed} />
    <button className="button secondary" onClick={() => file.current?.click()}>확인한 공식 세액표 JSON 불러오기</button>
    {customTable && <button className="text-button" onClick={() => { setTable(null); setConfirmed(false) }}>내장 공식 표로 돌아가기</button>}
    <input hidden ref={file} type="file" accept=".json,application/json" aria-label="공식 간이세액표 JSON" onChange={async e => {
      const selected = e.target.files?.[0]; e.target.value = ''
      if (!selected) return
      try { if (selected.size > 1_000_000) throw new Error('세액표 JSON은 1MB 이하만 지원합니다.'); setTable(parseWithholdingTable(JSON.parse(await selected.text()))); setConfirmed(false); setError('') }
      catch (e) { setError(e instanceof Error ? e.message : '세액표 가져오기 실패') }
    }} />
    {(error || calculationError) && <p className="notice" role="alert">{error || calculationError}</p>}
    <div className="finance-results compact-results"><FinanceMetric label="월 근로소득세 원천징수 추정" value={result?.incomeTax ?? null} hidden={false} /><FinanceMetric label="월 지방소득세 특별징수 추정" value={result?.localTax ?? null} hidden={false} /></div>
    {result && <p className="small-note">원 단위 확인: 소득세 {exactMoney(result.incomeTax)} · 지방소득세 {exactMoney(result.localTax)} · 합계 {exactMoney(result.total)}.</p>}
    <details className="advanced"><summary>지급대상기간이 있는 상여 원천징수</summary><p className="small-note">상여와 해당 기간 일반 급여의 합을 기간 월수로 나눈 평균 급여의 세액×월수−이미 원천징수한 국세입니다. 지급대상기간이 없으면 국세청 기간 산정 규칙을 확인해 입력하세요.</p><div className="form-grid">
      <MoneyField label="상여 세전 지급액 (과세 대상)" value={bonus} onChange={setBonus} />
      <MoneyField label="상여 대상기간 일반 과세 급여 합계" value={wages} onChange={setWages} />
      <DecimalField label="상여 지급대상기간 월수" unit="개월" min={1} max={12} value={months} onChange={v => { if (v === null || Number.isInteger(v)) setMonths(v) }} />
      <MoneyField label="해당 일반 급여에 이미 원천징수한 소득세 (지방세 제외)" value={withheld} onChange={setWithheld} />
    </div>{bonusResult && <p className="notice">상여 추가 소득세 {exactMoney(bonusResult.incomeTax)} · 지방세 {exactMoney(bonusResult.localTax)} · 기존 초과징수 참고액 {exactMoney(bonusResult.overWithheld)}. 초과징수 참고액을 자동 환급하거나 실제 급여에서 차감하지 않습니다.</p>}</details>
    <p className="small-note">소득세는 표 세액−자녀 공제 후 100% 세액의 10원 미만 절사, 선택 비율과 다시 10원 미만 절사를 적용합니다. 지방세법 제103조의13의 소득세 원천징수액 10%를 적용합니다. 일용·비거주자·잉여금 처분 상여는 별도 규칙이므로 대상이 아닙니다. 형식·공식 파일 해시는 docs/TAX-RULES.md. 입력은 화면 세션에만 유지합니다.</p>
  </section>
}
