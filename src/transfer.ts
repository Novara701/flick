import { discardSource, mediaType } from './media'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, randomBytes } from '@noble/hashes/utils'
import { Zip, ZipPassThrough } from 'fflate'

export const randomId = () => bytesToHex(randomBytes(16))
export const MAX = 4 * 1024 ** 3 - 1
const RAM = 256 * 1024 ** 2
export const size = (bytes: number) => {
  const i = Math.min(3, Math.max(0, Math.floor(Math.log2(bytes || 1) / 10)))
  return (bytes / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB'][i]
}
export type Status = 'Queued' | 'Sending' | 'Receiving' | 'Paused' | 'Complete' | 'Failed' | 'Cancelled'
export interface Item {
  id: string
  peer: string
  name: string
  type: string
  size: number
  time: number
  direction: 'Sent' | 'Received'
  status: Status
  bytes: number
  file?: Blob
  url?: string
  text?: string
  disk?: string
  reason?: string
}
export function save(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
export async function dispose(item: Item) {
  if (item.url) URL.revokeObjectURL(item.url)
  item.file = undefined
  item.url = undefined
  item.text = undefined
  if (item.disk)
    await navigator.storage
      .getDirectory()
      .then((d) => d.removeEntry(item.disk!))
      .catch(() => {})
}

export async function archive(files: Item[]) {
  const picker = (window as any).showSaveFilePicker
  const total = files.reduce((s, f) => s + f.size, 0)
  if (total > MAX - 1024 * 1024) throw Error('This ZIP exceeds 4 GB. Download files individually.')
  if (!picker && total > RAM) throw Error('Too large to ZIP in memory. Download files individually.')
  const sink: FileSystemWritableFileStream | undefined =
    picker && total > 64 * 1024 ** 2
      ? await (await picker.call(window, { suggestedName: 'Flick.zip' })).createWritable()
      : undefined
  let parts: BlobPart[] = [],
    pending = Promise.resolve()
  const zip = new Zip((err, chunk) => {
    if (err) throw err
    if (sink) pending = pending.then(() => sink.write(chunk as Uint8Array<ArrayBuffer>))
    else parts.push(chunk as Uint8Array<ArrayBuffer>)
  })
  try {
    const names = new Set<string>()
    for (const item of files) {
      let name = item.name,
        n = 1
      while (names.has(name.toLowerCase())) name = ++n + '-' + item.name
      names.add(name.toLowerCase())
      const entry = new ZipPassThrough(name)
      zip.add(entry)
      for (let p = 0; p < item.size; p += 524288) {
        entry.push(new Uint8Array(await item.file!.slice(p, p + 524288).arrayBuffer()))
        await pending
      }
      entry.push(new Uint8Array(), true)
    }
    zip.end()
    await pending
    if (sink) await sink.close()
    else save(new Blob(parts, { type: 'application/zip' }), 'Flick.zip')
  } catch (e) {
    await sink?.abort().catch(() => {})
    throw e
  }
}

type Hash = ReturnType<typeof sha256.create>
type Sink = {
  item: Item
  hash: Hash
  chunks: BlobPart[]
  stream?: FileSystemWritableFileStream
  handle?: FileSystemFileHandle
}
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
export class Pipe {
  channel?: RTCDataChannel
  queue: Item[] = []
  rx?: Sink
  private completed = new Set<string>()
  private serial = Promise.resolve()
  private phase = 'idle'
  private last = 0
  // In addition to the SCTP send buffer, bound bytes waiting on remote disk writes.
  private confirmed = 0
  private lastCredit = 0
  private watchdog?: number
  private memory = 0
  private attempts = 0
  constructor(
    public peer: string,
    private change: (item: Item, notice?: string) => void,
  ) {}
  get tx() {
    return this.queue[0]
  }
  private send(data: object) {
    if (this.channel?.readyState === 'open') this.channel.send(JSON.stringify(data))
  }
  attach(channel: RTCDataChannel) {
    this.channel = channel
    channel.binaryType = 'arraybuffer'
    channel.onmessage = ({ data }) => {
      this.serial = this.serial
        .then(async () => {
          if (this.channel !== channel) return
          await this.receive(data)
        })
        .catch(() => {
          if (this.rx) this.cancel(this.rx.item, 'Failed', 'Could not store file')
          else channel.close()
        })
    }
    this.start()
  }
  pause() {
    this.channel = undefined
    this.phase = 'idle'
    clearTimeout(this.watchdog)
    for (const item of [this.tx, this.rx?.item])
      if (item) {
        item.status = 'Paused'
        this.change(item)
      }
  }
  close() {
    this.pause()
    for (const item of [...this.queue]) this.cancel(item, 'Failed', 'Device disconnected')
    if (this.rx) this.cancel(this.rx.item, 'Failed', 'Device disconnected')
  }
  enqueue(file: File, text?: string) {
    if (file.size > MAX) throw Error('Files must be smaller than 4 GB.')
    const item: Item = {
      id: randomId(),
      name: file.name,
      type: mediaType(file),
      size: file.size,
      peer: this.peer,
      direction: 'Sent',
      time: Date.now(),
      status: 'Queued',
      bytes: 0,
      file,
      text,
    }
    this.queue.push(item)
    this.change(item)
    this.start()
  }
  private watch() {
    clearTimeout(this.watchdog)
    this.watchdog = window.setTimeout(() => {
      if (this.tx && this.attempts++ < 2) this.channel?.close()
      else if (this.tx) this.cancel(this.tx, 'Failed', 'No response from receiver')
    }, 45000)
  }
  private start() {
    if (!this.tx || this.channel?.readyState !== 'open' || this.phase !== 'idle') return
    const item = this.tx
    item.status = 'Sending'
    this.phase = 'waiting'
    this.watch()
    this.send({
      k: 'file',
      id: item.id,
      name: item.name,
      type: item.type,
      size: item.size,
      note: item.text !== undefined,
    })
    this.change(item)
  }
  cancel(item: Item, status: Status = 'Cancelled', reason = '', remote = false) {
    const current = this.tx === item
    if (!current && this.rx?.item !== item && !this.queue.includes(item)) return
    if (!remote) this.send({ k: 'stop', id: item.id, failed: status === 'Failed', reason })
    if (item === this.rx?.item) {
      const sink = this.rx
      this.rx = undefined
      void sink.stream
        ?.abort()
        .catch(() => {})
        .finally(() => dispose(item))
      if (!sink.stream) this.memory -= item.size
    } else this.queue = this.queue.filter((f) => f !== item)
    discardSource(item.file)
    item.file = undefined
    item.status = status
    item.reason = reason
    this.change(item, reason || 'Transfer cancelled')
    if (current) {
      clearTimeout(this.watchdog)
      this.phase = 'idle'
      this.attempts = 0
      this.start()
    }
  }
  private progress(item: Item) {
    if (performance.now() - this.last > 85) {
      this.last = performance.now()
      this.change(item)
      if (this.tx) this.watch()
    }
  }
  private async transmit(item: Item, offset: number) {
    const c = this.channel!,
      hash = sha256.create(),
      file = item.file!
    const active = () => this.tx === item && this.channel === c && c.readyState === 'open'
    this.confirmed = item.bytes = offset
    let reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>> | undefined
    let reading = true
    try {
      // Some Android providers cannot seek. Rehash from a single sequential
      // stream on every attempt, skipping the prefix already stored remotely.
      reader = file.stream().getReader()
      let position = 0
      while (active()) {
        reading = true
        const { value: data, done } = await reader.read()
        if (done) break
        if (!active()) return
        if (position + data.byteLength > item.size) throw Error('Source changed')
        reading = false
        hash.update(data)
        for (let j = Math.max(offset - position, 0); j < data.length; j += 16384) {
          while (
            active() &&
            (c.bufferedAmount > 1024 * 1024 || item.bytes - this.confirmed >= 2 * 1024 * 1024)
          )
            await delay(8)
          if (!active()) return
          const chunk = data.subarray(j, j + 16384)
          c.send(chunk)
          item.bytes += chunk.byteLength
          this.progress(item)
        }
        if (position < offset) this.watch()
        position += data.byteLength
      }
      if (active()) {
        if (position !== item.size) throw Error('Incomplete source')
        reading = false
        this.phase = 'ack'
        this.send({ k: 'done', id: item.id, digest: bytesToHex(hash.digest()) })
        this.watch()
      }
    } catch {
      if (active()) {
        if (!reading && this.attempts++ < 2) c.close()
        else
          this.cancel(
            item,
            'Failed',
            reading
              ? 'File access lost. Save it to your device and select it with Other files.'
              : 'Connection interrupted while sending.',
          )
      }
    } finally {
      await reader?.cancel().catch(() => {})
    }
  }
  release(item: Item) {
    if (!item.disk) this.memory -= item.size
    void dispose(item)
  }
  private async receive(data: string | ArrayBuffer) {
    const sink = this.rx
    if (typeof data !== 'string') {
      if (!sink) return
      const { item } = sink
      if (data.byteLength > 16384 || item.bytes + data.byteLength > item.size)
        return this.cancel(item, 'Failed', 'File size mismatch')
      if (sink.stream) await sink.stream.write(data)
      else {
        sink.chunks.push(data)
        if (sink.chunks.length >= 128) sink.chunks = [new Blob(sink.chunks)]
      }
      sink.hash.update(new Uint8Array(data))
      item.bytes += data.byteLength
      this.progress(item)
      if (item.bytes - this.lastCredit >= 262144) {
        this.lastCredit = item.bytes
        this.send({ k: 'window', id: item.id, offset: item.bytes })
      }
      return
    }
    if (data.length > 2048) throw Error()
    const m = JSON.parse(data)
    if (typeof m.id !== 'string' || !/^[a-f0-9]{32}$/.test(m.id)) throw Error()
    if (m.k === 'window' && this.tx?.id === m.id) {
      if (Number.isSafeInteger(m.offset) && m.offset <= this.tx.bytes)
        this.confirmed = Math.max(this.confirmed, m.offset)
    } else if (m.k === 'stop') {
      const item =
        this.queue.find((f) => f.id === m.id) ?? (sink && sink.item.id === m.id ? sink.item : null)
      if (item)
        this.cancel(item, m.failed ? 'Failed' : 'Cancelled', String(m.reason || '').slice(0, 100), true)
    } else if (m.k === 'ready' && this.tx?.id === m.id && this.phase === 'waiting') {
      if (!Number.isSafeInteger(m.offset) || m.offset < 0 || m.offset > this.tx.size) throw Error()
      this.phase = 'sending'
      void this.transmit(this.tx, m.offset)
    } else if (m.k === 'ack' && this.tx?.id === m.id) {
      const item = this.queue.shift()!
      item.bytes = item.size
      item.status = 'Complete'
      discardSource(item.file)
      item.file = undefined
      this.phase = 'idle'
      clearTimeout(this.watchdog)
      this.attempts = 0
      this.change(item, 'Sent ' + item.name)
      this.start()
    } else if (m.k === 'file') {
      if (this.completed.has(m.id)) {
        this.send({ k: 'ack', id: m.id })
        return
      }
      if (sink && sink.item.id !== m.id) this.cancel(sink.item, 'Cancelled')
      if (
        !Number.isSafeInteger(m.size) ||
        m.size < 0 ||
        m.size > MAX ||
        typeof m.name !== 'string' ||
        typeof m.type !== 'string' ||
        (m.note && m.size > 64000)
      )
        throw Error()
      if (!this.rx) {
        const name =
          m.name
            .replace(/[\\/<>:"|?*\u0000-\u001f\u202a-\u202e]/g, '_')
            .replace(/^\.+/, '')
            .slice(0, 255) || 'file'
        const item: Item = {
          id: m.id,
          peer: this.peer,
          name,
          type: /^[\w.+-]+\/[\w.+-]+$/.test(m.type) ? m.type.slice(0, 100) : '',
          size: m.size,
          direction: 'Received',
          status: 'Receiving',
          time: Date.now(),
          bytes: 0,
          text: m.note ? '' : undefined,
        }
        const next: Sink = { item, chunks: [], hash: sha256.create() }
        this.rx = next
        if (m.size > 16 * 1024 * 1024 || this.memory + m.size > RAM) {
          try {
            const dir = await navigator.storage.getDirectory()
            const key = 'flick-' + Date.now() + '-' + randomId()
            next.handle = await dir.getFileHandle(key, { create: true })
            next.stream = await next.handle.createWritable()
            item.disk = key
            if (this.rx !== next) {
              await next.stream.abort()
              await dispose(item)
              return
            }
          } catch {
            next.handle = undefined
          }
        }
        if (!next.stream) {
          this.memory += item.size
          if (this.memory > RAM)
            return this.cancel(
              item,
              'Failed',
              'Storage limit reached. Clear files or use a supported HTTPS browser.',
            )
        }
      }
      this.lastCredit = this.rx.item.bytes
      this.rx.item.status = 'Receiving'
      this.change(this.rx.item)
      this.send({ k: 'ready', id: m.id, offset: this.rx.item.bytes })
    } else if (m.k === 'done' && sink && sink.item.id === m.id) {
      const { item } = sink
      if (item.bytes !== item.size || bytesToHex(sink.hash.digest()) !== m.digest)
        return this.cancel(item, 'Failed', 'File integrity check failed')
      await sink.stream?.close()
      const file = sink.handle ? await sink.handle.getFile() : new Blob(sink.chunks)
      if (this.rx !== sink) return
      item.file = file.slice(0, file.size, item.type)
      if (item.text !== undefined) item.text = await item.file.text()
      item.url = URL.createObjectURL(item.file)
      item.status = 'Complete'
      this.completed.add(item.id)
      this.rx = undefined
      this.send({ k: 'ack', id: item.id })
      this.change(item, 'Received ' + item.name)
    }
  }
}
