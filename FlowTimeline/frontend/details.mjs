import { dateLabels, dateText, deliveryDates, fieldDate, fieldDay, numeric, shortDate, val, categories } from './model.mjs'
import { badge, blank, button, dateField, esc, field, icon, item, select, stageBadge } from './ui.mjs'
import { eventList, panelTabs, participantList, progressBar } from './analysis-views.mjs'
import { evidenceList, recordSection, releaseDate, requestStatus } from './provider-ui.mjs'

function planning(node) {
  const versions = node.planning
  if (!versions.length) return blank('Sem versões de planejamento disponíveis')
  const values = versions.flatMap(version => [fieldDay(version.confirmedAt), fieldDay(version.forecast)]).filter(day => day != null)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const x = day => (day - min) * 100 / Math.max(1, max - min)
  const baseline = fieldDay(versions.find(version => version.baseline)?.forecast)
  return `<section><h3>Evolução do prazo</h3><p class="muted">O losango marca o prazo previsto. O círculo indica quando a versão foi confirmada, quando essa data está disponível.</p>
    ${values.length ? `<div class="plan-chart" aria-label="Prazos previstos e confirmação por versão"><div class="plan-axis"><span>${dateText(min, shortDate)}</span><span>${dateText(max, shortDate)}</span></div>${versions.map(version => {
      const forecast = fieldDay(version.forecast)
      const confirmed = fieldDay(version.confirmedAt)
      return `<div class="plan-row"><span>${version.baseline ? 'Inicial' : `V${versions.indexOf(version)}`}</span><div>
        ${baseline == null ? '' : `<i class="baseline-guide" style="left:${x(baseline)}%"></i>`}
        ${confirmed == null ? '' : `<i class="plan-confirmed" data-pop style="left:${x(confirmed)}%" title="Confirmação: ${dateText(confirmed)}"></i>`}
        ${forecast == null ? '' : `<i class="plan-forecast" data-pop style="left:${x(forecast)}%" title="Previsão: ${dateText(forecast)}"></i>`}
      </div></div>`
    }).join('')}</div>` : ''}
    <div class="version-list">${versions.map((version, index) => {
      const date = fieldDay(version.forecast)
      const delta = date != null && baseline != null ? date - baseline : null
      const label = version.baseline ? 'Planejamento inicial registrado' : `Replanejamento ${version.number ?? index}`
      return `<details><summary><span><b>${label}</b>${version.current ? '<small>Vigente</small>' : ''}</span><time>${fieldDate(version.forecast, shortDate)}</time></summary>
        <dl class="key-values">${item('Prazo previsto', dateField(version.forecast))}${item('Confirmada em', dateField(version.confirmedAt))}${item('Autor', field(version.author))}${item('Motivo', field(version.reason))}${item('Responsável planejado', field(version.responsibility))}${item('Variação ante o prazo inicial', delta == null ? field() : `${delta > 0 ? '+' : ''}${delta} dias corridos`)}</dl>
        ${version.changes ? `<p class="coverage">Ante a versão #${esc(version.changes.from_version_id)} · Variação de prazo ${version.changes.forecast_delta_days ?? '—'} dias</p>${(version.changes.changed_items ?? []).map(change => `<p class="muted">Item #${esc(change.item_id)} · ${esc(change.from.collaborator_id ?? '—')} → ${esc(change.to.collaborator_id ?? '—')} · ${dateField(change.from.planned_end)} → ${dateField(change.to.planned_end)}</p>`).join('')}${(version.changes.added_item_ids ?? []).length ? `<p class="muted">Itens incluídos: ${esc(version.changes.added_item_ids.join(', '))}</p>` : ''}${(version.changes.removed_item_ids ?? []).length ? `<p class="muted">Itens excluídos: ${esc(version.changes.removed_item_ids.join(', '))}</p>` : ''}` : ''}
        ${version.plannedItems?.items?.length ? `<ul class="record-list">${version.plannedItems.items.map(plan => `<li class="record-item"><span>Imagem #${esc(plan.image_id)} · Responsável #${esc(plan.collaborator_id)} · ${dateField(plan.planned_end)}</span>${button('image', 'Ver imagem planejada', 'arrow', { labelOnly: true, value: plan.image_id })}</li>`).join('')}</ul>` : ''}${evidenceList(version)}</details>`
    }).join('')}</div><h4>Datas efetivas disponíveis</h4><dl class="key-values">${['effectiveStart', 'recordedDelivery', 'completionRecorded', 'integralCompletion'].map(key => item(dateLabels[key], dateField(node.dates[key]))).join('')}</dl></section>`
}

function summary(project, node, state) {
  const relationGroups = [['Entregas de origem', 'destination', 'origin'], ['Entregas subsequentes', 'origin', 'destination']]
  const scope = val(node.coverage)
  const dates = deliveryDates(node)
  const deadline = fieldDay(dates.deadline)
  const delivered = fieldDay(dates.recordedDelivery)
  const delta = deadline != null && delivered != null ? delivered - deadline : null
  const alerts = node.alerts ?? (node.divergence ? [{ description: node.divergence }] : [])
  return `${alerts.map(alert => `<div class="notice">${icon('warn')}<span>${esc(alert.description)}</span>${evidenceList({ evidenceRefs: alert.evidence_refs, evidence: node.evidence })}</div>`).join('')}
    ${node.itemStates?.length ? `<section><h3>Estados dos itens</h3>${node.itemStates.map(entry => `<p>${field(entry, status => `${status.count} · ${status.label}`)}</p>`).join('')}</section>` : ''}
    <dl class="key-values summary-stats">${node.unit === 'version' ? item('Versões no escopo atual', field(node.unitCount)) : item('Itens no escopo atual', field(node.scope.current))}${item('Escopo histórico', field(node.scope.historical))}${item('Natureza', field(node.nature))}${item('Progresso atual', progressBar(node))}</dl>
    ${scope?.covered != null ? `<p class="coverage">${icon('info')} ${scope.covered} de ${scope.total} ${esc(scope.universe)} têm ciclos diretamente vinculados.</p>` : scope?.direct_cycles != null ? `<p class="coverage">${icon('info')} ${scope.direct_cycles} ciclos diretamente vinculados</p>` : ''}
    <h3>Marcos e prazos</h3><dl class="key-values">${Object.entries(dateLabels).map(([key, label]) => item(label, dateField(dates[key]))).join('')}
    ${dates.contractualDeadline ? item('Prazo contratual original', dateField(dates.contractualDeadline)) : ''}${dates.p00Deadline ? item('Prazo de versão P00', dateField(dates.p00Deadline)) : ''}
    ${delta == null ? '' : item('Primeiro envio × prazo registrado', `${delta > 0 ? '+' : ''}${delta} dias corridos`)}${item('Encerramento', field(node.closure))}</dl>
    <h3>Relações de liberação</h3>${relationGroups.map(([label, key, target]) => {
      const edges = project.relations.filter(edge => edge[key] === node.id)
      return `<div class="detail-group"><h4>${label}</h4><div class="action-row">${edges.length ? edges.map(edge => button('edge', `#${edge[target]}${edge[target + 'Availability'] === 'missing' ? ' ausente' : ''}`, 'branch', { value: edge.id })).join('') : '<span class="muted">Sem vínculos nos registros disponíveis.</span>'}</div></div>`
    }).join('')}
    ${recordSection('Impedimentos vinculados', state.detailPage?.obstacles, 'obstacles')}${evidenceList(node)}${button('trace', state.fullTrace ? 'Voltar aos vínculos diretos' : 'Destacar trajetória completa', 'branch', { cls: 'primary outline', attrs: `aria-pressed="${state.fullTrace}"` })}`
}

function loadedItems(page) {
  return `<h3>${page.node?.unit === 'version' ? 'Versões P00' : 'Itens atuais'}</h3>${page.items.length ? `<ul class="record-list">${page.items.map(row => `<li><div class="record-item"><span><b>${esc(row.version ?? (row.image ? `Imagem #${row.image}` : `Item #${row.id}`))}</b><small>${esc(row.status ?? 'Status desconhecido')} · Primeiro envio ${dateField(row.firstDelivery)} · Prazo ${dateField(row.planned)}</small></span>${row.image ? button('image', 'Explorar trajetória', 'arrow', { value: row.image, labelOnly: true }) : ''}</div>${evidenceList(row)}</li>`).join('')}</ul>` : ''}${requestStatus(page, 'delivery-items', !page.items.length ? '<p class="muted">Sem itens atuais na consulta.</p>' : '')}
    ${page.historical?.length ? `<h3>Imagens com liberação registrada</h3><div class="action-row">${page.historical.map(id => button('image', `#${id}`, 'images', { value: id })).join('')}</div>` : ''}`
}

