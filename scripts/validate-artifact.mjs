import assert from 'node:assert/strict'
import worker from '../dist/server/index.js'

const fetchAsset = (path) => worker.fetch(new Request(new URL(path, 'https://flick.test')))

const page = await fetchAsset('/')
assert.equal(page.status, 200)
assert.match(page.headers.get('content-type'), /^text\/html/)
const html = await page.text()

for (const path of ['/app.js', '/app.css']) {
  assert.ok(html.includes(`"${path}"`), `Missing reference to ${path}`)
  const asset = await fetchAsset(path)
  assert.equal(asset.status, 200, path)
  assert.ok((await asset.text()).length, `Empty asset at ${path}`)
}

console.log('Verified the app shell, JavaScript and CSS')
