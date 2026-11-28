import { useRef, useState } from 'react'
import { CheckField, DecimalField, MoneyField } from '../components/FinanceFields'
import { estimateNationalPension, normalPensionAge, NPS_SOURCE, parseSubscriptionHistory, type SubscriptionYear } from '../engines/nationalPension'
import { exactMoney } from '../lib/format'

export default function NationalPensionPanel() {
  const [rows, setRows] = useState<SubscriptionYear[]>([])
  const [year, setYear] = useState<number | null>(null)
  const [months, setMonths] = useState<number | null>(null)
  const [income, setIncome] = useState<number | null>(null)
  const [lastAverage, setLastAverage] = useState<number | null>(null)
  const [birthYear, setBirthYear] = useState<number | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  let result: ReturnType<typeof estimateNationalPension> | null = null
  let calculationError = ''
  if (confirmed && rows.length && lastAverage !== null) {
    try { result = estimateNationalPension(rows, lastAverage) }
    catch (e) { calculationError = e instanceof Error ? e.message : '계산 불가' }
  }
  let age: number | null = null
  if (birthYear !== null) { try { age = normalPensionAge(birthYear) } catch { /* incomplete input */ } }
  return <section className="panel editor-panel"><h2>국민연금 · 개인 가입 이력 계산</h2>
    <p className="notice">2025.12~2026.11 지급사유 발생자 기준 A값 3,193,511원과 공식 재평가율을 적용합니다. 미래 은퇴 시점의 확정 예상액이 아닙니다. 2026년 가입분·미래 가입분은 해당 재평가율을 확인하지 않아 이 계산에 넣지 않습니다.</p>
    <div className="form-grid">
      <DecimalField label="국민연금 가입 이력 연도" min={1988} max={2025} unit="년" value={year} onChange={setYear} />
      <DecimalField label="해당 연도 실제 가입 개월 수" min={1} max={12} unit="개월" value={months} onChange={setMonths} />
      <MoneyField label="해당 연도 평균 기준소득월액 (납부월 가중평균)" value={income} onChange={setIncome} />
    </div>
    <button className="button secondary" disabled={year === null || months === null || income === null} onClick={() => {
      try { setRows(parseSubscriptionHistory([...rows, { year, months, monthlyIncome: income }])); setError(''); setConfirmed(false) }
      catch (e) { setError(e instanceof Error ? e.message : '입력 오류') }
    }}>가입 연도 추가</button>
    <button className="button secondary" onClick={() => file.current?.click()}>가입 이력 JSON 불러오기</button>
    <input ref={file} type="file" accept=".json,application/json" hidden onChange={async event => {
      const selected = event.target.files?.[0]; event.target.value = ''
      if (!selected) return
      try {
        if (selected.size > 100000) throw new Error('가입 이력은 100KB 이하 JSON만 가능합니다.')
        setRows(parseSubscriptionHistory(JSON.parse(await selected.text()))); setConfirmed(false); setError('')
      } catch (e) { setError(e instanceof Error ? e.message : '이력 읽기 실패') }
    }} />
    {rows.length > 0 && <ul>{rows.map(row => <li key={row.year}>{row.year}년 · {row.months}개월 · {exactMoney(row.monthlyIncome)} <button className="text-button" aria-label={`${row.year}년 가입 이력 제거`} onClick={() => { setRows(rows.filter(r => r.year !== row.year)); setConfirmed(false) }}>제거</button></li>)}</ul>}
    <div className="form-grid">
      <MoneyField label="국민연금 최종 5년 기준소득월액 평균 (상한 판정)" value={lastAverage} onChange={setLastAverage} />
      <DecimalField label="국민연금 수령 연령 확인용 출생연도" min={1900} max={2026} unit="년" value={birthYear} onChange={setBirthYear} />
    </div>
    {age !== null && <p className="small-note">정상 노령연금 지급 연령: 만 {age}세. 원칙적으로 지급사유 발생월의 다음 달부터 지급합니다.</p>}
    <CheckField label="일반 노령연금 가입 이력이며 크레딧·분할·중복급여·소득활동 감액 등 별도 조정이 없음을 확인했습니다" checked={confirmed} onChange={setConfirmed} />
    {(error || calculationError) && <p role="alert" className="notice danger">{error || calculationError}</p>}
    {result && <p className="notice">가입 {result.months}개월 · 재평가 평균소득 B {exactMoney(Math.round(result.revaluedAverage))} · {result.monthlyPension === null ? '가입 120개월 미만: 일반 노령연금 수급요건 미충족 (0원 확정이 아님)' : `기본 노령연금 월액 추정 ${exactMoney(result.monthlyPension)} (세전·부양가족 가산 전)`}</p>}
    <p className="small-note">출산·군복무·실업 크레딧, 반환일시금 반납/추납 특례, 조기·연기, 소득활동 감액, 부양가족 가산, 세금은 제외합니다. 입력은 이 화면 세션에만 보관하며 외부로 보내지 않고 은퇴 수입에 자동 합산하지 않습니다. JSON 형식: [&#123;"year":2025,"months":12,"monthlyIncome":3000000&#125;]. 이는 형식 예시이지 개인 기록이 아닙니다. <a href={NPS_SOURCE} target="_blank" rel="noreferrer">국민연금공단 산식·재평가율 원문</a></p>
  </section>
}
