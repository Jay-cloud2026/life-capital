import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { Download, Plus, Trash2, Upload } from 'lucide-react'
import type { UserData } from '../domain/types'
import type { Apartment, HousingSettings } from '../domain/housing'
import type { SimulationData } from '../domain/simulation'
import { housingBudget, latestPrice, priceAt } from '../engines/housing'
import { projectCurrent } from '../engines/projection'
import { money } from '../lib/format'
import { CSV_HEADER, importPropertyCsv } from '../storage/propertyCsv'
import { Modal } from '../components/Modal'
import { DecimalField, MoneyField, newId, PrivacyCover, SelectField, TextField, thisMonth } from '../components/FinanceFields'
const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
const HousingStrategiesPanel = lazy(() => import('./HousingStrategiesPanel'))
const OfficialPropertyPanel = lazy(() => import('./OfficialPropertyPanel'))
const PropertyTaxPanel = lazy(() => import('./PropertyTaxPanel'))
const CapitalGainsPanel = lazy(() => import('./CapitalGainsPanel'))
type Draft = { id: string; name: string; address: string; area: number | null; price: number | null; date: string; source: string }

export default function RealEstatePage({ user, mode, hidden, onChange }: { user: UserData; mode: 'market' | 'apartments' | 'housing'; hidden: boolean; onChange: (value: SimulationData) => boolean }) {
  const sim = user.simulation; const housing = sim.housing; const settings = housing.settings
  const [draft, setDraft] = useState<Draft | null>(null)
  const [selected, setSelected] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const apartment = housing.apartments.find(a => a.id === selected) ?? housing.apartments[0]
  const projection = useMemo(() => projectCurrent(user), [user])
  const comparison = apartment ? projection.rows.map(r => {
    const price = priceAt(apartment, r.month, apartment.baseGrowth)
    const budget = price === null ? null : housingBudget(settings, r.housingEquity, r.income, r.expenses, price)
    return { row: r, price, budget }
  }) : []
  const firstPossible = comparison.find(c => c.budget?.feasible)
  const fmt = (value: number | null) => money(value, hidden)
  const setHousing = (patch: Partial<typeof housing>) => onChange({ ...sim, housing: { ...housing, ...patch } })
  const setSetting = (patch: Partial<HousingSettings>) => setHousing({ settings: { ...settings, ...patch } })
  function add() { setError(''); setDraft({ id: newId(), name: '', address: '', area: null, price: null, date: `${thisMonth()}-01`, source: '사용자 입력' }) }
  async function importCsv(input?: File) {
    if (!input) return
    try {
      if (input.size > 2_000_000) throw new Error('CSV는 2MB 이하만 지원합니다.')
      const apartments = importPropertyCsv(await input.text(), housing.apartments)
      if (setHousing({ apartments })) setError('')
    } catch (e) { setError(e instanceof Error ? e.message : 'CSV를 읽을 수 없습니다.') }
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <div className="notice">공식 시세 API 미연결 · 현재 가격은 사용자 입력/CSV입니다. 실제 시세를 자동 제공하지 않으며, 가격 상승률은 통계 예측이 아닌 사용자 시나리오입니다.</div>
    {mode === 'market' && <section className="panel editor-panel"><h2>데이터 연결 상태</h2><p className="small-note">2026-11-26 공식 공공데이터포털에서 매매 상세·전월세 API의 존재, 무료/XML/REST, 서비스키 인증과 지역코드·계약월 조회 방식을 확인했습니다. 계정별 호출 한도는 인증 후 추가 확인이 필요합니다.</p><div className="button-row"><a className="button secondary" href="https://www.data.go.kr/data/15126468/openapi.do" target="_blank" rel="noreferrer">국토교통부 매매 상세 API</a><a className="button secondary" href="https://www.data.go.kr/data/15126474/openapi.do" target="_blank" rel="noreferrer">국토교통부 전월세 API</a></div><p className="small-note">API 연결에는 서비스키와 서버/서버리스 프록시가 필요합니다. 키를 브라우저·공개 저장소에 저장하지 않습니다. 거래량·가격지수·입주 물량·개발 계획은 확보된 데이터가 없어 표시하지 않습니다.</p></section>}
    {mode === 'market' && <Suspense fallback={<p>공식 자료 조회기 불러오는 중…</p>}><OfficialPropertyPanel /></Suspense>}
    {mode === 'housing' && <Suspense fallback={<p>취득세 계산기 불러오는 중…</p>}><PropertyTaxPanel /></Suspense>}
    {mode === 'housing' && <Suspense fallback={<p>양도세 계산기 불러오는 중…</p>}><CapitalGainsPanel /></Suspense>}
    {mode !== 'housing' && <section className="panel editor-panel"><div className="inline-heading"><h2>관심 단지 · 전용면적별 기록</h2><div className="button-row no-margin"><button className="button secondary" onClick={() => { const url = URL.createObjectURL(new Blob([CSV_HEADER], { type: 'text/csv' })); const a = document.createElement('a'); a.href = url; a.download = 'apartment-template.csv'; a.click(); URL.revokeObjectURL(url) }}><Download size={14} />CSV 양식</button><button className="button secondary" onClick={() => file.current?.click()}><Upload size={14} />CSV 불러오기</button><button className="button primary" onClick={add}><Plus size={14} />단지·가격 등록</button></div></div>
      <input hidden ref={file} aria-label="아파트 CSV 파일" type="file" accept=".csv,text/csv" onChange={e => { void importCsv(e.target.files?.[0]); e.target.value = '' }} />
      <TextField label="등록 단지 검색" value={search} onChange={setSearch} required={false} />
      <p className="small-note">CSV 가격은 원 단위이며 면적별로 분리합니다. 동일 자료 재가져오기는 중복을 제거하고 취소 자료는 가격 기준에서 제외합니다.</p>
      {housing.apartments.filter(a => `${a.name} ${a.address}`.includes(search)).map(a => {
        const latest = latestPrice(a); const valid = a.prices.filter(p => !p.cancelled)
        return <article className="property-row" key={a.id}><div><button className="text-button" onClick={() => setSelected(a.id)}>{a.name} · {a.area}㎡</button><p>{a.address || '주소 미입력'} · {a.dataKind === 'csv' ? 'CSV 입력' : '사용자 입력'}</p><p>기준일 {latest?.date ?? '유효 가격 없음'} · 갱신 {new Date(a.updatedAt).toLocaleDateString('ko-KR')} · {valid.length}건{valid.length < 3 ? ' · 데이터 부족' : ''}</p><p>출처: {latest?.source ?? '없음'}</p></div><strong>{fmt(latest?.price ?? null)}</strong><button className="icon-button" aria-label={`${a.name} ${a.area}제곱미터 삭제`} onClick={() => setRemoving(a.id)}><Trash2 size={14} /></button></article>
      })}
      {!housing.apartments.length && <p className="empty-copy">등록된 단지가 없습니다. 임의의 실거래가를 생성하지 않습니다.</p>}
    </section>}
    {apartment && <section className="panel editor-panel"><SelectField label="분석할 단지 및 전용면적" value={apartment.id} onChange={setSelected}>{housing.apartments.map(a => <option value={a.id} key={a.id}>{a.name} · {a.area}㎡</option>)}</SelectField><h2>미래 가격 범위</h2><div className="form-grid">{(['lowGrowth', 'baseGrowth', 'highGrowth'] as const).map((key, i) => <DecimalField key={key} label={`${['보수적', '중립적', '낙관적'][i]} 연 가격 상승률`} min={-99} value={apartment[key]} onChange={v => setHousing({ apartments: housing.apartments.map(a => a.id === apartment.id ? { ...a, [key]: v } : a) })} />)}</div><div className="balance-milestones">{[1, 3, 5, 10, 20].map(year => <div key={year}><span>{year}년 뒤 중립 가격</span><strong>{fmt(latestPrice(apartment) && apartment.baseGrowth !== null ? latestPrice(apartment)!.price * (1 + apartment.baseGrowth / 100) ** year : null)}</strong></div>)}</div><p className="small-note">최신 유효 입력 기준일부터의 단순 복리입니다. 과거 상승률이 미래에도 유지된다는 보장은 없습니다. AI·통계 모델이 아닙니다.</p></section>}
    {mode === 'housing' && <>
      <section className="panel editor-panel"><h2>대출·비용 가정 (직접 입력)</h2><p className="small-note">규제는 자동 적용하지 않습니다. LTV·DSR·DTI와 스트레스 금리를 변경 가능한 사용자 가정으로 계산하며 금융기관 승인 한도가 아닙니다.</p><div className="projection-config">
        <MoneyField label="대출 심사 가정 연 세전 소득" value={settings.annualIncome} onChange={v => setSetting({ annualIncome: v })} />
        {(['ltv', 'dsr', 'dti', 'annualRate', 'stressRateAdd', 'acquisitionPercent', 'brokerPercent', 'liquidationCostPercent'] as const).map((key, i) => <DecimalField key={key} label={['LTV 가정', 'DSR 가정', 'DTI 가정', '주택대출 연 금리', '스트레스 금리 가산', '취득세 가정률', '중개 비용률', '금융자산 현금화 비용률'][i]} max={key === 'brokerPercent' ? 10 : 100} value={settings[key]} onChange={v => setSetting({ [key]: v })} />)}
        <DecimalField label="주택대출 기간" max={600} min={1} unit="개월" value={settings.months} onChange={v => { if (v !== null && Number.isInteger(v)) setSetting({ months: v }) }} />
        {(['annualExistingService', 'annualExistingMortgageService', 'annualOtherDebtInterest', 'fixedCosts', 'reserve'] as const).map((key, i) => <MoneyField key={key} label={['기존 전체 대출 연 원리금', '기존 주담대 연 원리금', '기타 대출 연 이자', '등기·이사·인테리어 등 고정 비용', '매수 후 유지할 비상금'][i]} value={settings[key]} onChange={v => setSetting({ [key]: v })} />)}
        <TextField label="규제 가정 기준일" type="date" value={settings.ruleAsOf} onChange={v => setSetting({ ruleAsOf: v })} /><TextField label="규제 가정 출처" value={settings.ruleSource} onChange={v => setSetting({ ruleSource: v })} />
      </div><p className="small-note">DSR: 연 소득×가정 비율−기존 전체 원리금. DTI: 연 소득×가정 비율−기존 주담대 원리금−기타 대출 이자. 신규 원리금은 스트레스 금리·원리금균등으로 역산하고 실제 현금흐름 한도를 추가 적용합니다. 기존 부채 상환액은 미래에도 입력한 값으로 유지하는 가정입니다.</p></section>
      {projection.errors.map(e => <div className="notice" key={e}>{e}</div>)}
      <section className="panel editor-panel"><h2>내 자산 vs 관심 아파트</h2><p className="small-note">기초 연금·보유 부동산을 자기자본에 포함하지 않습니다. 미래 자산 계산이 완료된 월에 대해서만 비교합니다.</p>{comparison.some(c => c.budget) ? <><div className="loan-highlights"><div><span>월말 구매 조건 첫 충족</span><strong>{firstPossible?.row.month ?? '계산 구간 내 미충족'}</strong></div><div><span>해당 시점 예상 필요 대출</span><strong>{fmt(firstPossible?.budget?.loanNeeded ?? null)}</strong></div><div><span>예상 신규 월 상환액</span><strong>{fmt(firstPossible?.budget?.monthlyPayment ?? null)}</strong></div></div><div className="projection-chart"><Suspense fallback={<div className="chart-loading">구매 예산 비교 중…</div>}><ScenarioChart series={[
        { id: 'budget', name: '구매 가능 예산 (가정)', rows: comparison.filter(c => c.budget).map(c => ({ month: c.row.month, netWorth: c.budget!.budget })) },
        ...(['lowGrowth', 'baseGrowth', 'highGrowth'] as const).map((key, i) => ({ id: key, name: `${['보수적', '중립적', '낙관적'][i]} 아파트 가격`, rows: comparison.flatMap(c => { const price = priceAt(apartment!, c.row.month, apartment![key]); return price === null ? [] : [{ month: c.row.month, netWorth: price }] }) })),
      ]} /></Suspense></div></> : <p className="empty-copy">관심 아파트·상승률·대출·비용 가정과 미래 자산 입력을 갖추면 비교합니다.</p>}<p className="small-note">현금화 비용·취득 및 거래 비용·비상금·LTV·소득 한도·월 상환능력을 함께 확인합니다. 단순 가격 교차를 승인이나 확정 구매 시점으로 표시하지 않습니다. 아래 주거 전략은 직접 입력한 가격·세금·대출 조건으로 가상 매수/매도/보증금 거래를 계산합니다.</p></section>
      <Suspense fallback={<div className="chart-loading">주거 거래 편집기 불러오는 중…</div>}><HousingStrategiesPanel user={user} onChange={onChange} /></Suspense>
    </>}
    {error && <div className="notice" role="alert">{error}</div>}
    {draft && <Modal title="단지·전용면적별 가격 입력" onClose={() => setDraft(null)}><form onSubmit={e => { e.preventDefault(); if (draft.area === null || draft.price === null) return; const found = housing.apartments.find(a => a.name === draft.name && a.address === draft.address && a.area === draft.area); const point = { id: newId(), date: draft.date, price: draft.price, source: draft.source, cancelled: false }; const entry: Apartment = found ? { ...found, prices: [...found.prices, point], updatedAt: new Date().toISOString() } : { id: draft.id, name: draft.name, address: draft.address, area: draft.area, updatedAt: new Date().toISOString(), dataKind: 'user', prices: [point], lowGrowth: null, baseGrowth: null, highGrowth: null }; if (setHousing({ apartments: found ? housing.apartments.map(a => a.id === found.id ? entry : a) : [...housing.apartments, entry] })) { setSelected(entry.id); setDraft(null) } }}><div className="form-body"><TextField label="아파트 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} /><label className="field"><span>주소 (선택)</span><input aria-label="아파트 주소" maxLength={200} value={draft.address} onChange={e => setDraft({ ...draft, address: e.target.value })} /></label><DecimalField label="전용면적" unit="㎡" min={0.01} max={500} value={draft.area} onChange={area => setDraft({ ...draft, area })} /><MoneyField label="직접 확인한 가격" value={draft.price} onChange={price => setDraft({ ...draft, price })} /><TextField label="가격 기준일" type="date" value={draft.date} onChange={date => setDraft({ ...draft, date })} /><TextField label="가격 자료 출처" value={draft.source} onChange={source => setDraft({ ...draft, source })} /></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button type="submit" className="button primary" disabled={draft.area === null || draft.price === null}>단지·가격 저장</button></div></form></Modal>}
    {removing && <Modal title="이 단지·면적 기록을 삭제할까요?" onClose={() => setRemoving(null)}><div className="form-body"><p>해당 면적의 가격 기록도 삭제됩니다. 다른 면적과 금융정보는 유지됩니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setRemoving(null)}>취소</button><button className="button danger" onClick={() => { if (setHousing({ apartments: housing.apartments.filter(a => a.id !== removing) })) setRemoving(null) }}>단지 삭제 실행</button></div></Modal>}
  </div>
}
