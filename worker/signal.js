// Only session credentials, presence and SDP ever pass through this endpoint.
const MIN = 60_000
const random = () => crypto.randomUUID().replaceAll('-', '')
const code = () => String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000))
const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const fail = (error, status = 400) => reply({ error }, status)
const valid = (s) => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s)
const sdp = (s) =>
  typeof s === 'string' &&
  s.length < 24000 &&
  s.startsWith('v=0') &&
  s.includes('m=application') &&
  !/m=(audio|video)/.test(s)

// Keep long-lived relay credentials server-side. TURN credentials cover the
// two-hour room plus a margin for negotiation and network handoffs.
export async function ice(env, fetcher = fetch) {
  const servers = [{ urls: 'stun:stun.l.google.com:19302' }]
  if (env.TURN_KEY_ID && env.TURN_KEY_SECRET) {
    try {
      const url =
        'https://rtc.live.cloudflare.com/v1/turn/keys/' +
        encodeURIComponent(env.TURN_KEY_ID) +
        '/credentials/generate-ice-servers'
      const res = await fetcher(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(4500),
        headers: { Authorization: 'Bearer ' + env.TURN_KEY_SECRET, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 9000 }),
      })
      if (!res.ok) throw Error('TURN unavailable')
      const { iceServers } = await res.json()
      for (const server of iceServers) {
        if (!server.username || !server.credential) continue
        const urls = [server.urls]
          .flat()
          .filter(
            (url) =>
              typeof url === 'string' &&
              /^turns?:turn\.cloudflare\.com:(?:3478|5349|80|443)\?transport=(?:udp|tcp)$/.test(url),
          )
        if (urls.length) servers.push({ urls, username: server.username, credential: server.credential })
      }
      if (servers.length > 1) return servers
      throw Error('No usable TURN endpoints')
    } catch {
      // A provider outage should not prevent local/direct connections.
      console.error('TURN unavailable. Check the Cloudflare key and service status.')
    }
  }
  if (env.TURN_SECRET && env.TURN_URLS) {
    const username = Math.ceil(Date.now() / 1000 + 9000) + ':' + random()
    const bytes = new TextEncoder()
    const key = await crypto.subtle.importKey(
      'raw',
      bytes.encode(env.TURN_SECRET),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign'],
    )
    const mac = await crypto.subtle.sign('HMAC', key, bytes.encode(username))
    servers.push({
      urls: env.TURN_URLS.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      username,
      credential: btoa(String.fromCharCode(...new Uint8Array(mac))),
    })
  }
  return servers
}

export async function signal(req, env) {
  if (
    req.method !== 'POST' ||
    req.headers.get('origin') !== new URL(req.url).origin ||
    req.headers.get('content-type') !== 'application/json'
  )
    return fail('Invalid origin', 403)
  if (Number(req.headers.get('content-length')) > 30000) return fail('Request too large', 413)
  let b
  try {
    const raw = await req.text()
    if (raw.length > 30000) return fail('Request too large', 413)
    b = JSON.parse(raw)
  } catch {
    return fail('Invalid request')
  }
  if (env.withDatabase) return env.withDatabase((DB) => execute(req, { ...env, DB }, b))
  return execute(req, env, b)
}

