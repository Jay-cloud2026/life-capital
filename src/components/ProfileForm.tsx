import { lazy, Suspense, useState, type FormEvent } from 'react'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import type { PersonalProfile, Profile, UserData } from '../domain/types'
import { districts, provinces, searchRegions } from '../domain/propertyRegions'
import { salaryBasis } from '../engines/salary'
import { resolveBalances } from '../engines/financialLedger'
import { money } from '../lib/format'
import { AdvancedSettings } from './SettingsEditor'
import { SelectField, TextField, todayLocal } from './FinanceFields'
import type { PayrollImportChanges } from '../domain/payroll'

const SmartImportPanel = lazy(() => import('../pages/SmartImportPanel'))

export function NumberInput({ label, value, onChange, unit = '원', max = 1e14, hint }: {
  label: string; value: number | null; onChange: (n: number | null) => void
  unit?: string; max?: number; hint?: string
}) {
  return <label className="field">
    <span>{label}</span>
    <div className="input-wrap">
      <input
        aria-label={label} inputMode="numeric" type="text"
        autoComplete="off" placeholder="미입력"
        value={value === null ? '' : value.toLocaleString('ko-KR')}
        onChange={e => {
          const raw = e.target.value.replaceAll(',', '')
          if (raw === '') onChange(null)
          else if (/^\d+$/.test(raw) && Number(raw) <= max) onChange(Number(raw))
        }}
      />
      <span>{unit}</span>
    </div>
    <small>{hint ?? (unit === '원' && value !== null ? money(value) : '선택 입력')}</small>
  </label>
}

