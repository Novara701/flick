import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import jsQR from 'jsqr'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
let host, guest
const base = process.env.TEST_URL || 'http://localhost:3000'
const page = async (mobile = false) => {
  const p = await browser.newPage(
    mobile
      ? {
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
          userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        }
      : { viewport: { width: 1440, height: 900 } },
  )
  p.on('pageerror', (e) => console.error('PAGE ERROR', e))
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 200))
  })
  p.setDefaultTimeout(24000)
  return p
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
async function readQr(p) {
  const png = PNG.sync.read(await p.locator('.qr').screenshot())
  const result = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)
  assert(result?.data.includes('/#'), 'QR unreadable')
  return result.data
}
async function download(p, name) {
  const d = p.waitForEvent('download')
  await button(p, name).click()
  return readFile(await (await d).path())
}
try {
  host = await page()
  await host.goto(base)
  await host.locator('.qr').waitFor()
  await host.waitForTimeout(650)
  await host.screenshot({ path: '/tmp/flick.png' })
  const url = await readQr(host)
  console.log('QR decoded')
  guest = await page(true)
  await guest.goto(url)
  await button(guest, 'Choose Photos & Videos').waitFor()
  console.log('Connected')
  await guest.waitForTimeout(450)
  await guest.screenshot({ path: '/tmp/phone.png' })
  const orig = await readFile('tests/fixtures/scenes.webp')
  await guest
    .locator('input[accept]')
    .setInputFiles(
      ['sunset.webp', 'water.webp'].map((name) => ({ name, mimeType: 'image/webp', buffer: orig })),
    )
  const card = guest.locator('.throwable')
  await card.waitFor()
  await guest.waitForTimeout(350)
  await guest.screenshot({ path: '/tmp/throw.png' })
  const { x, y, width, height } = await card.boundingBox()
  const touch = await guest.context().newCDPSession(guest)
  for (let i = 0; i <= 8; i++)
    await touch.send('Input.dispatchTouchEvent', {
      type: i === 0 ? 'touchStart' : i === 8 ? 'touchEnd' : 'touchMove',
      touchPoints: i === 8 ? [] : [{ x: x + width / 2, y: y + height / 2 - i * 22 }],
    })
  await button(host, 'Preview sunset.webp').waitFor()
  assert.deepEqual(await download(host, 'Download sunset.webp'), orig)
  console.log('Touch flick received, original bytes match')
  await button(guest, 'Send').click()
  await button(host, 'Preview water.webp').waitFor()
  const zip = unzipSync(await download(host, 'Download ZIP'))
  assert.deepEqual(Buffer.from(zip['water.webp']), orig)
  assert.deepEqual(Buffer.from(zip['sunset.webp']), orig)
  await host.waitForTimeout(500)
  await host.screenshot({ path: '/tmp/canvas.png' })
  console.log('Batch ZIP validated')
  await button(host, 'Clipboard').click()
  await host.locator('textarea').fill('Testing a note 🦋')
  await button(host, 'Send to iPhone').click()
  await guest.getByText('Testing a note 🦋').waitFor()
  console.log('Reverse text received')
  const large = Buffer.alloc(20 * 1024 * 1024 + 13, 77)
  await host
    .locator('input[type=file]:not([accept])')
    .setInputFiles({ name: 'large.bin', buffer: large, mimeType: 'application/octet-stream' })
  await button(host, 'Send to iPhone').click()
  assert.deepEqual(await download(guest, 'Download large.bin'), large)
  console.log('Reverse large binary bytes match')
  await button(host, 'Session settings').click()
  await button(host, 'Remove iPhone').click()
  await button(host, 'Close').click()
  await guest.getByText('Pair again', { exact: true }).waitFor()
  console.log('Disconnect detected')
  await button(host, 'Pair again').click()
  const code = (await host.locator('.code b').innerText()).replace(' ', '')
  await button(host, 'Close').click()
  await button(guest, 'Pair again').click()
  await button(guest, 'Start new session').click()
  await guest.getByLabel('Pairing code', { exact: true }).fill(code)
  await button(guest, 'Connect').click()
  await button(host, 'Allow').click()
  await button(guest, 'Choose Photos & Videos').waitFor()
  console.log('Manual code reconnection verified')
} catch (e) {
  for (const p of [host, guest]) if (p) console.log((await p.locator('body').innerText()).slice(0, 600))
  throw e
} finally {
  await browser.close()
}
