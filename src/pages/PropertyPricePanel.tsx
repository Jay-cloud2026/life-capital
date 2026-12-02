import { useEffect, useRef, useState } from 'react'
import type { Apartment } from '../domain/housing'
import { contractMonths, nextPropertyQuery } from '../domain/propertyMarket'
import { externalPrices, priceLabels, type PropertyPrice } from '../domain/propertyPrice'
import { configuredPropertyEndpoint, cacheFavoriteTrades, loadPropertyBatch, propertyLoadError, readPropertyCache, queryKey } from '../lib/propertyApi'
import { favoriteObservations } from '../lib/propertyFavorites'
import { isSamePrice, nearbyPlanningPrice, officialPlanningPrice, priceConfidence, type planningPrices } from '../lib/planningPrices'
import { money } from '../lib/format'
import { MoneyField, SelectField, TextField, thisMonth } from '../components/FinanceFields'
import { validDate } from '../storage/financeValidation'

type EnteredKind = 'manual' | keyof typeof externalPrices
const enteredKinds: EnteredKind[] = ['manual', 'presale', 'kb', 'reb', 'assessed']

export function PriceDetails({ value }: { value: PropertyPrice }) {
  return <p className="small-note">{value.source} · {value.kind === 'trade' || value.kind === 'nearby' ? '계약일' : '기준일'} {value.date ?? '미확인'} · 갱신 {value.updatedAt.slice(0, 10)} · {priceConfidence(value)}</p>
}

