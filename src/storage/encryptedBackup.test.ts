import { describe, expect, it } from 'vitest'
import { decryptBackup, encryptBackup } from './encryptedBackup'

describe('authenticated password-protected backup envelopes', () => {
  const pass = 'test-only-password-한국어-123'
  it('roundtrips Unicode and generates unique salt, IV and ciphertext for every export', async () => {
    const text = '{"note":"실제 금융정보 테스트"}'
    const a = await encryptBackup(text, pass); const b = await encryptBackup(text, pass)
    expect(a).not.toBe(b); expect(a).not.toContain('실제 금융정보')
    expect(await decryptBackup(a, pass)).toBe(text)
  })
  it('rejects wrong passwords and modified authenticated data', async () => {
    const encrypted = await encryptBackup('test', pass)
    await expect(decryptBackup(encrypted, 'wrong-password-12345')).rejects.toThrow()
    const value = JSON.parse(encrypted); value.iv = btoa('0123456789ab')
    await expect(decryptBackup(JSON.stringify(value), pass)).rejects.toThrow()
  })
  it('rejects weak passwords and expensive or malformed untrusted envelopes before deriving', async () => {
    await expect(encryptBackup('test', 'short')).rejects.toThrow()
    await expect(decryptBackup('{"iterations":999999999}', pass)).rejects.toThrow()
    await expect(decryptBackup('null', pass)).rejects.toThrow()
    await expect(encryptBackup('x'.repeat(2_000_001), pass)).rejects.toThrow()
  })
})
