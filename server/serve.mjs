import { existsSync, createReadStream } from 'node:fs'
import { createServer } from 'node:http'
import { handle } from './api.mjs'
if (existsSync('.env')) process.loadEnvFile('.env')
const port = Number(process.env.PORT || 5178)
const local = 'http://127.0.0.1:' + port
const origin = process.env.ATLAS_ORIGIN || local
if (new URL(origin).origin !== origin || (origin !== local && !origin.startsWith('https://')))
  throw Error('Set an HTTPS origin for the internal proxy')
if (!existsSync('site/index.html')) throw Error('Build the site first with npm run build')
const sql = process.env.ATLAS_SQL_CONNECTION
if (sql) {
  const settings = sql
    .split(';')
    .map((v) => v.trim())
    .filter(Boolean)
  const encrypted = settings.filter((v) => /^Encrypt\s*=/i.test(v))
  if (
    encrypted.length !== 1 ||
    !/^Encrypt\s*=\s*(yes|mandatory|strict)$/i.test(encrypted[0]) ||
    settings.some(
      (v) => /^TrustServerCertificate\s*=/i.test(v) && !/^TrustServerCertificate\s*=\s*no$/i.test(v),
    ) ||
    settings.some((v) => /^Authentication\s*=\s*ActiveDirectory/i.test(v))
  )
    throw Error(
      'Use an encrypted SQL connection, a trusted certificate and local or integrated credentials',
    )
}
const types = {
  js: 'text/javascript',
  css: 'text/css',
  html: 'text/html',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
}
const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; object-src 'none'",
  )
  if (req.headers.host !== new URL(origin).host) {
    res.writeHead(403)
    res.end()
    return
  }
  const path = req.url.split('?')[0]
  if (path.startsWith('/api/')) {
    req.url = path.slice(4)
    void handle(req, res, { origin })
    return
  }
  const file = path === '/' ? 'site/index.html' : 'site' + path
  if (
    req.method !== 'GET' ||
    !(/^\/assets\/[\w-]+\.(css|js|woff2)$/.test(path) || ['/', '/mark.svg'].includes(path)) ||
    !existsSync(file)
  ) {
    res.writeHead(404)
    res.end()
    return
  }
  res.setHeader('Content-Type', types[file.split('.').at(-1)])
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res)
})
server.listen(port, '127.0.0.1', () => console.log('Atlas listening at ' + local))
