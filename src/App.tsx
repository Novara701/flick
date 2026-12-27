import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState, useReducer, type ReactNode } from 'react'
import {
  History,
  Settings2,
  ShieldCheck,
  CircleHelp,
  Check,
  X,
  Plus,
  Download,
  Files,
  Images,
  Smartphone,
  Clipboard,
  FileText,
  Music,
  FileArchive,
  File,
  Trash2,
  Copy,
  Send,
  ChevronUp,
  Monitor,
  LoaderCircle,
  Unplug,
  LockKeyhole,
  ScanLine,
  QrCode,
  RefreshCw,
  ChevronDown,
  ImageOff,
  FolderOpen,
  Film,
} from 'lucide-react'
import { Pairing, copy } from './Pairing'
import { Scanner } from './Scanner'
import { PhoneMotion } from './PhoneMotion'
import { Session, initialTicket, mobile, device } from './session'
import { size, MAX, archive, save, type Item } from './transfer'

import { imageType as isImage, videoType, prepare, discardSource, readBytes } from './media'
const ext = (name: string) => name.split('.').at(-1)!.toUpperCase().slice(0, 8)
const active = (i: Item) => ['Queued', 'Sending', 'Receiving', 'Paused'].includes(i.status)

function Media({
  type,
  name,
  url,
  large = false,
  file,
}: {
  type: string
  name: string
  url?: string
  large?: boolean
  file?: Blob
}) {
  const [failed, setFailed] = useState('')
  const [fallback, setFallback] = useState('')
  const [decoding, setDecoding] = useState(false)
  const error = !!url && failed === url
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!url || !file || !error || !isImage(type) || file.size > 32 * 1024 * 1024) return
    let disposed = false
    // Some browser / provider combinations cannot display a blob URL directly.
    setDecoding(true)
    void (async () => {
      try {
        const bitmap = await (async () => {
          if (type === 'image/heic' || type === 'image/heif') {
            const moduleUrl = '/heic.js'
            const { heicTo }: typeof import('heic-to/csp') = await import(moduleUrl)
            if (disposed) throw Error('Preview closed')
            return heicTo({ blob: file, type: 'bitmap' })
          }
          const bytes = await readBytes(file)
          return createImageBitmap(new Blob([bytes], { type }))
        })()
        try {
          const target = canvas.current
          if (disposed || !target) return
          const factor = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
          target.width = Math.max(1, Math.round(bitmap.width * factor))
          target.height = Math.max(1, Math.round(bitmap.height * factor))
          target.getContext('2d')!.drawImage(bitmap, 0, 0, target.width, target.height)
          setFallback(url)
        } finally {
          bitmap.close()
        }
      } catch {
        /* Original bytes remain available even without a decoder. */
      } finally {
        if (!disposed) setDecoding(false)
      }
    })()
    return () => {
      disposed = true
    }
  }, [error, url, file, type])
  if (url && isImage(type) && !error)
    return <img alt={name} src={url} draggable={false} onError={() => setFailed(url)} />
  if (url && videoType(type) && !error)
    return (
      <video
        aria-label={name}
        src={url}
        preload="metadata"
        controls={large}
        playsInline
        muted={!large}
        onError={() => setFailed(url)}
      />
    )
  if (url && large && !error && /^audio\//.test(type))
    return <audio src={url} controls onError={() => setFailed(url)} />
  const Icon = error
    ? ImageOff
    : type.startsWith('audio')
      ? Music
      : type.startsWith('video')
        ? Film
        : /zip|rar|tar|7z/i.test(type)
          ? FileArchive
          : /pdf|text|document|sheet|presentation/i.test(type)
            ? FileText
            : File
  return (
    <>
      {error && isImage(type) && <canvas ref={canvas} aria-label={name} hidden={fallback !== url} />}
      {(!error || fallback !== url) && (
        <span className="file-icon">
          {decoding ? <LoaderCircle className="spin" /> : <Icon />}
          {decoding
            ? 'Preparing preview…'
            : error
              ? 'No preview for this format. The original is available.'
              : ext(name)}
        </span>
      )}
    </>
  )
}

