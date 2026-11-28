const FORMAT = 'life-capital:encrypted-backup:v1'
const ITERATIONS = 600000
const encoder = new TextEncoder()
function base64(bytes: Uint8Array) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}
function bytes(value: unknown, max: number) {
  if (typeof value !== 'string' || value.length > max || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('암호화 백업 형식이 올바르지 않습니다.')
  const result = Uint8Array.from(atob(value), c => c.charCodeAt(0))
  if (base64(result) !== value) throw new Error('암호화 백업 형식이 올바르지 않습니다.')
  return result
}
async function key(passphrase: string, salt: Uint8Array, usage: KeyUsage) {
  if (passphrase.length < 12 || passphrase.length > 1024) throw new Error('암호는 12~1,024자로 입력하세요.')
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, [usage])
}
export async function encryptBackup(plaintext: string, passphrase: string) {
  const input = encoder.encode(plaintext)
  if (input.byteLength > 2_000_000) throw new Error('백업 원문은 2MB 이하만 지원합니다.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const derived = await key(passphrase, salt, 'encrypt')
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(FORMAT) }, derived, input)
  return JSON.stringify({ format: FORMAT, cipher: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: base64(salt), iv: base64(iv), ciphertext: base64(new Uint8Array(ciphertext)) })
}
export async function decryptBackup(envelope: string, passphrase: string) {
  if (envelope.length > 2_800_000) throw new Error('암호화 백업은 2.8MB 이하만 지원합니다.')
  const v = JSON.parse(envelope) as Record<string, unknown>
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.format !== FORMAT || v.cipher !== 'AES-256-GCM' || v.kdf !== 'PBKDF2-SHA256' || v.iterations !== ITERATIONS) throw new Error('지원하지 않는 암호화 백업입니다.')
  const salt = bytes(v.salt, 24); const iv = bytes(v.iv, 16)
  const ciphertext = bytes(v.ciphertext, 2_700_000)
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 16 || ciphertext.length > 2_000_016) throw new Error('암호화 백업 길이가 올바르지 않습니다.')
  const derived = await key(passphrase, salt, 'decrypt')
  try {
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(FORMAT) }, derived, ciphertext)
    return new TextDecoder('utf-8', { fatal: true }).decode(plaintext)
  } catch { throw new Error('암호가 다르거나 백업이 손상되었습니다. 기존 정보는 변경하지 않았습니다.') }
}
