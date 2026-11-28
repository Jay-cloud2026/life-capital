/** A public deployment must not attempt to reach a visitor's local API servers. */
export function supportsLocalProxy(origin: string) {
  try {
    const url = new URL(origin)
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)
  } catch { return false }
}
