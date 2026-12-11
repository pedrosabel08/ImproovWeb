import { categories, dateRange, currentDate, dayOf, fieldDay, numeric, periodText, projectMetrics, trace, val } from './model.mjs'
import { createState, emptyFilters, filterNames, filterOptions, filtered, tabs } from './state.mjs?v=5.2'
import { fitDensity, openingRange, scaleForDensity, scales, zoomLimit } from './layout.mjs?v=5.2'
import { badge, blank, button, esc, icon, options, select, stageBadge } from './ui.mjs'
import { canvasContent, canvasShell } from './canvas.mjs?v=5.2'
import { deliveriesView, imagesView, teamView } from './analysis-views.mjs?v=5.2'
import { detailView } from './details.mjs'
import { captureNodes, clearViewMotion, closePanelMotion, graphMotion, highlightMotion, intro, panelMotion, scrollTo, stopScroll, viewMotion } from './animations.mjs?v=5.2'
import { ApiProvider, FixtureProvider, RequestSlots, mergeRows } from './providers.mjs'
import { DataState } from './data-state.mjs'
import { eventParams, representedRange } from './api-model.mjs'
import { requestStatus } from './provider-ui.mjs'

const $ = id => document.getElementById(id)
const root = $('app')
const view = $('view')
const panel = $('detail')
const projectStates = new Map()
const analyticViews = { deliveries: deliveriesView, images: imagesView, team: teamView }
const demo = root.dataset.mode === 'demo'
const workRequests = new RequestSlots()
let provider
let data
let projects = []
let works = { items: [], next: null }
let workQuery = ''
let workStatus = ''
let workTimer
let pendingWork
let project
let state
let visible
let range
let canvasRange
let graph
let fromMetrics = new Map()
let focusOrigin
let searchTimer
let resizeFrame


function getScroller() { return view.querySelector('.canvas-scroll') }

function announce(message) { $('announcement').textContent = message }

function fullscreenButton() {
  const active = Boolean(document.fullscreenElement)
  return button('fullscreen', active ? 'Sair da tela cheia' : 'Tela cheia', active ? 'restore' : 'fullscreen', { labelOnly: true })
}

function themeButton() {
  const light = document.documentElement.dataset.theme === 'light'
  return button('theme', light ? 'Ativar tema escuro' : 'Ativar tema claro', light ? 'moon' : 'sun', { labelOnly: true })
}

function renderTopbar() {
  $('topbar').innerHTML = `<div class="brand"><span class="brand-mark">${icon('branch')}</span><strong>Flow<span>Timeline</span></strong></div><div class="top-actions">${demo ? '<span class="prototype"><i></i> Demonstração</span>' : '<a class="soft-pill" href="../index.html">Flow</a>'}<div id="theme-action">${themeButton()}</div><div id="fullscreen-action">${fullscreenButton()}</div></div>`
}

function picker() {
  const current = pendingWork ?? project?.id ?? ''
  const list = works.items.length ? works.items : projects
  const selected = list.some(entry => entry.id === current) || !current ? list : [{ id: current, name: project?.name ?? `Obra #${current}`, code: project?.code }, ...list]
  return `<div class="work-picker"><label class="project-picker">${icon('deliveries')}<span><small>Obra selecionada</small><select id="project-select" aria-label="Selecionar obra" data-input="project">${options([
    ['', 'Escolha uma obra'], ...selected.map(entry => [entry.id, `${entry.name}${!demo && entry.code ? ` · ${entry.code}` : ''}`]),
  ], current)}</select></span></label>${demo ? '' : `<div class="work-search"><label class="search-box">${icon('search')}<input type="search" data-input="work-query" value="${esc(workQuery)}" placeholder="Nome, código ou ID" aria-label="Buscar obras" autocomplete="off"></label>
    ${select('work-status', [['0', 'Ativas'], ['1', 'Inativas / concluídas'], ['2', 'Onboarding']], workStatus, 'Todas as obras')}</div><div id="work-page">${requestStatus(works, 'works', !works.items.length ? '<span class="muted">Nenhuma obra encontrada</span>' : '')}</div>`}</div>`
}

function renderHeader() {
  $('project-head').innerHTML = `<div class="project-title"><div class="title-line"><h1>${esc(project.name)}</h1>${project.code ? `<span class="project-code">${esc(project.code)}</span>` : ''}</div>
    <div class="project-meta">${project.status?.availability === 'available' ? badge(val(project.status)) : '<span title="Status agregado indisponível">Status desconhecido</span>'}<span>${icon('calendar')}${esc(periodText(representedRange(project.period) ?? range))}</span><span class="provenance ${project.simulated ? 'simulated' : ''}">${icon(project.simulated ? 'info' : 'check')}${project.source === 'flow' ? 'Dados do Flow' : project.simulated ? 'Dados simulados' : 'Amostra homologada'}</span></div></div>${picker()}`
  const metrics = projectMetrics(project)
  $('metrics').innerHTML = metrics.map(([label, value, help, glyph, suffix = '']) => `<div class="metric" title="${esc(help)}"><span class="metric-icon">${icon(glyph)}</span><div><div class="metric-value"><b data-metric="${value}" data-key="${esc(label)}">${numeric.format(value)}</b>${suffix ? `<small>${suffix}</small>` : ''}</div><span>${esc(label)}</span></div></div>`).join('')
  fromMetrics = new Map(metrics.map(([label, value]) => [label, value]))
  $('footer').innerHTML = `<span>${icon('info')}${project.source === 'flow' ? 'A cobertura histórica varia conforme a fonte.' : project.simulated ? 'Cenário simulado para testar a experiência.' : 'Amostra homologada com cobertura histórica parcial.'}</span><span>Flow Timeline</span>`
}

