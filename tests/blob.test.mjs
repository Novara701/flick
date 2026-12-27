import test from 'node:test'
import assert from 'node:assert/strict'
import { BlobPreconditionFailedError } from '@vercel/blob'
import { withDatabase } from '../worker/blob.js'
import { signal } from '../worker/signal.js'
import api from '../api/signal.js'

test('overlapping function instances preserve both rooms and guests, with read-only polling', async () => {
  let bytes,
    version = 0,
    retries = 0
  const store = {
    async get(path, opts) {
      assert.equal(opts.useCache, false)
      assert.equal(opts.access, 'private')
      return bytes && { stream: new Response(bytes).body, blob: { etag: `W/"${version}"` } }
    },
    async head() {
      return { etag: String(version) }
    },
    async put(path, next, opts) {
      assert.equal(opts.access, 'private')
      assert.equal(opts.ttlDays, 1)
      if (bytes && !opts.ifMatch) {
        assert.equal(opts.allowOverwrite, false)
        retries++
        throw Error('Blob already exists')
      }
      if (bytes && opts.ifMatch !== String(version)) {
        retries++
        throw new BlobPreconditionFailedError()
      }
      bytes = next
      version++
    },
  }
  const origin = 'https://flick.invalid'
  async function call(action, params) {
    const res = await signal(
      new Request(origin + '/signal', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ action, ...params }),
      }),
      { withDatabase: (fn) => withDatabase(fn, store) },
    )
    assert.equal(res.status, 200)
    return res.json()
  }
  const rooms = await Promise.all(['First', 'Second'].map((name) => call('create', { name })))
  const guests = await Promise.all(
    rooms.map(({ ticket }) =>
      call('join', {
        invite: ticket,
        name: 'Phone',
        offer: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n',
      }),
    ),
  )
  const before = version
  for (const [i, room] of rooms.entries()) {
    const { peers } = await call('host', { key: room.host })
    assert.deepEqual(
      peers.map((p) => p.id),
      [guests[i].id],
    )
  }
  assert.equal(version, before)
  assert.ok(retries >= 2)
})
test('Vercel rejects foreign origins before touching storage', async () => {
  const response = await api.fetch(
    new Request('https://example.org/signal', {
      method: 'POST',
      headers: { origin: 'https://other.example', 'content-type': 'application/json' },
      body: '{}',
    }),
  )
  assert.equal(response.status, 403)
})
