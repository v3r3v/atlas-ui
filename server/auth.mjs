import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { homedir } from 'node:os'
import { identity } from './policy.mjs'
import { check } from './query.mjs'
const directory = () =>
  resolve(process.env.ATLAS_USERS_FILE || resolve(homedir(), '.atlas-table', 'users.json'))
async function accounts() {
  try {
    return JSON.parse(await readFile(directory(), 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') return []
    throw err
  }
}
const derive = (password, salt) =>
  promisify(scrypt)(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 })
export async function provision(name, role, team, region, password) {
  check(
    typeof name === 'string' && /^[a-z0-9._@\\-]{1,120}$/i.test(name),
    'Use a login name or DOMAIN\\user',
  )
  name = name.toLowerCase()
  const user = identity(name, role, team, region)
  const entry = {
    name,
    role,
    team: user.team,
    region: user.region,
    salt: randomBytes(16).toString('hex'),
  }
  if (password) {
    check(password.length >= 14 && password.length <= 256, 'Use 14 to 256 characters')
    entry.hash = (await derive(password, entry.salt)).toString('hex')
  }
  const users = await accounts()
  await mkdir(dirname(directory()), { recursive: true, mode: 0o700 })
  await writeFile(
    directory(),
    JSON.stringify([...users.filter((x) => x.name !== name), entry], null, 2),
    { mode: 0o600 },
  )
}
const sessions = new Map(),
  attempts = new Map()
const asUser = (u) => identity(u.name, u.role, u.team, u.region)
export async function authenticate(req, res, path, body, origin) {
  const now = Date.now()
  for (const [k, s] of sessions) if (s.deadline < now || s.idle < now) sessions.delete(k)
  for (const [k, s] of attempts) if (s.until < now) attempts.delete(k)
  const token = req.headers.cookie?.match(/(?:^|;\s*)atlas_session=([a-f0-9]{64})(?:;|$)/)?.[1]
  const cookie = (value, age) =>
    res.setHeader(
      'Set-Cookie',
      'atlas_session=' +
        value +
        '; Path=/api; SameSite=Strict; HttpOnly; Max-Age=' +
        age +
        (origin.startsWith('https:') ? '; Secure' : ''),
    )
  if (path === '/logout') {
    sessions.delete(token)
    cookie('', 0)
    return null
  }
  const users = await accounts()
  const key = process.env.ATLAS_WINDOWS_KEY
  if (key) {
    // Only an authenticated Windows proxy may supply the identity, never a browser header alone.
    const supplied = Buffer.from(req.headers['x-atlas-key'] || '')
    const expected = Buffer.from(key)
    check(
      origin.startsWith('https:') &&
        expected.length >= 32 &&
        supplied.length === expected.length &&
        timingSafeEqual(supplied, expected),
      'Windows sign-in required',
      401,
    )
    const user = users.find((u) => u.name === req.headers['x-atlas-user']?.toLowerCase())
    check(user, 'This Windows account has no Atlas access', 403)
    return { ...asUser(user), windows: true }
  }
  if (path === '/login') {
    const name = String(body.name || '')
      .toLowerCase()
      .slice(0, 120)
    const user = users.find((u) => u.name === name)
    check(typeof body.password === 'string' && body.password.length <= 256, 'Invalid sign-in', 401)
    for (const [k, limit] of [
      ['user:' + name, 6],
      ['host:' + req.socket.remoteAddress, 40],
    ]) {
      const a = attempts.get(k) ?? { until: now + 60000, count: 0 }
      check(a.count < limit, 'Too many attempts. Wait one minute.', 429)
      a.count++
      attempts.set(k, a)
    }
    const hash = await derive(body.password, user?.salt || 'unassigned-local-user')
    check(user?.hash && timingSafeEqual(hash, Buffer.from(user.hash, 'hex')), 'Invalid sign-in', 401)
    attempts.delete('user:' + name)
    const session = randomBytes(32).toString('hex')
    sessions.delete(token)
    sessions.set(session, { name, salt: user.salt, deadline: now + 28800000, idle: now + 1800000 })
    cookie(session, 28800)
    return asUser(user)
  }
  const session = sessions.get(token)
  const user = session && users.find((u) => u.name === session.name && u.salt === session.salt)
  check(user, 'Sign in to continue', 401)
  session.idle = now + 1800000
  return asUser(user)
}
