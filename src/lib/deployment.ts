/** A public deployment must not attempt to reach a visitor's local API servers. */
export function supportsLocalProxy(origin: string) {
  try {
    const url = new URL(origin)
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)
  } catch { return false }
}
/** Compile-time public URL only. Credentials must never be supplied here. */
export function propertyApiEndpoint(origin: string, configured?: string) {
  if (supportsLocalProxy(origin)) return 'http://127.0.0.1:8787/api/property'
  if (!configured) return null
  try {
    const url = new URL(configured)
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.workers.dev') || url.port
      || url.username || url.password || url.search || url.hash || url.pathname !== '/api/property') return null
    return url.href
  } catch { return null }
}
