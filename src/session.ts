import type { Invite } from './Pairing'
import { Pipe, type Item, dispose } from './transfer'

const ua = navigator.userAgent
export const device = /iPhone/.test(ua)
  ? 'iPhone'
  : /iPad/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1)
    ? 'iPad'
    : /Android/.test(ua)
      ? 'Android'
      : /Windows/.test(ua)
        ? 'Windows PC'
        : /Mac/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux PC'
            : 'Browser'
export const mobile = ['iPhone', 'Android', 'iPad'].includes(device)
export const initialTicket = location.hash.slice(1)
if (initialTicket) history.replaceState({}, '', location.pathname)
class SignalError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}
async function request(action: string, body: object = {}) {
  const result = await fetch('/signal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...body }),
    signal: AbortSignal.timeout(12000),
  })
  if (!result.headers.get('content-type')?.includes('application/json'))
    throw Error('Pairing service unavailable')
  const data = await result.json()
  if (!result.ok) throw new SignalError(data.error, result.status)
  return data
}
interface Peer {
  id: string
  name: string
  approved: number
  offer: string
  generation: number
}
export class Link {
  pipe: Pipe
  pc?: RTCPeerConnection
  online = false
  route = ''
  private async checkRoute(pc: RTCPeerConnection) {
    try {
      const stats = await pc.getStats()
      let pair: RTCStats | undefined
      stats.forEach((stat) => {
        if (stat.type === 'transport' && stat.selectedCandidatePairId)
          pair = stats.get(stat.selectedCandidatePairId)
        if (!pair && stat.type === 'candidate-pair' && stat.nominated && stat.state === 'succeeded')
          pair = stat
      })
      if (!pair || this.pc !== pc) return
      const selected = pair as RTCIceCandidatePairStats
      const local = stats.get(selected.localCandidateId)
      const remote = stats.get(selected.remoteCandidateId)
      if (!local || !remote) return
      this.route = [local, remote].some((c) => c.candidateType === 'relay') ? 'TURN relay' : 'Direct'
      this.session.render()
    } catch {
      /* Some browsers do not expose the selected candidate pair. */
    }
  }
  started = 0
  generation = 0
  constructor(
    public session: Session,
    public id: string,
    public name: string,
  ) {
    this.pipe = new Pipe(name, session.update)
  }
  setup() {
    this.suspend()
    this.started = Date.now()
    const pc = new RTCPeerConnection({ iceServers: this.session.ice })
    this.pc = pc
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return
      if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) this.suspend()
    }
    const attach = (channel: RTCDataChannel) => {
      const open = () => {
        if (this.pc !== pc || this.online) return
        this.online = true
        this.pipe.attach(channel)
        this.session.connected(this)
        void this.checkRoute(pc)
      }
      channel.onopen = open
      if (channel.readyState === 'open') open()
      channel.onclose = () => {
        if (this.pc === pc) this.suspend()
      }
    }
    if (this.session.host) pc.ondatachannel = (e) => attach(e.channel)
    else attach(pc.createDataChannel('flick', { ordered: true }))
    return pc
  }
  async local(offer?: string) {
    const pc = this.setup()
    if (offer) await pc.setRemoteDescription({ type: 'offer', sdp: offer })
    await pc.setLocalDescription(offer ? await pc.createAnswer() : await pc.createOffer())
    if (pc.iceGatheringState !== 'complete')
      await new Promise<void>((resolve) => {
        // Give cellular/TLS candidates a chance to arrive before sending SDP.
        const timer = setTimeout(resolve, this.session.hasRelay ? 5500 : 2500)
        pc.onicecandidate = (event) => {
          if (event.candidate?.type === 'relay' || !event.candidate) {
            clearTimeout(timer)
            setTimeout(resolve, 180)
          }
        }
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') {
            clearTimeout(timer)
            resolve()
          }
        }
      })
    if (this.pc !== pc) throw Error('Connection interrupted')
    return pc.localDescription!.sdp
  }
  suspend() {
    this.route = ''
    const old = this.pc
    this.pc = undefined
    old?.close()
    if (this.online) {
      this.session.status = 'Reconnecting'
      this.online = false
      this.pipe.pause()
      this.session.notify(this.name + ' disconnected')
      this.session.wake()
    }
  }
  close() {
    this.suspend()
    this.pipe.close()
  }
}
export class Session {
  host = false
  key = ''
  ice: RTCIceServer[] = []
  invite?: Invite
  base = location.origin
  entries: Item[] = []
  links = new Map<string, Link>()
  requests: Peer[] = []
  target = ''
  status = 'Starting'
  error = ''
  ended = false
  busy = false
  private timer?: number
  private since = 0
  private lastOK = Date.now()
  private joining = false
  constructor(
    public render: () => void,
    public notify: (msg: string) => void,
  ) {}
  get hasRelay() {
    return this.ice.some((s) => [s.urls].flat().some((url) => /^turns?:/.test(url)))
  }
  get online() {
    return [...this.links.values()].filter((l) => l.online)
  }
  get chosen() {
    return this.online.find((l) => l.id === this.target) ?? this.online[0]
  }
  get files() {
    return this.entries.filter((i) => i.direction === 'Received' && i.status === 'Complete' && i.file)
  }
  update = (item: Item, msg?: string) => {
    if (!this.entries.includes(item)) this.entries.unshift(item)
    if (msg) this.notify(msg)
    this.render()
  }
  call(action: string, body: object = {}) {
    return request(action, { key: this.key, ...body })
  }
  setInvite(data: any) {
    this.invite = {
      link: this.base + '/#' + data.ticket,
      code: data.code,
      locked: !!data.locked,
      until: data.until,
    }
    this.render()
  }
  async start(invite?: string) {
    if (this.joining || this.ended) return
    this.joining = true
    this.host = !invite
    this.status = invite ? 'Connecting' : 'Starting'
    this.render()
    try {
      if (!window.RTCPeerConnection)
        throw Error('This browser needs WebRTC support. Try a current browser over HTTPS.')
      if (this.host) {
        const room = await request('create', { name: device })
        this.ice = room.ice
        this.key = room.host
        this.base = room.base || location.origin
        this.setInvite(room)
        this.status = 'Waiting for device'
      } else {
        this.ice = (await request('config')).ice
        const link = new Link(this, '', 'Computer')
        const peer = await (async () => {
          try {
            const offer = await link.local()
            return await request('join', { name: device, offer, invite })
          } catch (error) {
            link.close()
            throw error
          }
        })()
        this.key = peer.secret
        link.id = peer.id
        link.generation = 1
        this.links.set(link.id, link)
        this.status = peer.approved ? 'Connecting' : 'Waiting for approval'
      }
      if (this.ended) {
        for (const link of this.links.values()) link.close()
        this.leave()
        return
      }
      this.since = this.lastOK = Date.now()
      this.wake()
    } catch (e) {
      this.fail(e instanceof Error ? e.message : 'Unable to pair')
    } finally {
      this.joining = false
      this.render()
    }
  }
  connected(link: Link) {
    if (!this.target) this.target = link.id
    this.status = 'Connected'
    this.notify(link.name + ' connected')
    this.render()
  }
  async manage(action: string, id?: string) {
    try {
      const result = await this.call(action, { id })
      if (action === 'lock' || action === 'rotate') {
        this.setInvite(result)
        this.notify(action === 'lock' ? 'Pairing paused' : 'New pairing code ready')
      }
      if (action === 'remove' && id) {
        this.links.get(id)?.close()
        this.links.delete(id)
      }
      this.requests = this.requests.filter((p) => p.id !== id)
      this.wake()
    } catch (e) {
      this.notify((e as Error).message)
    }
  }
  wake() {
    clearTimeout(this.timer)
    if (!this.ended) this.timer = window.setTimeout(() => this.poll(), 100)
    this.render()
  }
  private async handleHost() {
    const { peers }: { peers: Peer[] } = await this.call('host', {
      known: Object.fromEntries([...this.links].map(([id, l]) => [id, l.generation])),
    })
    if (this.ended) return
    if (this.invite && !this.invite.locked && this.invite.until < Date.now()) await this.manage('rotate')
    this.requests = peers.filter((p) => !p.approved)
    for (const [id, link] of this.links) {
      if (!peers.some((p) => p.id === id)) {
        link.close()
        this.links.delete(id)
      }
    }
    await Promise.all(
      peers
        .filter((p) => p.approved)
        .map(async (p) => {
          let link = this.links.get(p.id)
          if (!link) {
            let name = p.name,
              n = 1
            while ([...this.links.values()].some((l) => l.name === name)) name = p.name + ' ' + ++n
            link = new Link(this, p.id, name)
            this.links.set(p.id, link)
          }
          if (p.generation !== link.generation) {
            const answer = await link.local(p.offer)
            await this.call('answer', { id: p.id, answer, generation: p.generation })
            link.generation = p.generation
          }
        }),
    )
    this.status = this.online.length
      ? 'Connected'
      : this.links.size
        ? 'Connecting'
        : this.invite?.locked
          ? 'Pairing paused'
          : 'Waiting for device'
  }
  private async handleGuest() {
    const link = [...this.links.values()][0]
    const info = await this.call('guest', { connected: link.online })
    if (this.ended) return
    link.name = link.pipe.peer = info.name
    if (!info.approved) {
      if (Date.now() - this.since > 90000) this.fail('Approval timed out. Enter a new code.')
      return
    }
    if (link.online) {
      this.since = Date.now()
      return
    }
    if (Date.now() - this.since > 60000) {
      this.fail(
        this.hasRelay
          ? 'No working route. Check both networks and pair again.'
          : 'No direct connection. Try the same Wi-Fi or configure a TURN relay.',
      )
      return
    }
    this.status = 'Connecting'
    if (!link.pc || Date.now() - link.started > (this.hasRelay ? 23000 : 14000)) {
      const offer = await link.local()
      const retry = await this.call('retry', { offer })
      link.generation = retry.generation
    } else if (info.answer && !link.pc.remoteDescription && link.generation === info.generation) {
      await link.pc.setRemoteDescription({ type: 'answer', sdp: info.answer })
    }
  }
  private async poll() {
    if (this.ended || this.busy || !this.key) return
    this.busy = true
    try {
      if (this.host) await this.handleHost()
      else await this.handleGuest()
      this.lastOK = Date.now()
    } catch (e) {
      if (e instanceof SignalError && e.status === 410) this.fail(e.message)
      else if (Date.now() - this.lastOK > 45000) this.fail('Connection lost. Start a new session.')
      else this.status = 'Reconnecting'
    } finally {
      this.busy = false
      this.render()
      clearTimeout(this.timer)
      if (!this.ended)
        this.timer = window.setTimeout(
          () => this.poll(),
          this.host ? (this.invite?.locked ? 4000 : 1600) : this.online.length ? 6000 : 650,
        )
    }
  }
  cancel(item: Item) {
    for (const l of this.links.values()) l.pipe.cancel(item)
  }
  clear() {
    for (const item of this.files) {
      const owner = [...this.links.values()].find((l) => l.name === item.peer)
      if (owner) owner.pipe.release(item)
      else void dispose(item)
    }
    this.render()
  }
  private leave() {
    if (this.key)
      void fetch('/signal', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: this.host ? 'end' : 'leave', key: this.key }),
      }).catch(() => {})
  }
  fail(message: string) {
    this.error = message
    this.status = 'Disconnected'
    this.stop(false)
  }
  stop(clear = true) {
    if (!this.ended) {
      this.ended = true
      clearTimeout(this.timer)
      this.leave()
      for (const link of this.links.values()) link.close()
      this.links.clear()
      this.requests = []
      this.invite = undefined
    }
    if (clear) this.clear()
    this.render()
  }
}