function updatePicker() {
  const existing = $('project-select')
  if (!existing) return
  const template = document.createElement('template')
  template.innerHTML = picker()
  existing.innerHTML = template.content.querySelector('select').innerHTML
  existing.value = pendingWork ?? project?.id ?? ''
  if ($('work-page')) $('work-page').innerHTML = template.content.querySelector('#work-page').innerHTML
}

function fetchWorks(append = false, choose = false) {
  if (append && (works.loading || !works.next)) return
  const params = { q: workQuery.trim(), status: workStatus, cursor: append ? works.next : null }
  works = { ...(append ? works : { items: [], next: null }), loading: true }
  updatePicker()
  return workRequests.run('works', signal => provider.works(params, signal), result => {
    works = { ...result, items: append ? mergeRows(works.items, result.items) : result.items }
    updatePicker()
    if (choose && !pendingWork && !project && works.items.length) switchProject(works.items[0].id, true)
    else if (choose && !pendingWork && !project) view.innerHTML = blank('Nenhuma obra disponível')
  }, error => {
    works = { ...works, loading: false, error }
    updatePicker()
    if (!project && !pendingWork) view.innerHTML = requestStatus(works, 'works')
  })
}

function renderNavigation() {
  $('views').innerHTML = Object.entries(tabs).map(([key, [label, glyph]]) => button('view', label, glyph, { value: key,
    attrs: `aria-current="${key === state.view ? 'page' : 'false'}"`, cls: 'view-tab',
  })).join('')
  $('filter-actions').innerHTML = `<label class="search-box">${icon('search')}<input type="search" id="quick-search" data-input="query" placeholder="Buscar na obra" aria-label="Buscar na obra" value="${esc(state.filters.query)}" autocomplete="off"></label>
    ${button('toggle-filters', 'Filtros', 'filter', { attrs: `id="filter-toggle" aria-expanded="${state.filterPanel}"` })}`
  renderFilters()
}

function renderFilters() {
  const entries = filterOptions(displayProject())
  const { filters, filterPanel } = state
  const available = activeFilters()
  const active = Object.entries(filters).filter(([key, value]) => value && available.includes(key))
  $('filter-toggle').setAttribute('aria-expanded', filterPanel)
  $('filter-toggle').querySelector('.filter-count')?.remove()
  if (active.length) $('filter-toggle').insertAdjacentHTML('beforeend', `<b class="filter-count">${active.length}</b>`)
  $('filters').hidden = !filterPanel
  if (filterPanel) $('filters').innerHTML = `<div class="filter-fields">${Object.entries(filterNames).slice(1).filter(([key]) => available.includes(key)).map(([key, label]) => `<label><span>${label}</span>${filterControl(key, label, entries[key], filters[key])}</label>`).join('')}</div>
    ${available.includes('from') && filters.from && filters.to && filters.from > filters.to ? '<p class="notice" role="alert">A data final precisa ser igual ou posterior à inicial.</p>' : ''}
    <div class="section-line">${button('clear-filters', 'Limpar filtros', 'close', { cls: 'text-button' })}</div>`
  $('chips').hidden = !active.length
  $('chips').innerHTML = active.map(([key, value]) => {
    const label = entries[key]?.find(([option]) => option === value)?.[1] ?? value
    return button('remove-filter', `${filterNames[key]} · ${label}`, 'close', { value: key, cls: 'chip', attrs: `aria-label="Remover filtro ${esc(filterNames[key])}"` })
  }).join('') + (active.length > 1 ? button('clear-filters', 'Limpar filtros', '', { cls: 'text-button' }) : '')
}

function activeFilters() {
  if (demo || state.view === 'timeline' || state.view === 'deliveries') return Object.keys(filterNames).filter(key => key !== 'role')
  return state.view === 'images'
    ? ['query', 'stage', 'delivery', 'image', 'category', 'fn', 'person', 'bonus']
    : ['query', 'delivery', 'image', 'fn', 'person', 'role', 'from', 'to']
}

function filterControl(key, label, entries, value) {
  if (key === 'from' || key === 'to') return `<input type="date" data-input="filter-${key}" value="${esc(value)}" aria-label="${label}">`
  if (!demo && ['image', 'fn', 'person', 'category', 'stage'].includes(key)) {
    const numericOnly = ['image', 'fn', 'person'].includes(key)
    return `<input type="text" data-input="filter-${key}" list="filter-options-${key}" value="${esc(value)}" aria-label="${label}" ${numericOnly ? 'inputmode="numeric" placeholder="Qualquer ID"' : 'placeholder="Todos"'}><datalist id="filter-options-${key}">${options(entries ?? [], value)}</datalist>`
  }
  return select(`filter-${key}`, entries ?? [], value)
}

