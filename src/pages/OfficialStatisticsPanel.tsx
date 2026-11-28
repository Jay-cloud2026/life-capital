import { useEffect, useRef, useState } from 'react'
import { parseBenchmark, type Benchmark } from '../storage/benchmark'
import { SelectField } from '../components/FinanceFields'
import { supportsLocalProxy } from '../lib/deployment'

export default function OfficialStatisticsPanel({ onLoad }: { onLoad: (value: Benchmark) => void }) {
  const localProxy = supportsLocalProxy(window.location.origin)
  const [profiles, setProfiles] = useState<{ id: string; name: string; group: string; referenceDate: string }[]>([])
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  async function load(list: boolean) {
    request.current?.abort(); const controller = new AbortController(); request.current = controller
    setBusy(true); setMessage('')
    try {
      if (!localProxy) throw new Error('온라인 공개 버전에서는 로컬 KOSIS API 연결을 제공하지 않습니다. JSON 비교 기능을 이용하세요.')
      const url = list ? 'http://127.0.0.1:8788/api/statistics-profiles' : `http://127.0.0.1:8788/api/statistics?profile=${encodeURIComponent(selected)}`
      const response = await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? '공식 통계 조회 실패')
      if (list) {
        if (!Array.isArray(data.profiles) || data.profiles.length > 20 || data.profiles.some((p: Record<string, unknown>) => typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.group !== 'string' || typeof p.referenceDate !== 'string')) throw new Error('서버 통계 목록 형식을 확인하세요.')
        if (!controller.signal.aborted) { setProfiles(data.profiles); setSelected(data.profiles[0]?.id ?? ''); if (!data.profiles.length) setMessage('서버에 통계 프로필이 없습니다. docs/OFFICIAL-STATISTICS.md를 확인하세요.') }
      } else {
        const benchmark = parseBenchmark(data.benchmark)
        if (!controller.signal.aborted) { onLoad(benchmark); setMessage(`공식 API 값 조회 완료 · ${String(data.fetchedAt ?? '')}. 집단·기준일·단위 매핑을 원문에서 확인하세요.`) }
      }
    } catch (e) { if (!controller.signal.aborted) setMessage(e instanceof TypeError ? '로컬 통계 서버에 연결하지 못했습니다. KOSIS 키와 프로필 설정을 확인하세요.' : e instanceof Error ? e.message : '조회 실패') }
    finally { if (!controller.signal.aborted) setBusy(false) }
  }
  return <div className="finance-workspace"><h3>KOSIS 공식 API 자동 조회 · 선택 연결</h3><p className="small-note">인증키·통계표/집단/단위 설정은 로컬 서버에 둡니다. 브라우저는 공개 프로필 ID만 전송하며 내 금융정보를 보내지 않습니다. 임의 통계표 ID·수치를 내장하지 않습니다. 키가 없어도 JSON 비교 도구는 사용할 수 있습니다.</p>
    {!localProxy && <p className="notice">온라인 공개 버전: KOSIS 서버 연결은 제공하지 않으며 방문자 기기의 로컬 서버에 접속하지 않습니다. 출처가 있는 JSON 비교 기능은 사용할 수 있습니다.</p>}
    <button className="button secondary" disabled={busy || !localProxy} onClick={() => void load(true)}>서버 공식 통계 목록 조회</button>
    {!!profiles.length && <><SelectField label="공식 통계 서버 프로필" value={selected} onChange={setSelected}>{profiles.map(p => <option key={p.id} value={p.id}>{p.name} · {p.group} · {p.referenceDate}</option>)}</SelectField><button className="button secondary" disabled={busy || !selected} onClick={() => void load(false)}>KOSIS 원문 수치 불러오기</button></>}
    {message && <p className="notice" role="status">{message}</p>}
  </div>
}
