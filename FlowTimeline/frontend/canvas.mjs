import { anchor, categories, currentDate, dateLabels, dateText, dayOf, fieldDate, fieldDay, numeric, shortDate, stageColor, statusTone, val } from './model.mjs'
import { dateLayout, groupEvents, makeTicks, onDateAxis, scales, undatedLayout } from './layout.mjs?v=5.2'
import { edgeLayout } from './edge-layout.mjs'
import { badge, blank, button, esc, icon, stageBadge } from './ui.mjs'

const markers = { created: 'recorded', received: 'files', productionRelease: 'release', incomingItemRelease: 'incoming', plannedStart: 'planned', effectiveStart: 'start', deadline: 'deadline',
  baseline: 'baseline', forecast: 'forecast', recordedDelivery: 'delivered', completionRecorded: 'recorded', integralCompletion: 'integral' }

export function canvasShell(state, hasRange, eventTypes) {
  return `<div class="graph-tools">
    <div class="graph-title"><h2>Evolução da obra</h2><span id="graph-extent">Entregas e acontecimentos</span></div>
    <div class="graph-controls">
      ${button('toggle-map', 'Mapa de relações', 'branch', { labelOnly: true, attrs: `aria-pressed="${state.map}"` })}
      ${button('toggle-layers', 'Camadas', 'layers', { attrs: `aria-expanded="${state.layers && !state.map}" ${state.map ? 'disabled' : ''}` })}
      <div class="scale-control" aria-label="Escala temporal">${Object.entries(scales).map(([key, [label]]) => button('scale', label, '', { value: key, attrs: `aria-pressed="${state.scale === key}" ${hasRange ? '' : 'disabled'}` })).join('')}</div>
      <div class="zoom-control">${button('zoom-out', 'Reduzir zoom', 'minus', { labelOnly: true, attrs: hasRange ? '' : 'disabled' })}${button('zoom-in', 'Aumentar zoom', 'plus', { labelOnly: true, attrs: hasRange ? '' : 'disabled' })}</div>
      ${button('today', 'Centralizar em hoje', 'today', { labelOnly: true, attrs: hasRange ? '' : 'disabled' })}
      ${button('fit', 'Ajustar à obra', 'fullscreen', { labelOnly: true, attrs: hasRange ? '' : 'disabled' })}
    </div>
  </div>
  <div class="layers" ${state.layers && !state.map ? '' : 'hidden'}><strong>Camadas de acontecimentos</strong>
    <div>${eventTypes.length ? eventTypes.map(type => `<label><input type="checkbox" data-input="layer" value="${type}" ${state.hiddenCategories.has(type) ? '' : 'checked'}><i style="--event:${categories[type][1]}"></i>${esc(categories[type][0])}</label>`).join('') : '<span>Nenhuma categoria disponível.</span>'}</div>
  </div>
  <div class="canvas-scroll" tabindex="0" aria-label="Canvas temporal. Use as setas para rolar e Control com a roda para alterar o zoom.">
    <div id="canvas"></div>
  </div>
  <div class="graph-legend"><div class="stage-key" id="stage-key"></div><details><summary>Legenda temporal</summary><div class="legend-items"><span><i class="range-key"></i>Intervalo com início e fim registrados</span><span><i class="line-key"></i>Liberação explícita</span><span><i class="line-key missing"></i>Entrega histórica ausente</span>${Object.entries(markers).map(([key, cls]) => `<span><i class="time-mark ${cls}"></i>${dateLabels[key]}</span>`).join('')}</div></details><span class="pan-hint">${icon('grip')} Arraste para navegar</span></div>`
}

