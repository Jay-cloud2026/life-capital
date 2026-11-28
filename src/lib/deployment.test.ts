import { describe, expect, it } from 'vitest'
import { supportsLocalProxy } from './deployment'

describe('static publication isolation', () => {
  it('permits the local development/preview app only', () => {
    expect(supportsLocalProxy('http://127.0.0.1:5173')).toBe(true)
    expect(supportsLocalProxy('http://localhost:4173')).toBe(true)
  })
  it('never enables a visitor-local API from a public or insecure lookalike host', () => {
    for (const url of ['https://jay-cloud2026.github.io', 'http://example.com', 'http://localhost.evil.test', 'https://localhost:5173', 'file:///index.html', 'not a url']) expect(supportsLocalProxy(url)).toBe(false)
  })
})
