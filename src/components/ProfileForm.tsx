import { useState, type FormEvent } from 'react'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import type { Profile } from '../domain/types'
import { money } from '../lib/format'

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

export function ProfileForm({ profile, onboarding, onSave, onSkip }: {
  profile: Profile; onboarding?: boolean; onSave: (p: Profile) => void; onSkip: () => void
}) {
  const [draft, setDraft] = useState<Profile>({ ...profile })
  const set = (key: keyof Profile, value: number | null | string) => setDraft(p => ({ ...p, [key]: value }))
  const field = (key: keyof Profile, label: string, unit = '원', max = 1e14, hint?: string) => (
    <NumberInput key={key} label={label} value={draft[key] as number | null} onChange={v => set(key, v)} unit={unit} max={max} hint={hint} />
  )
  function submit(e: FormEvent) { e.preventDefault(); onSave(draft) }
  return <form onSubmit={submit}>
    <div className="form-body">
      {onboarding && <div className="onboarding-brand"><strong className="wordmark">AFTR.</strong><p>오늘의 선택, 내일의 자산.</p></div>}
      <p className="muted form-intro">{onboarding ? '아는 것부터 시작하세요. 모든 항목은 선택이며, 나중에 바꿀 수 있습니다.' : '입력한 정보로 홈 지표를 계산합니다. 비워 둔 값은 0원으로 간주하지 않습니다.'}</p>
      <div className="form-section-title"><span>01</span><h3>나의 월 현금흐름</h3></div>
      <div className="form-grid">
        {field('monthlyTakeHome', '월평균 실수령액')}
        {field('monthlyExpenses', '월평균 생활비', '원', 1e14, '대출 원금 상환·투자 이체 제외')}
        {field('annualSalary', '계약 연봉', '원', 1e14, '세전 금액 · 실수령액과 별도 관리')}
      </div>
      <div className="form-section-title"><span>02</span><h3>현재 자산과 부채</h3></div>
      <p className="field-note">보유하지 않은 항목은 0을 입력하세요. 한 자산은 한 항목에만 입력합니다.</p>
      <div className="form-grid">
        {field('cash', '현금 및 예적금')}
        {field('investments', '주식 및 금융투자')}
        {field('pension', '연금 및 퇴직연금')}
        {field('realEstate', '부동산 및 임차 보증금')}
        {field('debt', '총부채')}
        {field('targetAssets', '목표 순자산')}
      </div>
      <details className="advanced"><summary>나이, 직장, 은퇴 및 관심 지역 설정</summary>
        <div className="form-grid">
          {field('age', '현재 나이', '세', 120)}
          {field('hireYear', '입사연도', '년', 2200)}
          <label className="field"><span>현재 직급</span><input maxLength={100} value={draft.jobTitle} onChange={e => set('jobTitle', e.target.value)} placeholder="선택 입력" /></label>
          {field('retirementAge', '목표 은퇴 나이', '세', 120)}
          <label className="field"><span>관심 거주 지역</span><input maxLength={100} value={draft.region} onChange={e => set('region', e.target.value)} placeholder="예: 서울, 동탄" /></label>
        </div>
      </details>
      <p className="privacy-note"><ShieldCheck size={16} /> 이 브라우저에만 저장됩니다. 로컬 저장소는 암호화된 금융 금고가 아닙니다.</p>
    </div>
    <div className="modal-footer">
      <button type="button" className="button secondary" onClick={onSkip}>{onboarding ? '나중에 설정' : '취소'}</button>
      <button type="submit" className="button primary">{onboarding ? '내 대시보드 시작' : '변경사항 저장'}<ArrowRight size={16} /></button>
    </div>
  </form>
}