function pagedHistory(page, filters, key) {
  return `<div class="history-controls">${select('history-category', Object.entries(categories).filter(([id]) => id !== 'other').map(([id, [label]]) => [id, label]), filters.category, 'Todas as categorias')}
    ${select('history-nature', [['occurred', 'Ocorrido'], ['planned', 'Planejado'], ['unknown', 'Desconhecido']], filters.nature, 'Todas as naturezas')}
    <input type="text" inputmode="numeric" data-input="history-image" aria-label="ID da imagem" placeholder="ID da imagem" value="${esc(filters.image)}"><input type="text" inputmode="numeric" data-input="history-fn" aria-label="ID da função" placeholder="ID da função" value="${esc(filters.fn)}"><input type="text" inputmode="numeric" data-input="history-author" aria-label="ID do autor" placeholder="ID do autor" value="${esc(filters.author)}"></div>
    ${page?.items.length ? eventList(page.items) : ''}${requestStatus(page, key, page?.ready && !page.items.length ? blank('Nenhum acontecimento encontrado') : '')}`
}

function deliveryImages(project, node) {
  const images = project.images.filter(image => image.memberships.some(entry => entry.delivery === node.id) ||
    project.relations.some(edge => [edge.origin, edge.destination].includes(node.id) && val(edge.images)?.includes(image.id)))
  if (!images.length) return blank('Sem lista nominal disponível', 'Os totais homologados permanecem no resumo da entrega.')
  return `<ul class="record-list">${images.map(image => {
    const member = image.memberships.find(entry => entry.delivery === node.id)
    const first = project.events.find(entry => entry.image === image.id && entry.delivery === node.id && entry.category === 'delivery')
    return `<li><div class="record-item"><div><b>${esc(image.name ?? `Imagem #${image.id}`)}</b><small>${member?.scope === 'current' ? 'Escopo atual' : 'Registro histórico'}${image.divergence ? ' · Divergência' : ''}</small><small>Estado ${field(image.states?.delivery)} · Primeira entrega ${dateField(first?.date)} · Planejada ${dateField(member?.planned)} · Saída ${dateField(member?.exit)}</small></div>${button('image', 'Explorar trajetória', 'arrow', { value: image.id, labelOnly: true })}</div></li>`
  }).join('')}</ul>`
}

