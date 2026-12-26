import test from 'node:test'
import assert from 'node:assert/strict'
import { signal } from '../worker/signal.js'
import DB from '../scripts/db.mjs'

const origin = 'https://test.invalid'
const offer = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'
async function call(action, body = {}, expected = 200, ip = 'local') {
  const res = await signal(
    new Request(origin + '/signal', {
      method: 'POST',
      body: JSON.stringify({ action, ...body }),
      headers: { origin, 'content-type': 'application/json', 'CF-Connecting-IP': ip },
    }),
    { DB },
  )
  assert.equal(res.status, expected, action)
  return res.json()
}
const create = () => call('create', { name: 'Desktop' })
const join = (invite, status = 200) => call('join', { invite, offer, name: 'Mobile' }, status)
test('Reject cross-origin signaling and malformed invitations', async () => {
  assert.equal(
    (
      await signal(
        new Request(origin + '/signal', {
          method: 'POST',
          headers: { origin: 'https://other.invalid', 'content-type': 'application/json' },
        }),
        { DB },
      )
    ).status,
    403,
  )
  await join('******', 400)
  await call('host', { key: '1' }, 403)
  await call('join', { name: 'bad', invite: '123456', offer: 'invalid' }, 400)
})
test('Manual join requires approval and cannot address a different room', async () => {
  const a = await create(),
    b = await create(),
    p = await join(a.code)
  assert.equal(p.approved, 0)
  assert(!p.host)
  await call('allow', { key: b.host, id: p.id })
  await call('answer', { key: a.host, id: p.id, answer: offer, generation: 1 })
  const g = await call('guest', { key: p.secret })
  assert.equal(g.approved, 0)
  assert.equal(g.answer, null)
  await call('allow', { key: a.host, id: p.id })
  assert.equal((await call('guest', { key: p.secret })).approved, 1)
  await call('remove', { key: b.host, id: p.id })
  await call('guest', { key: p.secret })
  await call('remove', { key: a.host, id: p.id })
  await call('guest', { key: p.secret }, 410)
})
test('QR access, locking, rotation, reconnection, end session', async () => {
  const a = await create(),
    key = a.host,
    p = await join(a.ticket)
  assert.equal(p.approved, 1)
  const u = await call('lock', { key })
  await join(a.ticket, 400)
  await join(u.ticket, 400)
  const v = await call('rotate', { key })
  await join(u.code, 400)
  await join(v.ticket)
  const host = await call('host', { key })
  assert.equal(host.peers.length, 2)
  assert(!host.peers[0].secret)
  const info = await call('retry', { key: p.secret, offer })
  assert.equal(info.generation, 2)
  await call('answer', { key, id: p.id, answer: offer, generation: 1 })
  assert.equal((await call('guest', { key: p.secret })).answer, null)
  await call('end', { key })
  await call('guest', { key: p.secret }, 410)
  await join(v.ticket, 400)
})
test('Expired codes and rooms cannot be reused', async () => {
  const a = await create()
  DB.prepare('UPDATE rooms SET until=0 WHERE host=?').bind(a.host).run()
  await join(a.ticket, 400)
  await join(a.code, 400)
  DB.prepare('UPDATE rooms SET expires=0 WHERE host=?').bind(a.host).run()
  await call('host', { key: a.host }, 410)
})
test('Bound repeated guesses by origin IP', async () => {
  for (let i = 0; i < 25; i++)
    await call('join', { name: 'Guest', invite: '000000', offer }, 400, 'rate-test')
  await call('join', { name: 'Guest', invite: '000000', offer }, 429, 'rate-test')
})
