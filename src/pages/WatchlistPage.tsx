import { useEffect, useRef, useState } from 'react'
import { Download, RefreshCw, Search, Trash2, Upload } from 'lucide-react'
import type { Apartment } from '../domain/housing'
import { contractMonths, normalizedName, observedTrades, priceChanges, summarizePrices } from '../domain/propertyMarket'
import type { ApartmentObservation, ApartmentReference, PropertyTenure } from '../domain/propertyMarket'
import type { OwnedPropertySeed } from '../domain/ownedProperty'
import type { AssetAccount } from '../domain/wealth'
import { priceLabels } from '../domain/propertyPrice'
import { planningPrices } from '../lib/planningPrices'
import { cacheFavoriteTrades, configuredPropertyEndpoint, loadPropertyBatch, propertyLoadError, readPropertyCache } from '../lib/propertyApi'
import { favoriteBatchNext, favoriteObservations, favoriteReference, favoriteSalePrice } from '../lib/propertyFavorites'
import { money } from '../lib/format'
import { CSV_HEADER, importPropertyCsv } from '../storage/propertyCsv'
import { Modal } from '../components/Modal'
import { DecimalField, MoneyField, TextField, newId, thisMonth } from '../components/FinanceFields'
import { AdvancedSettings } from '../components/SettingsEditor'
import PropertyDetails from './PropertyDetails'
import { PriceDetails } from './PropertyPricePanel'
import './property-market.css'

const tenures = [['trade', '매매'], ['jeonse', '전세'], ['monthly', '월세']] as const
const autoRefreshKey = 'aftr:watchlist-refresh:v1'
const sourceNames = { official: '공식 실거래 저장', csv: 'CSV 입력', user: '사용자 입력' }
const manualPrice = () => ({
  name: '', address: '', area: null as number | null, price: null as number | null,
  date: `${thisMonth()}-01`, source: '사용자 입력',
})

function observationState(observations: ApartmentObservation[], months: string[]) {
  const current = observations.filter(item => months.includes(item.month))
  const complete = current.filter(item => item.complete).length
  if (complete === months.length * 2) return current.some(item => item.rows.some(row => !row.cancelled))
    ? '최근 3개월 조회 완료' : '최근 3개월 일치하는 거래 없음'
  if (current.length) return '최근 3개월 일부 자료 · 추가 조회 가능'
  return observations.length ? '최근 기간 미조회 · 이전 자료 표시' : '아직 확인한 실거래 없음'
}

