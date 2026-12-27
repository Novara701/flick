import { signal } from './signal.js'
export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname
    if (path === '/signal') {
      try {
        return await signal(req, env)
      } catch (e) {
        console.error('Signaling service error', e.name)
        return Response.json({ error: 'Pairing service unavailable' }, { status: 503 })
      }
    }
    const asset = ASSETS[path]
    if (!Array.isArray(asset)) return new Response('Not found', { status: 404 })
    return new Response(
      asset[2] === 'text' ? asset[1] : Uint8Array.from(atob(asset[1]), (c) => c.charCodeAt(0)),
      {
        headers: {
          'Content-Type': asset[0],
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Permissions-Policy': 'camera=(self), accelerometer=(self), gyroscope=(self), microphone=()',
          'Content-Security-Policy':
            "default-src 'self'; object-src 'none'; img-src 'self' blob: data:; media-src blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'",
        },
      },
    )
  },
}
