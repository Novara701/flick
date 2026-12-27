import { useEffect, useRef, useState } from 'react'
import { Smartphone } from 'lucide-react'
import { listenForFlick, type Direction } from './flickMotion'

export function PhoneMotion({
  enabled,
  enable,
  paused,
  onFlick,
  count,
  batch,
  setBatch,
}: {
  count: number
  batch: boolean
  setBatch: (value: boolean) => void
  enabled: boolean
  enable: (value: boolean) => void
  paused: boolean
  onFlick: (dir: Direction) => void
}) {
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState(false)
  const latest = useRef({ onFlick, enable })
  latest.current = { onFlick, enable }
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (!enabled || paused) return
    return listenForFlick(
      (dir) => latest.current.onFlick(dir),
      () => {
        latest.current.enable(false)
        setProblem('No motion data. Check motion access in your browser, or swipe up.')
      },
    )
  }, [enabled, paused])
  async function toggle() {
    setProblem('')
    if (enabled) {
      enable(false)
      return
    }
    if (!window.isSecureContext || !window.DeviceMotionEvent) {
      setProblem('Phone motion needs HTTPS and a supported sensor. Swipe up or tap Send.')
      return
    }
    setAsking(true)
    try {
      const motion = DeviceMotionEvent as typeof DeviceMotionEvent & {
        requestPermission?: () => Promise<string>
      }
      if (motion.requestPermission && (await motion.requestPermission()) !== 'granted') throw Error()
      if (active.current) enable(true)
    } catch {
      setProblem('Motion access is off. Allow it in browser settings, or swipe up.')
    } finally {
      setAsking(false)
    }
  }
  return (
    <div className="motion-control">
      <div className="motion-options">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Phone flick"
          disabled={asking || paused}
          onClick={toggle}
        >
          <Smartphone />
          Phone flick
          <span className="switch-track" />
        </button>
        {enabled && count > 1 && (
          <select
            aria-label="Send per phone flick"
            disabled={paused}
            value={batch ? 'all' : 'one'}
            onChange={(e) => setBatch(e.target.value === 'all')}
          >
            <option value="one">This item</option>
            <option value="all">All selected ({count})</option>
          </select>
        )}
      </div>
      <small role="status">
        {problem ||
          (enabled
            ? 'Hold on to your phone and flick it left or right.'
            : 'Turn on to send with a sideways wrist flick.')}
      </small>
    </div>
  )
}
