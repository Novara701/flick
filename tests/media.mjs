import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
const host = await browser.newPage()
const phone = await browser.newPage({
  viewport: { width: 412, height: 915 },
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 15; Pixel 6) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
})
const btn = (p, name) => p.getByRole('button', { name, exact: true })
try {
  for (const p of [host, phone]) {
    p.setDefaultTimeout(25000)
    p.on('pageerror', (e) => console.log(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 180))
    })
  }
  await host.goto('http://localhost:3000')
  await host.locator('.qr').waitFor()
  const code = (await host.locator('.code b').innerText()).replace(' ', '')
  await phone.goto('http://localhost:3000')
  await phone.getByLabel('Pairing code', { exact: true }).fill(code)
  await btn(phone, 'Connect').tap()
  await btn(host, 'Allow').click()
  await btn(phone, 'Choose Photos & Videos').waitFor()
  const input = phone.locator('input[accept]')
  assert.equal(await input.getAttribute('accept'), 'image/*,video/*')
  const original = await readFile('tests/fixtures/blue.heic')
  await input.setInputFiles({
    name: 'test.heic',
    mimeType: 'application/octet-stream',
    buffer: original,
  })
  await phone.locator('.throwable canvas:visible').waitFor()
  assert.equal(await phone.locator('.throwable canvas').evaluate((c) => c.width), 120)
  await btn(phone, 'Send').click()
  await host.locator('.tile canvas:visible').waitFor()
  const downloading = host.waitForEvent('download')
  await btn(host, 'Download test.heic').click()
  assert.deepEqual(await readFile(await (await downloading).path()), original)
  console.log('HEIC preview on both sides with byte-identical download')
  // A non-seekable provider with no trustworthy extension or MIME type.
  await input.evaluate((el) => {
    const d = new DataTransfer()
    const file = new File(
      [
        Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='), (c) =>
          c.charCodeAt(0),
        ),
      ],
      '100003',
    )
    file.arrayBuffer = async () => {
      throw new DOMException('read not supported', 'NotReadableError')
    }
    file.slice = () => {
      throw new Error('No random access')
    }
    d.items.add(file)
    d.items.add(new File([], 'unavailable.jpg', { type: 'image/jpeg' }))
    el.files = d.files
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await phone.locator('.read-error').waitFor()
  await phone.waitForFunction(() => document.querySelector('.throwable img')?.naturalWidth === 1)
  await btn(phone, 'Dismiss').click()
  await btn(phone, 'Send').click()
  await btn(host, 'Download 100003').waitFor()
  console.log('Partial selection, fallback read and MIME detection passed')
} finally {
  await browser.close()
}
