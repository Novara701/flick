import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
const root = 'http://localhost:3000'
const btn = (p, name) => p.getByRole('button', { name, exact: true })
async function open() {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  p.setDefaultTimeout(32000)
  p.on('pageerror', (e) => console.error('PAGE ERROR', e))
  await p.addInitScript(() => {
    const original = RTCPeerConnection.prototype.createDataChannel
    RTCPeerConnection.prototype.createDataChannel = function (...args) {
      const channel = original.apply(this, args)
      window.currentChannel = channel
      channel.addEventListener('message', ({ data }) => {
        if (typeof data === 'string' && data.includes('"offset":'))
          (window.replies ??= []).push(JSON.parse(data))
      })
      return channel
    }
  })
  await p.goto(root)
  return p
}
const host = await open()
try {
  await host.locator('.qr').waitFor()
  await host.waitForTimeout(500)
  await host.screenshot({ path: '/tmp/small.png' })
  const code = (await host.locator('.code b').innerText()).replace(' ', '')
  async function pair() {
    const p = await open()
    await btn(p, 'Enter a code instead').click()
    await p.getByLabel('Pairing code', { exact: true }).fill(code)
    await btn(p, 'Connect').click()
    await btn(host, 'Allow').click()
    await btn(p, 'Choose Photos & Videos').waitFor()
    return p
  }
  const guest = await pair(),
    second = await pair()
  await host.locator('select').selectOption({ label: 'Linux PC 2' })
  const transfer = await host.evaluateHandle(() => {
    const d = new DataTransfer()
    d.items.add(new File(['delivered to second device'], 'drop.txt', { type: 'text/plain' }))
    return d
  })
  await host.dispatchEvent('main', 'drop', { dataTransfer: transfer })
  await btn(host, 'Send to Linux PC 2').click()
  await btn(second, 'Download drop.txt').waitFor()
  assert.equal(await btn(guest, 'Download drop.txt').count(), 0)
  console.log('Multiple devices and drag/drop targeting verified')
  async function send(name) {
    await guest.locator('input[type=file]:not([accept])').evaluate((el, n) => {
      const d = new DataTransfer()
      d.items.add(
        new File([new Uint8Array(64 * 1024 * 1024).fill(45)], n, { type: 'application/octet-stream' }),
      )
      el.files = d.files
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }, name)
    await btn(guest, 'Send').click()
  }
  await send('stop.bin')
  await btn(host, 'Cancel stop.bin').click()
  await btn(guest, 'Transfer history').click()
  await guest.getByText(/Cancelled/).waitFor()
  await btn(guest, 'Close').click()
  console.log('Remote cancellation verified')
  await send('resume.bin')
  await host.waitForFunction(() => document.querySelector('progress')?.value >= 1048576)
  await guest.evaluate(() => window.currentChannel.close())
  await btn(host, 'Download resume.bin').waitFor()
  const replies = await guest.evaluate(() => window.replies)
  assert(
    replies.some((r) => r.k === 'ready' && r.offset > 0),
    'receiver did not resume at an offset',
  )
  const d = host.waitForEvent('download')
  await btn(host, 'Download resume.bin').click()
  const received = await readFile(await (await d).path())
  assert(received.equals(Buffer.alloc(64 * 1024 * 1024, 45)))
  console.log('Resumed after real channel closure, 64 MiB verified')
} finally {
  await browser.close()
}
