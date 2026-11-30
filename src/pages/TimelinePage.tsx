import { useState } from 'react'
import { CalendarDays, Plus, Trash2 } from 'lucide-react'
import type { UserData } from '../domain/types'
import type { LifeEvent, SimulationData } from '../domain/simulation'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'
import { AdvancedSettings } from '../components/SettingsEditor'
import { CheckField, MoneyField, newId, PrivacyCover, SelectField, TextField } from '../components/FinanceFields'

type Draft = Omit<LifeEvent, 'amount'> & { amount: number | null }
export default function TimelinePage({ user, hidden, onChange }: { user: UserData; hidden: boolean; onChange: (value: SimulationData) => boolean }) {
  const sim = user.simulation
  const [draft, setDraft] = useState<Draft | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const events = [...sim.events].sort((a, b) => a.startMonth.localeCompare(b.startMonth))
  if (hidden) return <PrivacyCover />
  return <div className="finance-workspace">
    <section className="panel editor-panel"><div className="inline-heading"><div><h2>삶의 변화도, 계산의 일부로</h2><p className="small-note">일회성·지속적 세후 수입/생활비 변화와 급여 중단을 미래 현금흐름에 반영합니다.</p></div><button className="button primary" onClick={() => setDraft({ id: newId(), name: '', category: '기타', startMonth: user.wealth.projection.startMonth, endMonth: null, frequency: 'once', kind: 'expense', direction: 'increase', amount: null })}><Plus size={15} />인생 이벤트 추가</button></div><CheckField label="인생 이벤트를 미래 자산·목표 역산에 적용" checked={sim.applyEvents} onChange={applyEvents => onChange({ ...sim, applyEvents })} /><p className="small-note">시나리오에는 비교 기준을 고정한 당시의 이벤트만 복사됩니다. 실제 기록·현재 자산·급여 설정은 바꾸지 않습니다.</p></section>
    <section className="panel editor-panel">{events.length ? <div className="timeline-list">{events.map(event => <article key={event.id}><div className="timeline-date"><CalendarDays size={17} /><strong>{event.startMonth}</strong><small>{event.category}</small></div><div className="timeline-content"><h3>{event.name}</h3><p>{event.kind === 'pauseSalary' ? '기본 급여 중단' : `${event.kind === 'income' ? '세후 수입' : '생활비'} ${event.direction === 'increase' ? '+' : '−'}${money(event.amount)}`} · {event.frequency === 'once' ? '일회성' : `${event.endMonth ?? '계속'}까지 매월`}</p><div className="button-row no-margin"><button className="text-button" onClick={() => setDraft({ ...event })}>수정</button><button className="icon-button" aria-label={`${event.name} 이벤트 삭제`} onClick={() => setRemoving(event.id)}><Trash2 size={14} /></button></div></div></article>)}</div> : <p className="empty-copy">등록된 인생 이벤트가 없습니다.</p>}</section>
    <div className="notice subtle">주택·계좌 간 거래, 배우자 자산 합산, 퇴직금/연금 산식은 이 화면의 단순 지출 이벤트로 처리하지 않습니다. 급여 중단은 본업 급여를 중단하며 상세 모드의 별도 부업·날짜가 지정된 고정 성과급은 유지될 수 있습니다.</div>
    {draft && <Modal title="인생 이벤트 설정" onClose={() => setDraft(null)} wide><form onSubmit={e => { e.preventDefault(); if (draft.amount === null) return; const event = { ...draft, amount: draft.amount }; const events = sim.events.some(v => v.id === event.id) ? sim.events.map(v => v.id === event.id ? event : v) : [...sim.events, event]; if (onChange({ ...sim, events })) setDraft(null) }}><div className="form-body">
      <div className="form-grid">
        <TextField label="이벤트 이름" value={draft.name} onChange={name => setDraft({ ...draft, name })} />
        <TextField label="이벤트 시작 월" type="month" value={draft.startMonth} onChange={startMonth => setDraft({ ...draft, startMonth })} />
        <SelectField label="이벤트 재무 효과" value={draft.kind} onChange={v => setDraft({ ...draft, kind: v as LifeEvent['kind'], ...(v === 'pauseSalary' ? { amount: 0, frequency: 'monthly' as const } : {}) })}><option value="expense">생활비 변화</option><option value="income">세후 수입 변화</option><option value="pauseSalary">기본 급여 중단</option></SelectField>
        {draft.kind !== 'pauseSalary' && <><SelectField label="변화 방향" value={draft.direction} onChange={v => setDraft({ ...draft, direction: v as LifeEvent['direction'] })}><option value="increase">증가</option><option value="decrease">감소</option></SelectField><MoneyField label="이벤트 세후 금액" value={draft.amount} onChange={amount => setDraft({ ...draft, amount })} /></>}
      </div>
      <p className="small-note">{draft.frequency === 'once' ? '시작 월 1회' : `매월 · ${draft.endMonth ? `${draft.endMonth}까지` : '종료 월 미지정'}`} 적용</p>
      <AdvancedSettings label="유형·반복·종료 월"><div className="form-grid">
        <SelectField label="이벤트 분류" value={draft.category} onChange={category => setDraft({ ...draft, category })}>{['승진', '이직', '휴직', '퇴사', '은퇴', '결혼', '출산', '자동차 소비', '여행', '교육', '가족 지원', '상속·증여', '기타'].map(c => <option key={c}>{c}</option>)}</SelectField>
        <SelectField label="이벤트 반복" value={draft.frequency} onChange={v => setDraft({ ...draft, frequency: v as LifeEvent['frequency'] })}>{draft.kind !== 'pauseSalary' && <option value="once">일회성</option>}<option value="monthly">매월</option></SelectField>
        <label className="field"><span>종료 월 (선택)</span><input aria-label="이벤트 종료 월" type="month" value={draft.endMonth ?? ''} onChange={e => setDraft({ ...draft, endMonth: e.target.value || null })} /></label>
      </div></AdvancedSettings><p className="small-note">생활비 감소는 0원까지만 반영되며 모든 변화 금액은 고정 명목 금액입니다.</p>
    </div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button className="button primary" type="submit" disabled={draft.amount === null}>이벤트 저장</button></div></form></Modal>}
    {removing && <Modal title="이벤트를 삭제할까요?" onClose={() => setRemoving(null)}><div className="form-body"><p>현재 미래 시뮬레이션에서 제거됩니다. 이미 저장한 시나리오 기준과 스냅샷은 변하지 않습니다.</p></div><div className="modal-footer"><button className="button secondary" onClick={() => setRemoving(null)}>취소</button><button className="button danger" onClick={() => { if (onChange({ ...sim, events: sim.events.filter(e => e.id !== removing) })) setRemoving(null) }}>이벤트 삭제 실행</button></div></Modal>}
  </div>
}
