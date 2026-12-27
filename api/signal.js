import { signal } from '../worker/signal.js'
import { withDatabase } from '../worker/blob.js'

export default {
  async fetch(request) {
    try {
      return await signal(request, {
        withDatabase,
        // Vercel sets this header. Ignore any client-supplied Cloudflare header.
        clientIP: request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || 'unknown',
        heartbeat: 20000,
        TURN_KEY_ID: process.env.TURN_KEY_ID,
        TURN_KEY_SECRET: process.env.TURN_KEY_SECRET,
        TURN_URLS: process.env.TURN_URLS,
        TURN_SECRET: process.env.TURN_SECRET,
      })
    } catch (error) {
      console.error('Signaling service error', error.name, error.code)
      return Response.json(
        { error: 'Pairing service unavailable' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      )
    }
  },
}
