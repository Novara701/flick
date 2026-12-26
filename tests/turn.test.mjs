import test from 'node:test'
import assert from 'node:assert/strict'
import { ice } from '../worker/signal.js'

test('Cloudflare key stays server-side, clients get expiring UDP, TCP and TLS credentials', async () => {
  const env = { TURN_KEY_ID: 'test-id', TURN_KEY_SECRET: 'server-only' }
  const urls = [
    'turn:turn.cloudflare.com:3478?transport=udp',
    'turn:turn.cloudflare.com:80?transport=tcp',
    'turns:turn.cloudflare.com:443?transport=tcp',
  ]
  const endpoints = await ice(env, async (url, options) => {
    assert.equal(
      url,
      'https://rtc.live.cloudflare.com/v1/turn/keys/test-id/credentials/generate-ice-servers',
    )
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer server-only')
    assert.equal(JSON.parse(options.body).ttl, 9000)
    return Response.json({
      iceServers: [
        { urls: ['stun:stun.cloudflare.com:3478'] },
        {
          urls: [...urls, 'turn:wrong.invalid:3478?transport=udp'],
          username: 'temporary',
          credential: 'rotating',
        },
      ],
    })
  })
  assert.deepEqual(endpoints[1], { urls, username: 'temporary', credential: 'rotating' })
  assert(!JSON.stringify(endpoints).includes('server-only'))
})
test('An unavailable provider leaves existing direct connectivity intact', async () => {
  const env = { TURN_KEY_ID: 'test-id', TURN_KEY_SECRET: 'server-only' }
  const defaults = await ice({})
  assert(defaults.every((x) => x.urls.startsWith('stun:')))
  assert.deepEqual(await ice(env, async () => new Response('', { status: 503 })), defaults)
})
test('Coturn credentials expire and differ for each endpoint', async () => {
  const env = {
    TURN_URLS: 'turn:relay.example.org:3478, turns:relay.example.org:443?transport=tcp',
    TURN_SECRET: 'test-server-secret',
  }
  const [, a] = await ice(env),
    [, b] = await ice(env)
  assert.notEqual(a.username, b.username)
  assert.notEqual(a.credential, b.credential)
  assert.equal(a.urls.length, 2)
  assert(!a.urls.some((x) => x.startsWith(' ')))
  assert(Number(a.username.split(':')[0]) > Date.now() / 1000)
})
