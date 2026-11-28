import { useState } from 'react'
import type { UserData } from '../domain/types'
import { projectPooledHousehold, type PoolOptions } from '../engines/household'
import type { ProjectionResult } from '../engines/projection'
import { CheckField, DecimalField, FinanceMetric, MoneyField } from '../components/FinanceFields'

export default function PooledHouseholdPanel({ user, partner }: { user: UserData; partner: UserData }) {
  const [accepted, setAccepted] = useState(false)
  const [options, setOptions] = useState<PoolOptions>({ accountShares: {}, loanShares: {}, duplicateMonthlyExpense: 0, partnerTransactionsFirst: false })
  const [saved, setSaved] = useState<{ signature: string; result: ProjectionResult } | null>(null)
  const signature = JSON.stringify([user, partner, options])
  const result = saved?.signature === signature ? saved.result : null
  return <div className="finance-workspace"><h3>공동 지갑 · 지분 반영 가상 원장</h3>
    <p className="notice">선택하면 두 사람의 현금을 합쳐 필수 생활비·대출·선택 주거 거래를 지급합니다. 부부간 현금 이동을 새 소득으로 잡지 않습니다. 실제 송금·계정 편집은 하지 않습니다. 두 사람의 계정에 같은 공동 자산·대출 전체가 있으면 각자 지분을 넣어 중복을 제거하세요.</p>
    <CheckField label="부부 공동 현금 사용과 지분별 자산·부채 합산 가정에 동의" checked={accepted} onChange={setAccepted} />
    <details className="advanced"><summary>공동 소유 자산·대출 지분 조정 (기본 100%)</summary>
      {[user, partner].map((member, i) => {
        const role = i === 0 ? 'primary:' : 'partner:'
        const name = i === 0 ? '본인' : '배우자'
        return <div key={role}><h4>{name}</h4><div className="form-grid">
          {member.wealth.accounts.map(a => <DecimalField key={a.id} label={`${name} ${a.name} 자산 반영 지분`} value={options.accountShares[role + a.id] ?? 100} onChange={v => { if (v !== null) setOptions({ ...options, accountShares: { ...options.accountShares, [role + a.id]: v } }) }} />)}
          {member.wealth.loans.map(l => <DecimalField key={l.id} label={`${name} ${l.name} 대출 부담 지분`} value={options.loanShares[role + l.id] ?? 100} onChange={v => { if (v !== null) setOptions({ ...options, loanShares: { ...options.loanShares, [role + l.id]: v } }) }} />)}
        </div></div>
      })}
    </details>
    <MoneyField label="매월 중복 생활비 차감액 (두 기록에 같은 지출이 있는 경우)" value={options.duplicateMonthlyExpense} onChange={v => setOptions({ ...options, duplicateMonthlyExpense: v ?? 0 })} />
    <CheckField label="같은 월 배우자 주거 거래를 본인 거래보다 먼저 실행" checked={options.partnerTransactionsFirst} onChange={v => setOptions({ ...options, partnerTransactionsFirst: v })} />
    <button className="button primary" disabled={!accepted} onClick={() => setSaved({ signature, result: projectPooledHousehold(user, partner, options) })}>공동 지갑 가상 원장 계산</button>
    <p className="small-note">기존 계정 평가액·원금·월 납입과 기존 대출 원금·추가상환을 입력 지분으로 조정합니다. 미래 거래 가격·신규 대출은 거래에 입력한 전체 금액이므로 공동 매수를 양쪽에 중복 등록하지 마세요. 지분 조정된 기존 주택의 매도는 별도 지분 시나리오를 먼저 작성해야 합니다. 차감 생활비는 고정 명목액입니다. 두 사람의 현금 비상금 설정을 합한 값을 유지합니다.</p>
    {saved && !result && <p className="small-note">공동 가정이 변경됐습니다. 다시 계산하세요.</p>}
    {accepted && result && <>{result.errors.map(e => <p className="notice" role="alert" key={e}>{e}</p>)}
      {result.failure && <p className="notice" role="alert">{result.failure.month} 공동 원장 필수 자금 부족/계산 한도. 이후 월은 확정하지 않습니다.</p>}
      <div className="finance-results compact-results"><FinanceMetric label="공동 원장 완료 구간말 순자산" value={result.rows.at(-1)?.netWorth ?? null} hidden={false} /><FinanceMetric label="공동 원장 완료 구간말 현금" value={result.rows.at(-1)?.cash ?? null} hidden={false} /><FinanceMetric label="공동 원장 완료 구간말 부채" value={result.rows.at(-1)?.debt ?? null} hidden={false} /></div>
      <p className="small-note">{result.rows.length}개월 완료 · {result.rows.at(-1)?.month ?? '완료 월 없음'}. 세법상 합산 과세·부부 증여·공동 대출 심사를 자동 판정하지 않습니다.</p>
    </>}
  </div>
}
