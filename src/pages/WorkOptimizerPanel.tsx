import { useState } from 'react'
import type { SalarySettings } from '../domain/finance'
import { optimizeWork } from '../engines/workOptimizer'
import { DecimalField, MoneyField, SelectField } from '../components/FinanceFields'
import { money } from '../lib/format'

export default function WorkOptimizerPanel({ settings, worked }: { settings: SalarySettings; worked: number }) {
  const [caps, setCaps] = useState<Record<string, number>>({})
  const [limit, setLimit] = useState<number | null>(null)
  const [target, setTarget] = useState<number | null>(null)
  const [mode, setMode] = useState('target')
  const available = settings.monthlyWorkLimit === null ? limit : limit === null ? null : Math.min(limit, Math.max(0, settings.monthlyWorkLimit - worked))
  const result = available === null || mode === 'target' && target === null ? null : optimizeWork(settings, settings.workTypes.map(t => ({ typeId: t.id, hours: caps[t.id] ?? 0 })), available, mode === 'target' ? target : null)
  return <section className="panel editor-panel span-columns"><h2>근무 유형 자동 배분</h2><p className="small-note">입력한 세후 시급이 높은 순서로 배분합니다. 목표 수입의 최소 시간 또는 시간 내 최대 수입을 계산하며 실제 근무 기록은 만들지 않습니다.</p>
    <div className="form-grid"><SelectField label="근무 자동 배분 목적" value={mode} onChange={setMode}><option value="target">목표 세후 수입 · 최소 시간</option><option value="max">시간 한도 · 최대 세후 수입</option></SelectField>
      <DecimalField label="새로 배분할 총 시간 한도" unit="시간" max={744} value={limit} onChange={setLimit} />
      {mode === 'target' && <MoneyField label="자동 배분 목표 추가 세후 수입" value={target} onChange={setTarget} />}
      {settings.workTypes.map(t => <DecimalField key={t.id} label={`${t.name} 배분 가능 시간`} unit="시간" max={744} value={caps[t.id] ?? 0} onChange={v => setCaps({ ...caps, [t.id]: v ?? 0 })} />)}
    </div><p className="small-note">유형 한도 0은 배분 제외입니다. 등록한 월 근무시간을 뺀 사용자 월 한도도 적용합니다. 동시에 수행할 수 없는 시간대는 중복되지 않도록 가용 시간을 입력하세요. 법정 주간한도·휴식·일정·누진세 최적화는 아닙니다. 0.01시간 단위입니다. 이 화면을 떠나면 배분 가정은 초기화됩니다.</p>
    {result?.errors.map(e => <p className="notice" role="alert" key={e}>{e}</p>)}
    {result && !result.errors.length && <><div className="solver-result"><span>{result.reached ? '배분 결과' : '입력 한도 내 목표 도달 불가'}</span><strong>{result.hours.toFixed(2)}시간 · {money(result.net)}</strong></div>
      <div className="table-scroll"><table><thead><tr><th>근무 유형</th><th>추가 시간</th><th>추가 세후</th></tr></thead><tbody>{result.allocations.map(a => <tr key={a.typeId}><td>{settings.workTypes.find(t => t.id === a.typeId)?.name}</td><td>{a.hours.toFixed(2)}h</td><td>{money(a.net)}</td></tr>)}</tbody></table></div>
      {!!result.shortfall && <p className="notice">목표 대비 부족액 {money(result.shortfall)}. 한도를 초과하는 근무를 추천하지 않습니다.</p>}</>}
  </section>
}
