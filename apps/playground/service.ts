import { postJSON } from '@v3r3v/core'
import type { Source } from '@v3r3v/advanced-table'
import { httpSource } from '@v3r3v/advanced-table/source'
import type { Order } from './orders'
type User = {
  name: string
  role: string
  read: string[]
  write: string[]
  export: boolean
  move: boolean
  share: boolean
  audit: boolean
  windows?: boolean
  region?: string
}
export type Session = { user: User; playground: boolean }
export async function post<T>(path: string, body: unknown = {}, signal?: AbortSignal): Promise<T> {
  try {
    return await postJSON<T>('/api/' + path, body, signal)
  } catch (err) {
    if ((err as any).status === 401 && path !== 'login') window.dispatchEvent(new Event('atlas-expired'))
    throw err
  }
}
export function service(user: User): Source<Order> {
  const source = httpSource<Order>('/api', {
    splitReads: true,
    distinct: true,
    exportSelection: true,
    allowExport: user.export,
    allowEdit: !!user.write.length,
    allowMove: user.move,
    workspace: { share: user.share, audit: user.audit },
    onUnauthorized: () => window.dispatchEvent(new Event('atlas-expired')),
  })
  source.recalculate = (r) =>
    'amount' in r ? { ...r, amount: Number((r.quantity * r.price).toFixed(2)) } : r
  return source
}
