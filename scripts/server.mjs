import DB from './db.mjs'
import http from 'node:http'
import os from 'node:os'
import { stat } from 'node:fs/promises'
const port = Number(process.env.PORT || 3000)
const ip = Object.values(os.networkInterfaces())
  .flat()
  .find((v) => !v.internal && v.family === 'IPv4')?.address
const lan = ip && 'http://' + ip + ':' + port
http
  .createServer(async (req, res) => {
    try {
      const { host, origin } = req.headers
      const stamp = (await stat('dist/server/index.js')).mtimeMs
      const { default: worker } = await import('../dist/server/index.js?v=' + stamp)
      const url = 'http://' + host + req.url
      const body = []
      for await (const chunk of req) {
        body.push(chunk)
        if (Buffer.concat(body).length > 30000) {
          res.writeHead(413).end()
          return
        }
      }
      const request = new Request(url, {
        method: req.method,
        body: body.length ? Buffer.concat(body) : undefined,
        headers: {
          origin: origin || '',
          'content-type': req.headers['content-type'] || '',
          'CF-Connecting-IP': req.socket.remoteAddress,
        },
      })
      const response = await worker.fetch(request, {
        DB,
        TURN_KEY_ID: process.env.TURN_KEY_ID,
        TURN_KEY_SECRET: process.env.TURN_KEY_SECRET,
        TURN_URLS: process.env.TURN_URLS,
        TURN_SECRET: process.env.TURN_SECRET,
        PUBLIC_ORIGIN:
          process.env.PUBLIC_ORIGIN || (/^(localhost|127\.0\.0\.1):/.test(host) ? lan : undefined),
      })
      res.writeHead(response.status, Object.fromEntries(response.headers))
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch (e) {
      console.error(e.name)
      res.writeHead(500).end()
    }
  })
  .listen(port, '0.0.0.0', () => console.log('Local: http://localhost:' + port + '\nNetwork: ' + lan))
