import { webkit, chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const chrome = await chromium.launch({ channel: 'chrome' })
const engine = await webkit.launch()
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const host = await chrome.newPage()
const guest = await engine.newPage({
  isMobile: true,
  hasTouch: true,
  viewport: { width: 390, height: 844 },
})
guest.on('pageerror', (err) => console.log(err.message))
try {
  await host.goto('http://localhost:3000')
  await host.locator('.qr').waitFor()
  const code = (await host.locator('.code b').innerText()).replace(' ', '')
  await guest.goto('http://localhost:3000')
  if (await btn(guest, 'Enter a code instead').count()) await btn(guest, 'Enter a code instead').click()
  await guest.getByLabel('Pairing code', { exact: true }).fill(code)
  await btn(guest, 'Connect').tap()
  await btn(host, 'Allow').click()
  await btn(guest, 'Choose Photos & Videos').waitFor()
  await guest.locator('input[accept]').setInputFiles('tests/fixtures/scenes.webp')
  await btn(guest, 'Send').tap()
  const download = host.waitForEvent('download')
  await btn(host, 'Download scenes.webp').click()
  const received = await readFile(await (await download).path())
  assert(received.equals(await readFile('tests/fixtures/scenes.webp')))
  console.log('WebKit to Chrome transfer verified')
} catch (e) {
  console.log(await guest.locator('body').innerText())
  throw e
} finally {
  await chrome.close()
  await engine.close()
}