function filtersForView() {
  const keys = activeFilters()
  return Object.fromEntries(Object.entries(state.filters).map(([key, value]) => [key, keys.includes(key) ? value : '']))
}

function displayProject() {
  if (demo) return project
  const derived = data.state('graph').data ?? {}
  const image = data.state('image:' + state.image).detail
  const person = data.state('person:' + state.participant)
  const lists = data.state('images').items
  const participants = data.state('team').items
  const delivery = state.selection?.type === 'delivery' ? data.state('delivery:' + state.selection.id) : null
  return { ...project,
    relations: mergeRows(image?.relations ?? [], project.relations),
    images: mergeRows(mergeRows(lists, derived.images ?? []), image ? [image] : []),
    participants: mergeRows(mergeRows(participants, derived.participants ?? []), [...person.items, ...(image?.participants ?? [])]),
    events: mergeRows(mergeRows(project.events, derived.events ?? []), [...(image?.events ?? []), ...(delivery?.events ?? []),
      ...data.state('history').items, ...data.state('delivery-history').items, ...data.state('image-history').items]),
    intervals: mergeRows(project.intervals, image?.intervals ?? []),
  }
}

function loadViewData(force = false) {
  if (demo || !state) return
  const filters = filtersForView()
  if (['images', 'team'].includes(state.view)) {
    if (filters.from && filters.to && filters.from > filters.to) {
      data.clear(state.view)
      renderView('data')
      return
    }
    data.list(state.view, filters, state.grouping, false, force)
    if (state.view === 'images' && state.image) data.image(state.image)
    if (state.view === 'team' && state.participant) data.participant(state.participant)
  } else {
    data.graphFilters(filters, force)
  }
}

function dataChanged(key, success) {
  if (!state || !project) return
  if (key === 'graph') {
    if (['timeline', 'deliveries'].includes(state.view)) renderView('filter')
  } else if (key === state.view || (key === 'image:' + state.image && state.view === 'images') ||
      (key === 'person:' + state.participant && state.view === 'team') || (key === 'image-history' && state.view === 'images')) {
    if (success && state.filterPanel && !document.activeElement?.closest('#filters')) renderFilters()
    renderView('data')
  }
  if (!state.panel) return
  const selection = state.selection
  const edge = selection?.type === 'edge' && displayProject().relations.find(entry => entry.id === selection.id)
  if (key === 'delivery:' + selection?.id || (edge && key === 'delivery:' + edgeDelivery(edge)) ||
      (key === 'history' && selection?.type === 'history') || (key === 'delivery-history' && selection?.type === 'delivery')) renderPanel(false)
}

function acceptProject(next, initial) {
  const { id } = next
  clearTimeout(searchTimer)
  if (project) saveScroll()
  stopScroll()
  project = next
  state = (demo ? projectStates.get(id) : null) ?? createState()
  if (demo) projectStates.set(id, state)
  root.dataset.project = id
  range = dateRange(project)
  canvasRange = range ? { min: range.min, max: range.max + 2 } : null
  const url = new URL(location.href)
  if (initial && tabs[url.searchParams.get('view')]) state.view = url.searchParams.get('view')
  writeUrl()
  const previousMetrics = fromMetrics
  renderHeader()
  renderNavigation()
  renderView('initial')
  renderPanel(false)
  intro(root, previousMetrics, initial)
  if (state.view !== 'timeline') viewMotion(view)
  announce(`${project.name} selecionada`)
  loadViewData()
}

function switchProject(id, initial = false) {
  if (!id) return
  if (demo) {
    const next = projects.find(entry => entry.id === id)
    if (next) acceptProject(next, initial)
    return
  }
  // Preserve the requested view only for the first navigation, then keep the active view.
  const activeView = state?.view
  clearTimeout(searchTimer)
  stopScroll()
  clearViewMotion(view)
  data.reset(id)
  pendingWork = id
  project = null
  state = null
  graph = null
  delete root.dataset.project
  $('project-head').innerHTML = `<div class="project-title"><h1>Flow Timeline</h1></div>${picker()}`
  for (const section of ['metrics', 'views', 'filter-actions', 'filters', 'chips', 'footer']) $(section).replaceChildren()
  $('filters').hidden = true
  $('chips').hidden = true
  panel.hidden = true
  panel.replaceChildren()
  view.innerHTML = '<p class="empty" role="status">Carregando obra…</p>'
  root.setAttribute('aria-busy', 'true')
  data.requests.run('overview', signal => provider.overview(id, signal), result => {
    pendingWork = null
    root.setAttribute('aria-busy', 'false')
    if (!initial && activeView) {
      const url = new URL(location.href)
      url.searchParams.set('view', activeView)
      history.replaceState(null, '', url)
    }
    acceptProject(result, true)
  }, error => {
    root.setAttribute('aria-busy', 'false')
    view.innerHTML = requestStatus({ error }, 'overview')
    announce(error.message)
  })
}