function nodeMarkup(item, density, topology = false) {
  const { node, left, top, width, position, proxy } = item
  const count = val(node.distinctImages) ?? val(node.scope.current)
  const versions = node.unit === 'version' && count == null ? val(node.unitCount) : null
  const status = val(node.status)
  const progress = val(node.progress)
  const knownPosition = position ?? (topology ? anchor(node) : null)
  const presentationDay = knownPosition?.day
  const end = fieldDate([node.dates.integralCompletion, node.dates.completionRecorded, node.dates.recordedDelivery].find(value => fieldDay(value) != null), shortDate)
  const shortStatus = { 'Entrega antecipada': 'Antecipada', 'Entregue antecipadamente': 'Antecipada', 'Encerramento comprovado': 'Encerrada', 'Entregue com atraso': 'Com atraso', 'Aguardando retorno': 'Aguard. retorno' }[status] ?? status
  return `<button type="button" class="graph-node${proxy ? ' proxy' : ''}" data-node="${esc(node.id)}" data-action="delivery" data-value="${esc(node.id)}" ${presentationDay == null ? '' : `data-presentation-day="${presentationDay}"`} style="--x:${left}px;--y:${top}px;--w:${width}px;--stage:${stageColor(node.stage)}" aria-label="${esc(`${node.stage} #${node.id}${node.name ? ` ${node.name}` : ''}`)}" title="${esc([node.name, status, knownPosition && `${dateLabels[knownPosition.key]} · ${dateText(knownPosition.day)}`, proxy && 'Também representada no eixo temporal'].filter(Boolean).join(' · '))}">
    <span class="node-top">${stageBadge(node.stage)} <b>#${esc(node.id)}</b>${node.divergence || node.alerts?.length ? `<span class="node-alert" title="${esc(node.divergence ?? node.alerts[0].description)}">${icon('warn')}</span>` : ''}</span>
    <span class="node-caption">${esc(proxy ? 'Referência no eixo' : node.name ?? (knownPosition ? dateLabels[knownPosition.key] : 'Sem data disponível'))}</span>
    <span class="node-meta">${count != null ? `<span>${numeric.format(count)} ${count === 1 ? 'imagem' : 'imagens'}</span>` : versions != null ? `<span>${numeric.format(versions)} ${versions === 1 ? 'versão' : 'versões'}</span>` : ''}${status ? badge(shortStatus).replace(/status \w+/, `status ${statusTone(status)}`) : ''}</span>
    ${density >= 34 && position ? `<span class="node-zoom-meta">${dateText(position.day, shortDate)}${end === '—' ? '' : ` → ${esc(end)}`}${density >= 46 && progress ? ` · ${progress.delivered}/${progress.total}` : ''}</span>` : ''}
  </button>`
}

function nodeTimes(item) {
  const { node, trackY, left, anchorX, markers: entries } = item
  const start = entries.find(entry => entry.key === 'effectiveStart')
  const end = entries.find(entry => entry.key === 'integralCompletion') ?? entries.find(entry => entry.key === 'recordedDelivery')
  const deadline = entries.find(entry => entry.key === 'deadline')
  const forecast = entries.find(entry => entry.key === 'forecast')
  const validSpan = start && end && end.day > start.day
  const label = key => esc(dateLabels[key])
  const planned = entries.find(entry => entry.key === 'plannedStart')
  const groups = []
  for (const entry of [...entries].sort((a, b) => a.x - b.x)) {
    if (groups.length && entry.x - groups.at(-1)[0].x < 19) groups.at(-1).push(entry)
    else groups.push([entry])
  }
  return `<div class="node-times" data-times="${esc(node.id)}" style="top:${trackY}px">
    ${left !== anchorX ? `<i class="anchor-guide" style="left:${Math.min(left, anchorX)}px;width:${Math.abs(left - anchorX)}px" aria-hidden="true"></i>` : ''}
    ${validSpan ? `<i class="actual-span" title="${label(start.key)} a ${label(end.key)}" style="--stage:${stageColor(node.stage)};left:${start.x}px;width:${end.x - start.x}px"></i>` : ''}
    ${deadline && end && end.day > deadline.day ? `<i class="deviation" title="${end.day - deadline.day} dias entre o prazo registrado e ${label(end.key).toLowerCase()}" style="left:${deadline.x}px;width:${end.x - deadline.x}px"></i>` : ''}
    ${forecast && planned && forecast.x > planned.x ? `<i class="forecast-span" title="Planejamento vigente" style="left:${planned.x}px;width:${forecast.x - planned.x}px"></i>` : ''}
    ${groups.map(group => {
      const { x, key } = group[0]
      const title = group.map(mark => `${dateLabels[mark.key]} · ${dateText(mark.day)}`).join('\n')
      return `<button type="button" class="time-mark ${group.length > 1 ? 'mark-group' : markers[key]}" style="--mark-x:${x}px" data-action="delivery" data-value="${esc(node.id)}" aria-label="${esc(`Entrega #${node.id} · ${title}`)}" title="${esc(title)}">${group.length > 1 ? group.length : ''}</button>`
    }).join('')}
  </div>`
}

function edgesMarkup(edges, layout, id) {
  const entries = edges.map(edge => {
    const count = val(edge.count)
    const records = val(edge.records)
    const missingOrigin = edge.originAvailability === 'missing'
    const missingDestination = edge.destinationAvailability === 'missing'
    const missing = missingOrigin || missingDestination
    const text = `${count ?? '?'}${records != null && records !== count ? `/${records}` : ''}${missing ? ' ?' : ''}${edge.divergence ? ' !' : ''}`
    return { edge, count, records, missing, missingOrigin, missingDestination, text, width: Math.max(22, text.length * 7 + 10) }
  })
  const geometry = edgeLayout(edges, layout, new Map(entries.map(({ edge, width }) => [edge.id, width])))
  return `<svg class="edges" width="${layout.width}" height="${layout.height}" aria-label="Relações de liberação">
    <defs><marker id="tip-${id}" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0 6 3 0 6z" fill="context-stroke"/></marker></defs>
    ${entries.map(({ edge, count, records, missing, missingOrigin, missingDestination, text, width }) => {
      const route = geometry.get(edge.id)
      if (!route) return ''
      const label = `#${edge.origin} → #${edge.destination} · ${count == null ? 'Quantidade desconhecida' : `${count} ${count === 1 ? 'imagem' : 'imagens'}`}${records == null ? '' : ` · ${records} ${records === 1 ? 'registro' : 'registros'}`}${missingOrigin ? ' · Origem ausente' : ''}${missingDestination ? ' · Destino ausente' : ''}${edge.partial ? ' · Liberação parcial' : ''}${edge.divergence ? ` · ${edge.divergence}` : ''}`
      const release = fieldDay(edge.released)
      return `<g data-origin="${esc(edge.origin)}" data-edge="${esc(edge.id)}" class="edge${missing ? ' missing' : ''}${edge.divergence ? ' divergent' : ''}" data-action="edge" data-value="${esc(edge.id)}" ${release == null ? '' : `data-presentation-day="${release}"`} tabindex="0" role="button" aria-label="${esc(label)}">
        <title>${esc(label)}</title><path class="edge-hit" d="${route.path}"/><path class="edge-line" d="${route.path}" marker-end="url(#tip-${id})"/>
        ${route.label ? `<g class="edge-count" transform="translate(${route.label.x} ${route.label.y})"><rect x="${-width / 2}" y="-8" width="${width}" height="16" rx="5"/><text text-anchor="middle" y="4">${esc(text)}</text></g>` : ''}
      </g>`
    }).join('')}
  </svg>`
}

function eventMarkup(group) {
  const first = group.events[0]
  const day = fieldDay(first.date)
  const homogeneous = group.events.every(event => event.category === first.category)
  const [category, color] = categories[homogeneous ? first.category : 'other']
  const end = fieldDay(first.end)
  const cluster = group.events.length > 1
  const last = cluster ? fieldDay(group.events.at(-1).date) : end
  const label = cluster ? `${group.events.length} acontecimentos${homogeneous ? ` · ${category}` : ''}` : first.title
  const title = `${label} · ${dateText(day)}${last != null && last !== day ? ` a ${dateText(last)}` : ''}`
  return `<button type="button" class="event-pin${group.right != null ? ' interval' : ''}${cluster ? ' cluster' : ''}" data-event="${esc(first.id)}" data-action="${cluster ? 'event-group' : 'event'}" data-value="${esc(group.events.map(entry => entry.id).join(','))}" style="--event:${color};--x:${group.left}px;--pin-width:${group.width}px;--line:${group.lane};--len:${Math.max(0, (group.right ?? group.left) - group.left)}px" aria-label="${esc(title)}" title="${esc(title)}">${group.right != null ? '<i class="interval-line"></i>' : ''}<i class="event-dot"></i><span>${esc(cluster ? `+${group.events.length}` : label)}</span></button>`
}

export function relationMap(deliveries, relations, id) {
  const layout = undatedLayout(deliveries, relations, new Set())
  return `<div class="undated-graph" style="width:${layout.width}px;height:${layout.height}px">${edgesMarkup(layout.edges, layout, id)}${[...layout.nodes.values()].map(item => nodeMarkup(item, 20, true)).join('')}</div>`
}

export function canvasContent(visible, state, range, density, viewportWidth) {
  if (!visible.deliveries.length && !visible.events.length) return { dated: null, undated: null, html: blank('Nenhum registro nesta visualização', 'Altere a busca ou limpe os filtros para explorar outros registros.') }
  if (state.map) return { dated: null, undated: null, html: `<section class="undated-region topology"><div class="undated-head"><h3>${icon('branch')} Mapa de relações</h3><p>Organizado pelas liberações registradas. Use a Timeline para explorar datas.</p></div>${visible.deliveries.length ? relationMap(visible.deliveries, visible.relations, 'map') : blank('Nenhuma entrega encontrada')}</section>` }
  const dated = range ? dateLayout(visible.deliveries, visible.relations, range, density, viewportWidth) : null
  const datedIds = new Set(dated?.nodes.keys())
  const undated = undatedLayout(visible.deliveries, visible.relations, datedIds)
  const missing = visible.events.filter(event => fieldDay(event.date) == null)
  const width = Math.max(dated?.width ?? 0, undated.nodes.size ? undated.width : 0, viewportWidth)
  let datedContent = ''
  if (dated) {
    const { ticks, months } = makeTicks(range, state.scale, density)
    const today = dayOf(currentDate())
    const hasToday = today >= range.min && today <= range.max
    const start = dayOf(state.filters.from) ?? range.min
    const end = dayOf(state.filters.to) ?? range.max
    const selected = (state.filters.from || state.filters.to) && end >= range.min && start <= range.max && end >= start
    const indices = ticks.map(entry => `<i style="left:${dated.x(entry.day)}px"></i>`).join('')
    const datedRelations = visible.relations.filter(edge => onDateAxis(edge, datedIds))
    const timelineEvents = groupEvents(visible.events, dated.x, density, viewportWidth)
    datedContent = `<div class="ruler" style="--cw:${width}px">
      ${months.map(entry => `<b style="left:${dated.x(entry.day)}px">${esc(entry.label)}</b>`).join('')}
      ${ticks.filter(entry => !hasToday || Math.abs((entry.day - today) * density) > 40).map(entry => `<span style="left:${dated.x(entry.day)}px">${esc(entry.label)}</span>`).join('')}
      ${hasToday ? `<em style="left:${dated.x(today)}px" title="${esc(dateText(today))}">Hoje</em>` : ''}
    </div>
    <div class="timed" style="width:${width}px">
      <div class="grid-lines" aria-hidden="true">${indices}</div>
      ${selected ? `<div class="period-highlight" style="left:${dated.x(Math.max(range.min, start))}px;width:${(Math.min(range.max, end) - Math.max(range.min, start) + 1) * density}px"></div>` : ''}
      ${today >= range.min && today <= range.max ? `<div class="today-line" title="Data atual" style="left:${dated.x(today)}px"></div>` : ''}
      <div class="event-track" style="--lanes:${Math.max(1, timelineEvents.lanes)}"><div class="lane-label">Acontecimentos</div><div>${timelineEvents.groups.map(eventMarkup).join('')}</div></div>
      <div class="delivery-track" style="height:${dated.height + 27}px"><div class="lane-label">Entregas</div>
        <div class="node-plane">${edgesMarkup(datedRelations, dated, 'dated')}${[...dated.nodes.values()].map(item => nodeTimes(item) + nodeMarkup(item, density)).join('')}</div>
      </div>
    </div>`
  }
  const undatedContent = undated.nodes.size || missing.length ? `<section class="undated-region">
    <div class="undated-head"><h3>${icon('calendar')} Sem data no eixo</h3><p>Os vínculos seguem as liberações registradas. As posições abaixo indicam relações, sem escala de datas.</p></div>
    ${undated.nodes.size ? `<div class="undated-graph" style="width:${undated.width}px;height:${undated.height}px">${edgesMarkup(undated.edges, undated, 'undated')}${[...undated.nodes.values()].map(item => nodeMarkup(item, 20)).join('')}</div>` : ''}
    ${missing.length ? `<div class="undated-events">${missing.map(event => button('event', event.title, 'info', { value: event.id })).join('')}</div>` : ''}
  </section>` : ''
  return { html: datedContent + undatedContent, dated, undated }
}
