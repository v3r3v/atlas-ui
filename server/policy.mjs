import { fields, regions } from './seed.mjs'
export const dataset = [...fields.slice(0, -1), 'amount']
export const roles = ['viewer', 'analyst', 'editor', 'admin']
const mutable = ['customer', 'product', 'region', 'quantity', 'price', 'status', 'owner', 'notes']
export function identity(name, role, team = 'Operations', region = '') {
  if (
    !roles.includes(role) ||
    !name ||
    !team ||
    name.length > 120 ||
    team.length > 80 ||
    (region && !regions.includes(region))
  )
    throw Error('Invalid Atlas user configuration')
  const admin = role === 'admin',
    edit = admin || role === 'editor',
    viewer = role === 'viewer'
  const read = dataset.filter(
    (k) => admin || (!['owner', 'notes'].includes(k) && (!viewer || !['amount', 'price'].includes(k))),
  )
  const write = edit ? mutable.filter((k) => read.includes(k) && !(region && k === 'region')) : []
  return {
    name,
    role,
    team,
    region,
    read,
    write,
    export: !viewer,
    share: edit,
    audit: admin && !region,
    move: edit && !region,
  }
}
export const demo = identity('Local demo', 'admin', 'Playground')
export const scopeKey = (u) => JSON.stringify([u.team, u.role, u.region])
