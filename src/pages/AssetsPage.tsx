import { useState } from 'react'
import { ArrowDown, ArrowUp, ArrowRightLeft, Plus, Trash2 } from 'lucide-react'
import { assetLabels, type AssetAccount, type AssetKind, type WealthData } from '../domain/wealth'
import type { Profile } from '../domain/types'
import { summarizeAccounts, transferBetweenAccounts } from '../engines/assets'
import { resolveBalances } from '../engines/financialLedger'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import AssumptionField, { assumptionExamples } from '../components/AssumptionField'
import { CheckField, DecimalField, FinanceMetric, MoneyField, newId, PrivacyCover, SelectField, TextField, thisMonth } from '../components/FinanceFields'

type Draft = Omit<AssetAccount, 'value'> & { value: number | null }
const initialAccount = (): Draft => ({
  id: newId(), name: '', kind: 'cash', value: null, principal: null,
  monthlyContribution: 0, annualReturnPercent: 0, annualDistributionPercent: 0,
  distributionTaxPercent: 0, annualFeePercent: 0, distributionMode: 'reinvest',
  liquid: true, availableFrom: null, housingEligible: true,
})
export default function AssetsPage({ wealth, profile, hidden, onChange, onOwned }: {
  wealth: WealthData; profile: Profile; hidden: boolean; onChange: (value: WealthData) => boolean; onOwned: () => void
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [transfer, setTransfer] = useState<{ from: string; to: string; amount: number | null } | null>(null)
  const [error, setError] = useState('')
  const [copying, setCopying] = useState(false)
  const totals = summarizeAccounts(wealth.accounts, thisMonth())
  const { totalAssets, assetMissing } = resolveBalances(profile, wealth)
  const fmt = (n: number | null) => money(n, hidden)
  const canCopy = [profile.cash, profile.investments, profile.pension, profile.realEstate].every(v => v !== null) && !wealth.accounts.length
  function changeOrder(index: number, direction: number) {
    const accounts = [...wealth.accounts]
    const target = index + direction
    if (target < 0 || target >= accounts.length) return
    const previous = accounts[index]
    accounts[index] = accounts[target]
    accounts[target] = previous
    onChange({ ...wealth, accounts })
  }
  function copyProfile() {
    const accounts: AssetAccount[] = [
      ['deposit', '현금·예적금 요약', profile.cash],
      ['investment', '금융투자 요약', profile.investments],
      ['pension', '연금 요약', profile.pension],
      ['property', '부동산·보증금 요약', profile.realEstate],
    ].map(([kind, name, value]) => ({
      ...initialAccount(), kind: kind as AssetKind, name: name as string, value: value as number,
      liquid: kind === 'investment', housingEligible: kind === 'investment',
    }))
    if (onChange({ ...wealth, accounts })) setCopying(false)
  }
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <div className="finance-controls"><div><span className="eyebrow">ASSETS, NOT JUST NUMBERS</span><p className="muted small-note">평가액, 납입, 수익과 실제로 쓸 수 있는 돈을 구분합니다.</p></div><div className="button-row no-margin"><button className="button secondary" onClick={() => { setError(''); setTransfer({ from: wealth.accounts[0]?.id ?? '', to: wealth.accounts[1]?.id ?? '', amount: null }) }} disabled={wealth.accounts.length < 2}><ArrowRightLeft size={15} />계정 간 이체</button><button className="button primary" onClick={() => setDraft(initialAccount())}><Plus size={15} />자산 계정 추가</button></div></div>
    <div className="finance-results"><FinanceMetric label="총자산" value={totalAssets} hidden={hidden} note={assetMissing ? '입력한 금액만 합산' : '홈과 같은 금액'} /><FinanceMetric label="지금 꺼내 쓸 수 있는 돈" value={totals.liquid} hidden={hidden} note="등록 계정의 인출 조건 반영" /><FinanceMetric label="집을 살 때 사용할 수 있는 돈" value={totals.housingEquity} hidden={hidden} note="연금·부동산 제외 · 대출·거래비용 전" /><FinanceMetric label="입력된 투자 원금 합계" value={totals.principal} hidden={hidden} note="하나라도 원금 미입력 시 계산하지 않음" /></div>
    <section className="panel editor-panel"><h2>현재 자산 집계 기준</h2><p className="small-note">등록한 계정은 홈과 미래 자산에 자동 반영됩니다. 현금·예적금, 투자, 연금, 부동산·보증금은 분류별로 기존 요약과 상세 계정 중 하나만 사용합니다.</p>
      <AdvancedSettings label="기존 요약 사용 범위"><CheckField label="등록한 자산 계정으로 홈·미래 자산 계산 (기본 정보 요약을 대체)" checked={wealth.useAccounts} onChange={useAccounts => onChange({ ...wealth, useAccounts })} />
        <p className="small-note">선택하면 상세 계정이 없는 분류의 요약도 제외합니다. 기존 요약과 과거 기록은 삭제하지 않습니다.</p>
        {canCopy && <button className="button secondary" onClick={() => setCopying(true)}>기본 정보의 자산 요약 가져오기</button>}
      </AdvancedSettings>
    </section>
    <section className="panel editor-panel"><div className="inline-heading"><div><h2>나의 자산 계정</h2><p className="small-note">월 납입은 현금에서 이체합니다. 현금이 부족하면 목록 위 계정부터 배분하며 미납입 금액을 표시합니다.</p></div><button className="button secondary" onClick={onOwned}>보유 부동산 관리</button></div>
      {wealth.accounts.length ? <div className="table-scroll"><table><thead><tr><th>계정 / 종류</th><th>현재 평가액</th><th>월 납입</th><th>연 가격 수익률</th><th>설정 / 납입 순서</th></tr></thead><tbody>{wealth.accounts.map((a, index) => <tr key={a.id}><td>{a.name}<small className="cell-detail">{assetLabels[a.kind]} · {a.liquid ? '유동성 선택' : '비유동'}{a.availableFrom ? ` · ${a.availableFrom} 이후` : ''}</small></td><td>{fmt(a.value)}</td><td>{fmt(a.monthlyContribution)}</td><td>{a.annualReturnPercent}%</td><td>{a.ownedProperty ? <button className="text-button" onClick={onOwned}>보유 정보</button> : <><button className="text-button" onClick={() => setDraft({ ...a })}>수정</button><button className="icon-button" aria-label={`${a.name} 우선순위 올리기`} disabled={index === 0} onClick={() => changeOrder(index, -1)}><ArrowUp size={13} /></button><button className="icon-button" aria-label={`${a.name} 우선순위 내리기`} disabled={index === wealth.accounts.length - 1} onClick={() => changeOrder(index, 1)}><ArrowDown size={13} /></button><button className="icon-button" aria-label={`${a.name} 자산 삭제`} onClick={() => setRemoving(a.id)}><Trash2 size={14} /></button></>}</td></tr>)}</tbody></table></div> : <p className="empty-copy">등록된 자산이 없습니다. 보유한 계정부터 추가하세요.</p>}
    </section>
    <div className="notice subtle">입력한 수익률은 사용자 가정이며 시장 예측이 아닙니다. 가격 수익률과 배당·이자 분배율을 중복 입력하지 마세요. 분배금 공제만 계산하며 매도 시 양도세는 아직 반영하지 않습니다. 기본 수익률·비용 0%는 변경 가능한 ‘변화 없음’ 가정입니다.</div>
    {draft && <Modal title="자산 계정 설정" onClose={() => setDraft(null)} wide><form onSubmit={e => { e.preventDefault(); if (draft.value === null) return; const account = { ...draft, value: draft.value }; const accounts = wealth.accounts.some(a => a.id === account.id) ? wealth.accounts.map(a => a.id === account.id ? account : a) : [...wealth.accounts, account]; if (onChange({ ...wealth, accounts })) setDraft(null) }}><div className="form-body"><div className="form-grid">
      <TextField label="자산 계정 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} /><SelectField label="자산 종류" value={draft.kind} onChange={kind => setDraft({ ...draft, kind: kind as AssetKind, liquid: ['cash', 'investment', 'deposit'].includes(kind), housingEligible: ['cash', 'investment', 'deposit'].includes(kind), monthlyContribution: kind === 'cash' ? 0 : draft.monthlyContribution, availableFrom: kind === 'cash' ? null : draft.availableFrom })}>{Object.entries(assetLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}</SelectField>
      <MoneyField label="현재 평가액" value={draft.value} onChange={value => setDraft({ ...draft, value })} />
      {draft.kind !== 'cash' && <MoneyField label="월 추가 납입액" value={draft.monthlyContribution} onChange={v => setDraft({ ...draft, monthlyContribution: v ?? 0 })} />}
       <AssumptionField label="연 가격 수익률 (분배금 제외)" min={-100} max={1000} value={draft.annualReturnPercent} examples={assumptionExamples.investment} recommended={0} alwaysEditable onChange={v => setDraft({ ...draft, annualReturnPercent: v ?? 0 })} />
    </div><AdvancedSettings label="원금·배당·인출 조건"><div className="form-grid">
      <MoneyField label="투자 원금 (선택)" value={draft.principal} onChange={principal => setDraft({ ...draft, principal })} />
      <DecimalField label="연 배당·이자 분배율" value={draft.annualDistributionPercent} onChange={v => setDraft({ ...draft, annualDistributionPercent: v ?? 0 })} /><DecimalField label="분배금 공제율" value={draft.distributionTaxPercent} onChange={v => setDraft({ ...draft, distributionTaxPercent: v ?? 0 })} /><DecimalField label="연 운용 비용률" value={draft.annualFeePercent} onChange={v => setDraft({ ...draft, annualFeePercent: v ?? 0 })} />
      <SelectField label="분배금 처리" value={draft.distributionMode} onChange={v => setDraft({ ...draft, distributionMode: v as AssetAccount['distributionMode'] })}><option value="reinvest">계정 내 재투자</option><option value="cash">현금 계정으로 수령</option></SelectField>
      {draft.kind !== 'cash' && <label className="field"><span>인출 가능 월 (선택)</span><input aria-label="자산 인출 가능 월" type="month" value={draft.availableFrom ?? ''} onChange={e => setDraft({ ...draft, availableFrom: e.target.value || null })} /></label>}
    </div>{draft.kind !== 'cash' && <CheckField label="유동자산으로 분류 (인출 가능 월도 충족해야 함)" checked={draft.liquid} onChange={liquid => setDraft({ ...draft, liquid })} />}<CheckField label="주택 구매에 사용할 수 있는 금융자산" checked={draft.housingEligible} onChange={housingEligible => setDraft({ ...draft, housingEligible })} /><p className="small-note">연금은 인출 월 미설정 시 잠금 상태입니다. 잠긴 계정의 분배금은 재투자합니다. 연금·보유 부동산은 주택용 금융 자기자본에서 제외합니다.</p></AdvancedSettings></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button type="submit" className="button primary" disabled={draft.value === null}>자산 저장</button></div></form></Modal>}
    {transfer && <Modal title="현재 계정 간 이체" onClose={() => setTransfer(null)}><form onSubmit={e => { e.preventDefault(); try { if (transfer.amount === null) return; const accounts = transferBetweenAccounts(wealth.accounts, transfer.from, transfer.to, transfer.amount, thisMonth()); if (onChange({ ...wealth, accounts })) setTransfer(null) } catch (err) { setError(err instanceof Error ? err.message : '이체를 확인하세요.') } }}><div className="form-body"><p className="muted">실제 이체한 금액만 반영하세요. 총자산과 순자산은 변하지 않으며 수입으로 기록하지 않습니다.</p><SelectField label="출금 계정" value={transfer.from} onChange={from => setTransfer({ ...transfer, from })}>{wealth.accounts.map(a => <option value={a.id} key={a.id}>{a.name}</option>)}</SelectField><SelectField label="입금 계정" value={transfer.to} onChange={to => setTransfer({ ...transfer, to })}>{wealth.accounts.map(a => <option value={a.id} key={a.id}>{a.name}</option>)}</SelectField><MoneyField label="이체 금액" value={transfer.amount} onChange={amount => setTransfer({ ...transfer, amount })} /><p className="small-note">세금·거래비용 없는 계정 이동만 지원합니다. 부동산·보증금 거래는 제외합니다.</p>{error && <p role="alert" className="negative">{error}</p>}</div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setTransfer(null)}>취소</button><button type="submit" className="button primary" disabled={transfer.amount === null}>이체 반영</button></div></form></Modal>}
    {removing && <Modal title="자산 계정을 삭제할까요?" onClose={() => setRemoving(null)}><div className="form-body"><p>계정 기반 집계를 사용 중이면 현재 총자산도 달라집니다. 실제 매도나 수입으로 기록하지 않습니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setRemoving(null)}>취소</button><button className="button danger" onClick={() => { if (onChange({ ...wealth, accounts: wealth.accounts.filter(a => a.id !== removing) })) setRemoving(null) }}>자산 삭제 실행</button></div></Modal>}
    {copying && <Modal title="기존 자산 요약을 가져올까요?" onClose={() => setCopying(false)}><div className="form-body"><p>원금·수익률·인출 조건은 알 수 없으므로 원금은 미입력, 수익률은 변화 없음(0%) 가정으로 만듭니다. 현금·예적금 요약은 사용 가능 현금으로 가정하지 않고 비유동 예적금으로 가져옵니다. 부동산과 보증금도 직접 구분해 주세요.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setCopying(false)}>취소</button><button className="button primary" onClick={copyProfile}>요약 가져오기</button></div></Modal>}
  </div>
}
