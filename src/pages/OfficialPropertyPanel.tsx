import { useEffect, useRef, useState } from 'react'
import { SelectField, TextField } from '../components/FinanceFields'
import { propertyApiEndpoint, supportsLocalProxy } from '../lib/deployment'

interface PublicTrade { name: string; area: string; date: string; amount: string; address: string; cancelled: boolean }
/** Read-only viewer: no transaction price is automatically promoted to a current market valuation. */
export default function OfficialPropertyPanel() {
  const localProxy = supportsLocalProxy(window.location.origin)
  const apiEndpoint = propertyApiEndpoint(window.location.origin, import.meta.env.VITE_PROPERTY_API_URL)
  const [region, setRegion] = useState('')
  const [month, setMonth] = useState('')
  const [page, setPage] = useState('1')
  const [kind, setKind] = useState('trade')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<{ signature: string; rows: PublicTrade[]; count: string; date: string } | null>(null)
  const request = useRef<AbortController | null>(null)
  const signature = JSON.stringify([kind, region, month, page])
  const result = saved?.signature === signature ? saved : null
  useEffect(() => () => request.current?.abort(), [])
  async function run() {
    request.current?.abort()
    const controller = new AbortController(); request.current = controller
    setBusy(true); setError('')
    try {
      if (!apiEndpoint) throw new Error('온라인 공식 API 서버가 아직 연결되지 않았습니다. 수동 입력·CSV 기능을 이용하세요.')
      if (!/^\d{5}$/.test(region) || !/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(month) || !/^[1-9]\d{0,3}$/.test(page)) throw new Error('법정동 지역코드 5자리·계약 월·페이지를 확인하세요.')
      const url = new URL(apiEndpoint)
      url.search = new URLSearchParams({ kind, region, month: month.replace('-', ''), page }).toString()
      const response = await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      const data = await response.json() as { xml?: string; error?: string; fetchedAt?: string }
      if (!response.ok) throw new Error(data.error ?? '공식 자료 조회 실패')
      if (typeof data.xml !== 'string' || data.xml.length > 4_000_000 || /<!DOCTYPE|<!ENTITY/i.test(data.xml)) throw new Error('공식 XML 구조를 확인할 수 없습니다.')
      const xml = new DOMParser().parseFromString(data.xml, 'application/xml')
      const text = (node: ParentNode, tag: string) => node.querySelector(tag)?.textContent?.trim() ?? ''
      if (xml.querySelector('parsererror') || !['000', '00'].includes(text(xml, 'resultCode'))) throw new Error('공식 API가 성공 결과를 반환하지 않았습니다. 키 승인·조회 권한·호출 한도를 확인하세요.')
      const rows = [...xml.querySelectorAll('item')].map(node => ({
        name: text(node, 'aptNm'), area: text(node, 'excluUseAr'),
        date: `${text(node, 'dealYear')}-${text(node, 'dealMonth').padStart(2, '0')}-${text(node, 'dealDay').padStart(2, '0')}`,
        amount: kind === 'trade' ? `${text(node, 'dealAmount')}만 원` : `보증금 ${text(node, 'deposit')} / 월세 ${text(node, 'monthlyRent')}만 원`,
        address: `${text(node, 'umdNm')} ${text(node, 'jibun')}`,
        cancelled: Boolean(text(node, 'cdealDay')) || text(node, 'cdealType') === 'O',
      }))
      if (!controller.signal.aborted) setSaved({ signature, rows, count: text(xml, 'totalCount'), date: data.fetchedAt ?? '' })
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof TypeError ? (localProxy ? '로컬 프록시에 연결할 수 없습니다. docs/DATA-PROVIDERS.md의 서버 설정을 확인하세요.' : '공식 조회 서버에 연결할 수 없습니다. 잠시 후 다시 이용하세요.') : e instanceof Error ? e.message : '조회 실패')
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  return <section className="panel editor-panel"><h2>국토교통부 공식 실거래 조회 · 선택 연결</h2>
    {!localProxy && <p className="notice">{apiEndpoint ? '온라인 공식 조회: 전용 HTTPS 서버가 인증키를 보관합니다. 공개 조회 조건만 전송하며, 실제 자료 수신 여부는 조회 결과로 확인합니다.' : '온라인 공개 버전: 공식 실거래 API 서버 연결을 준비 중입니다. 수동 입력·CSV와 나머지 계산 기능은 사용할 수 있습니다.'} 방문자 기기의 로컬 서버에는 접속하지 않습니다.</p>}
    <p className="small-note">공공데이터 인증키는 조회 서버에서만 취급합니다. 브라우저는 공개 지역코드·계약 월·페이지·조회 종류만 전송하며 내 자산·급여·대출·백업을 전송하지 않습니다. 서버 미설정이어도 수동 입력·CSV와 나머지 기능을 사용할 수 있습니다.</p>
    <div className="form-grid"><SelectField label="공식 거래 조회 종류" value={kind} onChange={setKind}><option value="trade">아파트 매매</option><option value="rent">아파트 전월세</option></SelectField><TextField label="공식 조회 법정동 지역코드 5자리" value={region} onChange={setRegion} /><TextField label="공식 조회 계약 월" type="month" value={month} onChange={setMonth} /><TextField label="공식 조회 페이지 (100건씩)" value={page} onChange={setPage} /></div>
    <button className="button secondary" disabled={busy || !apiEndpoint} onClick={run}>{busy ? '공식 자료 조회 중…' : localProxy || !apiEndpoint ? '로컬 프록시로 공식 자료 조회' : '공식 실거래 조회'}</button>
    {error && <p className="notice" role="alert">{error}</p>}
    {saved && !result && <p className="small-note">조회 조건이 변경됐습니다. 다시 조회하세요.</p>}
    {result && <><p className="small-note">총 {result.count || '미제공'}건 중 현재 페이지 {result.rows.length}건 · 조회일 {result.date}. 취소 거래는 별도 표시하며 시세로 자동 반영하지 않습니다.</p><div className="table-scroll"><table><thead><tr><th>단지</th><th>주소</th><th>면적 ㎡</th><th>계약일</th><th>거래금액</th><th>취소</th></tr></thead><tbody>{result.rows.map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.address}</td><td>{r.area}</td><td>{r.date}</td><td>{r.amount}</td><td>{r.cancelled ? '취소 거래' : '취소 표시 없음'}</td></tr>)}</tbody></table></div></>}
    <p className="small-note">출처: 국토교통부 실거래가 공개자료 / 공공데이터포털. 신고 지연·정정·취소로 결과가 바뀔 수 있습니다. 조회는 읽기 전용이며 저장하려면 단지·면적·계약일·취소 상태를 확인해 수동/CSV로 반영하세요.</p>
  </section>
}