function Dialog({
  title,
  children,
  close,
  wide = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      className={wide ? 'wide' : ''}
    >
      <div className="content">
        <div className="dialog-head">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

function Thumbnail({ file, index }: { file: File; index: number }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    setSrc('')
    if (!isImage(file.type)) return
    const url = URL.createObjectURL(file)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  if (videoType(file.type)) return <Film />
  return src ? (
    <img src={src} alt="" loading="lazy" draggable={false} onError={() => setSrc('')} />
  ) : (
    <>{index + 1}</>
  )
}

function Throw({
  files,
  send,
  remove,
  motion,
  setMotion,
  blocked,
}: {
  motion: boolean
  setMotion: (on: boolean) => void
  blocked: boolean
  files: File[]
  send: (files: File[]) => void
  remove: (i: number) => void
}) {
  const [index, setIndex] = useState(0)
  const i = Math.min(index, files.length - 1)
  const file = files[i]
  const [url, setUrl] = useState('')
  const [flying, setFlying] = useState(false)
  const [batch, setBatch] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  const locked = useRef(false)
  const cooldown = useRef(0)
  const animation = useRef<Animation | null>(null)
  useEffect(() => () => animation.current?.cancel(), [])
  const gesture = useRef({ x: 0, y: 0, t: 0, down: false })
  useEffect(() => {
    const src = URL.createObjectURL(file)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [file])
  function launch(el: HTMLElement, direction = 0) {
    if (blocked || locked.current || gesture.current.down || document.hidden) return
    if (direction && performance.now() < cooldown.current) return
    cooldown.current = performance.now() + 1150
    locked.current = true
    setFlying(true)
    navigator.vibrate?.(18)
    const anim = el.animate(
      [
        { transform: getComputedStyle(el).transform, opacity: 1 },
        {
          transform: direction
            ? `translate(${direction * 110}vw, -12vh) rotate(${direction * 18}deg) scale(.71)`
            : 'translateY(-95vh) rotate(7deg) scale(.66)',
          opacity: 0,
        },
      ],
      {
        duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 350,
        easing: 'cubic-bezier(.32,.02,.67,.5)',
      },
    )
    animation.current = anim
    anim.onfinish = () => {
      locked.current = false
      if (card.current === el && !document.hidden && !document.querySelector('dialog[open]'))
        send(direction && batch ? files : [file])
      setFlying(false)
      el.style.transform = ''
    }
  }
  return (
    <section className="throw">
      <div className="prompt">
        <ChevronUp />
        Flick up to send
      </div>
      <div className="stack">
        <div
          ref={card}
          key={i + file.name}
          className="throwable"
          onPointerDown={(e) => {
            if (blocked || flying || !e.isPrimary) return
            e.currentTarget.setPointerCapture(e.pointerId)
            gesture.current = { x: e.clientX, y: e.clientY, t: performance.now(), down: true }
            e.currentTarget.style.transition = 'none'
          }}
          onPointerMove={(e) => {
            const g = gesture.current
            if (!g.down || !e.isPrimary) return
            const dx = e.clientX - g.x,
              dy = e.clientY - g.y
            e.currentTarget.style.transform = `translate(${dx * 0.35}px,${dy < 0 ? dy : dy * 0.22}px) rotate(${dx * 0.045}deg) scale(${1 - Math.min(0.15, Math.abs(dy) * 0.0004)})`
          }}
          onPointerUp={(e) => {
            const g = gesture.current
            if (!g.down || !e.isPrimary) return
            g.down = false
            const dy = g.y - e.clientY,
              dx = Math.abs(e.clientX - g.x)
            if (dy > dx * 0.8 && (dy > 78 || (dy > 22 && dy / (performance.now() - g.t) > 0.38)))
              launch(e.currentTarget)
            else {
              e.currentTarget.style.transition = 'transform .32s ease-out'
              e.currentTarget.style.transform = ''
            }
          }}
          onPointerCancel={(e) => {
            gesture.current.down = false
            e.currentTarget.style.transform = ''
          }}
        >
          <Media key={url} name={file.name} type={file.type} url={url} file={file} />
        </div>
        <button
          disabled={flying}
          aria-label="Remove selected file"
          className="round remove"
          onClick={() => remove(i)}
        >
          <X />
        </button>
      </div>
      <strong>{file.name}</strong>
      <small>
        {size(file.size)} · {i + 1} of {files.length}
      </small>
      {files.length > 1 && (
        <div className="selection">
          {files.map((f, j) => (
            <button
              key={j + f.name}
              aria-label={`Select ${f.name}`}
              aria-pressed={j === i}
              className={j === i ? 'picked' : ''}
              disabled={flying}
              onClick={() => setIndex(j)}
            >
              <Thumbnail file={f} index={j} />
            </button>
          ))}
        </div>
      )}
      {mobile && (
        <PhoneMotion
          enabled={motion}
          enable={(on) => {
            setBatch(false)
            setMotion(on)
          }}
          count={files.length}
          batch={batch}
          setBatch={setBatch}
          paused={blocked || flying}
          onFlick={(dir) => {
            if (card.current) launch(card.current, dir)
          }}
        />
      )}
      <button
        disabled={flying || blocked}
        className="primary"
        onClick={() => {
          if (!locked.current) send(files)
        }}
      >
        <Send />
        {files.length > 1 ? 'Send all ' + files.length : 'Send'}
      </button>
    </section>
  )
}

function App() {
  const [, render] = useReducer((n) => n + 1, 0)
  const [notice, setNotice] = useState('')
  const timeout = useRef<number>(undefined)
  function notify(text: string) {
    setNotice(text)
    clearTimeout(timeout.current)
    timeout.current = window.setTimeout(() => setNotice(''), 3200)
  }
  const [s, setSession] = useState(() => new Session(render, notify))
  const [panel, setPanel] = useState('')
  const [code, setCode] = useState('')
  const [joining, setJoining] = useState(!initialTicket && mobile)
  const [selection, setSelection] = useState<File[]>([])
  const [preparing, setPreparing] = useState('')
  const [problem, setProblem] = useState('')
  const preparingTask = useRef<AbortController | null>(null)
  const [preview, setPreview] = useState<Item>()
  const [drag, setDrag] = useState(false)
  const [recipient, setRecipient] = useState('')
  const [motionFor, setMotionFor] = useState('')
  const [phoneTarget, setPhoneTarget] = useState('')
  const [note, setNote] = useState('')
  const [zipping, setZipping] = useState(false)
  const photos = useRef<HTMLInputElement>(null),
    files = useRef<HTMLInputElement>(null)
  const peers = s.online,
    selected = s.chosen,
    received = s.files,
    transfers = s.entries.filter(active)
  const recipientPanel = panel === 'Send files' || panel === 'Clipboard'
  const destination = recipientPanel
    ? peers.find((l) => l.id === recipient)
    : mobile && selection.length
      ? peers.find((l) => l.id === phoneTarget)
      : selected
  function compose(kind: string) {
    setRecipient(selected?.id || '')
    setPanel(kind)
  }
  const isSender = (mobile || !s.host) && !!selected
  const inCanvas = !!selected || received.length > 0
  const close = () => setPanel('')
  const pair = (ticket?: string, manual = false) => {
    preparingTask.current?.abort()
    selection.forEach(discardSource)
    setProblem('')
    s.stop()
    const next = new Session(render, notify)
    setSession(next)
    setSelection([])
    setMotionFor('')
    setPhoneTarget('')
    setPreview(undefined)
    setCode('')
    setNote('')
    close()
    setJoining(manual)
    if (!manual) void next.start(ticket)
  }
  useEffect(() => {
    if (!joining) void s.start(initialTicket || undefined)
    if (navigator.storage?.getDirectory)
      void (async () => {
        const root = await navigator.storage.getDirectory()
        for await (const name of (root as any).keys())
          if (
            /^flick-\d+-[a-f0-9]+$/.test(name) &&
            Date.now() - Number(name.split('-')[1]) > 3 * 3600000
          )
            await root.removeEntry(name)
      })().catch(() => {})
  }, [])
  useEffect(() => {
    const leave = () => {
      preparingTask.current?.abort()
      s.stop()
    }
    window.addEventListener('pagehide', leave)
    return () => window.removeEventListener('pagehide', leave)
  }, [s])
  const action = (name: string) => (
    <button className="secondary" onClick={() => compose(name)}>
      {name === 'Clipboard' ? <Clipboard /> : <Settings2 />}
      {name}
    </button>
  )
  async function choose(list: FileList | null) {
    if (!list?.length) return
    const items = Array.from(list)
    if (items.some((f) => f.size > MAX)) {
      notify('Choose files smaller than 4 GB.')
      return
    }
    setProblem('')
    if (!mobile) {
      setSelection(items)
      if (s.host) compose('Send files')
      return
    }
    preparingTask.current?.abort()
    const controller = new AbortController()
    preparingTask.current = controller
    const picked: File[] = []
    const failed: string[] = []
    let budget = 48 * 1024 * 1024
    try {
      for (const [i, item] of items.entries()) {
        if (controller.signal.aborted || s.ended) break
        setPreparing('Reading ' + (i + 1) + ' of ' + items.length)
        try {
          const result = await prepare(item, budget, controller.signal)
          budget -= result.memory
          picked.push(result.file)
        } catch {
          failed.push(item.name)
        }
      }
      if (controller.signal.aborted || s.ended) {
        picked.forEach(discardSource)
        return
      }
      if (failed.length)
        setProblem(
          'Could not open ' +
            failed[0] +
            (failed.length > 1 ? ' and ' + (failed.length - 1) + ' more' : '') +
            '. Download the original to this device, then select it using Browse files.',
        )
      if (picked.length) {
        selection.forEach(discardSource)
        setPhoneTarget(selected?.id || '')
        setSelection(picked)
      }
    } finally {
      if (preparingTask.current === controller) {
        setPreparing('')
        preparingTask.current = null
      }
    }
  }
  function pick(input: HTMLInputElement | null) {
    if (!input) return
    // Reset just before the next pick, never while reading the selected content URI.
    input.value = ''
    input.click()
  }
  function send(items: File[]) {
    if (!destination?.online) {
      notify('Reconnect your device to send.')
      return
    }
    items.forEach((item) => destination.pipe.enqueue(item))
    setSelection((prev) => prev.filter((f) => !items.includes(f)))
    close()
  }
  const devicePicker =
    peers.length > 1 || ((recipientPanel || (mobile && selection.length > 0)) && !destination) ? (
      <label className="picker">
        <Smartphone />
        <select
          aria-label="Send to"
          value={destination?.id || ''}
          onChange={(e) => {
            s.target = e.target.value
            setRecipient(s.target)
            if (!recipientPanel) setPhoneTarget(s.target)
            setMotionFor('')
            render()
          }}
        >
          {!destination && (
            <option value="" disabled>
              Select a device
            </option>
          )}
          {peers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <ChevronDown />
      </label>
    ) : null
  const joinForm = (
    <form
      className="join-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (code.length === 6) pair(code)
      }}
    >
      {joining && mobile ? (
        <div className="manual-divider">Or enter a pairing code</div>
      ) : (
        <p>
          Enter the six-digit pairing code shown on the other device, then approve the connection there.
        </p>
      )}
      <input
        value={code}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label="Pairing code"
        placeholder="000000"
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
      />
      <button className="primary" disabled={code.length !== 6}>
        Connect
      </button>
    </form>
  )
  const download = (i: Item) =>
    i.file && (
      <button aria-label={'Download ' + i.name} title="Download" onClick={() => save(i.file!, i.name)}>
        <Download />
      </button>
    )
  const copyText = (text: string) =>
    copy(text)
      .then(() => notify('Copied to clipboard'))
      .catch((e) => notify(e.message))
  const track = (i: Item) => (
    <div key={i.id} className="row">
      <div className="row-info">
        <strong>{i.name}</strong>
        <small>
          {i.status} · {size(i.bytes)} of {size(i.size)}
        </small>
        <progress max={i.size || 1} value={i.bytes} />
      </div>
      <button aria-label={'Cancel ' + i.name} onClick={() => s.cancel(i)}>
        <X />
      </button>
    </div>
  )
  const devices = (
    <>
      <p>This device · {device}</p>
      {s.key && !s.ended && (
        <small>
          {s.hasRelay ? 'TURN fallback configured' : 'Direct connections only · No TURN relay available'}
        </small>
      )}
      {[...s.links.values()].map((l) => (
        <div className="row" key={l.id}>
          {s.host ? <Smartphone /> : <Monitor />}
          <div className="row-info">
            <strong>{l.name}</strong>
            <small>
              {l.online ? ['Connected', l.route].filter(Boolean).join(' · ') : 'Connecting…'}
            </small>
          </div>
          {s.host && (
            <button
              title="Remove device"
              aria-label={'Remove ' + l.name}
              onClick={() => s.manage('remove', l.id)}
            >
              <Unplug />
            </button>
          )}
        </div>
      ))}
      {s.host && s.invite && (
        <>
          <button className="menu" onClick={() => setPanel('Pair a device')}>
            <ScanLine />
            Show QR and pairing code
          </button>
          <button className="menu" onClick={() => s.manage(s.invite!.locked ? 'rotate' : 'lock')}>
            <LockKeyhole />
            {s.invite.locked ? 'Allow new devices' : 'Prevent new connections'}
          </button>
          <button className="menu" onClick={() => s.manage('rotate')}>
            <RefreshCw />
            Generate new pairing codes
          </button>
        </>
      )}
      {!s.ended && s.key && (
        <button className="menu danger" onClick={() => setPanel('End session?')}>
          <Unplug />
          {s.host ? 'End session' : 'Disconnect'}
        </button>
      )}
      {((s.ended && !received.length) || joining) && (
        <button className="menu" onClick={() => pair()}>
          <Plus />
          Start a new session
        </button>
      )}
    </>
  )
  const zip = async () => {
    setZipping(true)
    try {
      await archive(received)
      notify('ZIP ready')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') notify((e as Error).message)
    } finally {
      setZipping(false)
    }
  }
  const gallery = received.length > 0 && (
    <section className="collection">
      <div className="collection-head">
        <h2>
          {received.length} {received.length === 1 ? 'file' : 'files'} received
        </h2>
        <div>
          {received.length > 1 && (
            <button className="secondary" disabled={zipping} onClick={zip}>
              <FileArchive />
              {zipping ? 'Preparing…' : 'Download ZIP'}
            </button>
          )}
          <button
            aria-label="Clear canvas"
            title="Clear canvas"
            onClick={() => setPanel('Clear canvas?')}
          >
            <Trash2 />
          </button>
        </div>
      </div>
      <div className="gallery">
        {received.map((i) => (
          <article key={i.id}>
            <button
              className="tile"
              aria-label={'Preview ' + i.name}
              onClick={() => {
                setPreview(i)
                setPanel('Preview')
              }}
            >
              {i.text !== undefined ? <span className="snippet">{i.text}</span> : <Media {...i} />}
            </button>
            <div className="row">
              <div className="row-info">
                <strong>{i.name}</strong>
                <small>
                  {size(i.size)} · {i.peer}
                </small>
              </div>
              {i.text !== undefined && (
                <button aria-label="Copy text" onClick={() => copyText(i.text!)}>
                  <Copy />
                </button>
              )}
              {download(i)}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
  const waiting = !s.ended && !joining && !inCanvas && !s.host
  const approval = s.requests[0]
  const prevCount = useRef(0)
  useEffect(() => {
    if (peers.length > prevCount.current && panel === 'Pair a device') close()
    prevCount.current = peers.length
  }, [peers.length, panel])
  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault()
        if (s.host && selected && !panel) setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        if (s.host && selected && !panel) choose(e.dataTransfer.files)
        else notify('Connect a device first')
      }}
    >
      <header>
        <div className="brand">
          <img src="/mark.svg" alt="" />
          Flick
        </div>
        <div className="tools">
          <button className={'status' + (selected ? ' online' : '')} onClick={() => setPanel('Devices')}>
            <i />
            {selected
              ? peers.length > 1
                ? peers.length + ' connected'
                : selected.name + ' connected'
              : joining
                ? 'Not connected'
                : s.status}
          </button>
          <span className="separator" />
          <button
            aria-label="Transfer history"
            title="Transfer history"
            onClick={() => setPanel('History')}
          >
            <History />
            <span>History</span>
          </button>
          <button
            aria-label="Session settings"
            title="Session settings"
            onClick={() => setPanel('Devices')}
          >
            <Settings2 />
          </button>
        </div>
      </header>
      <main className={inCanvas ? 'workspace' : ''}>
        {joining ? (
          <div className="center mobile-join">
            <div className="pair-art" aria-hidden>
              <div className="photo portrait" />
              <div className="photo moonwalk" />
            </div>
            <h1>Pair a device</h1>
            <p>Connect to a computer or another phone.</p>
            {mobile && (
              <button className="primary" onClick={() => setPanel('Scan QR code')}>
                <ScanLine />
                Scan QR code
              </button>
            )}
            <button className="secondary generate" onClick={() => pair()}>
              <QrCode />
              Generate QR code
            </button>
            {joinForm}
          </div>
        ) : s.error && !received.length ? (
          <div className="center">
            <div className="hero-icon">
              <Unplug />
            </div>
            <h1>Disconnected</h1>
            <p role="alert">{s.error}</p>
            <button className="primary" onClick={() => pair(undefined, !s.host)}>
              {s.host ? 'Start new session' : 'Pair again'}
            </button>
          </div>
        ) : waiting ? (
          <div className="center">
            <LoaderCircle className="spin" />
            <h1>{s.status}</h1>
            <p>
              {s.status === 'Waiting for approval'
                ? 'Allow this device on the other screen.'
                : 'Keep both devices open while they connect.'}
            </p>
            <button className="link" onClick={() => pair(undefined, true)}>
              Cancel
            </button>
          </div>
        ) : !inCanvas ? (
          <Pairing
            invite={s.invite}
            refresh={() => s.manage('rotate')}
            phone={mobile}
            join={mobile ? () => pair(undefined, true) : () => setPanel('Enter a code')}
            notify={notify}
          />
        ) : (
          <>
            {!selected && (
              <div className="offline">
                {s.error || 'Device disconnected.'}
                <button
                  className="link"
                  onClick={() =>
                    s.host && !s.ended ? setPanel('Pair a device') : setPanel('Pair again?')
                  }
                >
                  Pair again
                </button>
              </div>
            )}
            {selected && s.host && !mobile && (
              <div className="toolbar">
                {devicePicker}
                <button className="primary" onClick={() => pick(files.current)}>
                  <Plus />
                  Send files
                </button>
                {action('Clipboard')}
                <button className="secondary" onClick={() => setPanel('Pair a device')}>
                  <Smartphone />
                  Add device
                </button>
              </div>
            )}
            {selected && mobile && s.host && devicePicker}
            {problem && (
              <div className="read-error" role="alert">
                <p>{problem}</p>
                <div>
                  <button className="link" onClick={() => pick(files.current)}>
                    Browse files
                  </button>
                  <button onClick={() => setProblem('')}>Dismiss</button>
                </div>
              </div>
            )}
            {preparing && (
              <div className="center importing" role="status">
                <LoaderCircle className="spin" />
                <p>{preparing}</p>
                <button onClick={() => preparingTask.current?.abort()}>Cancel</button>
              </div>
            )}
            {isSender &&
              !preparing &&
              (selection.length ? (
                <Throw
                  files={selection}
                  motion={!!destination && motionFor === destination.id}
                  setMotion={(on) => setMotionFor(on ? destination?.id || '' : '')}
                  blocked={!destination || !!panel || !!approval}
                  send={send}
                  remove={(i) => {
                    discardSource(selection[i])
                    setSelection((items) => items.filter((_, j) => j !== i))
                  }}
                />
              ) : (
                <div className="chooser center">
                  <div className="hero-icon">
                    <Images />
                  </div>
                  <h1>Throw another one.</h1>
                  <p>
                    Pick one or more. They go straight to {selected.name} and aren’t saved on our
                    servers.
                  </p>
                  <button className="primary" onClick={() => pick(photos.current)}>
                    <Images />
                    Choose Photos &amp; Videos
                  </button>
                  <div className="inline">
                    <button onClick={() => pick(files.current)}>
                      <FolderOpen />
                      Other files
                    </button>
                    <button onClick={() => compose('Clipboard')}>
                      <Clipboard />
                      Clipboard
                    </button>
                  </div>
                  {s.host && (
                    <button className="link" onClick={() => setPanel('Pair a device')}>
                      <QrCode />
                      Add device
                    </button>
                  )}
                </div>
              ))}
            {!!transfers.length && (
              <div className="progress-list" aria-live="polite">
                {transfers.map(track)}
              </div>
            )}
            {gallery}
            {s.host && !mobile && !received.length && selected && (
              <div className="center empty">
                <div className="hero-icon">
                  <Images />
                </div>
                <h1>Ready to catch</h1>
                <p>Flick a photo from your phone or drop files here to send them back.</p>
                <small>0 files received</small>
              </div>
            )}
          </>
        )}
      </main>
      <footer>
        <span>
          <ShieldCheck />
          End-to-end encrypted <i /> Peer-to-peer
        </span>
        <button aria-label="How it works" title="How it works" onClick={() => setPanel('How it works')}>
          <CircleHelp />
        </button>
      </footer>
      <input
        ref={photos}
        hidden
        type="file"
        multiple
        accept="image/*,video/*"
        onChange={(e) => {
          choose(e.target.files)
        }}
      />
      <input
        ref={files}
        hidden
        type="file"
        multiple
        onChange={(e) => {
          choose(e.target.files)
        }}
      />
      {drag && (
        <div className="drop">
          <Files />
          Drop to send to {selected?.name}
        </div>
      )}
      {panel && (
        <Dialog key={panel} title={panel} wide={panel === 'Preview'} close={close}>
          {panel === 'Devices' && devices}
          {mobile && panel === 'Scan QR code' && (
            <Scanner connect={(ticket) => pair(ticket)} manual={close} />
          )}
          {panel === 'Enter a code' && joinForm}
          {panel === 'Pair a device' && (
            <Pairing compact invite={s.invite} refresh={() => s.manage('rotate')} notify={notify} />
          )}
          {panel === 'History' &&
            (s.entries.length ? (
              s.entries.map((i) =>
                active(i) ? (
                  track(i)
                ) : (
                  <div className="row" key={i.id}>
                    <div className="row-info">
                      <strong>{i.name}</strong>
                      <small>
                        {ext(i.name)} · {size(i.size)} · {i.direction === 'Sent' ? 'To' : 'From'}{' '}
                        {i.peer}
                      </small>
                      <small>
                        {new Date(i.time).toLocaleString()} · {i.status}
                      </small>
                      {i.reason && <small>{i.reason}</small>}
                    </div>
                    {i.direction === 'Received' && download(i)}
                  </div>
                ),
              )
            ) : (
              <div className="blank">
                <History />
                No transfers this session
              </div>
            ))}
          {panel === 'Clipboard' && (
            <>
              <p>Send a note or paste text to share.</p>
              {devicePicker}
              <textarea
                autoFocus
                value={note}
                placeholder="Type or paste text"
                maxLength={12000}
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                className="primary"
                disabled={!note.trim() || !destination}
                onClick={() => {
                  destination!.pipe.enqueue(
                    new window.File([note], 'Shared text.txt', { type: 'text/plain' }),
                    note,
                  )
                  setNote('')
                  close()
                }}
              >
                <Send />
                {destination ? 'Send to ' + destination.name : 'Device disconnected'}
              </button>
            </>
          )}
          {panel === 'Preview' && preview && (
            <>
              <div className="preview">
                {preview.text !== undefined ? <pre>{preview.text}</pre> : <Media {...preview} large />}
              </div>
              <div className="row">
                <div className="row-info">
                  <strong>{preview.name}</strong>
                  <small>{size(preview.size)}</small>
                </div>
                {preview.text !== undefined && (
                  <button aria-label="Copy text" onClick={() => copyText(preview.text!)}>
                    <Copy />
                  </button>
                )}
                {download(preview)}
              </div>
            </>
          )}
          {panel === 'Send files' && (
            <>
              {devicePicker}
              {selection.map((f, j) => (
                <div className="row" key={j}>
                  <div className="row-info">
                    <strong>{f.name}</strong>
                    <small>{size(f.size)}</small>
                  </div>
                </div>
              ))}
              <button className="primary" disabled={!destination} onClick={() => send(selection)}>
                <Send />
                {destination ? 'Send to ' + destination.name : 'Device disconnected'}
              </button>
            </>
          )}
          {panel === 'How it works' && (
            <div className="help">
              <h3>Pair your devices</h3>
              <p>
                Scan the QR with your phone’s camera. Or open <b>{s.base}</b> on your other device, enter
                the six digits and approve it here. Codes refresh every 10 minutes. Keep them private.
              </p>
              <h3>Throw a photo</h3>
              <p>
                Swipe up on a preview to send it, or tap Send. On your phone, turn on Phone flick and
                move your wrist quickly left or right while holding the phone securely. Each flick sends
                the visible item to your chosen device. Select All selected to send the whole group with
                one flick.
              </p>
              <h3>Save before leaving</h3>
              <p>
                Keep both tabs open and awake. Files travel over encrypted WebRTC, directly or via a
                configured relay. Download what you want to keep before closing the tab. Sessions expire
                after two hours.
              </p>
            </div>
          )}
          {panel === 'Pair again?' && (
            <>
              <p>
                Starting a new session will clear this canvas. Download any files you want to keep first.
              </p>
              <div className="actions">
                <button onClick={close}>Cancel</button>
                <button className="primary" onClick={() => pair(undefined, !s.host)}>
                  Start new session
                </button>
              </div>
            </>
          )}
          {(panel === 'Clear canvas?' || panel === 'End session?') && (
            <>
              <p>
                {panel === 'Clear canvas?'
                  ? 'Remove all received files from this browser? Transfer details will stay in History.'
                  : 'Disconnect all peers and remove this session’s files and history from this browser?'}
              </p>
              <div className="actions">
                <button onClick={close}>Cancel</button>
                <button
                  className="secondary danger"
                  onClick={() => {
                    if (panel === 'Clear canvas?') {
                      s.clear()
                      setPreview(undefined)
                    } else {
                      s.stop()
                      s.entries = []
                      s.error = 'Your session has ended.'
                      s.status = 'Disconnected'
                      selection.forEach(discardSource)
                      setSelection([])
                      setNote('')
                      setPreview(undefined)
                    }
                    close()
                  }}
                >
                  {panel.slice(0, -1)}
                </button>
              </div>
            </>
          )}
          {notice && (
            <div className="dialog-notice" role="status">
              {notice}
            </div>
          )}
        </Dialog>
      )}
      {approval && (
        <Dialog title="Allow connection?" close={() => s.manage('remove', approval.id)}>
          <p>{approval.name} entered your pairing code. Only allow a device you recognize.</p>
          <div className="actions">
            <button onClick={() => s.manage('remove', approval.id)}>Decline</button>
            <button className="primary" onClick={() => s.manage('allow', approval.id)}>
              <Check />
              Allow
            </button>
          </div>
        </Dialog>
      )}
      {!panel && notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
