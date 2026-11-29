import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import type { UserData } from '../domain/types'
import { parseBackup } from '../storage/store'
import { projectHousehold } from '../engines/household'
import { CheckField, FinanceMetric } from '../components/FinanceFields'
const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
const PooledHouseholdPanel = lazy(() => import('./PooledHouseholdPanel'))

export default function HouseholdPanel({ user }: { user: UserData }) {
  const [partner, setPartner] = useState<UserData | null>(null)
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const importSequence = useRef(0)
  const projection = useMemo(() => partner ? projectHousehold(user, partner) : null, [user, partner])
  return <section className="panel editor-panel"><h2>배우자 합산 · 별도 지갑 가구 비교</h2>
    <p className="notice">동의받은 배우자의 AFTR. 일반 JSON 백업을 이 화면에서만 불러옵니다. 이전 서비스의 백업도 호환됩니다. 현재 사용자·실제 자산·저장된 백업을 덮어쓰지 않고 서버로 전송하지 않습니다. 화면을 떠나면 배우자 정보가 제거됩니다. 암호화 백업은 여기서 지원하지 않습니다.</p>
    <CheckField label="배우자의 동의를 받았고 공동 자산·공동 생활비를 두 사람에게 중복 기록하지 않았습니다" checked={consent} onChange={v => { setConsent(v); if (!v) { importSequence.current++; setPartner(null) } }} />
    <input hidden ref={file} type="file" accept=".json,application/json" aria-label="배우자 비교용 JSON 백업" onChange={async e => {
      const selected = e.target.files?.[0]; e.target.value = ''
      if (!selected || !consent) return
      const sequence = ++importSequence.current
      setError('')
      try {
        if (selected.size > 5_000_000) throw new Error()
        const value = parseBackup(await selected.text()).user
        if (sequence === importSequence.current) setPartner(value)
      } catch { if (sequence === importSequence.current) setError('유효한 일반 JSON 백업(5MB 이하)을 선택하세요. 기존 정보는 유지했습니다.') }
    }} />
    <div className="button-row"><button className="button primary" disabled={!consent} onClick={() => file.current?.click()}>배우자 비교용 백업 불러오기</button>{partner && <button className="button secondary" onClick={() => { importSequence.current++; setPartner(null) }}>배우자 비교 정보 제거</button>}</div>
    {error && <p className="notice" role="alert">{error}</p>}
    {projection?.errors.map(e => <p className="notice" key={e}>{e}</p>)}
    {projection?.rows.length ? <><div className="finance-results compact-results"><FinanceMetric label="공통 완료 구간말 가구 순자산" value={projection.rows.at(-1)!.netWorth} hidden={false} /><FinanceMetric label="공통 완료 구간말 가구 현금" value={projection.rows.at(-1)!.cash} hidden={false} /><FinanceMetric label="공통 완료 구간말 가구 부채" value={projection.rows.at(-1)!.debt} hidden={false} /></div>
      <p className="small-note">{projection.rows.at(-1)!.month}까지 {projection.rows.length}개월 합산. 본인 현금 부족: {projection.primary?.failure?.month ?? '없음'}, 배우자 현금 부족: {projection.partner?.failure?.month ?? '없음'}.</p>
      <div className="projection-chart"><Suspense fallback={<p>가구 차트 불러오는 중…</p>}><ScenarioChart series={[{ id: 'household', name: '가구 합산 순자산', rows: projection.rows }, { id: 'primary', name: '본인 순자산', rows: projection.primary?.rows ?? [] }, { id: 'partner', name: '배우자 순자산', rows: projection.partner?.rows ?? [] }]} /></Suspense></div></> : null}
    <p className="small-note">각자 중앙 엔진으로 계산한 후 공통으로 완료한 월만 합산합니다. 상대방의 현금을 자동 이체해 부족액을 메우지 않습니다. 부부간 대여·공동명의 지분·공동 대출은 사용자가 한 번만 반영해야 합니다. 세법상 부부 합산 과세나 가구 대출 한도 판정이 아닙니다.</p>
    {partner && <Suspense fallback={<p>공동 원장 도구 불러오는 중…</p>}><PooledHouseholdPanel key={importSequence.current} user={user} partner={partner} /></Suspense>}
  </section>
}
