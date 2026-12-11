import { nodeHeight } from './layout.mjs?v=5.2'

const padding = 12
const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
const moveToward = (point, end, n) => ({ x: point.x + Math.sign(end.x - point.x) * n, y: point.y + Math.sign(end.y - point.y) * n })
const command = ({ x, y }) => `${x} ${y}`

function roundedPath(points) {
  let path = `M ${command(points[0])}`
  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i]
    const previous = points[i - 1]
    const next = points[i + 1]
    const radius = Math.min(14, distance(point, previous) / 2, distance(point, next) / 2)
    path += ` L ${command(moveToward(point, previous, radius))} Q ${command(point)} ${command(moveToward(point, next, radius))}`
  }
  return `${path} L ${command(points.at(-1))}`
}

function box(item, gap = 0) {
  return { left: item.left - gap, right: item.left + item.width + gap, top: item.top - gap, bottom: item.top + nodeHeight + gap }
}

function hits(a, b, rect) {
  return Math.max(a.x, b.x) > rect.left && Math.min(a.x, b.x) < rect.right &&
    Math.max(a.y, b.y) > rect.top && Math.min(a.y, b.y) < rect.bottom
}

const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
const segments = points => points.slice(1).map((point, index) => [points[index], point])

function port(item, side, offset) {
  const bounds = box(item)
  if (side === 'left' || side === 'right') return { x: bounds[side], y: item.top + nodeHeight / 2 + offset }
  return { x: item.left + item.width / 2 + offset, y: bounds[side] }
}

function stepOut(point, side) {
  return { x: point.x + ({ left: -padding, right: padding }[side] ?? 0), y: point.y + ({ top: -padding, bottom: padding }[side] ?? 0) }
}

function offsets(edges, key, neighbor, nodes) {
  const grouped = new Map()
  for (const edge of edges) {
    if (edge.origin === edge.destination) continue
    const group = grouped.get(edge[key]) ?? []
    group.push(edge)
    grouped.set(edge[key], group)
  }
  const result = new Map()
  for (const group of grouped.values()) {
    group.sort((a, b) => (nodes.get(a[neighbor])?.top ?? 0) - (nodes.get(b[neighbor])?.top ?? 0) ||
      (nodes.get(a[neighbor])?.left ?? 0) - (nodes.get(b[neighbor])?.left ?? 0) || a.id.localeCompare(b.id))
    const step = Math.min(10, 38 / Math.max(1, group.length - 1))
    group.forEach((edge, index) => result.set(edge.id, (index - (group.length - 1) / 2) * step))
  }
  return result
}

function route(origin, destination, startOffset, endOffset, cards, width, height) {
  if (!destination) {
    const start = port(origin, 'right', startOffset)
    return [start, { x: start.x + 39, y: start.y }]
  }
  if (!origin) {
    const finish = port(destination, 'left', endOffset)
    return [{ x: Math.max(3, finish.x - 39), y: finish.y }, finish]
  }
  if (origin === destination) {
    const start = port(origin, 'right', -15)
    return [start, { x: start.x + 34, y: start.y }, { x: start.x + 34, y: start.y + 34 }, { x: start.x, y: start.y + 34 }]
  }

  const from = box(origin)
  const to = box(destination)
  const forward = to.left >= from.right + padding * 2
  const backward = from.left >= to.right + padding * 2
  const down = from.top < to.top
  const pairs = [forward ? ['right', 'left'] : backward ? ['left', 'right'] : down ? ['bottom', 'top'] : ['top', 'bottom'],
    ['right', 'right'], ['left', 'left'], ['bottom', 'bottom'], ['top', 'top']]
  if (from.top !== to.top && (forward || backward)) pairs.push(down ? ['bottom', 'top'] : ['top', 'bottom'])
  const obstacles = cards.map(item => box(item, item === origin || item === destination ? 0 : 5))
  let best
  let cost = Infinity
  for (const [index, [fromSide, toSide]] of pairs.entries()) {
    const start = port(origin, fromSide, startOffset)
    const end = port(destination, toSide, endOffset)
    const a = stepOut(start, fromSide)
    const b = stepOut(end, toSide)
    const horizontal = fromSide === 'left' || fromSide === 'right'
    const axis = horizontal ? 'x' : 'y'
    const min = Math.min(a[axis], b[axis])
    const max = Math.max(a[axis], b[axis])
    const lo = horizontal ? 'left' : 'top'
    const hi = horizontal ? 'right' : 'bottom'
    const corridors = [(min + max) / 2, min, max, min - 16, max + 16,
      ...obstacles.flatMap(rect => [rect[lo] - 9, rect[hi] + 9]).filter(value => value >= min - 90 && value <= max + 90)]
    for (const track of new Set(corridors)) {
      if (track < 4 || track > (horizontal ? width : height) - 4) continue
      const points = [start, a, { ...a, [axis]: track }, { ...b, [axis]: track }, b, end]
        .filter((point, i, all) => i === 0 || distance(point, all[i - 1]) > 0)
      const legs = segments(points)
      let score = legs.reduce((sum, [first, last]) => sum + distance(first, last), 8 * index)
      if (score >= cost) continue
      for (const [first, last] of legs) {
        for (const rect of obstacles) if (hits(first, last, rect)) score += 100_000
        if (score >= cost) break
      }
      if (score < cost) { cost = score; best = points }
    }
  }
  return best
}

function countPosition(points, width, obstacles, layout) {
  const legs = segments(points).sort(([a, b], [c, d]) => distance(c, d) - distance(a, b))
  for (const [a, b] of legs) {
    for (const fraction of [0.5, 0.3, 0.7]) {
      const x = a.x + (b.x - a.x) * fraction
      const y = a.y + (b.y - a.y) * fraction
      const candidates = a.y === b.y ? [{ x, y: y - 11 }, { x, y: y + 11 }] :
        [{ x: x + width / 2 + 5, y }, { x: x - width / 2 - 5, y }]
      for (const candidate of candidates) {
        const half = width / 2 + 2
        const rect = { left: candidate.x - half, right: candidate.x + half, top: candidate.y - 10, bottom: candidate.y + 10 }
        if (rect.left < 2 || rect.right > layout.width - 2 || rect.top < 2 || rect.bottom > layout.height - 2) continue
        if (obstacles.some(item => intersects(item, rect))) continue
        return { ...candidate, rect }
      }
    }
  }
  return null
}

export function edgeLayout(edges, layout, labels) {
  const { nodes } = layout
  const cards = [...nodes.values()]
  const obstacles = cards.map(item => box(item, 3))
  const outgoing = offsets(edges, 'origin', 'destination', nodes)
  const incoming = offsets(edges, 'destination', 'origin', nodes)
  const result = new Map()
  for (const edge of edges) {
    const origin = nodes.get(edge.origin)
    const destination = nodes.get(edge.destination)
    if (!origin && !destination) continue
    const points = route(origin, destination, outgoing.get(edge.id) ?? 0, incoming.get(edge.id) ?? 0, cards, layout.width, layout.height)
    const label = countPosition(points, labels.get(edge.id), obstacles, layout)
    if (label) obstacles.push(label.rect)
    result.set(edge.id, { points, path: roundedPath(points), label })
  }
  return result
}