function writeUrl() {
  const url = new URL(location.href)
  url.searchParams.set(demo ? 'obra' : 'obra_id', project.id)
  url.searchParams.set('view', state.view)
  history.replaceState(null, '', url)
}

function fitCanvas(width) {
  const focus = state.fitWhole ? canvasRange : openingRange(canvasRange, project.deliveries, project.events)
  state.density = fitDensity(focus, width)
  state.scale = scaleForDensity(state.density)
  return focus.min
}

function updateGraphExtent(scroller) {
  const extent = $('graph-extent')
  const bounds = scroller.getBoundingClientRect()
  const clipped = [...scroller.querySelectorAll('.graph-node:not(.proxy)')].filter(node => {
    const box = node.getBoundingClientRect()
    return box.right > bounds.right + 1 || box.bottom > bounds.bottom + 1 || box.left < bounds.left - 1 || box.top < bounds.top - 1
  }).length
  extent.textContent = clipped ? `${clipped} ${clipped === 1 ? 'entrega fora' : 'entregas fora'} do recorte · arraste para navegar` :
    scroller.scrollWidth > scroller.clientWidth + 1 ? 'Arraste para explorar todo o período' : 'Entregas e acontecimentos'
}

function paintGraph({ previous, reason, pin, oldLeft, oldTop, refit = false } = {}) {
  const scroller = getScroller()
  const canvas = $('canvas')
  if (!scroller || !canvas) return
  const focusDay = !state.map && canvasRange && (!state.density || refit) ? fitCanvas(scroller.clientWidth) : null
  graph = canvasContent(visible, state, canvasRange, state.density ?? 24, scroller.clientWidth)
  clearViewMotion(canvas)
  canvas.innerHTML = graph.html
  $('stage-key').innerHTML = [...new Set(visible.deliveries.map(node => node.stage))].map(stageBadge).join('')
  for (const control of view.querySelectorAll('[data-action="scale"], [data-action="today"], [data-action="fit"], .zoom-control button')) control.disabled = !graph.dated
  for (const scale of view.querySelectorAll('[data-action="scale"]')) scale.setAttribute('aria-pressed', scale.dataset.value === state.scale)
  if (pin && graph.dated) scroller.scrollLeft = graph.dated.x(pin.day) - pin.relative
  else if (focusDay != null && graph.dated) scroller.scrollLeft = graph.dated.x(focusDay) - graph.dated.x(canvasRange.min)
  else scroller.scrollLeft = oldLeft ?? (state.map ? 0 : state.scroll.left)
  scroller.scrollTop = oldTop ?? (state.map ? 0 : state.scroll.top)
  if (previous && reason === 'filter') graphMotion(canvas, previous)
  updateGraphExtent(scroller)
  syncHighlight()
}

function renderView(reason) {
  const displayed = displayProject()
  const remoteGraph = demo ? {} : data.state('graph')
  const filters = filtersForView()
  // Keep the completed graph visible while an independent filter request is in progress.
  const graphData = remoteGraph.data
  const graphProject = { ...project, ...(graphData ? Object.fromEntries(Object.entries(graphData).filter(([, value]) => value !== undefined)) : {}) }
  visible = demo ? filtered(project, filters, state.hiddenCategories) :
    filtered(graphProject, remoteGraph.loading || remoteGraph.error ? emptyFilters() : filters, state.hiddenCategories)
  if (!demo) {
    state.listPage = data.state(state.view)
    state.imagePage = data.state('image:' + state.image)
    state.imageHistory = data.state('image-history')
    state.personPage = data.state('person:' + state.participant)
    visible.images = data.state('images').items
    visible.participants = data.state('team').items
  }
  const scroller = getScroller()
  const isCanvas = state.view === 'timeline'
  if (isCanvas && scroller && reason === 'filter') {
    const pin = graph?.dated ? { day: canvasRange.min + (scroller.scrollLeft - graph.dated.x(canvasRange.min)) / state.density, relative: 0 } : null
    const eventRange = dateRange({ ...graphProject, events: visible.events })
    if (canvasRange && eventRange) canvasRange = { min: Math.min(canvasRange.min, eventRange.min), max: Math.max(canvasRange.max, eventRange.max + 2) }
    if (!canvasRange && eventRange) canvasRange = { min: eventRange.min, max: eventRange.max + 2 }
    paintGraph({ previous: captureNodes($('canvas')), reason, pin, oldLeft: scroller.scrollLeft, oldTop: scroller.scrollTop })
    renderGraphNotice()
    return
  }
  clearViewMotion(view)
  if (isCanvas) {
    const layers = demo ? [...new Set(displayed.events.map(event => event.category))] : Object.keys(categories)
    view.innerHTML = canvasShell(state, Boolean(range) && !state.map, layers)
    if (!demo) view.insertAdjacentHTML('afterbegin', '<div id="graph-notice"></div>')
    paintGraph()
    renderGraphNotice()
    bindCanvas(getScroller())
  } else {
    graph = null
    view.innerHTML = (!demo && state.view === 'deliveries' ? requestStatus(remoteGraph, 'graph') : '') + analyticViews[state.view](displayed, visible, state)
  }
  viewMotion(view, reason !== 'initial')
}

