import { useEffect, useRef, useState } from 'react'
import { Camera, Image, LoaderCircle } from 'lucide-react'
import jsQR from 'jsqr'

// A scan supplies only a pairing ticket. Never navigate to scanned URLs.
export function ticketFromQR(value: string, origin = location.origin) {
  try {
    const u = new URL(value)
    if (
      u.origin === origin &&
      u.pathname === '/' &&
      !u.username &&
      !u.password &&
      !u.search &&
      /^#[a-f0-9]{32}$/.test(u.hash)
    )
      return u.hash.slice(1)
  } catch {
    /* Non-URL codes are not Flick invites. */
  }
  return null
}

function decode(
  source: CanvasImageSource,
  width: number,
  height: number,
  canvas: HTMLCanvasElement,
  max: number,
) {
  const scale = Math.min(1, max / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return jsQR(data.data, data.width, data.height, { inversionAttempts: 'dontInvert' })?.data
}

export function Scanner({ connect, manual }: { connect: (ticket: string) => void; manual: () => void }) {
  const [attempt, setAttempt] = useState(0)
  const [message, setMessage] = useState('')
  const [camera, setCamera] = useState<'loading' | 'active' | 'off'>('loading')
  const video = useRef<HTMLVideoElement>(null)
  const image = useRef<HTMLInputElement>(null)
  const complete = useRef(false)
  const latest = useRef(connect)
  latest.current = connect
  const stop = useRef(() => {})
  function accept(value?: string) {
    const ticket = value && ticketFromQR(value)
    if (!ticket) {
      setMessage('Use a QR code from Flick on your other device.')
      return
    }
    if (complete.current) return
    complete.current = true
    stop.current()
    latest.current(ticket)
  }
  useEffect(() => {
    const output = video.current!
    const canvas = document.createElement('canvas')
    let disposed = false,
      stream: MediaStream | undefined,
      timer: number,
      watchdog: number
    const release = () => {
      clearTimeout(timer)
      clearTimeout(watchdog)
      stream?.getTracks().forEach((t) => t.stop())
      if (output.srcObject === stream) output.srcObject = null
    }
    stop.current = release
    const interrupt = () => {
      disposed = true
      release()
      setCamera('off')
      setMessage('Camera paused. Restart it to scan.')
    }
    const visibility = () => {
      if (document.hidden) interrupt()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', interrupt)
    function frame() {
      if (disposed || complete.current) return
      if (output.readyState >= 2 && output.videoWidth) {
        try {
          const value = decode(output, output.videoWidth, output.videoHeight, canvas, 850)
          if (value) accept(value)
        } catch {
          interrupt()
          return
        }
      }
      if (!complete.current) timer = window.setTimeout(frame, 160)
    }
    async function start() {
      setMessage('')
      setCamera('loading')
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamera('off')
        setMessage('Camera access needs a secure browser connection. Choose a QR image or enter a code.')
        return
      }
      try {
        watchdog = window.setTimeout(() => {
          if (disposed || complete.current) return
          interrupt()
          setMessage('Camera didn’t start. Check camera permission and try again, or choose a QR image.')
        }, 20000)
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        })
        if (disposed || complete.current) {
          release()
          return
        }
        output.muted = true
        output.srcObject = stream
        await output.play()
        clearTimeout(watchdog)
        if (disposed) return
        stream.getVideoTracks()[0]?.addEventListener('ended', interrupt, { once: true })
        setCamera('active')
        frame()
      } catch (e) {
        release()
        if (disposed) return
        setCamera('off')
        setMessage(
          (e as Error).name === 'NotAllowedError'
            ? 'Allow camera access in your browser, or choose a QR image.'
            : 'Camera unavailable. Choose a QR image or enter a code.',
        )
      }
    }
    void start()
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', interrupt)
      release()
    }
  }, [attempt])
  async function readImage(file?: File) {
    if (!file) return
    try {
      const bitmap = await createImageBitmap(file)
      try {
        if (!video.current) return
        const result = decode(
          bitmap,
          bitmap.width,
          bitmap.height,
          document.createElement('canvas'),
          2000,
        )
        if (result) accept(result)
        else setMessage('No QR code found. Try a closer, clearer image.')
      } finally {
        bitmap.close()
      }
    } catch {
      setMessage('Could not open the QR image. Try a screenshot or enter the code.')
    }
  }
  return (
    <div className="scan-view">
      <div className="viewfinder">
        <video ref={video} muted autoPlay playsInline aria-label="QR camera preview" />
        {camera === 'loading' && <LoaderCircle className="spin" />}
        {camera === 'off' && (
          <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>
            <Camera />
            Start camera
          </button>
        )}
      </div>
      <p role="status">{message || 'Point your camera at the QR code on the other device.'}</p>
      <button className="secondary" onClick={() => image.current?.click()}>
        <Image />
        Choose QR image
      </button>
      <input
        ref={image}
        type="file"
        aria-label="QR image"
        hidden
        accept="image/*"
        onClick={(e) => {
          e.currentTarget.value = ''
        }}
        onChange={(e) => void readImage(e.target.files?.[0])}
      />
      <button className="link" onClick={manual}>
        Enter a code instead
      </button>
    </div>
  )
}
