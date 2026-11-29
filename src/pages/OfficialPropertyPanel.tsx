import { lazy, Suspense, useEffect, useState } from 'react'
import { SelectField, TextField, thisMonth } from '../components/FinanceFields'
import regions from '../data/propertyRegions.json'
import { areaSelection, priceChanges, propertyAreas, summarizePrices, tradeGroup } from '../domain/propertyMarket'
import type { OfficialTrade, PropertyKind, PropertyPage, PropertyQuery } from '../domain/propertyMarket'
import { propertyApiEndpoint, supportsLocalProxy } from '../lib/deployment'
import { money } from '../lib/format'
import { cachePropertyPage, fetchPropertyPage, PropertyApiError, queryKey, readPropertyCache } from '../lib/propertyApi'

const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
const dateTime = (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
const percent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`
const contractMonth = (month: string) => `${month.slice(0, 4)}-${month.slice(4)}`
const previousMonth = (month: string) => {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() - 1)
  return date.toISOString().slice(0, 7)
}
const activeRows = (pages: PropertyPage[]) => pages.flatMap(page => page.rows).filter(row => !row.cancelled)
const refreshAttempts = new Map<string, number>()

function needsRefresh(page: PropertyPage) {
  const ttl = contractMonth(page.month) < previousMonth(previousMonth(thisMonth())) ? 86_400_000 : 600_000
  const checkedAt = Math.max(Date.parse(page.fetchedAt), refreshAttempts.get(queryKey(page)) ?? 0)
  return Date.now() - checkedAt > ttl
}

function completeMonth(pages: PropertyPage[]) {
  const count = pages[0]?.totalCount
  return count !== undefined && pages.length === Math.max(1, Math.ceil(count / 100))
    && pages.every(page => page.totalCount === count && page.page <= Math.max(1, Math.ceil(count / 100)))
}

export default function OfficialPropertyPanel({ onSave }: {
  onSave: (rows: OfficialTrade[], address: string) => boolean
}) {
  const localProxy = supportsLocalProxy(window.location.origin)
  const endpoint = propertyApiEndpoint(window.location.origin, import.meta.env.VITE_PROPERTY_API_URL)
  const [initial] = useState(readPropertyCache)
  const last = initial.pages[0]
  const [areaPreset, setAreaPreset] = useState(initial.area)
  const [region, setRegion] = useState(last?.region ?? '11680')
  const [month, setMonth] = useState(last ? contractMonth(last.month) : previousMonth(thisMonth()))
  const [page, setPage] = useState(String(last?.page ?? 1))
  const [kind, setKind] = useState<PropertyKind>(last?.kind ?? 'trade')
  const [name, setName] = useState('')
  const [areaFilter, setAreaFilter] = useState('')
  const [floor, setFloor] = useState('')
  const [group, setGroup] = useState('')
  const [pages, setPages] = useState(initial.pages)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ message: string; details: string; reached: boolean; auth: string }>()
  const [lastSuccess, setLastSuccess] = useState<PropertyQuery>()
  const [savedMessage, setSavedMessage] = useState('')
  const compactMonth = month.replace('-', '')
  const area = areaSelection(areaPreset, compactMonth)
  const query = { kind, region: area?.region ?? region.trim(), month: compactMonth, page: Number(page) }
  const result = pages.find(cached => queryKey(cached) === queryKey(query))

  async function run(next = query) {
    if (!endpoint || busy) return
    setFailure(undefined)
    setLastSuccess(undefined)
    if (!/^\d{5}$/.test(next.region) || !/^(19|20)\d{2}(0[1-9]|1[0-2])$/.test(next.month)
      || next.month > thisMonth().replace('-', '') || !Number.isInteger(next.page) || next.page < 1 || next.page > 9999) {
      setFailure({ message: '시·군·구 코드, 현재 이하 계약 월, 1~9,999 사이 조회 페이지를 확인하세요.', details: '', reached: false, auth: '미확인' })
      return
    }
    setBusy(true)
    refreshAttempts.set(queryKey(next), Date.now())
    try {
      const data = await fetchPropertyPage(endpoint, next)
      setPages(existing => cachePropertyPage(data, areaPreset, existing))
      setLastSuccess(next)
    } catch (error) {
      if (error instanceof PropertyApiError) {
        const auth = error.code === 'KEY_CONFIG' || ['20', '21', '30', '31', '32'].includes(error.upstream) ? '키 또는 권한 확인 필요' : '미확인'
        setFailure({ message: error.message, details: [`HTTP ${error.status}`, error.code, error.upstream && `기관 코드 ${error.upstream}`].filter(Boolean).join(' · '), reached: true, auth })
      } else {
        setFailure({ message: localProxy ? '로컬 프록시에 연결할 수 없습니다. 프록시와 포트를 확인하세요.' : '조회 서버에 연결할 수 없습니다. 잠시 후 다시 시도하세요.', details: 'NETWORK_OR_TIMEOUT', reached: false, auth: '미확인' })
      }
    } finally { setBusy(false) }
  }

  useEffect(() => {
    // Revalidate only the last user-selected cached page; first-time visits consume no quota.
    if (last && result && needsRefresh(result)) void run()
  }, [])

  const matchingPages = pages.filter(item => {
    const scope = areaSelection(areaPreset, item.month)
    return item.region === (scope?.region ?? query.region)
  })
  const filtered = result?.rows.filter(row => (!area || area.neighborhoods.includes(row.neighborhood))
    && row.name.replace(/\s/g, '').toLowerCase().includes(name.replace(/\s/g, '').toLowerCase())
    && (!areaFilter || row.area === Number(areaFilter)) && (!floor || row.floor === Number(floor))) ?? []
  const selected = filtered.find(row => tradeGroup(row) === group && group)
  const sameHome = (row: OfficialTrade) => group !== '' && tradeGroup(row) === group
  const scopedGroup = (items: PropertyPage[]) => activeRows(items).filter(sameHome)
  const scopedPages = matchingPages.filter(item => item.kind === kind)
  const marketRows = scopedGroup(scopedPages).filter(row => kind === 'trade' || row.monthlyRent === 0)
  const stats = summarizePrices(marketRows)
  const changes = priceChanges(marketRows)
  const observedMonths = [...new Set(scopedPages.map(item => contractMonth(item.month)))].sort()
  const history = observedMonths.map(period => {
    const subset = marketRows.filter(row => row.date.startsWith(period))
    const monthPages = scopedPages.filter(item => contractMonth(item.month) === period)
    return { period, count: subset.length, complete: completeMonth(monthPages), median: summarizePrices(subset)?.median ?? null }
  })
  const years = [...new Set(observedMonths.map(period => period.slice(0, 4)))].map(year => ({
    year, median: summarizePrices(marketRows.filter(row => row.date.startsWith(year)))?.median ?? null,
    completeMonths: history.filter(item => item.period.startsWith(year) && item.complete).map(item => item.period.slice(5)),
  }))
  const currentTrade = matchingPages.filter(item => item.kind === 'trade' && item.month === query.month)
  const currentRent = matchingPages.filter(item => item.kind === 'rent' && item.month === query.month)
  const comparableTrade = scopedGroup(currentTrade)
  const comparableRent = scopedGroup(currentRent).filter(row => row.monthlyRent === 0)
  const saleMedian = summarizePrices(comparableTrade)?.median
  const depositMedian = summarizePrices(comparableRent)?.median
  const ratio = completeMonth(currentTrade) && completeMonth(currentRent) && saleMedian && depositMedian ? depositMedian / saleMedian * 100 : null
  const live = lastSuccess && queryKey(lastSuccess) === queryKey(query)

  function changePeriod(value: string) { setMonth(value); setPage('1') }
  function turnPage(next: number) {
    setPage(String(next))
    const nextQuery = { ...query, page: next }
    const cached = pages.find(item => queryKey(item) === queryKey(nextQuery))
    if (!cached || needsRefresh(cached)) void run(nextQuery)
  }

  return <section className="panel editor-panel">
    <h2>국토교통부 공식 실거래 조회</h2>
    <p className="small-note">지역과 계약 월을 먼저 선택하세요. 단지명·전용면적·층 필터는 내려받은 페이지 안에서 적용됩니다.</p>
    <div className="form-grid">
      <SelectField label="공식 거래 조회 종류" value={kind} onChange={value => { setKind(value as PropertyKind); setPage('1') }}><option value="trade">아파트 매매</option><option value="rent">아파트 전월세</option></SelectField>
      <SelectField label="주요 지역 바로가기" value={areaPreset} onChange={value => { setAreaPreset(value); setPage('1'); setGroup('') }}>
        <option value="">시·군·구 직접 선택</option>{propertyAreas.map(item => <option key={item.label}>{item.label}</option>)}
      </SelectField>
      {!area && <SelectField label="전국 시·군·구" value={region} onChange={value => { setRegion(value); setPage('1'); setGroup('') }}>
        <option value="">지역 선택</option>{regions.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </SelectField>}
      <TextField label="공식 조회 계약 월" type="month" value={month} onChange={changePeriod} />
    </div>
    <details><summary>지역코드 · 페이지 직접 입력</summary>
      <div className="form-grid">
        <TextField label="공식 조회 법정동 지역코드 5자리" value={query.region} onChange={value => { setAreaPreset(''); setRegion(value); setPage('1'); setGroup('') }} />
        <TextField label="공식 조회 페이지 (100건씩)" value={page} onChange={setPage} />
      </div>
    </details>
    {area && <p className="small-note">{areaPreset} · {query.region} · 법정동 일치 거래만 표시{query.region === '41590' ? ' (구 화성시 코드)' : ''}</p>}
    <div className="button-row">
      <button className="button primary" disabled={busy || !endpoint} onClick={() => void run()}>{busy ? '공식 자료 조회 중…' : result ? '새로고침' : localProxy ? '로컬 프록시로 공식 자료 조회' : '공식 실거래 조회'}</button>
      <button className="button secondary" disabled={busy || !endpoint} onClick={() => void run()}>연결 테스트</button>
      <button className="button secondary" disabled={busy || !month} onClick={() => changePeriod(previousMonth(month))}>이전 달 선택</button>
    </div>
    <details open={!endpoint || !!failure}>
      <summary>데이터 연결 상태 · {live ? '조회 성공' : failure ? '확인 필요' : result ? '저장된 조회 결과' : '미확인'}</summary>
      <p className="small-note" aria-live="polite">서버: {live || failure?.reached ? '응답 확인' : endpoint ? '응답 미확인' : '주소 미설정'} · 인증: {live ? '조회 권한 확인' : failure?.auth ?? '미확인'} · 최근 호출: {busy ? '조회 중' : live ? '성공' : failure ? '실패' : '미확인'}{result && ` · 갱신: ${dateTime(result.fetchedAt)} (한국 시간)`}</p>
      {!endpoint && <p className="small-note">공식 실거래 API 서버 연결을 준비 중입니다. 수동 입력·CSV 기능을 이용할 수 있습니다.</p>}
      <p className="small-note">출처: <a href="https://www.data.go.kr/data/15126468/openapi.do" target="_blank" rel="noreferrer">매매 상세</a> · <a href="https://www.data.go.kr/data/15126474/openapi.do" target="_blank" rel="noreferrer">전월세</a>. 서버에는 조회 종류·코드·계약 월·페이지만 보냅니다.</p>
    </details>
    {failure && <p className="notice" role="alert">{failure.message}{result && ' 이전 조회 결과를 표시 중입니다.'}{failure.details && <small> ({failure.details})</small>}</p>}
    {result && <>
      <div className="form-grid">
        <TextField label="실거래 단지명 검색" required={false} value={name} onChange={setName} />
        <TextField label="전용면적 (㎡, 정확히 일치)" required={false} value={areaFilter} onChange={setAreaFilter} />
        <TextField label="층 (정확히 일치)" required={false} value={floor} onChange={setFloor} />
      </div>
      <p className="small-note">지역코드 전체 {result.totalCount.toLocaleString('ko-KR')}건 · {page}페이지 표시 {filtered.length}건 · 갱신 {dateTime(result.fetchedAt)}</p>
      {filtered.length === 0 ? <p className="empty-copy">이 페이지에 조회 조건과 일치하는 거래가 없습니다.</p> : <div className="table-scroll"><table>
        <thead><tr><th>단지</th><th>법정동·지번</th><th>면적 ㎡</th><th>층</th><th>계약일</th><th>거래금액</th><th>상태</th></tr></thead>
        <tbody>{filtered.map((row, index) => <tr key={index}>
          <td>{tradeGroup(row) ? <button className="text-button" onClick={() => { setGroup(tradeGroup(row)); setSavedMessage('') }}>{row.name}</button> : row.name}</td>
          <td>{row.neighborhood} {row.lot}</td><td>{row.area}</td><td>{row.floor ?? '미제공'}</td><td>{row.date}</td>
          <td>{kind === 'trade' ? money(row.price) : `보증금 ${money(row.price)} · 월 ${money(row.monthlyRent)}`}</td>
          <td>{row.cancelled ? '취소 거래' : '공개 거래'}</td>
        </tr>)}</tbody>
      </table></div>}
      <div className="button-row">
        <button className="button secondary" disabled={busy || query.page <= 1} onClick={() => turnPage(query.page - 1)}>이전 페이지</button>
        <button className="button secondary" disabled={busy || query.page >= Math.ceil(result.totalCount / 100)} onClick={() => turnPage(query.page + 1)}>다음 페이지</button>
      </div>
    </>}
    {selected && stats && <>
      <h3>{selected.name} · {selected.area}㎡ 실거래 분석</h3>
      <p className="small-note">동일 법정동·지번·단지·전용면적, 조회한 계약 월과 페이지 기준입니다. 취소 건은 제외합니다.{kind === 'rent' && ' 가격 분석에는 월세 0원 계약만 사용합니다.'}</p>
      <div className="loan-highlights">
        <div><span>최근 확인 계약일</span><strong>{changes.latest}</strong></div>
        <div><span>직전 계약일 대비 · 확인 건</span><strong>{changes.change === null ? '비교 불가' : percent(changes.change)}</strong></div>
        <div><span>최고 / 최저</span><strong>{money(stats.high)} / {money(stats.low)}</strong></div>
        <div><span>평균 / 중앙값</span><strong>{money(stats.mean)} / {money(stats.median)}</strong></div>
        <div><span>동일 월 전세가율 · 중앙값</span><strong>{ratio === null ? '비교 자료 부족' : `${ratio.toFixed(1)}%`}</strong></div>
      </div>
      <details><summary>거래량과 과거 가격 그래프</summary>
        <div className="projection-chart"><Suspense fallback={<div className="chart-loading">가격 그래프 준비 중…</div>}>
          <ScenarioChart observed series={[{ id: 'observed', name: kind === 'trade' ? '실거래 매매 중앙값' : '실거래 전세 중앙값', rows: history.flatMap(item => item.median === null ? [] : [{ month: item.period, netWorth: item.median }]) }]} />
        </Suspense></div>
        <div className="table-scroll"><table><thead><tr><th>계약 월</th><th>확인 거래량</th><th>중앙값</th></tr></thead>
          <tbody>{history.map(item => <tr key={item.period}><td>{item.period}</td><td>{item.count}건{item.complete ? '' : ' · 일부 페이지'}</td><td>{money(item.median)}</td></tr>)}</tbody>
        </table></div>
        <div className="table-scroll"><table><thead><tr><th>연도</th><th>전체 페이지 확인 월</th><th>관측 중앙값</th><th>전년 동월 범위 대비</th></tr></thead>
          <tbody>{years.map((year, index) => {
            const prior = years[index - 1]
            const comparable = prior && Number(prior.year) + 1 === Number(year.year)
              && year.completeMonths.length > 0 && prior.completeMonths.join() === year.completeMonths.join()
            const comparableMedian = (yearValue: string) => summarizePrices(marketRows.filter(row =>
              row.date.startsWith(yearValue) && year.completeMonths.includes(row.date.slice(5, 7))))?.median
            const baseline = comparable && comparableMedian(prior.year)
            const current = comparable && comparableMedian(year.year)
            return <tr key={year.year}><td>{year.year}</td><td>{year.completeMonths.length}개월</td><td>{money(year.median)}</td>
              <td>{baseline && current ? percent((current / baseline - 1) * 100) : '비교 표본 부족'}</td></tr>
          })}</tbody>
        </table></div>
        <p className="small-note">조회한 월만 표시합니다. 전세가율은 동일 월 매매와 월세 0원 계약의 전 페이지가 확보됐을 때 계산합니다.</p>
      </details>
      {kind === 'trade' && <button className="button secondary" onClick={() => {
        const district = regions.find(([code]) => code === (areaPreset === '동탄' ? '41597' : query.region))?.[1] ?? query.region
        setSavedMessage(onSave(matchingPages.filter(item => item.kind === 'trade').flatMap(item => item.rows).filter(sameHome),
          `${district} ${selected.neighborhood} ${selected.lot}`) ? '관심 아파트에 공식 매매 기록을 저장했습니다.' : '관심 아파트를 저장하지 못했습니다.')
      }}>확인한 매매 가격을 관심 아파트에 저장</button>}
      {savedMessage && <p className="small-note" role="status">{savedMessage}</p>}
    </>}
    <p className="small-note">신고 지연·정정·취소로 결과가 바뀔 수 있습니다. 조회만으로 관심 가격이나 내 재무정보를 변경하지 않습니다.</p>
  </section>
}
