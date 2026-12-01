import { useEffect, useMemo, useRef, useState } from 'react'
import { MapPin, Search } from 'lucide-react'
import { SelectField, TextField, thisMonth } from '../components/FinanceFields'
import { completePropertyMonth, contractMonths, nextPropertyQuery, normalizedName, propertyAreas, tenureMatches, tradeGroup } from '../domain/propertyMarket'
import type { OfficialTrade, PropertyKind, PropertyQuery, PropertyTenure } from '../domain/propertyMarket'
import { districts, provinces, searchRegions } from '../domain/propertyRegions'
import { money } from '../lib/format'
import { cachePropertyPage, configuredPropertyEndpoint, fetchPropertyPage, PropertyApiError, queryKey, readPropertyCache } from '../lib/propertyApi'
import PropertyDetails from './PropertyDetails'
import { estimateOwnedPrice } from '../engines/ownedProperty'
import type { MarketEstimate, OwnedPropertySeed, PropertyLocation } from '../domain/ownedProperty'
import './property-market.css'

const periods = [[1, '1개월'], [3, '3개월'], [6, '6개월'], [12, '1년']] as const
const tenures = [['trade', '매매'], ['jeonse', '전세'], ['monthly', '월세']] as const
const resultCount = 16
const batchLimit = 12
const monthLabel = (month: string) => `${month.slice(0, 4)}-${month.slice(4)}`
type MarketView = { region: string; neighborhood: string; quick: string; tenure: PropertyTenure; end: string; period: number }
let lastRequest = 0
const wait = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms))

async function requestPage(endpoint: string, query: PropertyQuery, signal: AbortSignal) {
  const delay = Math.max(0, lastRequest + 1300 - Date.now())
  if (delay) await wait(delay)
  if (signal.aborted) return null
  lastRequest = Date.now()
  return fetchPropertyPage(endpoint, query)
}

function restoreView(): MarketView {
  const cache = readPropertyCache()
  const last = cache.pages[0]
  const fallback: MarketView = {
    region: districts.some(d => d.code === last?.region) ? last!.region : '11680',
    neighborhood: '', quick: cache.area, tenure: last?.kind === 'rent' ? 'jeonse' : 'trade',
    end: monthLabel(contractMonths(thisMonth(), 2)[1]), period: 1,
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem('aftr:property-view:v1') ?? 'null')
    return saved && districts.some(d => d.code === saved.region) && tenures.some(([id]) => id === saved.tenure)
      && periods.some(([value]) => value === saved.period) && /^\d{4}-(0[1-9]|1[0-2])$/.test(saved.end)
      ? { ...fallback, ...saved } : fallback
  } catch { return fallback }
}