export default function PropertyPricePanel({ apartment, prices, cache, onCache, onSelect }: {
  apartment: Apartment; prices: ReturnType<typeof planningPrices>; cache: ReturnType<typeof readPropertyCache>
  onCache: (cache: ReturnType<typeof readPropertyCache>) => void; onSelect: (price: PropertyPrice) => boolean
}) {
  const [kind, setKind] = useState<EnteredKind>('manual')
  const [amount, setAmount] = useState<number | null>(null)
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const loader = useRef<AbortController | null>(null)
  const { reference, selected, official, owned, legacy, withdrawn, newerTrade } = prices
  const endpoint = configuredPropertyEndpoint()
  const months = contractMonths(thisMonth(), 24)
  const nearby = reference ? nearbyPlanningPrice(reference, cache.pages, months.slice(0, 12)) : null
  const choices = [official, ...owned, nearby, legacy].flatMap(option => option && (!selected || !isSamePrice(option, selected)) ? [option] : [])

  async function load(mode: 'auto' | 'history' | 'recent') {
    if (!reference || !endpoint || loader.current) return
    if (mode !== 'auto' && selected?.kind === 'trade' && !apartment.planningPrice) onSelect(selected)
    const controller = new AbortController()
    loader.current = controller
    setBusy(true)
    setNote('')
    let latest = cache
    try {
      await loadPropertyBatch({ endpoint, signal: controller.signal, pages: cache.pages, limit: mode === 'auto' ? 6 : mode === 'recent' ? 2 : undefined,
        next: (collected, requested) => {
          if (mode === 'recent') return months.slice(0, 2).map(month => ({ kind: 'trade' as const, region: reference.region, month, page: 1 }))
            .find(query => !requested.has(queryKey(query))) ?? null
          if (mode === 'auto' && officialPlanningPrice(apartment, favoriteObservations(reference, { ...latest, pages: collected }))) return null
          return nextPropertyQuery(collected, 'trade', reference.region, months)
        },
        onPage: (pages, page) => {
          cacheFavoriteTrades([reference], pages.filter(item => item.kind === page.kind && item.region === page.region && item.month === page.month))
          latest = { ...readPropertyCache(), pages }
          onCache(latest)
        },
      })
      if (!controller.signal.aborted) {
        const found = officialPlanningPrice(apartment, favoriteObservations(reference, latest))
        setNote(found ? '조회한 범위에서 동일 단지·면적의 매매를 확인했습니다.' : '조회한 자료에 동일 단지·면적의 유효한 매매가 없습니다. 다른 가격으로 계속할 수 있어요.')
      }
    } catch (error) {
      if (!controller.signal.aborted) setNote(`${propertyLoadError(error)} 저장한 자료와 직접 입력을 사용할 수 있어요.`)
    } finally {
      if (loader.current === controller) { loader.current = null; setBusy(false) }
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!reference || official || !endpoint) return
      const key = `aftr:history:${queryKey({ ...reference, kind: 'trade', month: months[0], page: 1 })}:${reference.neighborhood}:${reference.lot}:${reference.area}:${reference.name}`
      try {
        if (sessionStorage.getItem(key)) return
        sessionStorage.setItem(key, '1')
      } catch { /* optional cache of automatic requests */ }
      void load('auto')
    }, 0)
    return () => { window.clearTimeout(timer); loader.current?.abort(); loader.current = null }
    // One bounded automatic pass per complex and calendar month.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const canEnter = amount !== null && amount > 0 && (!date || validDate(date))
  return <section aria-label="구매가격과 출처">
    <h3>구매가격 선택</h3>
    <p className="small-note">선택한 금액을 예상 매매가격으로 씁니다. 과거 매입가·분양가·시세·공시가격은 실제로 이 집을 살 가격이나 대출 심사용 담보가격과 다를 수 있어요.</p>
    {selected ? <><p className="input-summary">예상 매매가격 <strong>{money(selected.price)}</strong> · {priceLabels[selected.kind]}</p><PriceDetails value={selected} /></>
      : <p className="notice">{withdrawn ? '선택한 실거래의 취소 또는 정정이 확인됐어요. 구매가격을 다시 선택하세요.' : '아직 사용할 매매가격이 없어요. 다른 가격을 선택하거나 예상 매매가격을 직접 입력하세요.'}</p>}
    {apartment.planningPrice && newerTrade && <p className="notice" role="status">새로 확인한 동일 단지·면적 실거래가 있습니다. 아래에서 선택하면 계획에 반영됩니다.</p>}
    {!!choices.length && <ul className="market-transactions">{choices.map((option, index) => <li className="market-transaction" key={`${option.kind}:${option.source}:${index}`}>
      <div><strong>{priceLabels[option.kind]} · {money(option.price)}</strong><PriceDetails value={option} /></div>
      <button type="button" className="text-button" onClick={() => onSelect(option)}>{priceLabels[option.kind]} 사용</button>
    </li>)}</ul>}
    {reference && <div className="button-row">
      <button type="button" className="button secondary" disabled={!endpoint || busy} onClick={() => void load('history')}>이전 동일 단지·면적 매매 더 찾기</button>
      <button type="button" className="text-button" disabled={!endpoint || busy} onClick={() => void load('recent')}>최근 매매 확인</button>
      {busy && <button type="button" className="text-button" onClick={() => loader.current?.abort()}>가격 조회 중지</button>}
    </div>}
    {reference && <p className="small-note">24개월 범위에서 기존 캐시를 먼저 사용하고 남은 자료를 나누어 조회합니다.</p>}
    {(busy || note) && <p className="small-note" role="status">{busy ? '매매 자료를 확인 중입니다. 다른 가격을 입력해도 됩니다.' : note}</p>}
    <details className="advanced" open={!selected || undefined}><summary>가격 직접 입력 · 분양가·외부 시세</summary>
      <div className="form-grid">
        <SelectField label="직접 입력할 가격 종류" value={kind} onChange={value => setKind(value as EnteredKind)}>
          {enteredKinds.map(kind => <option key={kind} value={kind}>{priceLabels[kind]}</option>)}
        </SelectField>
        <MoneyField label="가상 구매할 가격" value={amount} onChange={setAmount} />
        <TextField label="직접 입력 가격 기준일 (선택)" type="date" value={date} onChange={setDate} required={false} />
      </div>
      <button className="button secondary" type="button" disabled={!canEnter} onClick={() => {
        if (canEnter && amount && onSelect({ kind, price: amount, date: date || null, updatedAt: new Date().toISOString(),
          source: kind === 'manual' ? '사용자 예상 매매가격' : `${priceLabels[kind]} · 사용자 입력` })) setAmount(null)
      }}>이 가격을 구매 계획에 사용</button>
      <p className="small-note">현재 자동 조회는 국토교통부 실거래를 사용합니다. 확인한 외부 가격은 직접 저장할 수 있어요.{' '}
        {Object.entries(externalPrices).map(([key, url]) => <a key={key} href={url} target="_blank" rel="noreferrer">{priceLabels[key as EnteredKind]} 확인{' '}</a>)}
      </p>
    </details>
  </section>
}
