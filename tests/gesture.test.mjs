import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const result = await build({
  entryPoints: ['src/flickMotion.ts'],
  format: 'esm',
  bundle: true,
  write: false,
})
const { FlickDetector } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
)
const flick = [4.5, 6, 6, 4, 1, -4, -5, -2]
const idle = Array(15).fill(0)
function detect(samples, step = 17) {
  const detector = new FlickDetector()
  return samples
    .map((v, i) => detector.sample(i * step, ...(Array.isArray(v) ? v : [v, 0, 0])))
    .filter(Boolean)
}
test('recognizes both directions after a short rest and requires braking', () => {
  for (const side of [-1, 1]) {
    assert.deepEqual(detect([...idle, ...flick.map((v) => v * side)]), [side])
    assert.deepEqual(detect([...idle, ...flick.map((v) => v * side)], 32), [side])
  }
  assert.deepEqual(detect([...idle, 4, 6, 6, 4, 1, ...idle]), [])
})
test('ignores isolated shocks, vertical movement, tilt and sensor gaps', () => {
  for (const sequence of [
    [10, 0, 0, -5],
    [1, 1, 2, 2, 3, 2, 1, 0, -2],
    flick.map((v) => [0, v, 0]),
    flick.map((v) => [v, 2 * v, 0]),
    [35, -36, 0, 1],
  ]) {
    assert.deepEqual(detect([...idle, ...sequence]), [])
  }
  assert.deepEqual(detect([...idle, ...flick], 180), [])
})
test('prevents a second throw from the same shake', () => {
  assert.deepEqual(detect([...idle, ...flick, ...idle, ...flick]), [1])
  assert.deepEqual(detect([...idle, ...flick, ...Array(90).fill(0), ...flick]), [1, 1])
})
