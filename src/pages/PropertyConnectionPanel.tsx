import { useState } from 'react'
import { SelectField } from '../components/FinanceFields'
import type { PropertyKind } from '../domain/propertyMarket'
import { configuredPropertyEndpoint, fetchPropertyPage, readPropertyCache, readPropertyConnection } from '../lib/propertyApi'

const descriptions = { trade: '매매', rent: '전월세' }
const time = (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })

export default function PropertyConnectionPanel() {
  const endpoint = configuredPropertyEndpoint()
  const [status, setStatus] = useState(readPropertyConnection)
  const [kind, setKind] = useState<PropertyKind>(status?.query.kind ?? 'trade')
  const [busy, setBusy] = useState(false)
  const successful = status?.count !== undefined
  const authIssue = status?.code === 'KEY_CONFIG' || ['20', '21', '30', '31', '32'].includes(status?.upstream ?? '')

  async function testConnection() {
    if (!endpoint || busy) return
    const previous = readPropertyCache().pages.find(page => page.kind === kind)
    const sample = new Date()
    sample.setUTCDate(1)
    sample.setUTCMonth(sample.getUTCMonth() - 2)
    setBusy(true)
    try {
      await fetchPropertyPage(endpoint, {
        kind, region: previous?.region ?? '11680', month: previous?.month ?? sample.toISOString().slice(0, 7).replace('-', ''), page: 1,
      })
    } catch { /* The shared request records diagnostic codes without any credential or raw URL. */ }
    finally { setStatus(readPropertyConnection()); setBusy(false) }
  }

  return <section className="panel settings-panel">
    <h2>공식 실거래 데이터 연결</h2>
    <div aria-live="polite">
      <p className="small-note">서버: {status?.http ? '응답 확인' : endpoint ? '응답 미확인' : '주소 미설정'} · 인증: {successful ? '조회 권한 확인' : authIssue ? '키 또는 권한 확인 필요' : '미확인'}</p>
      <p className="small-note">최근 호출: {busy ? '확인 중' : successful ? '성공' : status ? '실패' : '미확인'}
        {status && ` · ${descriptions[status.query.kind]} ${status.query.region} / ${status.query.month} · ${time(status.checkedAt)} (한국 시간)`}</p>
      {successful && status?.fetchedAt && <p className="small-note">자료 갱신: {time(status.fetchedAt)} · 해당 지역·월 전체 {status.count?.toLocaleString('ko-KR')}건</p>}
      {status && !successful && <p className="notice">{[status.http && `HTTP ${status.http}`, status.code, status.upstream && `기관 코드 ${status.upstream}`].filter(Boolean).join(' · ')}</p>}
    </div>
    <SelectField label="연결 테스트 거래 종류" value={kind} onChange={value => setKind(value as PropertyKind)}>
      <option value="trade">아파트 매매</option><option value="rent">아파트 전월세</option>
    </SelectField>
    <button className="button secondary" type="button" disabled={!endpoint || busy} onClick={() => void testConnection()}>연결 테스트</button>
    <p className="small-note">테스트는 최근 조회 지역·계약 월 또는 강남구의 두 달 전 자료 한 페이지를 확인합니다. 기존 결과와 사용자 기록을 수정하지 않습니다.</p>
  </section>
}
