import { describe, expect, it } from 'vitest'
import { propertyApiEndpoint, supportsLocalProxy } from './deployment'

describe('static publication isolation', () => {
  it('permits the local development/preview app only', () => {
    expect(supportsLocalProxy('http://127.0.0.1:5173')).toBe(true)
    expect(supportsLocalProxy('http://localhost:4173')).toBe(true)
  })
  it('never enables a visitor-local API from a public or insecure lookalike host', () => {
    for (const url of ['https://jay-cloud2026.github.io', 'http://example.com', 'http://localhost.evil.test', 'https://localhost:5173', 'file:///index.html', 'not a url']) expect(supportsLocalProxy(url)).toBe(false)
  })
  it('permits only an explicitly configured public Workers endpoint with no credentials', () => {
    const endpoint = 'https://aftr-property-api.example.workers.dev/api/property'
    expect(propertyApiEndpoint('https://jay-cloud2026.github.io')).toBeNull()
    expect(propertyApiEndpoint('https://jay-cloud2026.github.io', endpoint)).toBe(endpoint)
    expect(propertyApiEndpoint('http://127.0.0.1:5173', endpoint)).toBe('http://127.0.0.1:8787/api/property')
    for (const value of ['http://example.workers.dev/api/property', 'https://localhost/api/property', endpoint + '?serviceKey=secret',
      endpoint + '#secret', 'https://secret@example.workers.dev/api/property', 'https://example.workers.dev:8787/api/property', 'https://example.workers.dev/elsewhere']) {
      expect(propertyApiEndpoint('https://jay-cloud2026.github.io', value)).toBeNull()
    }
  })
})
