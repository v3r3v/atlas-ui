import { provision } from '../server/auth.mjs'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
if (existsSync('.env')) process.loadEnvFile('.env')
const [name, role, team, region] = process.argv.slice(2)
if (!name || !role)
  throw Error('Usage  npm run user -- login viewer|analyst|editor|admin [team] [region]')
const password = process.env.ATLAS_WINDOWS_KEY ? undefined : randomBytes(24).toString('base64url')
await provision(name, role, team, region, password)
console.log('Access configured for ' + name)
if (password) console.log('Store this local password securely. It is displayed once.\n' + password)
