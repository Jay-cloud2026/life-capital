import { lazy, Suspense } from 'react'
import { observedTrades, priceChanges, propertyMonthLabel, summarizePrices, tenureMatches } from '../domain/propertyMarket'
import type { ApartmentObservation, OfficialTrade, PropertyTenure } from '../domain/propertyMarket'
import { money } from '../lib/format'
import FavoriteHeart from './FavoriteHeart'

const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
const percent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`

export default function PropertyDetails({ selected, tenure, observations, months, saved, onToggle, onOwn }: {
  selected: Pick<OfficialTrade, 'name' | 'neighborhood' | 'area'>; tenure: PropertyTenure; observations: ApartmentObservation[];
  months: string[]; saved?: boolean; onToggle?: () => void; onOwn?: () => void
}) {
  const scoped = observations.filter(item => item.kind === (tenure === 'trade' ? 'trade' : 'rent'))
  const allRows = observedTrades(scoped, tenure)
  const visible = scoped.filter(item => months.includes(item.month))
  const rows = observedTrades(visible, tenure)
  const valueRows = (entries: OfficialTrade[]) => tenure === 'monthly' ? entries.map(row => ({ ...row, price: row.monthlyRent! })) : entries
  const prices = valueRows(rows)
  const stats = summarizePrices(prices)
  const change = priceChanges(prices)
  const first = months[0]
  const currentSale = observations.find(item => item.kind === 'trade' && item.month === first)
  const currentRent = observations.find(item => item.kind === 'rent' && item.month === first)
  const saleMedian = currentSale && summarizePrices(observedTrades([currentSale], 'trade'))?.median
  const depositMedian = currentRent && summarizePrices(observedTrades([currentRent], 'jeonse'))?.median
  const ratio = currentSale?.complete && currentRent?.complete && saleMedian && depositMedian ? depositMedian / saleMedian * 100 : null
  const history = [...months].reverse().flatMap(month => {
    const item = visible.find(item => item.month === month)
    if (!item) return []
    const sample = valueRows(observedTrades([item], tenure))
    return [{ month: propertyMonthLabel(month), count: sample.length, median: summarizePrices(sample)?.median ?? null, complete: item.complete }]
  })
  const years = [...new Set(scoped.map(page => page.month.slice(0, 4)))].sort().map(year => ({
    year, months: scoped.filter(item => item.complete && item.month.startsWith(year)).map(item => item.month.slice(4)).sort(),
  }))
  const yearMedian = (year: string, included: string[]) => summarizePrices(valueRows(allRows.filter(row => row.date.startsWith(year)
    && included.includes(row.date.slice(5, 7)))))?.median

  return <div className="market-detail">
    <div className="inline-heading"><div><h2>{selected.name}</h2><p className="small-note">{selected.neighborhood} · {selected.area}㎡ · 취소 건 제외</p></div>
      {(onToggle || onOwn) && <div className="button-row no-margin">
        {onToggle && <FavoriteHeart saved={!!saved} onToggle={onToggle} />}
        {onOwn && tenure === 'trade' && rows.length > 0 && <button type="button" className="button secondary" onClick={onOwn}>보유 아파트로 등록</button>}
      </div>}
    </div>
    {stats ? <>
      <dl className="market-stats">
        <div><dt>중앙값</dt><dd>{money(stats.median)}</dd></div>
        <div><dt>최근 거래</dt><dd>{change.latest}</dd></div>
        <div><dt>직전 계약일 대비</dt><dd className={change.change === null || change.change === 0 ? undefined : change.change > 0 ? 'positive' : 'negative'}>{change.change === null ? '비교 자료 부족' : percent(change.change)}</dd></div>
        {tenure !== 'monthly' && <div><dt>같은 달 전세가율</dt><dd>{ratio === null ? '비교 자료 부족' : `${ratio.toFixed(1)}%`}</dd></div>}
      </dl>
      <div className="projection-chart"><Suspense fallback={<div className="chart-loading">가격 그래프 준비 중…</div>}>
        <ScenarioChart observed series={[{ id: 'observed', name: `${tenure === 'trade' ? '매매가' : tenure === 'jeonse' ? '전세 보증금' : '월세'} 중앙값`,
          rows: history.flatMap(row => row.median === null ? [] : [{ month: row.month, netWorth: row.median }]) }]} />
      </Suspense></div>
      <details><summary>가격과 거래량 자세히</summary>
        <p className="small-note">최고 {money(stats.high)} · 최저 {money(stats.low)} · 평균 {money(stats.mean)}{tenure === 'monthly' && ' · 보증금은 월세 추이에 합산하지 않습니다.'}</p>
        <div className="table-scroll"><table><thead><tr><th>계약 월</th><th>확인 거래량</th><th>중앙값</th></tr></thead>
          <tbody>{history.map(item => <tr key={item.month}><td>{item.month}</td><td>{item.count}건{item.complete ? '' : ' · 일부'}</td><td>{item.median === null ? '—' : money(item.median)}</td></tr>)}</tbody>
        </table></div>
        {years.length > 0 && <div className="table-scroll"><table><thead><tr><th>연도</th><th>전체 조회 월</th><th>중앙값</th><th>전년 동월 대비</th></tr></thead><tbody>
          {years.map(({ year, months: included }, index) => {
            const prior = years[index - 1]
            const comparable = prior && Number(prior.year) + 1 === Number(year) ? included.filter(month => prior.months.includes(month)) : []
            const baseline = prior && yearMedian(prior.year, comparable)
            const current = yearMedian(year, comparable)
            const median = yearMedian(year, included)
            return <tr key={year}><td>{year}</td><td>{included.length}개월</td><td>{median === undefined ? '—' : money(median)}</td>
              <td>{baseline && current ? `${percent((current / baseline - 1) * 100)} (${comparable.length}개월)` : '비교 자료 부족'}</td></tr>
          })}
        </tbody></table></div>}
        <p className="small-note">같은 법정동·지번·단지·전용면적의 공개 거래만 비교합니다. 전년 비교에는 양쪽 모두 전체 자료를 불러온 같은 달만 사용합니다.</p>
      </details>
    </> : <p className="empty-copy">이 단지와 전용면적에서 가격을 비교할 유효 거래가 없습니다.</p>}
    {visible.some(item => item.rows.some(row => tenureMatches(row, tenure))) && <details>
      <summary>거래 상세 목록</summary>
      <div className="table-scroll"><table><thead><tr><th>계약일</th><th>전용면적</th><th>층</th><th>{tenure === 'trade' ? '거래가' : '보증금'}</th>{tenure === 'monthly' && <th>월세</th>}<th>상태</th></tr></thead>
        <tbody>{visible.flatMap(item => item.rows).filter(row => tenureMatches(row, tenure)).sort((a, b) => b.date.localeCompare(a.date)).map((row, index) =>
          <tr key={`${row.date}:${index}`}><td>{row.date}</td><td>{row.area}㎡</td><td>{row.floor ?? '미제공'}</td><td>{money(row.price)}</td>
            {tenure === 'monthly' && <td>{money(row.monthlyRent)}</td>}<td>{row.cancelled ? '취소' : '공개'}</td></tr>)}</tbody>
      </table></div>
    </details>}
  </div>
}
