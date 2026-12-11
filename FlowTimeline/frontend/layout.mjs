import { anchor, dateLabels, dateText, deliveryDates, fieldDay, monthName, shortDate, DAY } from './model.mjs'

export const viewportMargin = 28
export const nodeHeight = 76
export const scales = { day: ['Dia', 84], week: ['Semana', 24], month: ['Mês', 8], quarter: ['Trimestre', 2.4] }
const cardGap = 18
const routeGutter = 49
const cardWidthFor = width => width < 530 ? 148 : 164

export function fitDensity(range, width) {
  return Math.max(0.35, Math.min(84, (width - viewportMargin - cardWidthFor(width) - routeGutter) / Math.max(1, range.max - range.min)))
}

export function openingRange(range, deliveries, events) {
  const anchors = deliveries.map(anchor).filter(Boolean).map(position => position.day)
  const days = anchors.length ? anchors : events.map(event => fieldDay(event.date)).filter(day => day != null)
  if (!days.length) return range
  const first = Math.min(...days)
  const last = Math.max(...days)
  const padding = Math.max(7, Math.ceil((last - first) * 0.08))
  const useful = { min: Math.max(range.min, first - padding), max: Math.min(range.max, last + padding) }
  return range.max - range.min > 2.2 * (useful.max - useful.min + 1) ? useful : range
}

export const scaleForDensity = density => density >= 44 ? 'day' : density >= 14 ? 'week' : density >= 3 ? 'month' : 'quarter'
export const zoomLimit = range => Math.min(150, 8_000_000 / Math.max(1, range.max - range.min))

const free = (slots, min, max, gap) => slots.every(slot => min >= slot.max + gap || max + gap <= slot.min)

function cardPosition(slots, x, width) {
  if (free(slots, x, x + width, cardGap)) return x
  return slots.flatMap(slot => [slot.max + cardGap, slot.min - (width + cardGap)])
    .filter(left => left >= viewportMargin && Math.abs(left - x) <= 54 && free(slots, left, left + width, cardGap))
    .sort((a, b) => Math.abs(a - x) - Math.abs(b - x) || a - b)[0]
}

export function dateLayout(deliveries, relations, range, density, width) {
  const x = day => viewportMargin + (day - range.min) * density
  const cardWidth = cardWidthFor(width)
  const rows = []
  const nodes = new Map()
  const origins = new Map()
  for (const edge of relations) {
    const IDs = origins.get(edge.destination) ?? new Set()
    IDs.add(edge.origin)
    origins.set(edge.destination, IDs)
  }
  const entries = deliveries.map(node => ({ node, position: anchor(node) })).filter(entry => entry.position)
    .sort((a, b) => a.position.day - b.position.day || a.node.id.localeCompare(b.node.id, undefined, { numeric: true }))
  for (const { node, position } of entries) {
    const originRows = [...(origins.get(node.id) ?? [])].filter(id => nodes.has(id)).map(id => nodes.get(id).row)
    const preferred = originRows.length ? originRows.reduce((sum, row) => sum + row, 0) / originRows.length : 0
    const markers = Object.entries(deliveryDates(node)).flatMap(([key, field]) => {
      const day = fieldDay(field)
      return day == null || !dateLabels[key] ? [] : [{ x: x(day), day, key }]
    })
    const anchorX = x(position.day)
    const min = Math.min(anchorX, ...markers.map(marker => marker.x))
    const max = Math.max(anchorX, ...markers.map(marker => marker.x))
    const available = rows.flatMap(({ cards, tracks }, row) => {
      const left = cardPosition(cards, anchorX, cardWidth)
      if (left == null) return []
      const railMin = Math.min(min, left)
      const railMax = Math.max(max, left)
      const rail = tracks.findIndex(slots => free(slots, railMin, railMax, 22))
      return [{ row, left, rail: rail < 0 ? tracks.length : rail, min: railMin, max: railMax }]
    })
    available.push({ row: rows.length, left: anchorX, rail: 0, min, max })
    const weight = ({ row, left, rail }) => row * 13 + Math.abs(row - preferred) * 6 + Math.abs(left - anchorX) / 4 + rail * 8
    const slot = available.sort((a, b) => weight(a) - weight(b) || a.row - b.row)[0]
    const { left, row, rail } = slot
    rows[row] ??= { cards: [], tracks: [], nodes: [] }
    const current = rows[row]
    current.tracks[rail] ??= []
    current.tracks[rail].push({ min: slot.min, max: slot.max })
    current.cards.push({ min: left, max: left + cardWidth })
    const item = { left, anchorX, width: cardWidth, row, rail, markers, position, node }
    current.nodes.push(item)
    nodes.set(node.id, item)
  }
  let top = 12
  let right = x(range.max)
  for (const row of rows) {
    for (const item of row.nodes) {
      item.top = top
      item.trackY = top + nodeHeight + 8 + item.rail * 16
      right = Math.max(right, item.left + item.width)
    }
    top += nodeHeight + 20 + row.tracks.length * 16
  }
  return { nodes, x, width: Math.ceil(Math.max(width, right + routeGutter)), height: rows.length ? top - 6 : 26 }
}

export function onDateAxis(edge, datedIds) {
  const origin = datedIds.has(edge.origin)
  const destination = datedIds.has(edge.destination)
  return origin && (destination || edge.destinationAvailability === 'missing') || destination && edge.originAvailability === 'missing'
}

