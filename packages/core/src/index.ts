export type Access = { edit: boolean; share: boolean; export: boolean; audit: boolean }
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export function windowRange(
  scroll: number,
  size: number,
  step: number,
  length: number,
  overscan = 5,
): [number, number] {
  return [
    Math.max(0, Math.floor(scroll / step) - overscan),
    Math.min(length, Math.ceil((scroll + size) / step) + overscan),
  ]
}
export async function postJSON<T>(path: string, body: unknown = {}, signal?: AbortSignal): Promise<T> {
  const url = new URL(path, location.href)
  if (url.origin !== location.origin) throw new Error('An API on this origin is required')
  const r = await fetch(url, {
    method: 'POST',
    mode: 'same-origin',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const result = await r.json()
  if (!r.ok) throw Object.assign(new Error(result.error || 'Request failed'), { status: r.status })
  return result
}
