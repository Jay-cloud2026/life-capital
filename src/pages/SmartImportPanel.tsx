import { useEffect, useRef, useState } from 'react'
import type { UserData } from '../domain/types'
import { annualPayroll, payrollFields, payrollKey, payrollKinds, type PayrollField, type PayrollImportChanges, type PayrollKind, type PayrollRecord } from '../domain/payroll'
import { mergePayroll, payrollHistory } from '../engines/payrollImport'
import { salaryBasis } from '../engines/salary'
import { exactMoney } from '../lib/format'
import type { AnalyzedPayroll } from '../lib/payrollDocuments'
import { CheckField, DecimalField, SelectField, TextField, thisMonth } from '../components/FinanceFields'
import { AdvancedSettings } from '../components/SettingsEditor'

type Review = AnalyzedPayroll & { index: number; included: boolean; replace: boolean; detected: PayrollField[] }
const fieldList = Object.entries(payrollFields) as [PayrollField, string][]
const signedFields = new Set<PayrollField>(['deductions', 'incomeTax', 'localTax', 'pension', 'health', 'care', 'employment', 'industrial'])
const fmt = (value: number | undefined | null) => value == null ? '미확인' : exactMoney(value)

export default function SmartImportPanel({ user, onApply, onClose }: {
  user: UserData; onApply: (changes: PayrollImportChanges) => boolean; onClose: () => void
}) {
  const [files, setFiles] = useState<File[]>([])
  const [reviews, setReviews] = useState<Review[]>([])
  const [failed, setFailed] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [accept, setAccept] = useState(false)
  const [contractId, setContractId] = useState('')
  const [netId, setNetId] = useState('')
  const [baseId, setBaseId] = useState('')
  const [useGrowth, setUseGrowth] = useState(false)
  const [growth, setGrowth] = useState<number | null>(null)
  const [growthEdited, setGrowthEdited] = useState(false)
  const loader = useRef<AbortController | null>(null)
  const existing = user.finance.payroll ?? []
  const included: PayrollRecord[] = reviews.flatMap(row => row.included && row.kind ? [{
    fingerprint: row.fingerprint, kind: row.kind, period: row.period, values: row.values,
  }] : [])
  const proposed = [...existing.filter(record => !included.some(row => payrollKey(row) === payrollKey(record))), ...included]
  const history = payrollHistory(proposed)
  const recommended = history.growth === null ? null : Math.round(history.growth * 100) / 100
  const growthValue = growthEdited ? growth : recommended
  const current = thisMonth()
  const selectedNet = included.find(row => row.fingerprint === netId && row.kind === 'payslip')?.values.net
  const selectedContract = included.find(row => row.fingerprint === contractId && row.kind === 'contract')?.values.contractAnnual
  const selectedBase = included.find(row => row.fingerprint === baseId && row.kind === 'payslip')?.values.base

  useEffect(() => () => { loader.current?.abort() }, [])
  function edit(index: number, patch: Partial<Review>) {
    setReviews(items => items.map(row => row.index === index ? { ...row, ...patch } : row))
    setAccept(false)
    setError('')
  }
  async function analyze() {
    if (!files.length || loader.current) return
    if (files.length > 12) { setError('한 번에 최대 12개 서류를 선택해 주세요.'); return }
    const controller = new AbortController()
    loader.current = controller
    setBusy(true); setError(''); setReviews([]); setFailed([]); setAccept(false)
    setContractId(''); setNetId(''); setBaseId(''); setUseGrowth(false); setGrowthEdited(false)
    try {
      const { analyzePayrollDocuments } = await import('../lib/payrollDocuments')
      await analyzePayrollDocuments(files,
        (row, index) => setReviews(items => [...items, { ...row, index, detected: [...Object.keys(row.values) as PayrollField[], ...row.conflicts],
          included: !existing.some(item => item.fingerprint === row.fingerprint)
          && !items.some(item => item.fingerprint === row.fingerprint), replace: false }]),
        index => setFailed(items => [...items, index + 1]), controller.signal)
    } catch { if (!controller.signal.aborted) setError('브라우저 분석 기능을 불러오지 못했습니다.') }
    finally {
      if (loader.current === controller) {
        loader.current = null
        if (!controller.signal.aborted) { setBusy(false); setFiles([]) }
      }
    }
  }
  function apply() {
    try {
      if (reviews.some(row => row.included && (!row.kind || !row.period || !Object.keys(row.values).length))) {
        throw new Error('포함할 서류의 종류·기간과 저장할 금액을 확인하세요.')
      }
      const replaces = new Set(reviews.flatMap(row => row.kind && row.included && row.replace ? [payrollKey({ kind: row.kind, period: row.period })] : []))
      const records = mergePayroll(existing, included, replaces)
      if (useGrowth && (growthValue === null || growthValue < -99 || growthValue > 100)) throw new Error('예측에 사용할 급여 상승률을 확인하세요.')
      if (onApply({ records, ...(selectedNet === undefined ? {} : { net: selectedNet }), ...(selectedContract === undefined ? {} : { contract: selectedContract }),
        ...(selectedBase === undefined ? {} : { base: selectedBase }), ...(useGrowth && growthValue !== null ? { growth: growthValue } : {}) })) onClose()
    } catch (error) { setError(error instanceof Error ? error.message : '저장할 급여 정보를 확인하세요.') }
  }

  const currentContract = salaryBasis(user.finance.salary, user.profile).annual
  return <section className="form-body" aria-label="Smart Import 급여 서류 분석">
    <p>급여명세서·원천징수영수증·연봉계약서·성과급 명세서의 금액을 읽어 확인할 항목을 보여줘요.</p>
    <p className="small-note">PDF·JPG·PNG·XLSX · 파일당 12MB, PDF 8쪽까지. 이 브라우저에서 분석하며 원본·파일명·개인식별정보는 저장하거나 보내지 않습니다.</p>
    <label className="field"><span>급여 서류 첨부</span><input type="file" aria-label="급여 서류 첨부" multiple disabled={busy}
      accept=".pdf,.jpg,.jpeg,.png,.xlsx" onChange={event => { setFiles([...event.currentTarget.files ?? []]); event.currentTarget.value = '' }} /></label>
    <div className="button-row">
      <button className="button primary" type="button" disabled={!files.length || busy} onClick={() => void analyze()}>서류 분석{files.length ? ` · ${files.length}개` : ''}</button>
      <button className="button secondary" type="button" onClick={onClose}>닫기</button>
    </div>
    {busy && <p role="status">이 브라우저에서 서류를 읽는 중입니다. 첫 이미지 분석에는 인식 자료를 불러오는 시간이 걸릴 수 있어요.</p>}
    {!!failed.length && <p className="notice" role="status">읽지 못한 서류: {failed.map(index => `${index}번`).join(', ')}. 잠금이 없는 파일, 선명한 사진 또는 작은 표로 다시 첨부하세요. 나머지 결과는 확인할 수 있습니다.</p>}
    {reviews.map(row => {
      const record = row.kind ? existing.find(item => item.kind === row.kind && item.period === row.period) : undefined
      const duplicate = existing.some(item => item.fingerprint === row.fingerprint)
        || reviews.some(item => item.index < row.index && item.fingerprint === row.fingerprint)
      const fields = fieldList.filter(([field]) => field !== 'contractAnnual' || row.kind === 'contract')
        .filter(([field]) => field !== 'annualGross' || row.kind === 'withholding')
        .filter(([field]) => field !== 'base' || row.kind !== 'withholding')
      const renderField = ([field, label]: [PayrollField, string]) => <DecimalField key={field} label={`${row.index + 1}번 ${label}`}
        min={signedFields.has(field) ? -1e14 : 0} max={1e14} unit="원" value={row.values[field] ?? null}
        hint={row.conflicts.includes(field) ? '서로 다른 값이 있어 원본 확인이 필요해요.' : `기존 ${fmt(record?.values[field])} · ${row.values[field] === undefined ? '미확인' : '입력값 확인'}`}
        onChange={value => {
          if (value !== null && !Number.isSafeInteger(value)) return
          const values = { ...row.values }
          if (value === null) delete values[field]
          else values[field] = value
          edit(row.index, { values, conflicts: row.conflicts.filter(item => item !== field) })
        }} />
      return <fieldset key={row.index} className="panel editor-panel">
        <legend>{row.index + 1}번 서류 결과</legend>
        {duplicate ? <p>이미 등록했거나 이번에 중복 선택한 서류라 제외했습니다.</p> : <>
          <CheckField label={`${row.index + 1}번 서류를 반영`} checked={row.included} onChange={included => edit(row.index, { included })} />
          <div className="form-grid">
            <SelectField label={`${row.index + 1}번 서류 종류`} value={row.kind ?? ''} onChange={value => {
              const kind = (value || null) as PayrollKind | null
              const values = { ...row.values }
              if (kind !== 'contract') delete values.contractAnnual
              if (kind !== 'withholding') delete values.annualGross
              if (kind === 'withholding') delete values.base
              edit(row.index, { kind, values, replace: false, period: kind && annualPayroll(kind) ? row.period.slice(0, 4) : row.period.length === 7 ? row.period : '' })
            }}><option value="">종류 미확인</option>{Object.entries(payrollKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</SelectField>
            <TextField label={`${row.index + 1}번 ${row.kind && annualPayroll(row.kind) ? '귀속·계약연도' : '지급월'}`} value={row.period}
              type={row.kind && annualPayroll(row.kind) ? 'text' : 'month'} maxLength={7} required={false}
              onChange={period => edit(row.index, { period, replace: false })} />
          </div>
          {row.confidence !== null && <p className="small-note">이미지 문자 인식 {Math.round(row.confidence)}% · {row.confidence < 85 ? '인식이 불확실합니다. ' : ''}금액과 지급월을 원본과 대조하세요.</p>}
          {record && <CheckField label={`${row.index + 1}번으로 같은 종류·기간의 기존 기록 교체`} checked={row.replace} onChange={replace => edit(row.index, { replace })} />}
          <div className="form-grid">{fields.filter(([field]) => row.detected.includes(field)).map(renderField)}</div>
          <AdvancedSettings label="서류에서 확인되지 않은 금액">
            <div className="form-grid">{fields.filter(([field]) => !row.detected.includes(field)).map(renderField)}</div>
          </AdvancedSettings>
        </>}
      </fieldset>
    })}
    {!!included.length && !busy && <>
      <h3>내 재무정보에 사용할 값</h3>
      <p className="small-note">기본은 과거 기록만 저장합니다. 원천징수 총급여와 계약 연봉은 다른 항목입니다. 월 실수령액을 선택하면 이 금액을 미래의 월급으로 가정하며, 같은 금액에 수당·성과급을 또 더하지 않아요.</p>
      <div className="form-grid">
        <SelectField label="현재 계약 연봉에 반영" value={contractId} onChange={setContractId}>
          <option value="">기존 {fmt(currentContract)} 유지</option>
          {included.filter(row => row.kind === 'contract' && row.values.contractAnnual !== undefined).map(row => <option key={row.fingerprint} value={row.fingerprint}>{row.period} 계약 · {fmt(row.values.contractAnnual)}</option>)}
        </SelectField>
        <SelectField label="월 실수령액 기준에 반영" value={netId} onChange={setNetId}>
          <option value="">기존 {fmt(user.profile.monthlyTakeHome)} 유지</option>
          {included.filter(row => row.kind === 'payslip' && row.period <= current && row.values.net !== undefined).map(row => <option key={row.fingerprint} value={row.fingerprint}>{row.period} · {fmt(row.values.net)}</option>)}
        </SelectField>
        <SelectField label="월 기본급 기준에 반영" value={baseId} onChange={setBaseId}>
          <option value="">기존 {fmt(user.finance.salary.baseSalary)} 유지</option>
          {included.filter(row => row.kind === 'payslip' && row.period <= current && row.values.base !== undefined).map(row => <option key={row.fingerprint} value={row.fingerprint}>{row.period} · {fmt(row.values.base)}</option>)}
        </SelectField>
      </div>
      <p className="small-note">과거 급여 연평균 증가율 {recommended === null ? '자료 부족' : `${recommended}%`} · 확인된 연간 평균 성과급 {fmt(history.averageBonus)}</p>
      <CheckField label="급여 증가율을 미래 자산의 기본 가정으로 반영" checked={useGrowth} onChange={setUseGrowth} />
      {useGrowth && <DecimalField label="예측에 쓸 연 급여 증가율" min={-99} max={100} value={growthValue}
        onChange={value => { setGrowthEdited(true); setGrowth(value) }} hint="과거 참고값을 수정할 수 있어요." />}
      <CheckField label="서류 종류·기간·금액과 반영할 값을 확인했습니다" checked={accept} onChange={setAccept} />
      <button className="button primary" type="button" disabled={!accept} onClick={apply}>확인한 재무정보 반영</button>
    </>}
    {error && <p role="alert" className="notice">{error}</p>}
  </section>
}
