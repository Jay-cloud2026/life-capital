import { lazy, Suspense, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import type { AssetAccount, WealthData } from '../domain/wealth'
import { occupancyLabels, sameOwnedUnit, shareOf, type OwnedProperty, type OwnedPropertySeed } from '../domain/ownedProperty'
import { ownedPropertyMetrics, tenantLiability } from '../engines/ownedProperty'
import { money } from '../lib/format'
import { CheckField, DecimalField, FinanceMetric, MoneyField, newId, PrivacyCover, SelectField, TextField, thisMonth } from '../components/FinanceFields'
import { AdvancedSettings } from '../components/SettingsEditor'
import { Modal } from '../components/Modal'
import PropertyUseFields from './PropertyUseFields'
import { districts } from '../domain/propertyRegions'
import { validDate } from '../storage/financeValidation'
import './owned-properties.css'

const OfficialPropertyPanel = lazy(() => import('./OfficialPropertyPanel'))
type PriceDraft = Omit<OwnedProperty, 'area' | 'purchasePrice' | 'currentPrice'> & {
  area: number | null; purchasePrice: number | null; currentPrice: number | null
}
interface Draft { id: string; name: string; annualReturnPercent: number; property: PriceDraft }

function newDraft(seed?: OwnedPropertySeed | null): Draft {
  return {
    id: newId(), name: seed?.location.name ?? '', annualReturnPercent: 0,
    property: {
      address: seed?.address ?? '', unitLabel: '', market: seed?.location ?? null,
      area: seed?.area ?? null, sharePercent: 100, purchasePrice: null, acquiredOn: '',
      presalePrice: seed?.presalePrice,
      currentPrice: seed?.estimate?.price ?? null, priceUpdatedAt: seed?.estimate?.updatedAt ?? new Date().toISOString(), estimate: seed?.estimate ?? null,
      acquisitionTax: 0, acquisitionBrokerage: 0, annualHoldingTax: 0, monthlyMaintenance: 0, saleTax: 0, saleCosts: 0,
      occupancy: 'owner', tenantDeposit: 0, monthlyRent: 0, leaseEndMonth: null, loanIds: [],
    },
  }
}

export default function OwnedPropertiesPage({ wealth, hidden, initialSeed, onChange, onSearch, onHousing, onAssets }: {
  wealth: WealthData; hidden: boolean; initialSeed: OwnedPropertySeed | null; onChange: (value: WealthData) => boolean
  onSearch: () => void; onHousing: () => void; onAssets: () => void
}) {
  const [draft, setDraft] = useState<Draft | null>(() => initialSeed ? newDraft(initialSeed) : null)
  const [valuating, setValuating] = useState(false)
  const [removing, setRemoving] = useState<AssetAccount | null>(null)
  const [error, setError] = useState('')
  const month = thisMonth()
  const holdings = wealth.accounts.flatMap(account => account.ownedProperty ? [{ account, property: account.ownedProperty, metrics: ownedPropertyMetrics(account.ownedProperty, wealth.loans, month) }] : [])
  const legacy = wealth.accounts.filter(account => account.kind === 'property' && !account.ownedProperty)
  const attachable = initialSeed ? wealth.accounts.filter(account => account.kind === 'property') : legacy
  const existing = wealth.accounts.find(account => account.id === draft?.id)
  const otherLoans = new Set(holdings.filter(item => item.account.id !== draft?.id).flatMap(item => item.property.loanIds))
  const availableMarket = draft?.property.market && districts.some(item => item.code === draft.property.market?.region)
  const changeProperty = (patch: Partial<PriceDraft>) => setDraft(current => current && ({ ...current, property: { ...current.property, ...patch } }))
  const edit = (account: AssetAccount, refresh = false) => {
    if (!account.ownedProperty) return
    setError('')
    setDraft({ id: account.id, name: account.name, annualReturnPercent: account.annualReturnPercent, property: { ...account.ownedProperty } })
    setValuating(refresh)
  }
  const showNew = () => { setError(''); setDraft(newDraft()) }
  function save() {
    if (!draft) return
    const { property, name, id, annualReturnPercent } = draft
    if (property.area === null || property.purchasePrice === null || property.currentPrice === null || !validDate(property.acquiredOn) ||
      property.acquiredOn > `${month}-${String(new Date().getDate()).padStart(2, '0')}` || !name.trim()) {
      setError('이름·전용면적·취득일·매입가·시세를 확인하세요. 취득일은 오늘 또는 이전 날짜를 입력하세요.')
      return
    }
    const candidate = { ...property, area: property.area, name }
    const duplicate = holdings.some(item => item.account.id !== id && sameOwnedUnit(candidate, { ...item.property, name: item.account.name }))
    if (duplicate) { setError('같은 단지·면적·구분 이름의 보유 기록이 있습니다. 기존 기록을 수정하거나 호별로 구분할 이름을 넣으세요.'); return }
    const account: AssetAccount = {
      id, name: name.trim(), kind: 'property', value: shareOf(property.currentPrice, property.sharePercent),
      principal: shareOf(property.purchasePrice, property.sharePercent) + property.acquisitionTax + property.acquisitionBrokerage,
      annualReturnPercent, monthlyContribution: 0, annualDistributionPercent: 0, annualFeePercent: 0, distributionTaxPercent: 0,
      distributionMode: 'reinvest', availableFrom: null, housingEligible: false, liquid: false,
      ownedProperty: { ...property, area: property.area, purchasePrice: property.purchasePrice, currentPrice: property.currentPrice },
    }
    const accounts = existing ? wealth.accounts.map(item => item.id === id ? account : item) : [...wealth.accounts, account]
    if (onChange({ ...wealth, accounts })) setDraft(null)
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <div className="finance-results">
      <FinanceMetric label="보유 부동산 평가액" value={holdings.reduce((sum, item) => sum + item.metrics.value, 0)} hidden={hidden} note="등록한 소유 지분만 합산" />
      <FinanceMetric label="연결 대출 잔여 원금" value={holdings.reduce((sum, item) => sum + item.metrics.balance, 0)} hidden={hidden} />
      <FinanceMetric label="임차 보증금 반환 의무" value={tenantLiability(holdings.map(item => item.property))} hidden={hidden} />
      <FinanceMetric label="보유 부동산 순자산" value={holdings.reduce((sum, item) => sum + item.metrics.equity, 0)} hidden={hidden} note="평가액 − 연결 대출 − 임차 보증금" />
    </div>
    <section className="panel editor-panel">
      <div className="inline-heading"><div><h2>실제 보유 부동산</h2><p className="small-note">관심 아파트와 별도입니다. 보유 기록의 평가액이 자산 계정에 저장되며, 매도·임대 변경 시뮬레이션은 실제 기록을 수정하지 않습니다.</p></div>
        <div className="button-row no-margin"><button className="button secondary" onClick={onSearch}><Search size={15} />실거래에서 찾기</button><button className="button primary" onClick={showNew}><Plus size={15} />보유 부동산 직접 등록</button></div>
      </div>
      <div className="small-note">보유 부동산은 홈·자산·미래 자산에 자동 반영됩니다. 기존 부동산·보증금 요약은 중복 합산하지 않습니다.{' '}
        <button className="text-button" onClick={onAssets}>자산 집계 기준 확인</button></div>
      {holdings.some(item => item.property.tenantDeposit > 0) && <p className="small-note">받은 보증금은 이미 보유한 현금 잔액에 포함해 입력하세요. 부동산 설정은 반환 의무만 추가합니다.</p>}
      {legacy.length > 0 && <p className="small-note">기존 일반 부동산 계정 {legacy.length}건이 있습니다. 등록할 때 기존 계정을 선택하면 평가액을 두 번 더하지 않습니다.</p>}
      {holdings.length === 0 && <p className="empty-copy">아직 상세 보유 부동산이 없습니다. 전국 아파트 실거래에서 단지를 선택하거나 직접 입력하세요.</p>}
      <div className="owned-cards">{holdings.map(({ account, property, metrics }) => <article className="owned-card" key={account.id}>
        <div className="inline-heading"><div><h3>{account.name}{property.unitLabel && ` · ${property.unitLabel}`}</h3>
          <p className="small-note">{property.address || '주소 미입력'} · {property.area}㎡ · 지분 {property.sharePercent}% · {occupancyLabels[property.occupancy]}</p></div>
          <button className="button secondary" onClick={() => edit(account)} aria-label={`${account.name} 보유 정보 수정`}>수정</button>
        </div>
        <div className="loan-highlights">
          <div><span>지분 평가액</span><strong>{money(metrics.value)}</strong></div>
          <div><span>부동산 순자산</span><strong>{money(metrics.equity)}</strong></div>
          <div><span>평가차익 · 매입가 대비</span><strong>{money(metrics.gain)}{metrics.percent === null ? '' : ` · ${metrics.percent.toFixed(1)}%`}</strong></div>
        </div>
        <p className="small-note">{property.estimate ? `국토부 실거래 · ${property.estimate.method === 'exact' ? '동일 면적 거래 중앙값' : '유사 면적(±5%)의 ㎡당 중앙값 환산'} · ${property.estimate.samples}건${property.estimate.partial ? ' · 일부 자료' : ''} · 최근 계약 ${property.estimate.latestTrade}` : '사용자 직접 입력 시세'} · 갱신 {new Date(property.priceUpdatedAt).toLocaleDateString('ko-KR')}</p>
        <details><summary className="annual-summary">수익률·대출·매도 예상 자금</summary>
          <dl className="owned-breakdown">
            <div><dt>취득일 · 내 지분 매입가</dt><dd>{property.acquiredOn} · {money(shareOf(property.purchasePrice, property.sharePercent))}{property.presalePrice && <small>전체 분양가 {money(property.presalePrice)}</small>}</dd></div>
            <div><dt>취득 비용 차감 후 평가차익</dt><dd>{money(metrics.netGain)}</dd></div>
            <div><dt>잔여 원금 / 임차 보증금</dt><dd>{money(metrics.balance)} / {money(property.tenantDeposit)}</dd></div>
            <div><dt>월 현금흐름 · 임대료−보유비−원리금</dt><dd>{money(metrics.cashFlow)}</dd></div>
            <div><dt>연 임대 순수익률 · 금융비용 차감 전</dt><dd>{metrics.yield === null ? '미입력' : `${metrics.yield.toFixed(1)}%`}</dd></div>
            <div><dt>매도 시 확보 예상 자금</dt><dd>{money(metrics.availableOnSale)}</dd></div>
          </dl>
          <p className="small-note">매도 예상액에서 연결 원금·이자·중도상환 수수료, 임차 보증금, 입력한 세금·거래비용을 차감했습니다.</p>
          <button className="text-button" onClick={() => setRemoving(account)}>보유 기록 삭제</button>
        </details>
        {property.market && districts.some(item => item.code === property.market?.region) && <button className="text-button" onClick={() => edit(account, true)}>실거래로 시세 갱신</button>}
      </article>)}</div>
      {holdings.length > 1 && <AdvancedSettings label="부동산별 수익률·대출·현금흐름 비교">
        <div className="table-scroll"><table><thead><tr><th>보유 부동산</th><th>지분 평가액</th><th>잔여 원금</th><th>부동산 순자산</th><th>월 현금흐름</th><th>연 임대 순수익률</th></tr></thead>
          <tbody>{holdings.map(({ account, property, metrics }) => <tr key={account.id}>
            <td>{account.name}{property.unitLabel && ` · ${property.unitLabel}`}</td><td>{money(metrics.value)}</td><td>{money(metrics.balance)}</td>
            <td>{money(metrics.equity)}</td><td>{money(metrics.cashFlow)}</td><td>{metrics.yield === null ? '미입력' : `${metrics.yield.toFixed(1)}%`}</td>
          </tr>)}</tbody></table></div>
        <p className="small-note">월 현금흐름은 대출 원리금 차감 후, 연 임대 순수익률은 금융비용 차감 전 기준입니다.</p>
      </AdvancedSettings>}
      {holdings.length > 0 && <div className="button-row"><button className="button secondary" onClick={onHousing}>매도·갈아타기·임대 전략 비교</button></div>}
    </section>
    {draft && valuating && draft.property.market && draft.property.area !== null && <Modal title="실거래 기반 시세 갱신" onClose={() => setValuating(false)} wide>
      <div className="form-body"><Suspense fallback={<p>실거래 비교를 준비 중…</p>}><OfficialPropertyPanel valuationFor={{ location: draft.property.market, area: draft.property.area }}
        onValuation={estimate => {
          changeProperty({ estimate, currentPrice: estimate.price, priceUpdatedAt: estimate.updatedAt })
          setValuating(false)
        }} /></Suspense></div>
    </Modal>}
    {draft && !valuating && <Modal title="보유 부동산 설정" onClose={() => setDraft(null)} wide>
      <form onSubmit={event => { event.preventDefault(); save() }}><div className="form-body">
        {(!existing || !existing.ownedProperty) && attachable.length > 0 && <SelectField label="이어 사용할 기존 부동산 계정" value={existing?.id ?? ''} onChange={id => {
          const target = attachable.find(item => item.id === id)
          if (target?.ownedProperty && initialSeed) {
            const estimate = target.ownedProperty.area === initialSeed.area ? initialSeed.estimate : null
            setDraft({ id: target.id, name: target.name, annualReturnPercent: target.annualReturnPercent,
              property: { ...target.ownedProperty, market: initialSeed.location, address: initialSeed.address,
                ...(estimate ? { estimate, currentPrice: estimate.price, priceUpdatedAt: estimate.updatedAt } : { estimate: null }),
              },
            })
            return
          }
          setDraft({ ...draft, id: target?.id ?? newId(), name: draft.name || target?.name || '', annualReturnPercent: target?.annualReturnPercent ?? draft.annualReturnPercent,
            property: { ...draft.property, currentPrice: draft.property.currentPrice ?? target?.value ?? null } })
        }}><option value="">새 자산 계정 만들기</option>{attachable.map(account => <option key={account.id} value={account.id}>{account.name} · {money(account.value)}</option>)}</SelectField>}
        <div className="form-grid">
          <TextField label="보유 부동산 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} />
          <TextField label="주소 (선택)" value={draft.property.address} maxLength={200} required={false} onChange={address => changeProperty({ address })} />
          <TextField label="호별로 구분할 이름 (선택)" value={draft.property.unitLabel} required={false} onChange={unitLabel => changeProperty({ unitLabel })} placeholder="예: A동, 두 번째 주택" />
          <DecimalField label="보유 전용면적" min={0.01} max={500} unit="㎡" value={draft.property.area} onChange={area => changeProperty({
            area, ...(draft.property.estimate ? { currentPrice: null, estimate: null } : {}),
          })} />
          <DecimalField label="소유 지분" min={0.0001} value={draft.property.sharePercent} onChange={sharePercent => { if (sharePercent !== null) changeProperty({ sharePercent }) }} hint="공동 명의라면 본인 지분을 입력하세요." />
          <TextField label="취득일" type="date" value={draft.property.acquiredOn} onChange={acquiredOn => changeProperty({ acquiredOn })} />
           <MoneyField label="전체 매입가" value={draft.property.purchasePrice} onChange={purchasePrice => changeProperty({ purchasePrice })} />
           <MoneyField label="전체 분양가 (선택)" value={draft.property.presalePrice ?? null} onChange={presalePrice => changeProperty({ presalePrice: presalePrice || undefined })} />
          <MoneyField label="현재 전체 시세" value={draft.property.currentPrice} onChange={currentPrice => changeProperty({ currentPrice, estimate: null, priceUpdatedAt: new Date().toISOString() })} hint="지분을 곱하기 전 한 채 전체 가격입니다." />
        </div>
        {availableMarket && <button type="button" className="button secondary" disabled={draft.property.area === null} onClick={() => setValuating(true)}>같은 단지 실거래로 시세 찾기</button>}
        <PropertyUseFields value={draft.property} onChange={changeProperty} />
        <AdvancedSettings label="연결 대출·비용·가격 상승률">
          <p className="small-note">비용·임대료·보증금에는 본인 몫만 입력하세요. 보유세는 월별로 나누어 반영합니다. 수입·지출에 같은 현금흐름이 있다면 기존 항목을 이 부동산에 연결하세요.</p>
          <div className="form-grid">{([
            ['acquisitionTax', '취득세'], ['acquisitionBrokerage', '매입 중개보수'], ['annualHoldingTax', '연 보유세'],
            ['monthlyMaintenance', '월 유지비'], ['saleTax', '예상 매도 세금'], ['saleCosts', '예상 매도 중개·거래비용'],
          ] as const).map(([key, label]) => <MoneyField key={key} label={label} value={draft.property[key]} onChange={value => changeProperty({ [key]: value ?? 0 })} />)}
          <DecimalField label="보유 부동산 연 가격 상승률" min={-100} max={1000} value={draft.annualReturnPercent}
            onChange={value => setDraft({ ...draft, annualReturnPercent: value ?? 0 })} hint="공통 경제 가정에 부동산 상승률을 입력하면 그 값이 우선합니다." /></div>
          <h3>연결할 기존 대출</h3>
          {wealth.loans.length ? wealth.loans.map(loan => otherLoans.has(loan.id)
            ? <p className="small-note" key={loan.id}>{loan.name} · 다른 부동산에 연결됨</p>
            : <CheckField key={loan.id} label={`${loan.name} 연결`} checked={draft.property.loanIds.includes(loan.id)} onChange={checked => changeProperty({
              loanIds: checked ? [...draft.property.loanIds, loan.id] : draft.property.loanIds.filter(id => id !== loan.id),
            })} />) : <p className="small-note">대출 및 부채에서 기존 대출을 등록한 뒤 연결할 수 있습니다.</p>}
        </AdvancedSettings>
        {error && <p className="negative" role="alert">{error}</p>}
      </div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button className="button primary">보유 부동산 저장</button></div></form>
    </Modal>}
    {removing && <Modal title="보유 기록을 삭제할까요?" onClose={() => setRemoving(null)}>
      <div className="form-body"><p>{removing.name}의 자산 계정이 삭제됩니다. 실제 매도는 기록되지 않으며 기존 대출은 그대로 남습니다. 이 계정을 참조하는 가상 전략을 다시 확인해야 합니다.</p></div>
      <div className="modal-footer"><button className="button secondary" onClick={() => setRemoving(null)}>취소</button><button className="button danger" onClick={() => {
        if (onChange({ ...wealth, accounts: wealth.accounts.filter(item => item.id !== removing.id) })) setRemoving(null)
      }}>보유 기록 삭제 실행</button></div>
    </Modal>}
  </div>
}
