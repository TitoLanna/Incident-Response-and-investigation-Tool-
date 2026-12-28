// Loopback-only preview; same-origin proxy to the disposable test API.
import http from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
const port = Number(process.argv[2]),
  root = resolve(process.argv[3]),
  proxy = process.argv[4] === 'api'
if (![8081, 8082].includes(port)) throw Error('Unexpected test port')
const mime = {
  '.html': 'text/html;charset=utf-8',
  '.js': 'text/javascript;charset=utf-8',
  '.json': 'application/json',
  '.css': 'text/css',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}
const server = http.createServer((req, res) => {
  if (req.url?.startsWith('/api/')) {
    if (!proxy) {
      res.writeHead(403)
      res.end()
      return
    }
    const upstream = http.request(
      {
        hostname: '127.0.0.1',
        port: 8000,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: '127.0.0.1:8000' },
      },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers)
        r.pipe(res)
      },
    )
    upstream.on('error', () => {
      res.writeHead(502)
      res.end('Local API unavailable')
    })
    req.pipe(upstream)
    return
  }
  try {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname)
    let file = resolve(root, '.' + pathname)
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403)
      res.end()
      return
    }
    try {
      if (!statSync(file).isFile()) file = join(root, 'index.html')
    } catch {
      if (extname(file)) {
        res.writeHead(404)
        res.end()
        return
      }
      file = join(root, 'index.html')
    }
    res.writeHead(200, {
      'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  } catch {
    res.writeHead(400)
    res.end()
  }
})
server.listen(port, '127.0.0.1', () => console.log('Preview on ' + port))
