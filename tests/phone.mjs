import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import QRCode from 'qrcode'
const base = process.env.TEST_URL || 'http://localhost:3000'
const options = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 15; Pixel 6) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
}
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const desktop = await chromium.launch({ channel: 'chrome' })
const tmp = await mkdtemp(join(tmpdir(), 'flick-camera-'))
let camera
const host = await desktop.newPage(options)
let phone
// Feed the actual host QR rendered by the app to Chromium's test camera.
async function cameraFile(bytes) {
  const path = join(tmp, 'camera.y4m')
  const png = PNG.sync.read(bytes)
  const data = Buffer.alloc(640 * 480 * 1.5, 128)
  data.fill(235, 0, 640 * 480)
  for (let y = 0; y < 360; y++)
    for (let x = 0; x < 360; x++) {
      const from =
        (Math.floor((y * png.height) / 360) * png.width + Math.floor((x * png.width) / 360)) * 4
      data[(60 + y) * 640 + 140 + x] = 16 + Math.floor((219 * png.data[from]) / 255)
    }
  await writeFile(
    path,
    Buffer.concat([Buffer.from('YUV4MPEG2 W640 H480 F15:1 Ip A1:1 C420jpeg\nFRAME\n'), data]),
  )
  return path
}
async function impulse(page, side, vertical = false) {
  await page.evaluate(
    async ({ side, vertical }) => {
      for (const v of [...Array(18).fill(0), 5, 6, 6, 5, 2, -5, -4, 0, 0, 0]) {
        const acceleration = { x: vertical ? 0 : side * v, y: vertical ? v : 0, z: 0 }
        window.dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration }))
        await new Promise((r) => setTimeout(r, 21))
      }
    },
    { side, vertical },
  )
}
async function confirm(p, file) {
  const event = p.waitForEvent('download')
  await btn(p, 'Download ' + file).click()
  const received = await readFile(await (await event).path())
  assert(received.equals(await readFile('src/' + file)))
}
try {
  const desktopPage = await desktop.newPage()
  await desktopPage.goto(base)
  await desktopPage.locator('.qr').waitFor()
  assert.equal(await btn(desktopPage, 'Scan QR code').count(), 0)
  await desktopPage.waitForTimeout(600)
  await desktopPage.screenshot({ path: '/tmp/flick-desktop-v3.png' })
  await host.goto(base)
  await btn(host, 'Scan QR code').waitFor()
  await host.screenshot({ path: '/tmp/flick-pair-v3.png' })
  await btn(host, 'Generate QR code').click()
  await host.locator('.qr').waitFor()
  await host.waitForTimeout(550)
  await host.screenshot({ path: '/tmp/flick-host-v3.png' })
  const path = await cameraFile(await host.locator('.qr').screenshot())
  camera = await chromium.launch({
    channel: 'chrome',
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-video-capture=' + path,
    ],
  })
  phone = await camera.newPage(options)
  const errors = []
  for (const p of [host, phone]) p.on('pageerror', (e) => errors.push(e.message))
  await phone.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const stream = await original(c)
      window.cameraTrack = stream.getVideoTracks()[0]
      return stream
    }
  })
  await phone.goto(base)
  await btn(phone, 'Scan QR code').click()
  await btn(phone, 'Choose Photos & Videos').waitFor()
  assert.equal(await phone.evaluate(() => window.cameraTrack.readyState), 'ended')
  await btn(host, 'Choose Photos & Videos').waitFor()
  console.log('Phone-to-phone QR camera pairing and camera cleanup passed')
  await phone.locator('input[accept]').setInputFiles(['src/mona-lisa.jpg', 'src/moonwalk.jpg'])
  await phone.locator('.throwable img').waitFor()
  const toggle = phone.getByRole('switch', { name: 'Phone flick' })
  await impulse(phone, -1)
  await toggle.click()
  await impulse(phone, 1, true)
  assert.equal(await host.locator('.tile').count(), 0)
  await phone.screenshot({ path: '/tmp/flick-throw-v3.png' })
  await impulse(phone, -1)
  await confirm(host, 'mona-lisa.jpg')
  await phone.waitForTimeout(1250)
  assert.equal(await host.locator('.tile').count(), 1)
  await impulse(phone, 1)
  await confirm(host, 'moonwalk.jpg')
  console.log('Left and right flicks each transferred one byte-identical picture')
  await host.locator('input[accept]').setInputFiles('src/moonwalk.jpg')
  await btn(host, 'Send').click()
  await confirm(phone, 'moonwalk.jpg')
  await host.locator('input[accept]').setInputFiles(['src/mona-lisa.jpg', 'src/moonwalk.jpg'])
  await host.getByRole('switch', { name: 'Phone flick' }).click()
  await host.getByLabel('Send per phone flick').selectOption('all')
  await impulse(host, -1)
  await phone.locator('.tile').nth(2).waitFor()
  await confirm(phone, 'mona-lisa.jpg')
  console.log('One physical flick sent the entire selection when enabled')
  assert.deepEqual(errors, [])
  console.log('Reverse phone transfer passed')
  const denied = await desktop.newPage(options)
  await denied.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    }
  })
  await denied.goto(base)
  await btn(denied, 'Scan QR code').click()
  await denied.getByText(/Allow camera access/).waitFor()
  const invalid = await QRCode.toBuffer('https://invalid.example/#' + 'a'.repeat(32))
  await denied
    .getByLabel('QR image', { exact: true })
    .setInputFiles({ name: 'other.png', mimeType: 'image/png', buffer: invalid })
  await denied.getByText(/Use a QR code from Flick/).waitFor()
  await btn(denied, 'Enter a code instead').click()
  await denied.getByLabel('Pairing code', { exact: true }).waitFor()
  console.log('Camera denial, invalid codes, and manual fallback passed')
} catch (e) {
  if (phone) console.log((await phone.locator('body').innerText()).slice(0, 450))
  throw e
} finally {
  await camera?.close()
  await desktop.close()
  await rm(tmp, { recursive: true, force: true })
}
