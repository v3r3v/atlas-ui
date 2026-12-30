import React, { useState, useEffect } from 'react'
import type { Audit, Workspace } from './types.js'
import { Dialog } from './Panels.js'

export function History({
  load,
  close,
}: {
  load: NonNullable<Workspace['history']>
  close: () => void
}) {
  const [events, set] = useState<Audit[]>()
  const [error, fail] = useState('')
  const [order, filter] = useState<number>()
  const [refresh, run] = useState(0)
  useEffect(() => {
    let live = true
    fail('')
    set(undefined)
    load(order)
      .then((events) => {
        if (live) set(events)
      })
      .catch((err) => {
        if (live) fail(err.message)
      })
    return () => {
      live = false
    }
  }, [load, order, refresh])
  return (
    <Dialog title="Audit history" close={close}>
      <div className="at-form">
        <form
          className="at-line"
          onSubmit={(e) => {
            e.preventDefault()
            filter(Number(new FormData(e.currentTarget).get('order')) || undefined)
            run((x) => x + 1)
          }}
        >
          <input
            type="number"
            name="order"
            aria-label="Order ID"
            placeholder="All orders"
            min={1}
            step={1}
          />
          <button>Show history</button>
        </form>
        <p>
          {error ||
            (!events
              ? 'Loading history…'
              : !events.length
                ? 'No events found'
                : 'Latest ' + events.length + ' events')}
        </p>
        {events?.map((event) => (
          <article key={event.id} className="at-event">
            <strong>
              {event.actor} · {event.action} {event.orderId && '#' + event.orderId}
            </strong>
            <small>{new Date(event.at).toLocaleString()}</small>
            <details>
              <summary>Details</summary>
              <pre>{JSON.stringify(event.detail, null, 2)}</pre>
            </details>
          </article>
        ))}
      </div>
    </Dialog>
  )
}
