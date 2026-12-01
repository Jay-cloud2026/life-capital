import { lazy, Suspense } from 'react'
import { completePropertyMonth, priceChanges, summarizePrices, tenureMatches, tradeGroup } from '../domain/propertyMarket'
import type { OfficialTrade, PropertyPage, PropertyTenure } from '../domain/propertyMarket'
import { money } from '../lib/format'

const ScenarioChart = lazy(() => import('../components/ScenarioChart'))
const monthLabel = (month: string) => `${month.slice(0, 4)}-${month.slice(4)}`
const percent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`

export default function PropertyDetails({ selected, tenure, pages, months, onSave, onOwn }: {
  selected: OfficialTrade; tenure: PropertyTenure; pages: PropertyPage[]; months: string[]; onSave: (rows: OfficialTrade[]) => void; onOwn?: () => void
}) {
  const group = tradeGroup(selected)
  const sales = pages.filter(page => page.kind === 'trade')
  const rentals = pages.filter(page => page.kind === 'rent')
  const scoped = tenure === 'trade' ? sales : rentals
  const matches = (row: OfficialTrade) => group === tradeGroup(row)
  const deals = (entries: PropertyPage[]) => entries.flatMap(page => page.rows).filter(row => matches(row) && !row.cancelled)
  const allRows = deals(scoped).filter(row => tenureMatches(row, tenure))
  const rows = allRows.filter(row => months.includes(row.date.slice(0, 7).replace('-', '')))
  const valueRows = (entries: OfficialTrade[]) => tenure === 'monthly' ? entries.map(row => ({ ...row, price: row.monthlyRent! })) : entries
  const prices = valueRows(rows)
  const stats = summarizePrices(prices)
  const change = priceChanges(prices)
  const first = months[0]
  const currentSale = sales.filter(page => page.month === first)
  const currentRent = rentals.filter(page => page.month === first)
  const saleMedian = summarizePrices(deals(currentSale))?.median
  const depositMedian = summarizePrices(deals(currentRent).filter(row => row.monthlyRent === 0))?.median
  const ratio = completePropertyMonth(currentSale) && completePropertyMonth(currentRent) && saleMedian && depositMedian ? depositMedian / saleMedian * 100 : null
  const history = [...months].reverse().flatMap(month => {
    const records = scoped.filter(page => page.month === month)
    if (!records.length) return []
    const sample = prices.filter(row => row.date.startsWith(monthLabel(month)))
    return [{ month: monthLabel(month), count: sample.length, median: summarizePrices(sample)?.median ?? null, complete: completePropertyMonth(records) }]
  })
  const years = [...new Set(scoped.map(page => page.month.slice(0, 4)))].sort().map(year => ({
    year, months: [...new Set(scoped.filter(page => page.month.startsWith(year)).map(page => page.month))].sort()
      .filter(month => completePropertyMonth(scoped.filter(page => page.month === month))).map(month => month.slice(4)),
  }))
  const yearMedian = (year: string, included: string[]) => summarizePrices(valueRows(allRows.filter(row => row.date.startsWith(year)
    && included.includes(row.date.slice(5, 7)))))?.median

  return <div className="market-detail">
    <div className="inline-heading"><div><h2>{selected.name}</h2><p className="small-note">{selected.neighborhood} · {selected.area}㎡ · 취소 건 제외</p></div>
      {tenure === 'trade' && rows.length > 0 && <div className="button-row no-margin">
        <button type="button" className="button secondary" onClick={() => onSave(sales.flatMap(page => page.rows).filter(matches))}>관심 아파트에 저장</button>
        {onOwn && <button type="button" className="button secondary" onClick={onOwn}>보유 아파트로 등록</button>}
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
  </div>
}
