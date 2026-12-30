import { strToU8, strFromU8, zipSync, unzipSync } from 'fflate'
import type { Project, Task, Plan, Link } from './types.js'
import { day, iso } from './dates.js'
const headers = [
  'ID',
  'Name',
  'Parent',
  'Group',
  'Start',
  'Duration',
  'Progress',
  'Owner',
  'Allocation',
  'Due',
  'Links',
  'Actual start',
  'Actual finish',
  'Earliest',
  'Latest',
  'Color',
  'Fields',
  'Scheduled start',
  'Scheduled finish',
  'Float',
]
const fmt = (n?: number) => (n === undefined ? '' : iso(n))
function rows(p: Project, plan: Plan) {
  return [
    headers,
    ...p.tasks.map((t) => {
      const r = plan.rows.get(t.id)!
      return [
        t.id,
        t.name,
        t.parent || '',
        t.group ? 'Yes' : '',
        fmt(t.start),
        t.duration,
        t.progress,
        t.owner || '',
        t.allocation ?? 100,
        fmt(t.due),
        JSON.stringify(t.links || []),
        fmt(t.actualStart),
        fmt(t.actualEnd),
        fmt(t.earliest),
        fmt(t.latest),
        t.color || 0,
        JSON.stringify(t.fields || {}),
        fmt(r.start),
        fmt(r.end),
        r.slack ?? '',
      ].map(String)
    }),
  ]
}
const escape = (s: string) =>
  s
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
export function workbook(data: string[][]) {
  const ns = 'http://schemas.openxmlformats.org/'
  const rel = ns + 'officeDocument/2006/relationships'
  const relation = (kind: string, path: string) =>
    strToU8(
      '<Relationships xmlns="' +
        ns +
        'package/2006/relationships"><Relationship Id="rId1" Type="' +
        rel +
        '/' +
        kind +
        '" Target="' +
        path +
        '"/></Relationships>',
    )
  const table = data
    .map(
      (row, i) =>
        '<row r="' +
        (i + 1) +
        '">' +
        row
          .map((val, j) => {
            const ref = String.fromCharCode(65 + j) + (i + 1)
            return i && [5, 6, 8, 15, 19].includes(j) && val !== ''
              ? '<c r="' + ref + '"><v>' + Number(val) + '</v></c>'
              : '<c r="' +
                  ref +
                  '" t="inlineStr"><is><t xml:space="preserve">' +
                  escape(val) +
                  '</t></is></c>'
          })
          .join('') +
        '</row>',
    )
    .join('')
  const nsSheet = ns + 'spreadsheetml/2006/main'
  return zipSync(
    {
      '[Content_Types].xml': strToU8(
        '<Types xmlns="' +
          ns +
          'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      ),
      '_rels/.rels': relation('officeDocument', 'xl/workbook.xml'),
      'xl/workbook.xml': strToU8(
        '<workbook xmlns="' +
          nsSheet +
          '" xmlns:r="' +
          rel +
          '"><sheets><sheet name="Schedule" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': relation('worksheet', 'worksheets/sheet1.xml'),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet xmlns="' +
          nsSheet +
          '"><cols><col min="1" max="20" width="19" customWidth="1"/></cols><sheetData>' +
          table +
          '</sheetData></worksheet>',
      ),
    },
    { level: 4 },
  )
}
function sheet(bytes: Uint8Array) {
  let size = 0
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (!['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml'].includes(f.name)) return false
      size += f.originalSize
      if (size > 40000000) throw Error('Workbook exceeds 40 MB expanded')
      return true
    },
  })
  const parse = (k: string) => {
    const raw = strFromU8(files[k])
    if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw Error('Use a standard workbook')
    const doc = new DOMParser().parseFromString(raw, 'application/xml')
    if (doc.querySelector('parsererror')) throw Error('Incorrect Excel worksheet')
    return doc
  }
  if (!files['xl/worksheets/sheet1.xml']) throw Error('Expected a worksheet in sheet1.xml')
  const strings = files['xl/sharedStrings.xml']
    ? [...parse('xl/sharedStrings.xml').querySelectorAll('si')].map((el) => el.textContent || '')
    : []
  return [...parse('xl/worksheets/sheet1.xml').querySelectorAll('row')].map((row) => {
    const out: string[] = []
    row.querySelectorAll('c').forEach((c, i) => {
      const col = c.getAttribute('r')?.match(/^[A-Z]+/)?.[0]
      if (col && col.length !== 1) return
      const idx = col ? col.charCodeAt(0) - 65 : i,
        val = c.querySelector('v')?.textContent || ''
      if (c.querySelector('f')) throw Error('Paste formula results as values before importing.')
      out[idx] =
        c.getAttribute('t') === 's'
          ? strings[Number(val)] || ''
          : c.getAttribute('t') === 'inlineStr'
            ? c.textContent || ''
            : val
    })
    return out
  })
}
export function csv(data: string[][]) {
  const quote = (s: string) => '"' + (/^\s*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
  return '\ufeff' + data.map((row) => row.map(quote).join(',')).join('\r\n')
}
export function parseCSV(s: string) {
  s = s.replace(/^\ufeff/, '')
  const data: string[][] = []
  let row: string[] = [],
    v = '',
    quoted = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '"') {
      if (quoted && s[i + 1] === '"') {
        v += '"'
        i++
      } else quoted = !quoted
    } else if ((c === ',' || c === '\n' || c === '\r') && !quoted) {
      row.push(v)
      v = ''
      if (c !== ',') {
        data.push(row)
        row = []
        if (c === '\r' && s[i + 1] === '\n') i++
      }
    } else v += c
  }
  if (quoted) throw Error('Incomplete CSV text')
  if (row.length || v) data.push([...row, v])
  return data
}
export async function readTasks(file: File): Promise<Task[]> {
  if (file.size > 32000000) throw Error('Maximum file size is 32 MB')
  const excel = /\.xlsx$/i.test(file.name)
  const [head, ...body] = excel
    ? sheet(new Uint8Array(await file.arrayBuffer()))
    : parseCSV(await file.text())
  if (!head?.includes('Name') || !body.length) throw Error('Provide a Name column and at least one row.')
  const date = (s: string) => (!s ? undefined : /^\d+$/.test(s) ? Number(s) - 25569 : day(s))
  const result = body
    .filter((row) => row.some(Boolean))
    .map((row, i) => {
      const get = (k: string) => {
        const text = row[head.indexOf(k)] || ''
        return excel ? text : text.replace(/^'(?=\s*[=@+-])/, '')
      }
      try {
        return {
          id: get('ID') || 'task' + i,
          name: get('Name'),
          parent: get('Parent') || undefined,
          group: /^(yes|true|1)$/i.test(get('Group')),
          start: date(get('Start')),
          duration: Number(get('Duration') || 1),
          progress: Number(get('Progress') || 0),
          owner: get('Owner'),
          allocation: Number(get('Allocation') || 100),
          due: date(get('Due')),
          links: JSON.parse(get('Links') || '[]') as Link[],
          actualStart: date(get('Actual start')),
          actualEnd: date(get('Actual finish')),
          earliest: date(get('Earliest')),
          latest: date(get('Latest')),
          color: Number(get('Color') || 0),
          fields: JSON.parse(get('Fields') || '{}'),
        }
      } catch {
        throw Error('Check dates, fields and links on row ' + (i + 2))
      }
    })
  if (!result.length) throw Error('No task rows in this file')
  return result
}
// A self-contained, paginated vector timeline. Browser printing preserves non-Latin labels.
export function pdf(p: Project, plan: Plan) {
  const objects = ['', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  const pages: number[] = []
  const literal = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7e]/g, '?')
      .replace(/[\\()]/g, '\\$&')
  const text = (s: string, x: number, y: number, size = 9) =>
    '0.12 0.19 0.2 rg BT /F1 ' + size + ' Tf ' + x + ' ' + y + ' Td (' + literal(s) + ') Tj ET\n'
  const scale = 452 / Math.max(1, plan.last - plan.first + 1)
  for (let start = 0; start < Math.max(p.tasks.length, 1); start += 23) {
    let body =
      text(p.name.slice(0, 60), 28, 554, 16) +
      text(iso(plan.first) + ' to ' + iso(plan.last), 350, 554, 10) +
      text('Atlas UI     ' + (pages.length + 1), 755, 554)
    body +=
      text('Task', 28, 525) +
      text('Start', 192, 525) +
      text('Finish', 254, 525) +
      text('Done', 310, 525) +
      text('Timeline', 359, 525)
    p.tasks.slice(start, start + 23).forEach((t, i) => {
      const r = plan.rows.get(t.id)!,
        y = 502 - i * 20
      if (i % 2 === 0) body += '0.96 0.97 0.98 rg 22 ' + (y - 5) + ' 800 19 re f\n'
      body +=
        text(t.name.slice(0, 29), 28 + Math.min(16, r.depth * 5), y) +
        text(fmt(r.start), 192, y) +
        text(fmt(r.end), 254, y) +
        text(r.progress + '%', 310, y)
      if (r.start !== undefined) {
        const x = 360 + (r.start - plan.first) * scale,
          w = Math.max(2, (r.end! - r.start + 1) * scale)
        body +=
          '0.74 0.88 0.84 rg ' +
          x +
          ' ' +
          (y - 1) +
          ' ' +
          w +
          ' 9 re f\n0.06 0.47 0.37 rg ' +
          x +
          ' ' +
          (y - 1) +
          ' ' +
          (w * r.progress) / 100 +
          ' 9 re f\n'
      }
    })
    const content = objects.push('<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream')
    pages.push(
      objects.push(
        '<< /Type /Page /MediaBox [0 0 842 595] /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> /Contents ' +
          content +
          ' 0 R >>',
      ),
    )
  }
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[1] =
    '<< /Type /Pages /Count ' +
    pages.length +
    ' /Kids [' +
    pages.map((i) => i + ' 0 R').join(' ') +
    '] >>'
  let s = '%PDF-1.4\n',
    refs = '0000000000 65535 f \n'
  objects.forEach((v, i) => {
    refs += String(s.length).padStart(10, '0') + ' 00000 n \n'
    s += i + 1 + ' 0 obj\n' + v + '\nendobj\n'
  })
  return (
    s +
    'xref\n0 ' +
    (objects.length + 1) +
    '\n' +
    refs +
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root 1 0 R >>\nstartxref\n' +
    s.length +
    '\n%%EOF'
  )
}
export function download(p: Project, plan: Plan, format: string) {
  const template = {
    ...p,
    baselines: [],
    tasks: p.tasks.map((t) => ({ ...t, progress: 0, actualStart: undefined, actualEnd: undefined })),
  }
  const content =
    format === 'Excel'
      ? new Uint8Array(workbook(rows(p, plan)))
      : format === 'CSV'
        ? csv(rows(p, plan))
        : format === 'PDF'
          ? pdf(p, plan)
          : JSON.stringify(template)
  const ext = format === 'Excel' ? 'xlsx' : format === 'template' ? 'json' : format.toLowerCase()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([content], { type: format === 'PDF' ? 'application/pdf' : 'application/octet-stream' }),
  )
  link.download = 'atlas-schedule.' + ext
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
export function printSchedule(p: Project, plan: Plan) {
  const area = document.createElement('div')
  area.className = 'ag-print'
  const title = document.createElement('h2')
  title.textContent = p.name
  area.append(title)
  for (const t of p.tasks) {
    const r = plan.rows.get(t.id)!,
      row = document.createElement('div'),
      label = document.createElement('strong'),
      dates = document.createElement('span'),
      scale = document.createElement('span'),
      bar = document.createElement('i')
    label.textContent = t.name
    dates.textContent = fmt(r.start) + ' – ' + fmt(r.end) + '    ' + r.progress + '%'
    if (r.start !== undefined) {
      const unit = 100 / Math.max(1, plan.last - plan.first + 1)
      bar.style.marginLeft = (r.start - plan.first) * unit + '%'
      bar.style.width = (r.end! - r.start + 1) * unit + '%'
      scale.append(bar)
    }
    row.append(label, dates, scale)
    area.append(row)
  }
  document.body.append(area)
  try {
    window.print()
  } finally {
    area.remove()
  }
}