function renderGraphNotice() {
  const element = $('graph-notice')
  if (!element) return
  const page = data.state('graph')
  const info = [project.eventSummary ? 'Acontecimentos resumidos' : '', project.connectionAvailability === 'unknown' ? 'Fonte das conexões indisponível' : '',
    project.alerts.length ? `${project.alerts.length} registros de qualidade` : ''].filter(Boolean)
  element.innerHTML = `<div class="section-line graph-notice"><span class="muted">${esc(info.join(' · '))}</span><div class="action-row">${project.alerts.length ? button('quality', 'Qualidade dos dados', 'info') : ''}${button('history', 'Histórico da obra', 'calendar')}</div></div>${requestStatus(page, 'graph')}`
}

function saveScroll() {
  const scroller = getScroller()
  if (scroller && !state.map) state.scroll = { left: scroller.scrollLeft, top: scroller.scrollTop }
}

function showView(name) {
  if (state.view !== name) {
    saveScroll()
    stopScroll()
    state.view = name
    writeUrl()
    renderFilters()
    for (const tab of $('views').querySelectorAll('button')) tab.setAttribute('aria-current', tab.dataset.value === name ? 'page' : 'false')
    renderView('view')
    loadViewData()
  }
}

function renderPanel(animate = true) {
  if (!demo && state.selection) {
    const { type, id } = state.selection
    const edge = type === 'edge' ? displayProject().relations.find(entry => entry.id === id) : null
    state.detailPage = data.state('delivery:' + (edge ? edgeDelivery(edge) : id))
    state.historyPage = data.state(type === 'history' ? 'history' : 'delivery-history')
  }
  const preserved = !animate && panel.querySelector('.detail-content')
  const scroll = preserved ? panel.querySelector('.detail-content').scrollTop : 0
  const focused = preserved && panel.contains(document.activeElement) ? document.activeElement.dataset.input : null
  const content = detailView(displayProject(), state)
  const opening = panel.hidden
  if (content) {
    panel.hidden = false
    panel.innerHTML = content
    if (preserved) panel.querySelector('.detail-content')?.scrollTo(0, scroll)
    if (focused) [...panel.querySelectorAll('[data-input]')].find(el => el.dataset.input === focused)?.focus({ preventScroll: true })
    panelMotion(panel, !animate ? false : opening)
  } else {
    closePanelMotion(panel, () => { panel.hidden = true; panel.replaceChildren() })
  }
}

function focusPanelContent(action, value) {
  const next = [...panel.querySelectorAll(`[data-action="${action}"]`)].find(element => element.dataset.value === value)
  next?.focus({ preventScroll: true })
}

function syncHighlight(animate = false) {
  if (!graph || !state.selection) return clearHighlight()
  const { nodes, edges } = trace(displayProject(), state.selection, state.fullTrace)
  const active = nodes.size || edges.size
  view.querySelectorAll('[data-node], [data-edge], [data-times]').forEach(element => {
    const id = element.dataset.node ?? element.dataset.edge ?? element.dataset.times
    const match = element.dataset.edge ? edges.has(id) : nodes.has(id)
    const selected = state.selection.id === id && ['delivery', 'edge'].includes(state.selection.type)
    element.classList.toggle('highlight', match)
    element.classList.toggle('dimmed', Boolean(active && !match))
    element.classList.toggle('selected', selected)
    if (element.matches('[data-action]')) element.setAttribute('aria-pressed', String(selected))
  })
  if (animate) highlightMotion([...view.querySelectorAll('[data-edge].highlight')])
}

function clearHighlight() {
  view.querySelectorAll('[data-node], [data-edge], [data-times]').forEach(element => {
    element.classList.remove('highlight', 'dimmed', 'selected')
    if (element.matches('[data-action]')) element.setAttribute('aria-pressed', 'false')
  })
}

function openDetail(type, id, source, tab = 'summary') {
  if (!panel.contains(source)) focusOrigin = source
  state.selection = { type, id }
  state.panel = true
  state.panelTab = tab
  state.fullTrace = false
  state.historyFilters = { category: '', image: '', fn: '' }
  renderPanel()
  loadPanel()
  syncHighlight(true)
  if (type === 'delivery' && state.view === 'timeline') ensureNodeVisible(id, true)
  panel.querySelector('[data-action="close-panel"]')?.focus({ preventScroll: true })
}

const edgeDelivery = edge => edge.originAvailability === 'missing'
  ? (edge.destinationAvailability === 'missing' ? null : edge.destination) : edge.origin