export function undatedLayout(deliveries, relations, datedIds) {
  const all = new Map(deliveries.map(node => [node.id, node]))
  const unknown = deliveries.filter(node => !datedIds.has(node.id))
  const edges = relations.filter(edge => !onDateAxis(edge, datedIds))
  const included = new Set([...unknown.map(node => node.id), ...edges.flatMap(edge => [edge.origin, edge.destination])].filter(id => all.has(id)))
  const levels = new Map()
  const enter = (id, level) => {
    if (levels.has(id)) return
    levels.set(id, level)
    queue.push(id)
  }
  const queue = []
  for (const id of included) if (!edges.some(edge => edge.destination === id && edge.origin !== id)) enter(id, 0)
  let head = 0
  for (const seed of [null, ...included]) {
    if (seed != null) enter(seed, 0)
    while (head < queue.length) {
      const id = queue[head++]
      for (const edge of edges) if (edge.origin === id && included.has(edge.destination)) enter(edge.destination, levels.get(id) + 1)
    }
  }
  const columns = new Map()
  for (const [id, level] of levels) {
    const column = columns.get(level) ?? []
    column.push(id)
    columns.set(level, column)
  }
  const nodes = new Map()
  for (const [level, column] of columns) {
    const incomingRow = id => {
      const parents = edges.filter(edge => edge.destination === id && nodes.has(edge.origin))
      return parents.length ? parents.reduce((sum, edge) => sum + nodes.get(edge.origin).row, 0) / parents.length : 0
    }
    column.sort((a, b) => incomingRow(a) - incomingRow(b))
    column.forEach((id, row) => nodes.set(id, { left: 28 + level * 236, top: 20 + row * 96,
      width: 150, row, proxy: datedIds.has(id), node: all.get(id), markers: [], position: null }))
  }
  return { nodes, edges, width: Math.max(260, columns.size * 236 + 38), height: 35 + Math.max(1, ...[...columns.values()].map(column => column.length)) * 96 }
}

export function makeTicks(range, mode, density) {
  const ticks = []
  const months = []
  const span = range.max - range.min
  const step = mode === 'day' ? Math.max(1, Math.ceil(34 / density)) : Math.max(7, Math.ceil(57 / (density * 7)) * 7)
  if (mode === 'day' || mode === 'week') {
    for (let day = range.min; day <= range.max; day += step) ticks.push({ day, label: dateText(day, shortDate) })
  }
  const start = new Date(range.min * DAY)
  const monthAt = index => {
    const month = new Date(0)
    month.setUTCFullYear(start.getUTCFullYear(), index, 1)
    return month
  }
  const stride = mode === 'quarter' ? 3 : 1
  const offset = mode === 'quarter' ? Math.floor(start.getUTCMonth() / 3) * 3 : start.getUTCMonth()
  for (let index = offset; ; index += stride) {
    const month = monthAt(index)
    const boundary = month.getTime() / DAY
    if (boundary > range.max) break
    const day = Math.max(boundary, range.min)
    months.push({ day, label: mode === 'quarter' ? `${Math.floor(month.getUTCMonth() / 3) + 1}º trimestre · ${month.getUTCFullYear()}` : `${monthName.format(month)} ${month.getUTCFullYear()}` })
    if (mode === 'month' || mode === 'quarter') {
      for (const add of mode === 'month' && density > 3 ? [0, 14] : [0]) {
        const tick = day + add
        const next = monthAt(index + stride).getTime() / DAY
        if (tick <= range.min + span && tick < next) ticks.push({ day: tick, label: dateText(tick, shortDate) })
      }
    }
  }
  const separate = (items, minWidth) => {
    let end = -Infinity
    return items.filter(item => {
      const left = (item.day - range.min) * density
      if (left < end) return false
      end = left + Math.max(minWidth, item.label.length * 6 + 12)
      return true
    })
  }
  return { ticks: separate(ticks, 52), months: separate(months, 88) }
}

export function groupEvents(events, coordinate, density, width = 1000) {
  const dated = events.filter(event => fieldDay(event.date) != null).sort((a, b) => fieldDay(a.date) - fieldDay(b.date))
  const gap = density >= 44 ? 3 : Math.max(24, Math.min(62, 16 + (dated.length * 1600) / width))
  const lastByCategory = new Map()
  const groups = []
  for (const event of dated) {
    const day = fieldDay(event.date)
    const left = coordinate(day)
    const end = fieldDay(event.end)
    const previous = lastByCategory.get(event.category)
    if (previous && left - previous.left <= gap) {
      previous.events.push(event)
      previous.right = null
    } else {
      const group = { left, right: end != null && end > day ? coordinate(end) : null, events: [event] }
      groups.push(group)
      lastByCategory.set(event.category, group)
    }
  }
  const lanes = []
  const placed = []
  const limit = width < 650 ? 3 : 4
  const pinWidth = group => group.events.length > 1 ? 29 + String(group.events.length).length * 8 :
    Math.min(150, 25 + group.events[0].title.length * 6.4)
  const endOf = group => Math.max(group.left + pinWidth(group), group.right ?? 0)
  for (const group of groups) {
    const freeLane = lanes.findIndex(last => endOf(last) + 7 <= group.left)
    const lane = freeLane < 0 ? lanes.length : freeLane
    if (lane >= limit) {
      const previous = lanes[limit - 1]
      previous.events.push(...group.events)
      previous.right = null
    } else {
      group.lane = lane
      lanes[lane] = group
      placed.push(group)
    }
  }
  for (const group of placed) {
    group.width = pinWidth(group)
    group.events.sort((a, b) => fieldDay(a.date) - fieldDay(b.date))
  }
  return { groups: placed, lanes: lanes.length }
}
