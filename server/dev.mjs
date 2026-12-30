import { createServer } from 'vite'
import { existsSync } from 'node:fs'
if (existsSync('.env')) process.loadEnvFile('.env')
if (process.env.ATLAS_SQL_CONNECTION)
  throw Error(
    'The anonymous playground only accepts the default synthetic database. Use npm start with authentication for custom SQL connections.',
  )
const server = await createServer({
  server: {
    host: '127.0.0.1',
    port: Number(process.env.PORT || 5177),
    strictPort: true,
    fs: {
      deny: [
        '.env',
        '.env.*',
        '**/*.{crt,pem,key}',
        '**/.git/**',
        '**/.data/**',
        '**/.qa/**',
        '**/users.json',
      ],
    },
    headers: {
      'Content-Security-Policy':
        "default-src 'self'; connect-src 'self' ws://127.0.0.1:" +
        Number(process.env.PORT || 5177) +
        "; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    },
    watch: { ignored: ['**/.data/**', '**/.qa/**', '**/site/**'] },
  },
  plugins: [
    {
      name: 'atlas-api',
      configureServer(vite) {
        vite.middlewares.use('/api', async (req, res) => {
          try {
            const { handle } = await import('./api.mjs')
            await handle(req, res, { playground: true })
          } catch (e) {
            console.error(e)
            if (!res.headersSent) res.writeHead(503, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'The data service is unavailable. Check the server logs.' }))
          }
        })
      },
    },
  ],
})
await server.listen()
server.printUrls()
