import { build } from 'esbuild'
import { readFile, cp, mkdir, writeFile } from 'node:fs/promises'
const assets = {}
for (const [path, mime, file] of [
  ['/', 'text/html; charset=utf-8', 'src/index.html'],
  ['/app.css', 'text/css', 'src/app.css'],
  ['/mark.svg', 'image/svg+xml', 'src/mark.svg'],
  ['/mona-lisa.jpg', 'image/jpeg', 'src/mona-lisa.jpg'],
  ['/moonwalk.jpg', 'image/jpeg', 'src/moonwalk.jpg'],
  [
    '/inter.woff2',
    'font/woff2',
    'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  ],
])
  assets[path] = [mime, (await readFile(file)).toString('base64')]
// Serve the unmodified decoder separately, only on demand. Never send media
// to a conversion service. Keep the LGPL notice next to the browser module.
assets['/heic.js'] = [
  'text/javascript',
  await readFile('node_modules/heic-to/dist/csp/heic-to.js', 'utf8'),
  'text',
]
assets['/heic-license.txt'] = [
  'text/plain; charset=utf-8',
  await readFile('node_modules/heic-to/LICENSE', 'utf8'),
  'text',
]
const client = await build({
  entryPoints: ['src/App.tsx'],
  bundle: true,
  write: false,
  minify: true,
  target: 'es2022',
  format: 'esm',
})
assets['/app.js'] = ['text/javascript', Buffer.from(client.outputFiles[0].contents).toString('base64')]
if (process.argv.includes('--static')) {
  // Only browser assets are public. Never serve the Worker or its migrations.
  await mkdir('dist/static', { recursive: true })
  for (const [path, [, data, format]] of Object.entries(assets)) {
    const name = path === '/' ? '/index.html' : path
    await writeFile('dist/static' + name, data, format === 'text' ? 'utf8' : 'base64')
  }
} else {
  await mkdir('dist/.openai', { recursive: true })
  await cp('.openai/hosting.json', 'dist/.openai/hosting.json')
  await cp('drizzle', 'dist/drizzle', { recursive: true })
  await build({
    entryPoints: ['worker/index.js'],
    bundle: true,
    format: 'esm',
    outfile: 'dist/server/index.js',
    define: { ASSETS: JSON.stringify(assets) },
  })
}