export default function WatchlistPage({ apartments, accounts, onChange, onMarket, onOwn, onHousing }: {
  apartments: Apartment[]
  accounts: AssetAccount[]
  onChange: (value: Apartment[]) => boolean
  onMarket: (apartment?: Apartment) => void
  onOwn: (seed: OwnedPropertySeed) => void
  onHousing: (apartment: Apartment, upgrade: boolean) => void
}) {
  const [cache, setCache] = useState(readPropertyCache)
  const [selected, setSelected] = useState('')
  const [tenure, setTenure] = useState<PropertyTenure>('trade')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [removing, setRemoving] = useState<Apartment | null>(null)
  const [manual, setManual] = useState<ReturnType<typeof manualPrice> | null>(null)
  const loader = useRef<AbortController | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const endpoint = configuredPropertyEndpoint()
  const months = contractMonths(thisMonth(), 3)
  const entries = apartments.map(apartment => {
    const reference = favoriteReference(apartment)
    const observations = favoriteObservations(reference, cache)
    return { apartment, reference, observations, sale: favoriteSalePrice(apartment, observations, true), prices: planningPrices(apartment, accounts, cache) }
  })
  const references = entries.flatMap(entry => entry.reference ?? [])
  const current = entries.find(entry => entry.apartment.id === selected)
  const found = entries.filter(entry => normalizedName(`${entry.apartment.name} ${entry.apartment.address}`).includes(normalizedName(search)))

  async function refresh(targets: ApartmentReference[], mode: 'auto' | 'refresh' | 'continue') {
    if (!endpoint || !targets.length || loader.current) return
    const controller = new AbortController()
    loader.current = controller
    setBusy(true)
    setError('')
    setMessage('')
    const regions = [...new Set(targets.map(target => target.region))]
    const next = favoriteBatchNext(regions, months, mode === 'refresh', Date.now())
    const before = readPropertyCache()
    // Keep already loaded pages during a long visit, even if some have left the shared disk cache.
    const pages = [...new Map([...cache.pages, ...before.pages].map(page => [`${page.kind}:${page.region}:${page.month}:${page.page}`, page])).values()]
    let latest = pages
    let fetched = 0
    try {
      await loadPropertyBatch({ endpoint, signal: controller.signal, pages, next, limit: mode === 'auto' ? 6 : undefined,
        onPage: (collected, page) => {
          latest = collected
          fetched++
          cacheFavoriteTrades(targets.filter(target => target.region === page.region), collected)
          setCache({ ...readPropertyCache(), pages: collected })
        },
      })
      if (!controller.signal.aborted) {
        const more = favoriteBatchNext(regions, months, false, Date.now())(latest, new Set())
        setMessage(more ? '일부 자료를 확인했습니다. 누락 자료는 이어서 조회할 수 있습니다.'
          : fetched ? '최신 공개 자료를 확인했습니다.' : '이미 확인한 최신 자료를 사용합니다.')
      }
    } catch (error) {
      if (!controller.signal.aborted) setError(`${propertyLoadError(error)} 이전에 확인한 자료는 계속 표시합니다.`)
    } finally {
      if (loader.current === controller) {
        loader.current = null
        setBusy(false)
      }
    }
  }

  useEffect(() => {
    // A bounded pass on entry, no periodic background polling. Delay one tick for Strict Mode remounts.
    const timer = window.setTimeout(() => {
      if (!endpoint || !references.length) return
      try {
        const prior = Number(sessionStorage.getItem(autoRefreshKey))
        if (prior && Date.now() - prior < 15 * 60 * 1000) return
        sessionStorage.setItem(autoRefreshKey, String(Date.now()))
      } catch { /* A browser without session storage can still use the cached pages. */ }
      void refresh(references, 'auto')
    }, 0)
    return () => { window.clearTimeout(timer); loader.current?.abort(); loader.current = null }
    // The automatic pass is only tied to opening the list, not to every new price.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function importCsv(source?: File) {
    if (!source) return
    try {
      if (source.size > 2_000_000) throw new Error('CSV는 2MB 이하만 지원합니다.')
      if (onChange(importPropertyCsv(await source.text(), apartments))) setError('')
    } catch (error) { setError(error instanceof Error ? error.message : 'CSV를 읽을 수 없습니다.') }
  }

  function saveManual() {
    if (!manual || manual.area === null || manual.price === 0) return
    const existing = apartments.find(item => item.name === manual.name && item.address === manual.address && item.area === manual.area)
    const points = manual.price === null ? [] : [{ id: newId(), date: manual.date, price: manual.price, source: manual.source, cancelled: false }]
    const entry: Apartment = existing ? {
      ...existing, prices: [...existing.prices, ...points], updatedAt: new Date().toISOString(),
    } : {
      id: newId(), name: manual.name, address: manual.address, area: manual.area,
      prices: points, updatedAt: new Date().toISOString(), dataKind: 'user',
      lowGrowth: null, baseGrowth: null, highGrowth: null,
    }
    if (!onChange(existing ? apartments.map(item => item.id === entry.id ? entry : item) : [...apartments, entry])) return
    setManual(null)
    setSelected(entry.id)
    setTenure('trade')
  }

  return <div className="finance-workspace watchlist">
    <section className="panel editor-panel">
      <div className="inline-heading"><div><h2>저장한 아파트</h2><p className="small-note">시장에서 하트를 누르면 단지와 면적이 저장됩니다. 같은 지역은 한 번에 조회하고, 확인한 실거래부터 표시합니다.</p></div>
        <div className="button-row no-margin">
          <button className="button secondary" type="button" onClick={() => onMarket()}><Search size={15} />아파트 찾기</button>
          <button className="button secondary" type="button" disabled={busy || !endpoint || !references.length} onClick={() => void refresh(references, 'refresh')}><RefreshCw size={15} />전체 새로고침</button>
        </div>
      </div>
      {apartments.length > 0 && <TextField label="등록 단지 검색" value={search} onChange={setSearch} required={false} />}
      {busy && <p className="small-note" role="status">매매·전월세 공개 자료를 확인하고 있습니다. 이전 자료를 먼저 보여드립니다.</p>}
      {!busy && message && <p className="small-note" role="status">{message}</p>}
      {busy && <button className="text-button" onClick={() => loader.current?.abort()}>조회 중지</button>}
      {!busy && endpoint && references.length > 0 && !!favoriteBatchNext(references.map(ref => ref.region), months, false, Date.now())(cache.pages, new Set()) &&
        <button className="text-button" onClick={() => void refresh(references, 'continue')}>누락 자료 이어서 조회</button>}
      {!endpoint && <p className="notice">현재 실거래 서버를 이용할 수 없습니다. 저장해 둔 거래는 계속 볼 수 있습니다.</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      {!found.length && <p className="empty-copy">{apartments.length ? '검색과 일치하는 저장 단지가 없습니다.' : '아직 관심 아파트가 없습니다. 부동산 시장에서 단지를 찾고 하트를 눌러보세요.'}</p>}
      {found.map(({ apartment, reference, observations, sale, prices }) => {
        const jeonse = observedTrades(observations, 'jeonse')[0]
        const monthly = observedTrades(observations, 'monthly')[0]
        const change = priceChanges(observedTrades(observations, 'trade')).change
        const count = observations.filter(item => months.includes(item.month)).flatMap(item => item.rows).filter(row => !row.cancelled).length
        const fetchedAt = observations.map(item => item.fetchedAt).sort().at(-1)
        return <article className="property-row watchlist-card" key={apartment.id}>
          <div className="inline-heading"><div>
            <button className="text-button" aria-expanded={selected === apartment.id} onClick={() => {
              setSelected(selected === apartment.id ? '' : apartment.id); setTenure('trade')
            }}>{apartment.name} · {apartment.area}㎡</button>
            <p>{apartment.address || '주소 미입력'} · {reference ? observationState(observations, months) : `${sourceNames[apartment.dataKind]} · 자동 조회 연결 필요`}</p>
          </div>
            <div className="button-row no-margin">
              {reference ? <button className="icon-button" type="button" aria-label={`${apartment.name} 새로고침`} title="개별 새로고침"
                disabled={busy || !endpoint} onClick={() => void refresh([reference], 'refresh')}><RefreshCw size={15} /></button>
                : <button type="button" className="text-button" onClick={() => onMarket(apartment)}>시장에서 연결</button>}
              <button className="icon-button" aria-label={`${apartment.name} ${apartment.area}제곱미터 삭제`} onClick={() => setRemoving(apartment)}><Trash2 size={14} /></button>
            </div>
          </div>
          <dl className="market-stats">
            <div><dt>마지막 확인 매매가</dt><dd>{sale ? money(sale.price) : '거래 미확인'}</dd>{sale && <small>{sale.date}</small>}</div>
            <div><dt>최근 전세가</dt><dd>{jeonse ? money(jeonse.price) : '거래 미확인'}</dd>{jeonse && <small>{jeonse.date}</small>}</div>
            <div><dt>최근 월세</dt><dd>{monthly ? `${money(monthly.monthlyRent)}/월` : '거래 미확인'}</dd>{monthly && <small>보증금 {money(monthly.price)} · {monthly.date}</small>}</div>
            <div><dt>최근 3개월 확인 건수</dt><dd>{observations.some(item => months.includes(item.month)) ? `${count}건` : '미조회'}</dd>
              {change !== null && <small>매매 직전 계약일 대비 {change > 0 ? '+' : ''}{change.toFixed(1)}%</small>}</div>
          </dl>
          <p className="small-note">{fetchedAt ? `공개 자료 갱신 ${new Date(fetchedAt).toLocaleString('ko-KR')}`
            : `기록 갱신 ${new Date(apartment.updatedAt).toLocaleDateString('ko-KR')}`}
             {sale && ` · 매매 출처: ${sale.source}`}</p>
           {prices.selected ? <><p>계획 가격 <strong>{money(prices.selected.price)}</strong> · {priceLabels[prices.selected.kind]}</p><PriceDetails value={prices.selected} /></>
             : <p className="small-note">매수 계획에서 다른 가격을 선택하거나 직접 입력할 수 있어요.</p>}
           {apartment.planningPrice && prices.newerTrade && <p className="notice subtle">새로 확인한 매매가 있어요. 매수 계획에서 적용할 가격을 선택하세요.</p>}
          <div className="button-row">
            <button className="text-button" onClick={() => onHousing(apartment, false)}>이 아파트 매수 계획</button>
            <button className="text-button" onClick={() => onHousing(apartment, true)}>이 아파트로 갈아타기</button>
            {reference && <button className="text-button" onClick={() => {
              const sales = observations.filter(item => item.kind === 'trade' && months.includes(item.month))
              const rows = observedTrades(sales, 'trade')
              const summary = summarizePrices(rows)
              onOwn({ location: reference, address: apartment.address, area: apartment.area, estimate: summary ? {
                price: Math.round(summary.median), latestTrade: rows[0].date, updatedAt: sales.map(item => item.fetchedAt).sort().at(-1)!,
                samples: rows.length, method: 'exact', partial: sales.filter(item => item.complete).length < months.length,
               } : null, ...(prices.selected?.kind === 'presale' ? { presalePrice: prices.selected.price } : {}) })
            }}>보유 부동산으로 등록</button>}
          </div>
        </article>
      })}
    </section>
    {current && <section className="panel editor-panel" aria-label="선택한 관심 아파트 실거래">
      <div className="page-tabs" aria-label="관심 아파트 거래 유형">{tenures.map(([value, label]) =>
        <button key={value} className={tenure === value ? 'selected' : ''} aria-pressed={tenure === value} onClick={() => setTenure(value)}>{label}</button>)}</div>
      <PropertyDetails key={`${current.apartment.id}:${tenure}`} selected={{ ...current.apartment, neighborhood: current.reference?.neighborhood ?? current.apartment.address }}
        tenure={tenure} observations={current.observations} months={[...new Set([...months, ...current.observations.map(item => item.month)])].sort().reverse()} />
      {current.apartment.prices.length > 0 && <AdvancedSettings label="이전에 저장한 가격 기록">
        <p className="small-note">직접 기록하거나 이전 버전에서 저장한 자료입니다. 공식 조회 통계에 중복 합산하지 않습니다.</p>
        <div className="table-scroll"><table><thead><tr><th>계약일</th><th>가격</th><th>출처</th></tr></thead><tbody>
          {[...current.apartment.prices].sort((a, b) => b.date.localeCompare(a.date)).map(point =>
            <tr key={point.id}><td>{point.date}</td><td>{money(point.price)}</td><td>{point.source}{point.cancelled && ' · 취소'}</td></tr>)}
        </tbody></table></div>
      </AdvancedSettings>}
    </section>}
    <section className="panel editor-panel">
      <AdvancedSettings label="직접 기록·CSV 가져오기">
        <p className="small-note">시장에서 찾을 수 없는 단지나 이미 확인한 가격을 직접 보관할 수 있습니다.</p>
        <div className="button-row"><button className="button secondary" onClick={() => {
          const url = URL.createObjectURL(new Blob([CSV_HEADER], { type: 'text/csv' }))
          const link = document.createElement('a'); link.href = url; link.download = 'apartment-template.csv'; link.click(); URL.revokeObjectURL(url)
        }}><Download size={14} />CSV 양식</button><button className="button secondary" onClick={() => file.current?.click()}><Upload size={14} />CSV 불러오기</button>
          <button className="button secondary" type="button" onClick={() => setManual(manualPrice())}>단지·가격 등록</button></div>
      </AdvancedSettings>
      <input hidden ref={file} aria-label="아파트 CSV 파일" type="file" accept=".csv,text/csv" onChange={event => { void importCsv(event.target.files?.[0]); event.target.value = '' }} />
    </section>
    {manual && <Modal title="단지·전용면적별 가격 입력" onClose={() => setManual(null)}>
      <form onSubmit={event => { event.preventDefault(); saveManual() }}>
        <div className="form-body">
          <TextField label="아파트 이름" value={manual.name} onChange={name => setManual({ ...manual, name })} />
          <TextField label="아파트 주소" value={manual.address} required={false} maxLength={200} onChange={address => setManual({ ...manual, address })} />
          <DecimalField label="전용면적" unit="㎡" min={0.01} max={500} value={manual.area} onChange={area => setManual({ ...manual, area })} />
          <MoneyField label="직접 확인한 가격 (선택)" value={manual.price} onChange={price => setManual({ ...manual, price })} />
          {manual.price !== null && <><TextField label="가격 기준일" type="date" value={manual.date} onChange={date => setManual({ ...manual, date })} />
          <TextField label="가격 자료 출처" value={manual.source} onChange={source => setManual({ ...manual, source })} /></>}
        </div>
        <div className="modal-footer"><button type="button" className="button secondary" onClick={() => setManual(null)}>취소</button>
          <button type="submit" className="button primary" disabled={manual.area === null || manual.price === 0}>단지·가격 저장</button></div>
      </form>
    </Modal>}
    {removing && <Modal title="이 단지를 관심 목록에서 뺄까요?" onClose={() => setRemoving(null)}>
      <div className="form-body"><p>이 단지의 관심 기록이 목록에서 제거됩니다. 실제 등록한 자산이나 주거 거래는 바뀌지 않습니다.</p></div>
      <div className="modal-footer"><button className="button secondary" onClick={() => setRemoving(null)}>취소</button><button className="button danger" onClick={() => {
        if (onChange(apartments.filter(apartment => apartment.id !== removing.id))) setRemoving(null)
      }}>단지 삭제 실행</button></div>
    </Modal>}
  </div>
}