export function ProfileForm({ user, onboarding, onSave, onSkip, onPayroll }: {
  user: UserData; onboarding?: boolean; onSave: (p: Profile, openingCash: number | null) => void; onSkip: () => void
  onPayroll: (changes: PayrollImportChanges) => boolean
}) {
  const { profile, wealth, finance } = user
  const [draft, setDraft] = useState<Profile>({ ...profile })
  const [openingCash, setOpeningCash] = useState<number | null>(null)
  const [marketSearch, setMarketSearch] = useState('')
  const [smart, setSmart] = useState(false)
  const owned = wealth.accounts.filter(account => account.ownedProperty).length
  const { totalAssets, loanBalance } = resolveBalances(profile, wealth)
  const personal: PersonalProfile = draft.personal ?? {
    residence: '', markets: profile.region ? [...new Set(searchRegions(profile.region).filter(({ district }) => district.name === profile.region || district.label === profile.region).map(item => item.district.code))].slice(0, 1) : [],
    marital: '', children: '', latestBirth: '', homes: '', firstHome: '',
  }
  const change = (value: Partial<PersonalProfile>) => setDraft(previous => ({ ...previous, personal: { ...personal, ...value } }))
  const markets = searchRegions(marketSearch)
  const annual = salaryBasis(finance.salary, profile).annual
  const set = (key: keyof Profile, value: number | null | string) => setDraft(p => ({ ...p, [key]: value }))
  const field = (key: keyof Profile, label: string, unit = '원', max = 1e14, hint?: string) => (
    <NumberInput key={key} label={label} value={draft[key] as number | null} onChange={v => set(key, v)} unit={unit} max={max} hint={hint} />
  )
  function submit(e: FormEvent) {
    e.preventDefault()
    onSave({ ...draft, personal }, openingCash)
  }
  if (smart) return <Suspense fallback={<p className="form-body">서류 분석 준비 중…</p>}><SmartImportPanel user={user} onClose={() => setSmart(false)}
    onApply={changes => {
      if (!onPayroll(changes)) return false
      setDraft(previous => ({ ...previous, ...(changes.contract === undefined ? {} : { annualSalary: changes.contract }),
        ...(changes.net === undefined ? {} : { monthlyTakeHome: changes.net }) }))
      return true
    }} /></Suspense>
  return <form onSubmit={submit}>
    <div className="form-body">
      {onboarding && <div className="onboarding-brand"><strong className="wordmark">AFTR.</strong><p>오늘의 선택, 내일의 자산.</p></div>}
      <p className="muted form-intro">{onboarding ? '아는 것부터 시작하세요. 모든 항목은 선택이며, 나중에 바꿀 수 있습니다.' : '입력한 정보로 홈 지표를 계산합니다. 비워 둔 값은 0원으로 간주하지 않습니다.'}</p>
      <button type="button" className="button secondary" onClick={() => setSmart(true)}>서류로 자동 등록</button>
      <h3 className="settings-basic-title">나에게 맞는 집 찾기</h3>
      <div className="form-grid">
        <SelectField label="만 나이" value={draft.age === null ? '' : String(draft.age)} onChange={value => set('age', value === '' ? null : Number(value))}><option value="">잘 모르겠어요 · 건너뛰기</option>{Array.from({ length: 121 }, (_, age) => <option key={age} value={age}>{age}세</option>)}</SelectField>
        <SelectField label="지금 사는 지역" value={personal.residence} onChange={residence => change({ residence })}><option value="">건너뛰기</option>{provinces.map(province => <option key={province}>{province}</option>)}</SelectField>
        <SelectField label="결혼 상태" value={personal.marital} onChange={v => change({ marital: v as PersonalProfile['marital'] })}>
          <option value="">잘 모르겠어요 · 건너뛰기</option><option value="single">결혼하지 않았어요</option><option value="engaged">3개월 안에 결혼할 예정이에요</option><option value="recent">결혼한 지 7년 이내예요</option><option value="married">결혼한 지 7년 넘었어요</option>
        </SelectField>
        <SelectField label="자녀 수" value={personal.children} onChange={v => change({ children: v as PersonalProfile['children'], latestBirth: v === '0' ? '' : personal.latestBirth })}>
          <option value="">건너뛰기</option><option value="0">없어요</option><option value="1">1명</option><option value="2+">2명 이상</option>
        </SelectField>
        {personal.children && personal.children !== '0' && <TextField label="가장 어린 자녀의 생일 (선택)" value={personal.latestBirth} type="date" required={false} onChange={latestBirth => { if (!latestBirth || latestBirth <= todayLocal()) change({ latestBirth }) }} />}
        <SelectField label="함께 사는 가족이 가진 집" value={personal.homes} onChange={v => change({ homes: v as PersonalProfile['homes'], firstHome: v && v !== '0' ? 'no' : personal.firstHome })}>
          <option value="">잘 모르겠어요 · 건너뛰기</option><option value="0">없어요</option><option value="1">1채</option><option value="2+">2채 이상</option>
        </SelectField>
        <SelectField label="가족 모두 처음 사는 집인가요?" value={personal.firstHome} onChange={v => change({ firstHome: v as PersonalProfile['firstHome'] })}>
          <option value="">잘 모르겠어요</option><option value="yes" disabled={!!(personal.homes && personal.homes !== '0') || owned > 0}>네, 소유한 적 없어요</option><option value="no">아니요, 소유한 적 있어요</option>
        </SelectField>
      </div>
      <p className="small-note">집 수에는 분양권·입주권과 따로 사는 배우자의 집도 포함해 주세요.{owned > 0 && ` 보유 부동산에 ${owned}건이 이미 등록되어 있어요.`}</p>
      {personal.marital && personal.marital !== 'single' && <NumberInput label="함께 심사받는 사람의 세전 연 소득" value={personal.coIncome ?? null} onChange={coIncome => change({ coIncome })}
        hint="모르면 비워 두세요. 소득이 없는 경우에는 0원을 입력하면 됩니다." />}
      <TextField label="관심 지역 검색" value={marketSearch} required={false} onChange={setMarketSearch} placeholder="예: 서울 강남, 동탄" />
      {marketSearch.trim() && <div className="button-row">{[...new Map(markets.map(({ district }) => [district.code, district])).values()].slice(0, 8).map(district =>
        <button key={district.code} type="button" className="button secondary" disabled={personal.markets.includes(district.code) || personal.markets.length >= 5}
          onClick={() => { change({ markets: [...personal.markets, district.code] }); setMarketSearch('') }}>{district.province} {district.label} 추가</button>)}
        {!markets.length && <small>시·군·구 이름으로 찾아보세요.</small>}</div>}
      <div className="button-row">{personal.markets.map((code, i) => <button key={code} type="button" className="button secondary"
        onClick={() => change({ markets: personal.markets.filter(value => value !== code) })}>{districts.find(d => d.code === code)?.name} {i === 0 ? '(기본 지역) ' : ''}빼기</button>)}</div>
      <h3 className="settings-basic-title">기본 설정</h3>
      {(wealth.accounts.length > 0 || wealth.loans.length > 0 || annual !== null) && <p className="small-note">이미 등록한 연 소득 {money(annual)} · 자산 {money(totalAssets)} · 대출 잔액 {money(loanBalance)}을 연결합니다.</p>}
      {onboarding && !wealth.accounts.length && profile.cash === null && <NumberInput label="지금 바로 쓸 수 있는 입출금 잔액" value={openingCash} onChange={setOpeningCash} hint="입력하면 자산에 한 번 등록되고 미래 계획에서 재사용됩니다." />}
      <div className="form-grid">
        {onboarding && annual === null && field('annualSalary', '계약 연봉', '원', 1e14, '세금과 보험료를 떼기 전의 연봉')}
        {field('monthlyTakeHome', '월평균 실수령액')}
        {field('monthlyExpenses', '월평균 생활비', '원', 1e14, '대출 원금 상환·투자 이체 제외')}
        {openingCash === null && field('cash', '현금 및 예적금')}
        {field('debt', '총부채')}
        {field('targetAssets', '목표 순자산')}
      </div>
      <p className="input-summary">월 생활비 차감 후 예상 잉여 <strong>{money(draft.monthlyTakeHome === null || draft.monthlyExpenses === null ? null : draft.monthlyTakeHome - draft.monthlyExpenses)}</strong></p>
      {[draft.investments, draft.pension, draft.realEstate].some(value => value === null) && <div className="button-row">
        <button type="button" className="button secondary" onClick={() => setDraft(value => ({
          ...value, investments: value.investments ?? 0, pension: value.pension ?? 0, realEstate: value.realEstate ?? 0,
        }))}>보유하지 않은 자산에 0원 적용</button>
        <p className="small-note">금융투자·연금·부동산 중 비어 있는 금액을 0원으로 설정합니다. 실제 보유하지 않을 때만 사용하세요.</p>
      </div>}
      <AdvancedSettings label="연봉·보유 자산·개인 정보">
        <p className="small-note">보유하지 않은 항목은 0을 입력하세요. 한 자산은 한 항목에만 입력합니다.</p>
        <div className="form-grid">
          {(!onboarding || annual !== null) && field('annualSalary', '계약 연봉', '원', 1e14, '세전 금액 · 실수령액과 별도 관리')}
          {field('investments', '주식 및 금융투자')}
          {field('pension', '연금 및 퇴직연금')}
          {field('realEstate', '부동산 및 임차 보증금')}
          {field('hireYear', '입사연도', '년', 2200)}
          <label className="field"><span>현재 직급</span><input maxLength={100} value={draft.jobTitle} onChange={e => set('jobTitle', e.target.value)} placeholder="선택 입력" /></label>
          {field('retirementAge', '목표 은퇴 나이', '세', 120)}
          <label className="field"><span>관심 거주 지역</span><input maxLength={100} value={draft.region} onChange={e => set('region', e.target.value)} placeholder="예: 서울, 동탄" /></label>
        </div>
      </AdvancedSettings>
      <p className="privacy-note"><ShieldCheck size={16} /> 이 브라우저에만 저장됩니다. 로컬 저장소는 암호화된 금융 금고가 아닙니다.</p>
    </div>
    <div className="modal-footer">
      <button type="button" className="button secondary" onClick={onSkip}>{onboarding ? '나중에 설정' : '취소'}</button>
      <button type="submit" className="button primary">{onboarding ? '내 대시보드 시작' : '변경사항 저장'}<ArrowRight size={16} /></button>
    </div>
  </form>
}
