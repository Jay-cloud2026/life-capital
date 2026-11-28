import { useEffect, useRef, useState } from 'react'
import type { SalarySettings } from '../domain/finance'
import type { ScheduleLimits, ScheduleResult, WorkSlot } from '../engines/workSchedule'
import { CheckField, DecimalField, MoneyField, newId, SelectField, TextField } from '../components/FinanceFields'
import { money } from '../lib/format'
import { Modal } from '../components/Modal'

export default function WorkSchedulePanel({ settings }: { settings: SalarySettings }) {
  const [slots, setSlots] = useState<(WorkSlot & { fixed: boolean })[]>([])
  const [draft, setDraft] = useState<(WorkSlot & { fixed: boolean }) | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [limits, setLimits] = useState<ScheduleLimits>({ weeklyHours: 52, weeklyExtra: 12, dailyHours: 12, minRestHours: 11, maxConsecutiveDays: 6, totalExtraHours: 40, fatiguePrice: 0, target: null, objective: 'minTime' })
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<{ signature: string; result: ScheduleResult } | null>(null)
  const worker = useRef<Worker | null>(null)
  const signature = JSON.stringify([settings, slots, limits])
  const result = saved?.signature === signature ? saved.result : null
  useEffect(() => () => worker.current?.terminate(), [])
  const cancel = () => { worker.current?.terminate(); worker.current = null; setBusy(false) }
  function run() {
    cancel(); setBusy(true)
    const job = new Worker(new URL('../workers/schedule.worker.ts', import.meta.url), { type: 'module' }); worker.current = job
    job.onmessage = e => { setSaved({ signature, result: e.data }); cancel() }
    job.onerror = () => { setSaved({ signature, result: { errors: ['일정 Worker 실행 오류'], plan: null, maximumIncome: 0, evaluated: 0 } }); cancel() }
    job.postMessage({ settings, fixed: slots.filter(s => s.fixed), candidates: slots.filter(s => !s.fixed), limits })
  }
  return <section className="panel editor-panel span-columns"><h2>일정·휴식·워라밸 제약 자동 탐색</h2>
    <p className="notice">후보 슬롯 전체 조합(최대 18개)을 비교합니다. 확정된 정규·추가 근무와 이전/다음 주 경계 일정을 직접 모두 입력해야 합니다. 기존 캘린더는 시각 정보가 없어 자동 전환하지 않습니다. 한국 현지 시각·근무 시작 날짜 기준, 월요일~일요일 주간 배분입니다.</p>
    <p className="small-note">일반 연장근로 참고: <a href="https://www.law.go.kr/LSW/lsLinkProc.do?lsNm=근로기준법&amp;joNo=005300&amp;mode=11" target="_blank" rel="noreferrer">근로기준법 제53조</a>의 합의 연장 주 12시간(2026-11-28 확인). 52시간은 일반 주40+연장12 참고 프로필입니다. 일 12시간·11시간 휴식·연속6일은 수정 가능한 보수적 계획 가정이며 모든 근로자에게 일률적으로 적용되는 법정 기준이라는 뜻이 아닙니다. 사업장·특례·탄력제·휴게 시점·합의 요건 판정은 별도입니다.</p>
    <div className="form-grid">
      <SelectField label="일정 탐색 목적" value={limits.objective} onChange={v => setLimits({ ...limits, objective: v as ScheduleLimits['objective'] })}><option value="minTime">목표 달성 최소 시간</option><option value="maxIncome">제약 내 최대 수입</option><option value="balanced">수입 − 피로 비용</option></SelectField>
      <MoneyField label="일정 목표 추가 세후 수입 (빈칸은 목표 없음)" value={limits.target} onChange={v => setLimits({ ...limits, target: v })} />
      {([['weeklyHours', '주 전체 근무시간 한도', 168], ['weeklyExtra', '주 추가 근무시간 한도', 168], ['dailyHours', '일 근무시간 한도', 24], ['minRestHours', '근무일 사이 최소 연속 휴식', 48], ['totalExtraHours', '후보 추가근무 총 시간 한도', 744], ['maxConsecutiveDays', '최대 연속 근무일', 31]] as const).map(([key, label, max]) => <DecimalField key={key} label={label} unit={key === 'maxConsecutiveDays' ? '일' : '시간'} max={max} min={key === 'maxConsecutiveDays' ? 1 : 0} value={limits[key]} onChange={v => { if (v !== null && (key !== 'maxConsecutiveDays' || Number.isInteger(v))) setLimits({ ...limits, [key]: v }) }} />)}
      <MoneyField label="피로 점수·시간당 비용 가정 (원)" value={limits.fatiguePrice} onChange={v => setLimits({ ...limits, fatiguePrice: v ?? 0 })} />
    </div><div className="button-row"><button className="button secondary" onClick={() => setDraft({ id: newId(), start: '', end: '', typeId: null, breakMinutes: 0, fatigue: 0, fixed: true })}>확정·후보 근무 슬롯 추가</button></div>
    {slots.map(s => <div className="property-row" key={s.id}><span>{s.fixed ? '확정' : '후보'} · {s.start.replace('T', ' ')} ~ {s.end.replace('T', ' ')} · {s.typeId === null ? '정규' : settings.workTypes.find(t => t.id === s.typeId)?.name} · 무급휴게 {s.breakMinutes}분 · 피로 {s.fatigue}</span><button className="text-button" onClick={() => setDraft({ ...s })}>슬롯 수정</button><button className="text-button" onClick={() => setSlots(slots.filter(v => v.id !== s.id))}>슬롯 제거</button></div>)}
    <CheckField label="정규·기존 추가근무와 경계 날짜를 빠짐없이 입력했고 제한값의 적용 범위를 확인했습니다" checked={confirmed} onChange={setConfirmed} />
    <div className="button-row"><button className="button primary" disabled={!confirmed || busy} onClick={run}>일정 제약 최적화 실행</button>{busy && <button className="button secondary" onClick={cancel}>일정 탐색 중단</button>}</div>
    {saved && !result && <p className="small-note">입력이 변경됐습니다. 다시 계산하세요.</p>}
    {confirmed && result && <>{result.errors.map(e => <p className="notice" role="alert" key={e}>{e}</p>)}{!result.errors.length && <p className="notice">{result.plan ? `선택 ${result.plan.ids.length}개 · ${result.plan.hours.toFixed(2)}시간 · 세후 ${money(result.plan.net)} · 피로 점수×시간 ${result.plan.fatigue.toFixed(1)}` : `입력 제약에서 목표 도달 불가. 가능한 최대 추가 수입 ${money(result.maximumIncome)}.`}</p>}{result.plan?.ids.map(id => { const s = slots.find(s => s.id === id)!; return <p className="small-note" key={id}>채택: {s.start.replace('T', ' ')} ~ {s.end.replace('T', ' ')} · {settings.workTypes.find(t => t.id === s.typeId)?.name}</p> })}</>}
    <p className="small-note">슬롯은 부분 분할하지 않습니다. 무급 휴게는 유급시간에서 빼지만 휴게 시각을 따로 검증하지 않습니다. 피로도 0~100은 사용자가 매긴 비용 지표이지 의학적 예측이 아닙니다. 휴일·야간 여부와 가산은 선택 유형을 사용합니다. 결과는 실제 근무 기록·급여·시나리오를 자동 변경하지 않으며 화면을 떠나면 초기화됩니다.</p>
    {draft && <Modal title="일정 탐색 슬롯" onClose={() => setDraft(null)}><form onSubmit={e => { e.preventDefault(); setSlots([...slots.filter(s => s.id !== draft.id), draft]); setDraft(null) }}><div className="form-body">
      <CheckField label="이미 확정된 근무 (미선택은 배분 후보)" checked={draft.fixed} onChange={v => setDraft({ ...draft, fixed: v, typeId: v ? draft.typeId : settings.workTypes[0]?.id ?? null })} />
      <TextField label="슬롯 시작 현지 시각" type="datetime-local" value={draft.start} onChange={v => setDraft({ ...draft, start: v })} />
      <TextField label="슬롯 종료 현지 시각" type="datetime-local" value={draft.end} onChange={v => setDraft({ ...draft, end: v })} />
      <SelectField label="일정 슬롯 근무 유형" value={draft.typeId ?? ''} onChange={v => setDraft({ ...draft, typeId: v || null })}>{draft.fixed && <option value="">정규 근무</option>}{settings.workTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</SelectField>
      <DecimalField label="슬롯 무급 휴게시간" unit="분" max={1440} value={draft.breakMinutes} onChange={v => setDraft({ ...draft, breakMinutes: v ?? 0 })} />
      <DecimalField label="슬롯 피로 비용 점수" unit="점" value={draft.fatigue} onChange={v => setDraft({ ...draft, fatigue: v ?? 0 })} />
    </div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>취소</button><button className="button primary">일정 슬롯 저장</button></div></form></Modal>}
  </section>
}
