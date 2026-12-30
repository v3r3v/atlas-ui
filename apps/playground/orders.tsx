import React from 'react'
import {
  CircleCheck,
  Truck,
  Clock3,
  LoaderCircle,
  CircleX,
  Shapes,
  Orbit,
  Sun,
  Triangle,
  Leaf,
  Flower,
  Box,
  Waves,
  Command,
  Mountain,
  Hexagon,
  Cloud,
} from 'lucide-react'
import type { Field, View } from '@v3r3v/advanced-table'
import { memorySource } from '@v3r3v/advanced-table/source'
export interface Order {
  id: number
  revision: number
  customer: string
  status: string
  placed: string
  region: string
  product: string
  quantity: number
  price: number
  amount: number
  owner: string
  notes: string
  lines?: Order[]
}
const customers = [
  'Pine & Field',
  'Orbit Supply',
  'Daybreak Labs',
  'Kiteworks',
  'Acorn Studio',
  'Forma Goods',
  'Copperline',
  'Juniper Co.',
  'Sundial',
  'Wayfinder',
  'Mosaic Works',
  'Vela Systems',
]
const icons = [Mountain, Orbit, Sun, Triangle, Leaf, Flower, Box, Waves, Shapes, Command, Hexagon, Cloud]
const colors = [
  '#147a59',
  '#6246d6',
  '#e27826',
  '#2352b8',
  '#8a9723',
  '#d35371',
  '#a25934',
  '#01818c',
  '#bb8310',
  '#244059',
  '#8064bf',
  '#427fd0',
]
const regions = [
  'United States',
  'Germany',
  'Canada',
  'Japan',
  'Australia',
  'United Kingdom',
  'Spain',
  'France',
  'Mexico',
]
const statuses = ['Delivered', 'In transit', 'Processing', 'Pending', 'Cancelled']
const stateIcon = [CircleCheck, Truck, LoaderCircle, Clock3, CircleX]
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const number = new Intl.NumberFormat('en-US')
export const money = (n: string | number) => usd.format(Number(n))
const date = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})
export const columns: Field<Order>[] = [
  {
    key: 'id',
    label: 'Order ID',
    type: 'number',
    align: 'left',
    width: 113,
    section: 'Order',
    render: (r) => <span className="order-id">#{String(r.id).padStart(7, '0')}</span>,
  },
  {
    key: 'customer',
    label: 'Customer',
    editable: true,
    width: 186,
    groupable: true,
    section: 'Order',
    validate: (v) => (!String(v).trim() || String(v).length > 90 ? 'Enter 1–90 characters' : undefined),
    render: (r) => {
      const i = Math.max(0, customers.indexOf(r.customer))
      const Icon = icons[i]
      return (
        <span className="org">
          <i style={{ background: colors[i] }}>
            <Icon size={15} />
          </i>
          {r.customer}
        </span>
      )
    },
  },
  {
    key: 'status',
    label: 'Status',
    type: 'select',
    editable: true,
    options: statuses,
    width: 147,
    section: 'Fulfillment',
    groupable: true,
    render: (r) => {
      const i = statuses.indexOf(r.status),
        Icon = stateIcon[i] || Clock3
      return (
        <span className={'badge s' + i}>
          <Icon size={13} />
          {r.status}
        </span>
      )
    },
  },
  {
    key: 'placed',
    label: 'Order date',
    type: 'date',
    width: 132,
    section: 'Fulfillment',
    format: (v) => date.format(new Date(v)),
  },
  {
    key: 'region',
    label: 'Destination',
    type: 'select',
    editable: true,
    options: regions,
    width: 161,
    section: 'Fulfillment',
    groupable: true,
    render: (r) => (
      <span className="country">
        <i className={'flag f' + regions.indexOf(r.region)} />
        {r.region}
      </span>
    ),
  },
  {
    key: 'product',
    label: 'Product',
    width: 155,
    editable: true,
    section: 'Items',
    groupable: true,
    validate: (v) => (String(v).trim() && String(v).length <= 90 ? undefined : 'Enter a product'),
  },
  {
    key: 'quantity',
    label: 'Units',
    type: 'number',
    width: 92,
    editable: true,
    section: 'Items',
    validate: (n) =>
      Number.isInteger(n) && +n > 0 && +n < 1000000 ? undefined : 'Use a whole number from 1 to 999,999',
    format: (n) => number.format(+n),
  },
  {
    key: 'price',
    label: 'Unit price',
    type: 'number',
    width: 117,
    editable: true,
    section: 'Items',
    format: money,
    validate: (n) =>
      +n >= 0 && +n < 1e8 && Math.abs(+n * 100 - Math.round(+n * 100)) < 0.00001
        ? undefined
        : 'Use a positive price with up to two decimals',
  },
  {
    key: 'owner',
    label: 'Account rep',
    width: 150,
    editable: true,
    groupable: true,
    section: 'Notes',
    validate: (v) => (String(v).trim() && String(v).length <= 60 ? undefined : 'Enter a name'),
  },
  {
    key: 'notes',
    label: 'Notes',
    width: 225,
    editable: true,
    section: 'Notes',
    validate: (v) => (String(v).length > 400 ? 'Maximum 400 characters' : undefined),
  },
  { key: 'amount', label: 'Total', width: 150, type: 'number', section: 'Value', format: money },
]
const pinned = { left: ['customer'], right: ['amount'] }
export const views: View[] = [
  { name: 'All orders', pinned: { left: ['id'], right: ['amount'] }, hidden: ['notes', 'owner'] },
  { name: 'In transit', pinned, filters: [{ field: 'status', op: 'eq', value: 'In transit' }] },
  {
    name: 'High value',
    pinned,
    filters: [{ field: 'amount', op: 'gte', value: '25000' }],
    sort: [{ id: 'amount', desc: true }],
  },
  { name: 'By destination', group: 'region', pinned },
]
export function example(tree = false) {
  const make = (i: number): Order => {
    const quantity = ((i * 11) % 40) + 1,
      price = (((i * 1273) % 52789) + 1200) / 100
    return {
      id: i,
      revision: 0,
      customer: customers[i % 12],
      status: statuses[i % 5],
      placed: new Date(Date.UTC(2026, 11, 30) - (i % 300) * 86400000).toISOString().slice(0, 10),
      region: regions[i % 9],
      product: ['Desk lamp', 'Task chair', 'Office rug', 'Studio desk', 'Filing cabinet'][i % 5],
      quantity,
      price,
      amount: Number((price * quantity).toFixed(2)),
      owner: ['Amir Khan', 'Zoe Patel', 'Mia Santos'][i % 3],
      notes: '',
    }
  }
  let data = Array.from({ length: tree ? 21 : 5000 }, (_, i) => make(i + 1))
  if (tree)
    data = data.map((r) => ({
      ...r,
      lines: [1, 2, 3].map((k) => ({ ...make(100 + r.id * 3 + k), customer: r.customer })),
    }))
  const source = memorySource(data, {
    sum: ['amount', 'quantity'],
    recalculate: (r) => ({ ...r, amount: Number((r.price * r.quantity).toFixed(2)) }),
  })
  if (tree) {
    delete source.update
    delete source.move
  }
  return source
}
