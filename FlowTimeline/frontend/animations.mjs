import { numeric } from './model.mjs'

const engine = () => globalThis.gsap
const presentationDay = element => Number(element.dataset.presentationDay ?? Number.MAX_SAFE_INTEGER)
const motionPreference = globalThis.matchMedia('(prefers-reduced-motion: reduce)')
let viewTimeline
let panelContext
let scrollTween
export const motion = () => engine() && !motionPreference.matches
motionPreference.addEventListener('change', event => {
  if (event.matches) clearViewMotion()
})

export function clearViewMotion(root) {
  if (viewTimeline) {
    viewTimeline.progress(1).kill()
    viewTimeline = null
  }
  if (root) engine()?.killTweensOf([root, ...root.querySelectorAll('*')])
}

function draw(lines, slots = 0.19) {
  if (!motion() || !lines.length) return null
  return engine().fromTo(lines, {
    markerEnd: 'none', strokeDasharray: (_, element) => element.getTotalLength(), strokeDashoffset: (_, element) => element.getTotalLength(),
  }, { markerEnd: 'none', strokeDashoffset: 0, duration: 0.43, stagger: { amount: slots }, ease: 'power2.out', clearProps: 'markerEnd,strokeDasharray,strokeDashoffset', overwrite: 'auto' })
}

export function intro(root, oldValues, topbar = false) {
  if (!motion()) return
  const timeline = engine().timeline({ defaults: { ease: 'power2.out' } })
  const targets = selector => [...root.querySelectorAll(selector)]
  const add = (elements, at, offset, duration, stagger = 0) => {
    const movement = offset ? { y: offset, clearProps: 'opacity,transform' } : { clearProps: 'opacity' }
    if (elements.length) timeline.from(elements, { opacity: 0.12, ...movement, duration, stagger: { amount: stagger } }, at)
  }
  if (oldValues) {
    add(targets(topbar ? '.topbar, .project-head' : '.project-head'), 0, -6, 0.27)
    add(targets('.metric'), 0.10, 6, 0.29, 0.12)
    metricMotion(timeline, targets('[data-metric]'), oldValues)
  }
  add(targets('.ruler'), 0.24, 0, 0.23)
  add(targets('.event-track, .undated-head'), 0.31, 0, 0.23)
  const nodes = targets('.graph-node').sort((a, b) => presentationDay(a) - presentationDay(b))
  const originOrder = new Map(nodes.map((node, index) => [node.dataset.node, index]))
  add(nodes, 0.37, 0, 0.23, 0.18)
  const paths = targets('.edge').sort((a, b) => presentationDay(a) - presentationDay(b) ||
    (originOrder.get(a.dataset.origin) ?? 0) - (originOrder.get(b.dataset.origin) ?? 0))
  const edges = draw(paths.map(edge => edge.querySelector('.edge-line')), 0.22)
  if (edges) timeline.add(edges, 0.77)
  add(targets('.node-times, .edge-count'), 0.88, 0, 0.23, 0.09)
  viewTimeline = timeline
}

function metricMotion(timeline, elements, oldValues) {
  elements.forEach((element, index) => {
    const value = Number(element.dataset.metric)
    const previous = oldValues.get(element.dataset.key) ?? 0
    if (previous === value) return
    const counter = { value: previous }
    element.textContent = numeric.format(previous)
    timeline.to(counter, {
      value, duration: 0.55,
      onUpdate() { element.textContent = numeric.format(Math.round(counter.value)) },
    }, 0.16 + 0.12 * index / elements.length)
  })
}

export function viewMotion(root, animate = true) {
  if (!motion() || !animate) return
  engine().fromTo(root, { opacity: 0.65, y: 5 }, { opacity: 1, y: 0, duration: 0.24, clearProps: 'opacity,transform', overwrite: 'auto' })
  chartMotion(root)
}

function chartMotion(root) {
  const bars = root.querySelectorAll('[data-grow]')
  const points = root.querySelectorAll('[data-pop]')
  if (bars.length) engine().fromTo(bars, { scaleX: 0, transformOrigin: 'left center' }, { scaleX: 1, duration: 0.34, stagger: { amount: 0.13 }, clearProps: 'transform,transformOrigin', overwrite: 'auto' })
  if (points.length) engine().fromTo(points, { opacity: 0 }, { opacity: 1, duration: 0.21, stagger: { amount: 0.18 }, clearProps: 'opacity', overwrite: 'auto' })
}

export function panelMotion(root, enter) {
  panelContext?.revert()
  if (!motion()) return
  panelContext = engine().context(() => {
    if (enter) engine().from(root, { x: 24, opacity: 0.4, duration: 0.28, ease: 'power2.out', clearProps: 'opacity,transform' })
    const content = root.querySelector('.detail-content')
    if (content) engine().from(content, { y: 7, opacity: 0.35, duration: 0.2, clearProps: 'opacity,transform' })
    chartMotion(root)
  }, root)
}

export function closePanelMotion(root, done) {
  panelContext?.revert()
  if (!motion()) { done(); return }
  panelContext = engine().context(() => {
    engine().to(root, { x: 23, opacity: 0, duration: 0.20, overwrite: true, clearProps: 'opacity,transform', onComplete: done })
  }, root)
}

export function captureNodes(root) {
  return new Set([...root.querySelectorAll('[data-node]')].map(nodeKey))
}
const nodeKey = node => `${node.dataset.node}/${node.parentElement.className}`

export function graphMotion(root, previous) {
  if (!motion()) return
  const added = [...root.querySelectorAll('[data-node]')].filter(element => !previous.has(nodeKey(element)))
  if (added.length) engine().from(added, { opacity: 0.25, duration: 0.23, stagger: { amount: 0.12 }, clearProps: 'opacity' })
}

export function highlightMotion(elements) {
  if (!motion()) return
  if (viewTimeline) clearViewMotion()
  draw(elements.flatMap(element => [...element.querySelectorAll('.edge-line')]))
}


export function scrollTo(scroller, left, top, smooth = true) {
  scrollTween?.kill()
  if (!motion() || !smooth) { scroller.scrollTo(left, top); return }
  scrollTween = engine().to(scroller, { scrollLeft: left, scrollTop: top, duration: 0.34, ease: 'power2.out', overwrite: 'auto' })
}
export const stopScroll = () => scrollTween?.kill()