function loadPanel(append = false, force = false) {
  if (demo || !state?.panel) return
  const { type, id } = state.selection
  if (type === 'delivery') {
    if (state.panelTab === 'history') {
      if (!data.state('delivery:' + id).ready) data.delivery(id)
      const f = state.historyFilters
      return data.history('delivery-history', { entrega_id: id, categoria: f.category, imagem_id: f.image, funcao_id: f.fn,
        natureza: f.nature, autor_id: f.author }, append, force)
    }
    return data.delivery(id, append, force)
  }
  if (type === 'edge') {
    const edge = displayProject().relations.find(entry => entry.id === id)
    const delivery = edge && edgeDelivery(edge)
    if (delivery) return data.delivery(delivery, append, force)
  }
  if (type === 'history') {
    const f = state.historyFilters
    const params = eventParams(state.filters)
    return data.history('history', { ...params, categoria: f.category || params.categoria,
      imagem_id: f.image || params.imagem_id, funcao_id: f.fn || params.funcao_id, natureza: f.nature, autor_id: f.author }, append, force)
  }
}

function hideDetail(restore = true) {
  state.panel = false
  if (!panel.hidden) renderPanel()
  if (restore) (focusOrigin?.isConnected ? focusOrigin : getScroller() ?? $('views').querySelector('[aria-current="page"]'))?.focus({ preventScroll: true })
}

function ensureNodeVisible(id, preserve = false) {
  const scroller = getScroller()
  if (!scroller) return
  const node = [...scroller.querySelectorAll('[data-node]')].find(element => element.dataset.node === id)
  if (!node) return
  const bounds = scroller.getBoundingClientRect()
  const target = node.getBoundingClientRect()
  const usable = Math.max(130, bounds.width - (panel.hidden || !state.panel ? 0 : panel.offsetWidth))
  if (preserve && (usable < 250 || (target.left >= bounds.left + 10 && target.right < bounds.left + usable - 12 && target.top >= bounds.top + 55 && target.bottom <= bounds.bottom - 14))) return
  scrollTo(scroller, scroller.scrollLeft + target.left - bounds.left - usable * 0.36,
    scroller.scrollTop + target.top - bounds.top - Math.max(62, bounds.height * 0.28))
}

function zoom(density, relative, scale = scaleForDensity(density)) {
  const scroller = getScroller()
  if (!range || !scroller || !graph?.dated) return
  const pin = { day: canvasRange.min + (scroller.scrollLeft + relative - graph.dated.x(canvasRange.min)) / state.density, relative }
  const next = Math.min(zoomLimit(canvasRange), Math.max(0.35, density))
  if (Math.abs(next - state.density) < 0.01 && state.scale === scale) return
  state.fitted = false
  stopScroll()
  state.density = next
  state.scale = scale
  paintGraph({ pin, oldTop: scroller.scrollTop })
}

function bindCanvas(scroller) {
  let drag
  let wheelFrame = 0
  let wheelDelta = 0
  let wheelAnchor = 0
  let scrollFrame = 0
  scroller.addEventListener('scroll', () => {
    if (scrollFrame) return
    scrollFrame = requestAnimationFrame(() => {
      if (scroller.isConnected) updateGraphExtent(scroller)
      scrollFrame = 0
    })
  }, { passive: true })
  scroller.addEventListener('pointerdown', event => {
    stopScroll()
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest('button, [data-edge], input, summary')) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop }
    scroller.setPointerCapture(event.pointerId)
    scroller.classList.add('dragging')
  })
  scroller.addEventListener('pointermove', event => {
    if (!drag) return
    scroller.scrollTo(drag.left + drag.x - event.clientX, drag.top + drag.y - event.clientY)
  })
  for (const name of ['lostpointercapture', 'pointercancel', 'pointerup']) scroller.addEventListener(name, () => { drag = null; scroller.classList.remove('dragging') })
  scroller.addEventListener('wheel', event => {
    stopScroll()
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    wheelDelta += event.deltaY
    wheelAnchor = event.clientX - scroller.getBoundingClientRect().left
    if (wheelFrame) return
    wheelFrame = requestAnimationFrame(() => {
      if (scroller.isConnected) zoom(state.density * Math.exp(-wheelDelta / 460), wheelAnchor)
      wheelDelta = 0
      wheelFrame = 0
    })
  }, { passive: false })
}

function applyFilters(focusInput) {
  renderFilters()
  renderView('filter')
  loadViewData()
  if (focusInput) [...$('filters').querySelectorAll('[data-input]')].find(element => element.dataset.input === focusInput)?.focus({ preventScroll: true })
}

function locate(type, id) {
  state.selection = { type, id }
  state.fullTrace = false
  if (type !== 'delivery') hideDetail(false)
  showView('timeline')
  if (type === 'delivery') openDetail(type, id, null)
  else syncHighlight(true)
  const first = type === 'delivery' ? id : [...trace(displayProject(), state.selection).nodes].find(nodeId => visible.deliveries.some(node => node.id === nodeId))
  if (first) ensureNodeVisible(first)
  if (!first || !visible.deliveries.some(node => node.id === first)) announce('A seleção fica fora dos filtros atuais.')
}

