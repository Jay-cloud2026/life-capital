import { useEffect, useRef, useState } from 'react'
import { decryptBackup, encryptBackup } from '../storage/encryptedBackup'

export default function EncryptedBackupPanel({ plaintext, onRestore }: { plaintext: string; onRestore: (text: string) => void }) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function exportEncrypted() {
    if (password !== repeat) { setMessage('암호 확인이 일치하지 않습니다.'); return }
    setBusy(true); setMessage('')
    try {
      const data = await encryptBackup(plaintext, password)
      if (!mounted.current) return
      const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
      const link = document.createElement('a'); link.href = url; link.download = 'life-capital.encrypted.json'; link.click(); URL.revokeObjectURL(url)
      setMessage('실제 데이터의 암호화 백업을 내려받았습니다. 암호를 분실하면 복구할 수 없습니다.')
    } catch (e) { if (mounted.current) setMessage(e instanceof Error ? e.message : '암호화 실패') }
    finally { if (mounted.current) { setBusy(false); setPassword(''); setRepeat('') } }
  }
  return <details className="advanced"><summary>암호로 보호하는 백업 · 복원</summary>
    <p className="small-note">AES-256-GCM / PBKDF2-SHA256 600,000회, 파일마다 무작위 salt·IV를 사용합니다. 암호는 저장·전송하지 않습니다. 브라우저 로컬 저장소 자체는 여전히 평문입니다. 비밀번호 관리자로 생성한 긴 고유 암호를 권장합니다. 분실한 암호의 복구 기능은 없습니다.</p>
    <label className="field"><span>백업 보호 암호 (12자 이상)</span><input aria-label="백업 보호 암호" type="password" minLength={12} maxLength={1024} autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} /></label>
    <label className="field"><span>내보내기 암호 확인</span><input aria-label="내보내기 암호 확인" type="password" maxLength={1024} autoComplete="off" value={repeat} onChange={e => setRepeat(e.target.value)} /></label>
    <div className="button-row"><button className="button secondary" disabled={busy || password.length < 12 || repeat !== password} onClick={exportEncrypted}>실제 데이터 암호화 백업</button><button className="button secondary" disabled={busy || password.length < 12} onClick={() => file.current?.click()}>암호화 백업 복원</button></div>
    <input ref={file} hidden type="file" accept=".json,application/json" aria-label="암호화 백업 파일" onChange={async e => {
      const selected = e.target.files?.[0]; e.target.value = ''
      if (!selected) return
      setBusy(true); setMessage('')
      try {
        if (selected.size > 2_800_000) throw new Error('암호화 백업은 2.8MB 이하만 지원합니다.')
        const decoded = await decryptBackup(await selected.text(), password)
        if (mounted.current) onRestore(decoded)
      } catch (e) { if (mounted.current) setMessage(e instanceof Error ? e.message : '복원 실패') }
      finally { if (mounted.current) { setBusy(false); setPassword(''); setRepeat('') } }
    }} />
    {busy && <p role="status" className="small-note">브라우저에서 암호화 작업 중…</p>}
    {message && <p role="status" className="small-note">{message}</p>}
  </details>
}
