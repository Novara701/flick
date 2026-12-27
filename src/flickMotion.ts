// DeviceMotion uses SI units. Look for a sideways impulse followed by braking,
// not just a change in angle or a single acceleration spike.
export type Direction = -1 | 1
export class FlickDetector {
  private previous = -Infinity
  private quiet = 0
  private launch?: { start: number; direction: Direction; strength: number; samples: number }
  private until = 0
  reset() {
    this.previous = -Infinity
    this.launch = undefined
    this.quiet = 0
  }
  sample(now: number, side: number, vertical: number, depth: number): Direction | undefined {
    const dt = now - this.previous
    if (dt > 140 || dt <= 0) this.reset()
    this.previous = now
    if (now < this.until) return
    const x = Math.abs(side)
    const other = Math.hypot(vertical, depth)
    const time = Math.min(dt, 50)
    if (!Number.isFinite(x + other) || other > Math.max(4.2, x * 1.15) || x > 28) {
      this.reset()
      return
    }
    if (!this.launch) {
      if (x < 1.9 && other < 2.8) {
        this.quiet += Math.max(0, time)
        return
      }
      if (this.quiet >= 170 && x >= 3.7 && x > other * 1.3) {
        this.launch = { start: now, direction: side > 0 ? 1 : -1, strength: x * time, samples: 1 }
      }
      if (x >= 3.7 || other >= 3.5) this.quiet = 0
      return
    }
    const event = this.launch
    const elapsed = now - event.start
    if (elapsed > 330) {
      this.reset()
      return
    }
    const signed = side * event.direction
    if (signed >= 2.2) {
      event.strength += signed * time
      event.samples++
    } else if (signed <= -2.8 && x > other * 1.05) {
      this.reset()
      if (elapsed >= 35 && event.samples >= 2 && event.strength >= 160) {
        this.until = now + 1050
        return event.direction
      }
    }
  }
}

type Vector = { x: number; y: number; z: number }
function valid(v: DeviceMotionEventAcceleration | null): v is Vector {
  return !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)
}

export function listenForFlick(onFlick: (direction: Direction) => void, unavailable: () => void) {
  const detector = new FlickDetector()
  let gravity: Vector | undefined, angle: number | undefined
  const timeout = window.setTimeout(unavailable, 3500)
  function reset() {
    detector.reset()
    gravity = undefined
  }
  function motion(e: DeviceMotionEvent) {
    if (document.hidden || document.querySelector('dialog[open]')) {
      reset()
      return
    }
    const next = screen.orientation?.angle ?? Number(window.orientation ?? 0)
    if (next !== angle) {
      angle = next
      reset()
    }
    const g = e.accelerationIncludingGravity
    let v = e.acceleration
    if (valid(g)) {
      gravity ??= { x: g.x, y: g.y, z: g.z }
      const high = { x: g.x - gravity.x, y: g.y - gravity.y, z: g.z - gravity.z }
      // Estimate gravity slowly enough to retain a short wrist flick.
      for (const axis of ['x', 'y', 'z'] as const) gravity[axis] += high[axis] * 0.045
      if (!valid(v) || (v.x === 0 && v.y === 0 && v.z === 0)) v = high
    }
    if (!valid(v)) return
    clearTimeout(timeout)
    const radians = (next * Math.PI) / 180
    const horizontal = v.x * Math.cos(radians) - v.y * Math.sin(radians)
    const vertical = v.x * Math.sin(radians) + v.y * Math.cos(radians)
    const result = detector.sample(performance.now(), horizontal, vertical, v.z)
    if (result) onFlick(result)
  }
  window.addEventListener('devicemotion', motion)
  document.addEventListener('visibilitychange', reset)
  return () => {
    clearTimeout(timeout)
    window.removeEventListener('devicemotion', motion)
    document.removeEventListener('visibilitychange', reset)
  }
}