const timelineActions = {
  'toggle-map': () => {
    saveScroll()
    state.map = !state.map
    renderView('view')
    view.querySelector('[data-action="toggle-map"]').focus({ preventScroll: true })
  },
  'toggle-layers': () => {
    state.layers = !state.layers
    view.querySelector('.layers').hidden = !state.layers
    view.querySelector('[data-action="toggle-layers"]').setAttribute('aria-expanded', state.layers)
  },
  scale: name => {
    const scroller = getScroller()
    zoom(scales[name][1], scroller.clientWidth / 2, name)
  },
  'zoom-in': () => zoom(state.density * 1.35, getScroller().clientWidth / 2),
  'zoom-out': () => zoom(state.density / 1.35, getScroller().clientWidth / 2),
  fit: () => {
    const eventRange = dateRange({ deliveries: [], relations: [], intervals: [], events: visible.events })
    canvasRange = { min: Math.min(range.min, eventRange?.min ?? range.min), max: Math.max(range.max, eventRange?.max ?? range.max) + 2 }
    state.fitted = true
    state.fitWhole = true
    paintGraph({ refit: true, oldTop: 0 })
  },
  today: () => {
    if (!graph?.dated) return
    const now = dayOf(currentDate())
    const scroller = getScroller()
    state.fitted = false
    const padding = Math.ceil(scroller.clientWidth / (2 * state.density))
    if (now - padding < canvasRange.min || now + padding > canvasRange.max) {
      canvasRange = { min: Math.min(canvasRange.min, now - padding), max: Math.max(canvasRange.max, now + padding) }
      paintGraph({ oldLeft: scroller.scrollLeft, oldTop: scroller.scrollTop })
    }
    scrollTo(scroller, graph.dated.x(now) - scroller.clientWidth / 2, 0)
  },
  'expand-events': ids => {
    const event = displayProject().events.find(entry => entry.id === ids.split(',')[0])
    const scroller = getScroller()
    const target = fieldDay(event?.date)
    if (!scroller || target == null || !graph?.dated) return
    const relative = Math.max(170, (scroller.clientWidth - panel.offsetWidth) / 2)
    state.scale = 'day'
    state.fitted = false
    state.density = Math.min(zoomLimit(canvasRange), scales.day[1])
    paintGraph({ oldTop: 0, oldLeft: scroller.scrollLeft })
    scrollTo(scroller, graph.dated.x(target) - relative, 0)
  },
}

const actions = {
  ...timelineActions,
  view: showView,
  'toggle-filters': () => { state.filterPanel = !state.filterPanel; renderFilters() },
  'clear-filters': () => { clearTimeout(searchTimer); state.filters = emptyFilters(); $('quick-search').value = ''; applyFilters() },
  'remove-filter': name => { state.filters[name] = ''; if (name === 'query') $('quick-search').value = ''; applyFilters() },
  delivery: (id, source) => openDetail('delivery', id, source), planning: (id, source) => openDetail('delivery', id, source, 'planning'),
  edge: (id, source) => openDetail('edge', id, source), event: (id, source) => openDetail('event', id, source),
  'event-group': (id, source) => openDetail('event-group', id, source),
  'close-panel': () => { hideDetail(); state.selection = null; clearHighlight() },
  'panel-tab': key => { state.panelTab = key; renderPanel(); loadPanel(); focusPanelContent('panel-tab', key) },
  history: (_, source) => openDetail('history', 'history', source),
  quality: (_, source) => openDetail('quality', 'quality', source),
  'more-data': key => fetchResource(key, true),
  'retry-data': key => fetchResource(key, false, true),
  trace: () => {
    state.fullTrace = !state.fullTrace
    if (state.view !== 'timeline') showView('timeline')
    syncHighlight(true); renderPanel(); focusPanelContent('trace', '')
  },
  'locate-delivery': id => locate('delivery', id), 'locate-image': id => locate('image', id), 'locate-person': id => locate('participant', id),
  image: id => {
    hideDetail(false)
    if (!demo && state.image !== id) data.clear('image-history')
    state.image = id
    state.selection = { type: 'image', id }
    if (state.view === 'images') { renderView('view'); loadViewData() } else showView('images')
  },
  participant: id => { hideDetail(false); state.participant = id; state.selection = { type: 'participant', id }; if (state.view === 'team') { renderView('view'); loadViewData() } else showView('team') },
  'delivery-images': id => { hideDetail(false); state.filters.delivery = id; if (state.view === 'images') applyFilters(); else showView('images') },
  'delivery-team': id => { hideDetail(false); state.filters.delivery = id; if (state.view === 'team') applyFilters(); else showView('team') },
  'person-images': id => {
    hideDetail(false)
    state.selection = { type: 'participant', id }
    state.filters.person = id
    if (state.view === 'images') applyFilters(); else showView('images')
  },
  sort: field => { state.sort = { field, direction: state.sort.field === field ? -state.sort.direction : 1 }; renderView('view'); view.querySelector(`[data-action="sort"][data-value="${field}"]`)?.focus({ preventScroll: true }) },
  'clear-compare': () => { state.compare.clear(); renderView('view') },
  theme: () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('flowTimelineTheme', next) } catch { /* storage may be unavailable */ }
    $('theme-action').innerHTML = themeButton()
    $('theme-action').firstElementChild.focus()
  },
  fullscreen: async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await root.requestFullscreen() }
    catch { announce('A tela cheia não está disponível neste navegador.') }
  },
}