export default function OfficialPropertyPanel({ onSave, onOwn, valuationFor, onValuation }: {
  onSave?: (rows: OfficialTrade[], address: string) => boolean
  onOwn?: (seed: OwnedPropertySeed) => void
  valuationFor?: { location: PropertyLocation; area: number }
  onValuation?: (estimate: MarketEstimate) => void
}) {
  const endpoint = configuredPropertyEndpoint()
  const [view, setView] = useState(() => valuationFor ? {
    region: valuationFor.location.region, neighborhood: valuationFor.location.neighborhood, quick: '',
    tenure: 'trade' as const, end: monthLabel(contractMonths(thisMonth(), 2)[1]), period: 3,
  } : restoreView())
  const district = districts.find(item => item.code === view.region)!
  const [province, setProvince] = useState(district.province)
  const [location, setLocation] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(true)
  const [name, setName] = useState('')
  const [area, setArea] = useState('')
  const [floor, setFloor] = useState('')
  const [group, setGroup] = useState('')
  const [shown, setShown] = useState(resultCount)
  const [pages, setPages] = useState(() => readPropertyCache().pages)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [saved, setSaved] = useState('')
  const loader = useRef<AbortController | null>(null)
  const districtPages = useMemo(() => pages.filter(page => page.region === view.region), [pages, view.region])
  const monthKeys = contractMonths(view.end, view.period)
  const kind: PropertyKind = view.tenure === 'trade' ? 'trade' : 'rent'
  const marketPages = districtPages.filter(page => page.kind === kind && monthKeys.includes(page.month))
  const missing = nextPropertyQuery(districtPages, kind, view.region, monthKeys)
  const quick = propertyAreas.find(item => item.label === view.quick && item.region === view.region)
  const locationMatches = useMemo(() => searchRegions(location), [location])
  const loadedMonths = new Set(marketPages.map(page => page.month)).size
  const completedMonths = monthKeys.filter(month => completePropertyMonth(marketPages.filter(page => page.month === month))).length
  const allRows = marketPages.flatMap(page => page.rows).filter(row => tenureMatches(row, view.tenure)
    && (!view.neighborhood || row.neighborhood === view.neighborhood)
    && (!quick || view.neighborhood || quick.neighborhoods.includes(row.neighborhood)))
  const filtered = allRows.filter(row => normalizedName(row.name).includes(normalizedName(name))
    && (!area || row.area === Number(area)) && (!floor || row.floor === Number(floor)))
    .sort((a, b) => b.date.localeCompare(a.date))
  const selected = group ? filtered.find(row => tradeGroup(row) === group) : undefined

  useEffect(() => () => { loader.current?.abort(); loader.current = null }, [])

  function edit(patch: Partial<MarketView>) {
    setView(current => ({ ...current, ...patch }))
    setFailure('')
    setGroup('')
    setSaved('')
    setShown(resultCount)
  }

  function selectDistrict(code: string, neighborhood = '', quickLabel = '') {
    const item = districts.find(candidate => candidate.code === code)
    if (!item) return
    setProvince(item.province)
    setLocation('')
    edit({ region: code, neighborhood, quick: quickLabel })
  }

  async function load(refresh = false) {
    if (!endpoint || loader.current || !monthKeys.length || view.end > thisMonth()) return
    if (!valuationFor) {
      try { sessionStorage.setItem('aftr:property-view:v1', JSON.stringify(view)) } catch { /* Optional browser preference. */ }
    }
    const controller = new AbortController()
    loader.current = controller
    setBusy(true)
    setFailure('')
    const requested = new Set<string>()
    let retried = false
    let collected = pages
    try {
      for (let i = 0; i < (refresh ? 1 : batchLimit); i++) {
        const query = refresh ? { kind, region: view.region, month: monthKeys[0], page: 1 }
          : nextPropertyQuery(collected, kind, view.region, monthKeys)
        if (!query || controller.signal.aborted) break
        const key = queryKey(query)
        if (requested.has(key)) {
          setFailure('조회 도중 공개 자료가 갱신됐습니다. 최근 자료를 갱신한 뒤 다시 불러오세요.')
          break
        }
        requested.add(key)
        const data = await requestPage(endpoint, query, controller.signal).catch(async error => {
          // Brief contention on the shared service can be retried once; daily limits stop the batch.
          if (retried || refresh || !(error instanceof PropertyApiError) || error.status !== 429
            || error.retryAfter < 1 || error.retryAfter > 3) throw error
          retried = true
          await wait(error.retryAfter * 1000 + 300)
          return requestPage(endpoint, query, controller.signal)
        })
        if (!data || controller.signal.aborted) break
        cachePropertyPage(data, view.quick, readPropertyCache().pages)
        collected = [data, ...collected.filter(page => queryKey(page) !== key && (
          query.page !== 1 || page.region !== query.region || page.month !== query.month
          || page.kind !== query.kind || page.totalCount === data.totalCount))]
        setPages(collected)
        setFiltersOpen(false)
      }
    } catch (error) {
      if (!controller.signal.aborted) setFailure(error instanceof PropertyApiError && error.status === 429
        ? '요청이 많습니다. 잠시 후 계속 불러올 수 있습니다.'
        : '거래 자료를 더 가져오지 못했습니다. 잠시 후 다시 시도하세요.')
    } finally {
      if (loader.current === controller) { loader.current = null; setBusy(false) }
    }
  }

  const range = monthKeys.length ? `${monthLabel(monthKeys.at(-1)!)}${monthKeys.length > 1 ? ` ~ ${monthLabel(monthKeys[0])}` : ''}` : ''
  const regionLabel = view.quick || [district.province, district.label].join(' ')
  if (valuationFor) {
    const estimate = estimateOwnedPrice(valuationFor.location, valuationFor.area, districtPages, monthKeys)
    return <div className="market-workspace">
      <p>{valuationFor.location.name} · {valuationFor.area}㎡</p>
      <fieldset className="market-controls" disabled={busy}>
        <SelectField label="비교 계약 기간" value={String(view.period)} onChange={period => edit({ period: Number(period) })}>{periods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
        <TextField label="비교 기준 계약 월" type="month" value={view.end} onChange={end => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(end) && end <= thisMonth()) edit({ end }) }} />
        <div className="button-row"><button type="button" className="button primary" disabled={!endpoint || !missing} onClick={() => void load()}>{loadedMonths ? '누락 거래 더 불러오기' : '실거래 조회'}</button>
          <button type="button" className="button secondary" disabled={!endpoint || !marketPages.length} onClick={() => void load(true)}>최근 자료 갱신</button></div>
      </fieldset>
      {busy && <button type="button" className="button secondary" onClick={() => loader.current?.abort()}>불러오기 중지</button>}
      {failure && <p className="notice" role="alert">{failure}</p>}
      {!endpoint && <p className="notice">공식 실거래 조회를 사용할 수 없습니다. 현재 시세를 직접 입력할 수 있습니다.</p>}
      <p className="small-note">{range} · 전체 조회 {completedMonths}/{monthKeys.length}개월</p>
      {estimate ? <>
        <p className="input-summary">추정 시세 <strong>{money(estimate.price)}</strong></p>
        <p className="small-note">{estimate.method === 'exact' ? '동일 전용면적 거래 중앙값' : '유사 면적(±5%)의 ㎡당 가격 중앙값을 해당 면적으로 환산'} · {estimate.samples}건 · 최근 계약 {estimate.latestTrade}{estimate.partial && ' · 일부 거래만 포함'}</p>
        <button type="button" className="button primary" onClick={() => onValuation?.(estimate)}>이 추정 시세 적용</button>
      </> : <p className="small-note">같은 단지의 유효 매매 자료가 필요합니다. 비교 기간을 늘리거나 직접 시세를 입력하세요.</p>}
    </div>
  }
  return <section className="market-workspace" aria-label="아파트 실거래 탐색">
    <div className="panel editor-panel market-search">
      <div className="market-intro"><span className="eyebrow">APARTMENT MARKET</span><h2>어디의 아파트가 궁금하세요?</h2>
        <p>지역을 고르고 실제 계약 가격을 살펴보세요.</p></div>
      <fieldset className="market-controls" disabled={busy}>
        <div className="segmented market-tenure" role="group" aria-label="거래 유형">
          {tenures.map(([id, label]) => <button type="button" key={id} className={view.tenure === id ? 'selected' : ''}
            aria-pressed={view.tenure === id} onClick={() => edit({ tenure: id })}>{label}</button>)}
        </div>
        {filtersOpen ? <div className="market-location">
          <div className="market-region-search">
            <TextField label="지역명 검색" value={location} onChange={setLocation} required={false} placeholder="예: 서울 강남, 대치동" />
            {location.trim() && <ul className="market-region-matches" aria-label="지역 검색 결과">
              {locationMatches.length ? locationMatches.map(({ district: item, neighborhood }) => <li key={`${item.code}/${neighborhood}`}>
                <button type="button" className="text-button" onClick={() => selectDistrict(item.code, neighborhood)}>{item.province} {item.label}{neighborhood && ` ${neighborhood}`}</button>
              </li>) : <li className="small-note">일치하는 지역이 없습니다.</li>}
            </ul>}
          </div>
          <div className="market-selects">
            <SelectField label="시·도" value={province} onChange={value => {
              const item = districts.find(candidate => candidate.province === value)
              if (item) selectDistrict(item.code)
            }}>{provinces.map(item => <option key={item}>{item}</option>)}</SelectField>
            <SelectField label="시·군·구" value={view.region} onChange={value => selectDistrict(value)}>
              {districts.filter(item => item.province === province).map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
            </SelectField>
            <SelectField label="법정동" value={view.neighborhood} onChange={value => edit({ neighborhood: value, quick: '' })}>
              <option value="">전체</option>
              {district.neighborhoods.map(item => <option key={item}>{item}</option>)}
            </SelectField>
          </div>
        </div> : <button type="button" className="button secondary market-selected-region" onClick={() => setFiltersOpen(true)}>
          <MapPin size={15} aria-hidden="true" />{regionLabel}{view.neighborhood && ` ${view.neighborhood}`} · 지역 수정
        </button>}
        <div className="market-quick" role="group" aria-label="빠른 지역 선택">
          <span>빠른 선택</span>
          {propertyAreas.map(item => <button type="button" className="button secondary" key={item.label}
            aria-pressed={view.quick === item.label} onClick={() => selectDistrict(item.region, '', item.label)}>{item.label}</button>)}
        </div>
        <div className="market-period">
          <div className="segmented" role="group" aria-label="최근 계약 기간">
            {periods.map(([value, label]) => <button type="button" key={value} aria-pressed={view.period === value}
              className={view.period === value ? 'selected' : ''} onClick={() => edit({ period: value })}>{label}</button>)}
          </div>
          <details className="market-month"><summary>기준 월 변경</summary><TextField label="기준 계약 월" type="month" value={view.end}
            onChange={value => { if (/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(value) && value <= thisMonth()) edit({ end: value }) }} /></details>
          <button type="button" className="button primary" disabled={!endpoint} onClick={() => void load()}><Search size={16} />거래 조회</button>
        </div>
      </fieldset>
      <p className="small-note market-range"><MapPin size={14} aria-hidden="true" />{regionLabel}{view.neighborhood && ` ${view.neighborhood}`} · {range} 계약</p>
    </div>

    <section className="panel editor-panel market-results">
      <div className="inline-heading"><div><h2>아파트 거래 내역</h2><p className="small-note" aria-live="polite">{busy ? '거래를 불러오는 중 · 확인한 자료부터 보여드려요.' : marketPages.length ? `${filtered.length.toLocaleString('ko-KR')}건 표시 · ${completedMonths}/${monthKeys.length}개월 전체 조회` : '조회하면 이곳에 거래가 표시됩니다.'}</p></div>
        {busy && <button type="button" className="button secondary" onClick={() => loader.current?.abort()}>불러오기 중지</button>}
      </div>
      {!endpoint && <p className="notice">현재 공식 실거래 조회를 사용할 수 없습니다. 관심 아파트의 수동 입력과 CSV는 이용할 수 있습니다.</p>}
      {failure && <p className="notice" role="alert">{failure}{marketPages.length > 0 && ' 이전 조회 결과는 유지됩니다.'}</p>}
      <div className="market-filter">
        <TextField label="아파트 단지명 검색" value={name} required={false} placeholder="예: 세곡푸르지오" onChange={value => { setName(value); setShown(resultCount) }} />
        <details><summary>면적·층 필터</summary><div className="form-grid">
          <TextField label="전용면적 (㎡, 정확히 일치)" required={false} value={area} onChange={value => { setArea(value); setShown(resultCount) }} />
          <TextField label="층 (정확히 일치)" required={false} value={floor} onChange={value => { setFloor(value); setShown(resultCount) }} />
        </div></details>
      </div>
       {selected && <PropertyDetails selected={selected} tenure={view.tenure} pages={districtPages} months={monthKeys} onSave={rows => {
         setSaved(onSave?.(rows, `${district.name} ${selected.neighborhood} ${selected.lot}`)
           ? '관심 아파트에 저장했습니다. 주택 구매 시뮬레이션에서 이 가격을 사용할 수 있습니다.' : '관심 아파트를 저장하지 못했습니다.')
       }} onOwn={onOwn ? () => {
         const location = { region: view.region, neighborhood: selected.neighborhood, lot: selected.lot, name: selected.name }
         onOwn({ location, address: `${district.name} ${selected.neighborhood} ${selected.lot}`, area: selected.area,
           estimate: estimateOwnedPrice(location, selected.area, districtPages, monthKeys) })
       } : undefined} />}
      {saved && <p className="small-note" role="status">{saved}</p>}
      {filtered.length > 0 && <ul className="market-transactions">{filtered.slice(0, shown).map((row, index) => {
        const key = tradeGroup(row)
        return <li key={`${row.date}:${index}`} className="market-transaction">
          <div>{key ? <button type="button" className="text-button market-apartment" aria-pressed={key === group}
            onClick={event => {
              setGroup(key); setSaved('')
              event.currentTarget.closest('.market-results')?.scrollIntoView({ block: 'start' })
            }}>{row.name}</button> : <strong>{row.name}</strong>}
            <p>{row.neighborhood} {row.lot} · {row.area}㎡ · {row.floor === null ? '층 미제공' : `${row.floor}층`}</p></div>
          <div><strong>{view.tenure === 'monthly' ? `${money(row.monthlyRent)}/월` : money(row.price)}</strong>
            {view.tenure !== 'trade' && <p>보증금 {money(row.price)}</p>}
            <p>{row.date}{row.cancelled && <span className="negative"> · 취소 거래</span>}</p></div>
        </li>
      })}</ul>}
      {marketPages.length > 0 && !filtered.length && <p className="empty-copy">{missing ? '지금까지 불러온 자료에 일치하는 거래가 없습니다.' : '이 지역과 기간에 조건이 일치하는 거래가 없습니다.'}</p>}
      {marketPages.length > 0 && <div className="button-row">
        {filtered.length > shown && <button type="button" className="button secondary" onClick={() => setShown(value => value + resultCount)}>목록 더 보기</button>}
        {missing && <button type="button" className="button secondary" disabled={busy || !endpoint} onClick={() => void load()}>거래 더 불러오기</button>}
        <button type="button" className="text-button" disabled={busy || !endpoint} onClick={() => void load(true)}>최근 자료 갱신</button>
      </div>}
      {loadedMonths > 0 && missing && <p className="small-note">일부 자료를 불러왔습니다. 목록에 없는 단지도 ‘거래 더 불러오기’로 찾을 수 있습니다.</p>}
      <p className="small-note">출처: 국토교통부 실거래가 공개자료 · 신고·정정·취소에 따라 변동될 수 있습니다.</p>
    </section>
  </section>
}