function history(project, node, filters) {
  const events = project.events.filter(event => event.delivery === node.id)
  const keys = key => [...new Set(events.map(entry => entry[key]).filter(Boolean))]
  return `<div class="history-controls">${select('history-category', keys('category').map(key => [key, categories[key][0]]), filters.category, 'Todas as categorias')}${select('history-image', keys('image').map(key => [key, `#${key}`]), filters.image, 'Todas as imagens')}${select('history-fn', keys('function').map(key => [key, key]), filters.fn, 'Todas as funções')}</div>
    ${eventList(events.filter(event => (!filters.category || event.category === filters.category) && (!filters.image || event.image === filters.image) && (!filters.fn || event.function === filters.fn)))}`
}

function edgeDetails(edge) {
  const ids = val(edge.images)
  const releases = val(edge.releases)
  return `<dl class="key-values">${item('Liberação registrada', dateField(edge.released))}${item('Imagens distintas', field(edge.count))}${item('Registros de liberação', field(edge.records))}${item('Destino', edge.destinationAvailability === 'missing' ? 'Histórico ausente' : 'Disponível')}${item('Tipo', edge.partial ? 'Liberação parcial' : edge.origin === edge.destination ? 'Autorreferência' : 'Liberação entre ciclos')}${item('Resultado', esc(edge.result) || field())}</dl>
    ${edge.divergence ? `<p class="notice">${icon('warn')}${esc(edge.divergence)}</p>` : ''}
    <h3>Entregas</h3><div class="action-row">${edge.originAvailability === 'missing' ? `<span>Origem #${esc(edge.origin)} ausente</span>` : button('delivery', `Origem #${edge.origin}`, 'deliveries', { value: edge.origin })}${edge.destinationAvailability === 'available' ? button('delivery', `Destino #${edge.destination}`, 'deliveries', { value: edge.destination }) : ''}</div>
    <h3>Imagens identificadas</h3>${ids?.length ? `<div class="action-row">${ids.map(id => button('image', `#${id}`, 'images', { value: id })).join('')}</div>${edge.images.confidence === 'partial' ? '<p class="coverage">Identificação disponível apenas para parte das imagens.</p>' : ''}` : blank('Identificação individual indisponível')}
    ${edge.releases ? `<h3>Ocorrências</h3>${releases ? `<ul class="record-list">${releases.map(entry => `<li class="record-item"><span>#${esc(entry.image)} · ${esc(entry.result)}${evidenceList(entry)}</span><time>${releaseDate(entry)}</time></li>`).join('')}</ul>` : field(edge.releases)}` : ''}${evidenceList(edge)}`
}

function eventDetails(event) {
  return `${event.description ? `<p>${esc(event.description)}</p>` : ''}<dl class="key-values">${item('Categoria', esc(categories[event.category][0]))}${item('Data registrada', dateField(event.date))}${event.time ? item('Hora registrada', `${esc(event.time)}${event.timezone ? ` (${esc(event.timezone)})` : ' · fuso desconhecido'}`) : ''}${event.end?.availability === 'available' ? item('Fim registrado', dateField(event.end)) : ''}${item('Precisão', { day: 'Dia', second: 'Segundo' }[event.precision] ?? 'Desconhecida')}${item('Natureza', { actual: 'Ocorrido', planned: 'Planejado' }[event.nature] ?? 'Desconhecida')}${item('Autor', esc(event.author) || field())}${item('Função', esc(event.function) || field())}${item('Origem', esc(event.source ?? event.date.source ?? 'Homologação'))}</dl>${evidenceList(event)}
    ${event.confidence === 'partial' ? '<p class="coverage">Registro com cobertura parcial.</p>' : ''}${event.possibleDuplicate ? '<p class="notice">Possível duplicidade nas fontes. Evidência pendente de confirmação.</p>' : ''}
    <div class="action-row">${event.delivery ? button('delivery', `Entrega #${event.delivery}`, 'deliveries', { value: event.delivery }) : ''}${event.image ? button('image', `Imagem #${event.image}`, 'images', { value: event.image }) : ''}</div>`
}

export function detailView(project, state) {
  if (!state.panel || !state.selection) return ''
  const { type, id } = state.selection
  const page = project.source === 'flow' ? state.detailPage : null
  const node = type === 'delivery' ? page?.node ?? project.deliveries.find(entry => entry.id === id) : null
  const edge = type === 'edge' ? page?.relations?.find(entry => entry.id === id) ?? project.relations.find(entry => entry.id === id) : null
  const event = type === 'event' ? project.events.find(entry => entry.id === id) : null
  const set = type === 'event-group' ? project.events.filter(entry => id.split(',').includes(entry.id)) : []
  if (!node && !edge && !event && !set.length && !['history', 'quality'].includes(type)) return ''
  const title = node ? (node.name ?? `Entrega #${node.id}`) : edge ? `#${edge.origin} → #${edge.destination}` : event?.title ??
    (type === 'history' ? 'Acontecimentos da obra' : type === 'quality' ? 'Qualidade dos dados' : `${numeric.format(set.length)} acontecimentos`)
  const named = node ? `${stageBadge(node.stage)} <span>#${esc(node.id)}</span>` : esc(edge ? 'Liberação registrada' : 'Histórico da obra')
  let content
  if (node) {
    const sections = {
      summary: () => summary(project, node, state), images: () => page ? loadedItems(page) : deliveryImages(project, node),
      team: () => {
        const entries = page ? page.participants ?? [] : project.participants.filter(entry => entry.delivery === node.id)
        return participantList(entries)
      },
      planning: () => planning(node), history: () => page ? pagedHistory(state.historyPage, state.historyFilters, 'delivery-history') : history(project, node, state.historyFilters),
    }
    content = (page && state.panelTab !== 'images' ? requestStatus({ ...page, next: null }, 'delivery-detail') : '') +
      ((page?.loading || page?.error) && !page.ready && !['summary', 'images', 'history'].includes(state.panelTab) ? '' : sections[state.panelTab]())
  } else if (type === 'history') content = pagedHistory(state.historyPage, state.historyFilters, 'history')
  else if (type === 'quality') content = `<ul class="record-list">${project.alerts.map(alert => `<li class="record-item"><span>${esc(alert.description)}</span>${evidenceList({ evidenceRefs: alert.evidence_refs, evidence: project.evidence })}</li>`).join('')}</ul>`
  else content = edge ? requestStatus({ ...page, next: null }, 'edge-detail') + edgeDetails(edge) : event ? eventDetails(event) : `${button('expand-events', 'Aproximar acontecimentos', 'plus', { value: id })}${eventList(set)}`
  return `<div class="detail-title"><div><div class="detail-eyebrow">${named}</div><h2>${esc(title)}</h2>${node ? badge(val(node.status)) : ''}</div>${button('close-panel', 'Fechar detalhes', 'close', { labelOnly: true })}</div>
    ${project.source === 'flow' ? '<div class="detail-source">Dados do Flow · cobertura conforme a fonte</div>' : project.simulated ? '<div class="detail-source">Dados simulados</div>' : '<div class="detail-source">Amostra homologada · cobertura parcial</div>'}
    ${node ? `<nav class="detail-tabs" aria-label="Seções da entrega">${Object.entries(panelTabs).map(([key, label]) => button('panel-tab', label, '', { value: key, attrs: `aria-current="${state.panelTab === key}"` })).join('')}</nav>` : ''}
    <div class="detail-content" tabindex="0">${content}</div>`
}