async function execute(req, env, b) {
  const now = Date.now(),
    action = b?.action
  const query = (sql, ...values) => env.DB.prepare(sql).bind(...values)
  const expired = () => fail('Session ended. Pair again to reconnect.', 410)
  const until = now + 10 * MIN
  const name =
    typeof b?.name === 'string'
      ? b.name
          .replace(/[^a-zA-Z0-9 .()_-]/g, '')
          .trim()
          .slice(0, 32)
      : ''
  if (action === 'create' || action === 'join' || action === 'config') {
    const ip = env.clientIP || req.headers.get('CF-Connecting-IP') || 'local'
    const bucket = ip + ':' + action + ':' + Math.floor(now / MIN)
    const limit = await query(
      'INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET amount=amount+1 RETURNING amount',
      bucket,
      now + MIN,
    ).first()
    if (limit.amount > 25) return fail('Too many attempts. Try again in a minute.', 429)
    await env.DB.batch([
      query('DELETE FROM attempts WHERE expires<?', now),
      query('DELETE FROM rooms WHERE expires<? OR seen<?', now, now - 2 * MIN),
      query('DELETE FROM peers WHERE seen<?', now - 2 * MIN),
    ])
    if (action === 'config') return reply({ ice: await ice(env) })
    if (!name) return fail('Invalid device name')
    if (action === 'create') {
      const host = random()
      for (let i = 0; i < 6; i++) {
        const row = await query(
          'INSERT OR IGNORE INTO rooms(host,ticket,code,name,until,expires,seen) VALUES (?,?,?,?,?,?,?) RETURNING *',
          host,
          random(),
          code(),
          name,
          until,
          now + 120 * MIN,
          now,
        ).first()
        if (row) return reply({ ...row, ice: await ice(env), base: env.PUBLIC_ORIGIN })
      }
      return fail('Could not allocate a code. Try again.', 503)
    }
    if (!sdp(b.offer) || typeof b.invite !== 'string' || (!valid(b.invite) && !/^\d{6}$/.test(b.invite)))
      return fail('Invalid pairing details')
    const qr = valid(b.invite)
    const peer = await query(
      `INSERT INTO peers(id,secret,host,name,approved,offer,seen)
      SELECT ?,?,host,?,?,?,? FROM rooms WHERE ${qr ? 'ticket' : 'code'}=? AND locked=0 AND until>? AND expires>? AND seen>?
      AND (SELECT COUNT(*) FROM peers p WHERE p.host=rooms.host AND p.seen>?)<8 RETURNING id,secret,approved`,
      random(),
      random(),
      name,
      Number(qr),
      b.offer,
      now,
      b.invite,
      now,
      now,
      now - MIN,
      now - MIN,
    ).first()
    return peer ? reply(peer) : fail('Code unavailable. Check the code or scan a fresh QR.')
  }
  if (!valid(b.key)) return fail('Invalid session', 403)
  if (action === 'leave') {
    await query('DELETE FROM peers WHERE secret=?', b.key).run()
    return reply({})
  }
  if (action === 'guest' || action === 'retry') {
    if (action === 'retry') {
      if (!sdp(b.offer)) return fail('Invalid offer')
      await query(
        'UPDATE peers SET offer=?,answer=NULL,generation=generation+1 WHERE secret=?',
        b.offer,
        b.key,
      ).run()
    }
    const guest = await query(
      `SELECT p.id,p.approved,p.answer,p.generation,r.name,r.seen AS hostSeen,p.seen FROM peers p
      JOIN rooms r ON p.host=r.host WHERE p.secret=? AND r.expires>? AND r.seen>? AND p.seen>?`,
      b.key,
      now,
      now - MIN,
      now - MIN,
    ).first()
    if (!guest) return expired()
    if (now - guest.seen > (env.heartbeat || 8000))
      await query('UPDATE peers SET seen=? WHERE secret=?', now, b.key).run()
    if (b.connected) delete guest.answer
    return reply(guest)
  }
  const room = await query(
    'SELECT * FROM rooms WHERE host=? AND expires>? AND seen>?',
    b.key,
    now,
    now - MIN,
  ).first()
  if (!room) return expired()
  if (action === 'end') {
    await query('DELETE FROM rooms WHERE host=?', b.key).run()
    return reply({})
  }
  if (action === 'host') {
    if (now - room.seen > (env.heartbeat || 8000))
      await query('UPDATE rooms SET seen=? WHERE host=?', now, b.key).run()
    const peers = await query(
      'SELECT id,name,approved,offer,generation FROM peers WHERE host=? AND seen>? ORDER BY rowid',
      b.key,
      now - MIN,
    ).all()
    for (const peer of peers.results)
      if (!peer.approved || b.known?.[peer.id] === peer.generation) delete peer.offer
    return reply({ peers: peers.results })
  }
  if (action === 'rotate' || action === 'lock') {
    const updated = await query(
      'UPDATE rooms SET ticket=?,code=?,until=?,locked=? WHERE host=? RETURNING ticket,code,until,locked',
      random(),
      code(),
      until,
      Number(action === 'lock'),
      b.key,
    ).first()
    await query('DELETE FROM peers WHERE host=? AND approved=0', b.key).run()
    return reply(updated)
  }
  if (!valid(b.id)) return fail('Invalid device')
  if (action === 'remove') await query('DELETE FROM peers WHERE host=? AND id=?', b.key, b.id).run()
  else if (action === 'allow' && !room.locked)
    await query('UPDATE peers SET approved=1 WHERE host=? AND id=?', b.key, b.id).run()
  else if (action === 'answer' && sdp(b.answer) && Number.isSafeInteger(b.generation))
    await query(
      'UPDATE peers SET answer=? WHERE host=? AND id=? AND generation=? AND approved=1',
      b.answer,
      b.key,
      b.id,
      b.generation,
    ).run()
  else return fail('Invalid action')
  return reply({})
}
