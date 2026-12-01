import { useState } from 'react'
import type { MonthlyWork, SalarySettings } from '../domain/finance'
import { DecimalField } from '../components/FinanceFields'

export default function MonthlyWorkForm({ month, settings, onSave, onSettings }: {
  month: string
  settings: SalarySettings
  onSave: (record: MonthlyWork) => boolean
  onSettings: () => void
}) {
  const [record, setRecord] = useState(() => settings.monthlyWork?.find(item => item.month === month)
    ?? { month, regularHours: null, extra: {} })
  const [saved, setSaved] = useState(false)
  const types = settings.workTypes.filter(type => type.premiumPercent !== null || Object.hasOwn(record.extra, type.id))
  const total = Object.values(record.extra).reduce((sum, hours) => sum + hours, record.regularHours ?? 0)
  return <section className="panel editor-panel">
    <h2>월별 근무시간 입력</h2>
    <p className="small-note">이번 달 시간만 입력하세요. 같은 달·유형의 일별 기록이 있으면 월 합계가 우선하며, 입력한 합계는 이달 급여에 반영됩니다. 시간대가 겹치면 중복 가산 유형에 한 번만 입력하세요.</p>
    <form onSubmit={event => { event.preventDefault(); setSaved(onSave(record)) }}>
      <div className="form-grid">
        {settings.mode === 'hourly' && <DecimalField label="기본 근무시간" value={record.regularHours} unit="시간" max={744}
          hint="비워 두면 급여 설정의 기준시간으로 예상합니다. 근무하지 않았다면 0을 입력하세요."
          onChange={regularHours => { setSaved(false); setRecord({ ...record, regularHours }) }} />}
        {types.map(type => <DecimalField key={type.id} label={`${type.name} 월 합계`} value={record.extra[type.id] ?? null} unit="시간" max={744}
          hint={type.thresholdHours ? `월 ${type.thresholdHours}시간을 넘은 부분만 지급` : '비워 두면 일별 기록 사용'}
          onChange={hours => {
            const extra = { ...record.extra }
            if (hours === null) delete extra[type.id]
            else extra[type.id] = hours
            setSaved(false)
            setRecord({ ...record, extra })
          }} />)}
      </div>
      {!types.length && <p className="small-note">회사 규칙에서 지급 배율을 정한 유형이 여기에 표시됩니다.</p>}
      {total > 744 && <p className="negative">월 근무시간 합계는 744시간을 넘을 수 없습니다.</p>}
      <div className="button-row">
        {(types.length > 0 || settings.mode === 'hourly') && <button className="button primary" disabled={total > 744}>월 근무시간 저장</button>}
        <button className="button secondary" type="button" onClick={onSettings}>회사 규칙 설정</button>
      </div>
      {saved && <p className="small-note" role="status">월 근무시간을 반영했습니다.</p>}
    </form>
  </section>
}