function fetchResource(key, append, force = false) {
  if (key === 'works') return fetchWorks(append, !project && !pendingWork)
  if (key === 'overview') return switchProject(pendingWork, true)
  if (!state) return
  if (key === 'graph') return loadViewData(true)
  if (key === 'images' || key === 'team') return data.list(key, filtersForView(), state.grouping, append, force)
  if (key === 'image') return data.image(state.image, force)
  if (key === 'image-history') return data.history(key, { imagem_id: state.image }, append && data.state(key).ready, force)
  if (key === 'person') return data.participant(state.participant, force)
  return loadPanel(append, force)
}

root.addEventListener('click', event => {
  const control = event.target.closest('[data-action]')
  if (control && !control.disabled && actions[control.dataset.action]) actions[control.dataset.action](control.dataset.value, control)
})
root.addEventListener('keydown', event => {
  if (event.key === 'Escape' && state?.panel) actions['close-panel']()
  if (!['Enter', ' '].includes(event.key)) return
  const edge = event.target.closest('[data-edge]')
  if (edge) { event.preventDefault(); actions.edge(edge.dataset.value, edge) }
})

root.addEventListener('input', event => {
  const input = event.target
  if (input.dataset.input === 'work-query') {
    workQuery = input.value
    clearTimeout(workTimer)
    workRequests.cancel('works')
    works = { items: [], next: null, loading: true }
    updatePicker()
    workTimer = setTimeout(fetchWorks, 180)
  }
  if (input.dataset.input === 'query' && state) {
    state.filters.query = input.value
    clearTimeout(searchTimer)
    searchTimer = setTimeout(applyFilters, 140)
  }
})

root.addEventListener('change', event => {
  const input = event.target
  const { input: key } = input.dataset
  if (!key || key === 'query') return
  if (key === 'project') { switchProject(input.value); return }
  if (key === 'work-status') { workStatus = input.value; clearTimeout(workTimer); fetchWorks(); return }
  if (!state) return
  if (key.startsWith('filter-')) { state.filters[key.slice(7)] = input.value; applyFilters(key) }
  if (key === 'compare') {
    if (input.checked) state.compare.add(input.value); else state.compare.delete(input.value)
    const scroller = view.querySelector('.table-scroll:has([data-input="compare"])')
    const { scrollLeft, scrollTop } = scroller
    renderView('view')
    view.querySelector('.table-scroll:has([data-input="compare"])').scrollTo(scrollLeft, scrollTop)
    const replacement = [...view.querySelectorAll('[data-input="compare"]')].find(element => element.value === input.value)
    replacement?.focus({ preventScroll: true })
  }
  if (key === 'layer') {
    if (input.checked) state.hiddenCategories.delete(input.value); else state.hiddenCategories.add(input.value)
    renderView('filter')
  }
  if (key === 'grouping') { state.grouping = input.value; renderView('view'); loadViewData(); view.querySelector('[data-input="grouping"]')?.focus() }
  if (key.startsWith('history-')) { state.historyFilters[key.slice(8)] = input.value; renderPanel(); loadPanel(); panel.querySelector(`[data-input="${key}"]`)?.focus() }
})

document.addEventListener('fullscreenchange', () => { $('fullscreen-action').innerHTML = fullscreenButton() })
window.addEventListener('resize', () => {
  cancelAnimationFrame(resizeFrame)
  resizeFrame = requestAnimationFrame(() => {
    const scroller = getScroller()
    if (!scroller) return
    paintGraph({ refit: state.fitted, oldLeft: scroller.scrollLeft, oldTop: scroller.scrollTop })
  })
})

window.addEventListener('pagehide', () => { workRequests.reset(); data?.requests.reset(); stopScroll(); clearViewMotion(view) })

async function start() {
  try {
    const theme = localStorage.getItem('flowTimelineTheme') ?? localStorage.getItem('theme')
    if (['light', 'dark'].includes(theme)) document.documentElement.dataset.theme = theme
  } catch { /* storage may be unavailable */ }
  renderTopbar()
  try {
    const url = new URL(location.href)
    if (demo) {
      const { fixtures } = await import('../fixtures/projects.mjs')
      provider = new FixtureProvider(fixtures)
      projects = (await provider.works()).items
      const requested = url.searchParams.get('obra')
      switchProject(projects.some(entry => entry.id === requested) ? requested : projects[0].id, true)
    } else {
      provider = new ApiProvider()
      data = new DataState(provider, dataChanged)
      $('project-head').innerHTML = `<div class="project-title"><h1>Flow Timeline</h1></div>${picker()}`
      const requested = url.searchParams.get('obra_id') ?? url.searchParams.get('obra')
      fetchWorks(false, !requested)
      if (requested) switchProject(requested, true)
    }
  } catch (error) {
    view.innerHTML = `${blank('Não foi possível carregar a obra', 'Recarregue a página para tentar novamente.')}<div class="recovery"><button type="button" id="retry">Recarregar</button></div>`
    $('retry').onclick = () => location.reload()
    console.error('Flow Timeline', error)
  } finally { if (!pendingWork) root.setAttribute('aria-busy', 'false') }
}
start()
