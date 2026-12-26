import { build } from 'esbuild'
import { readFile, cp, mkdir } from 'node:fs/promises'
const assets = {}
for (const [path, mime, file] of [
  ['/', 'text/html; charset=utf-8', 'src/index.html'],
  ['/app.css', 'text/css', 'src/app.css'],
  ['/mark.svg', 'image/svg+xml', 'src/mark.svg'],
  ['/scenes.webp', 'image/webp', 'src/scenes.webp'],
  [
    '/inter.woff2',
    'font/woff2',
    'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  ],
])
  assets[path] = [mime, (await readFile(file)).toString('base64')]
const client = await build({
  entryPoints: ['src/App.tsx'],
  bundle: true,
  write: false,
  minify: true,
  target: 'es2022',
  format: 'esm',
})
assets['/app.js'] = ['text/javascript', Buffer.from(client.outputFiles[0].contents).toString('base64')]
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
