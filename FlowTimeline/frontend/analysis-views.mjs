import { categories, dateText, decimal, fieldDate, fieldDay, numeric, shortDate, val } from './model.mjs'
import { badge, blank, button, dateField, esc, field, icon, item, options, stageBadge } from './ui.mjs'
import { relationMap } from './canvas.mjs?v=5.2'
import { evidenceList, recordSection, requestStatus } from './provider-ui.mjs'

export const panelTabs = { summary: 'Resumo', images: 'Imagens', team: 'Equipe', planning: 'Planejamento', history: 'Histórico' }
const progressValue = node => {
  const progress = val(node.progress)
  return progress?.total > 0 ? 100 * progress.delivered / progress.total : null
}
const versions = node => node.planning.filter(version => !version.baseline).length
const getPlan = (node, key) => val(node.dates[key === 'current' ? 'forecast' : key]) != null
  ? node.dates[key === 'current' ? 'forecast' : key] : node.planning.find(version => version[key])?.forecast
const namesFor = (entries, id) => [...new Set(entries.filter(entry => entry.delivery === id).map(entry => entry.name))]

export function progressBar(node) {
  const percent = progressValue(node)
  if (percent == null) return field(node.progress)
  const { delivered, total } = val(node.progress)
  return `<div class="progress-value"><span>${decimal.format(percent)}% <small>${delivered}/${total}</small></span><i class="bar"><i data-grow style="width:${percent}%"></i></i></div>`
}

const columns = [
  ['id', 'Entrega', node => node.id, node => `<div class="cell-delivery">${stageBadge(node.stage)} ${button('delivery', `#${node.id}`, '', { value: node.id, cls: 'text-button' })}</div>${node.name ? `<small>${esc(node.name)}</small>` : ''}`],
  ['stage', 'Etapa', node => node.stage, node => stageBadge(node.stage)],
  ['nature', 'Natureza', node => val(node.nature), node => field(node.nature)],
  ['scope', 'Imagens', node => val(node.scope.current), node => field(node.scope.current)],
  ['received', 'Recebimento', node => fieldDay(node.dates.received), node => dateField(node.dates.received)],
  ['start', 'Início comprovado', node => fieldDay(node.dates.effectiveStart), node => dateField(node.dates.effectiveStart)],
  ['deadline', 'Prazo registrado', node => fieldDay(node.dates.deadline), node => dateField(node.dates.deadline)],
  ['baseline', 'Planejamento inicial', node => fieldDay(getPlan(node, 'baseline')), node => dateField(getPlan(node, 'baseline'))],
  ['forecast', 'Previsão vigente', node => fieldDay(getPlan(node, 'current')), node => dateField(getPlan(node, 'current'))],
  ['completion', 'Conclusão registrada', node => fieldDay(node.dates.completionRecorded), node => dateField(node.dates.completionRecorded)],
  ['integral', 'Conclusão integral comprovada', node => fieldDay(node.dates.integralCompletion), node => dateField(node.dates.integralCompletion)],
  ['delivery-date', 'Primeiro envio registrado', node => fieldDay(node.dates.recordedDelivery), node => dateField(node.dates.recordedDelivery)],
  ['status', 'Status', node => val(node.status), node => badge(val(node.status))],
  ['progress', 'Progresso', progressValue, progressBar],
  ['replans', 'Replanejamentos', node => node.planning.length ? versions(node) : null, node => node.planning.length ? versions(node) : field()],
  ['participants', 'Participantes', (node, project) => project.source === 'flow' ? null : namesFor(project.participants, node.id).join(', ') || null,
    (node, project) => project.source === 'flow' ? button('delivery-team', 'Consultar equipe', '', { value: node.id, cls: 'text-button' }) : esc(namesFor(project.participants, node.id).join(', ')) || field()],
]

function compareValues(left, right, direction) {
  if (left == null && right == null) return 0
  if (left == null) return 1
  if (right == null) return -1
  return direction * (typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), 'pt-BR', { numeric: true }))
}

export function deliveriesView(project, visible, state) {
  const selected = project.deliveries.filter(node => state.compare.has(node.id))
  const column = columns.find(([key]) => key === state.sort.field)
  const rows = [...visible.deliveries].sort((left, right) => compareValues(column[2](left, project), column[2](right, project), state.sort.direction))
  const statuses = [...new Set(visible.deliveries.map(node => val(node.status)).filter(Boolean))]
  const comparison = selected.length >= 2 ? `<div class="comparison"><div class="section-line"><h3>Comparação de entregas</h3>${button('clear-compare', 'Limpar seleção', 'close', { cls: 'text-button' })}</div><div class="table-scroll"><table class="comparison-table"><thead><tr><th scope="col">Referência</th>${selected.map(node => `<th scope="col">${stageBadge(node.stage)} #${esc(node.id)}</th>`).join('')}</tr></thead><tbody>
    ${columns.slice(2).map(([, label, , render]) => `<tr><th scope="row">${label}</th>${selected.map(node => `<td>${render(node, project)}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div></div>` : ''
  return `<div class="analysis-view"><div class="section-line"><div><h2>Entregas da obra</h2><p>${visible.deliveries.length} de ${project.deliveries.length} entregas · selecione duas ou mais para comparar</p></div>${selected.length === 1 ? `<span class="soft-pill">1 selecionada</span>` : ''}</div>
    ${statuses.length ? `<div class="distribution" aria-label="Distribuição dos status disponíveis">${statuses.map(status => {
      const count = visible.deliveries.filter(node => val(node.status) === status).length
      return `<div title="${esc(status)}: ${count}">${badge(status)}<span>${count}</span><i class="bar"><i data-grow style="width:${100 * count / visible.deliveries.length}%"></i></i></div>`
    }).join('')}</div>` : ''}
    ${comparison}
    ${rows.length ? `<div class="table-scroll"><table><thead><tr><th scope="col">Comparar</th>${columns.map(([key, label]) => `<th scope="col" aria-sort="${key === state.sort.field ? state.sort.direction > 0 ? 'ascending' : 'descending' : 'none'}">${button('sort', `${label}${key === state.sort.field ? state.sort.direction > 0 ? ' ↑' : ' ↓' : ''}`, '', { value: key, cls: 'sort-button' })}</th>`).join('')}<th scope="col">Navegar</th></tr></thead><tbody>
      ${rows.map(node => `<tr data-row="${esc(node.id)}" class="${state.selection?.type === 'delivery' && state.selection.id === node.id ? 'selected' : ''}"><td><input type="checkbox" data-input="compare" value="${esc(node.id)}" aria-label="Comparar entrega #${esc(node.id)}" ${state.compare.has(node.id) ? 'checked' : ''}></td>${columns.map(([,, , render]) => `<td>${render(node, project)}</td>`).join('')}<td><div class="table-actions">${button('locate-delivery', 'Localizar no grafo', 'timeline', { value: node.id, labelOnly: true })}${button('delivery-images', 'Ver imagens da entrega', 'images', { value: node.id, labelOnly: true })}${button('delivery-team', 'Ver equipe da entrega', 'team', { value: node.id, labelOnly: true })}</div></td></tr>`).join('')}
    </tbody></table></div>` : blank('Nenhuma entrega encontrada', 'Os filtros e a busca valem também nesta visão.')}</div>`
}

export function eventList(entries) {
  if (!entries.length) return blank('Nenhum acontecimento disponível')
  return `<ul class="record-list">${entries.map(entry => `<li><button type="button" data-action="event" data-value="${esc(entry.id)}" class="record-item"><i style="--event:${categories[entry.category][1]}"></i><span><b>${esc(entry.title)}</b><small>${esc(categories[entry.category][0])}${entry.description ? ` · ${esc(entry.description)}` : ''}</small></span><time>${fieldDay(entry.date) == null ? 'Sem data' : fieldDate(entry.date, shortDate)}</time></button></li>`).join('')}</ul>`
}

function gantt(intervals) {
  const dated = intervals.filter(entry => fieldDay(entry.start) != null)
  const endDay = entry => entry.state === 'unknown' ? null : fieldDay(entry.end)
  const days = dated.flatMap(entry => [fieldDay(entry.start), endDay(entry)]).filter(day => day != null)
  if (!days.length) return blank('Sem intervalos datados disponíveis', 'Os acontecimentos pontuais aparecem no histórico da imagem.')
  const start = Math.min(...days)
  const end = Math.max(...days)
  const span = Math.max(1, end - start)
  const x = day => (day - start) / span * 100
  const ticks = [...new Set([start, ...[0.25, 0.5, 0.75].map(fraction => start + Math.floor(span * fraction)), end])]
  return `<div class="gantt" role="group" aria-label="Gantt dos intervalos registrados"><div class="gantt-axis"><span>Função ou intervalo</span><div>${ticks.map(day => `<time style="left:${x(day)}%">${dateText(day, shortDate)}</time>`).join('')}</div></div>
    ${dated.map(entry => {
      const first = fieldDay(entry.start)
      const last = endDay(entry)
      const [label, color] = categories[entry.type]
      const fn = entry.functionName ?? (entry.function && entry.evidenceRefs ? `Função #${entry.function}` : entry.function)
      const finish = entry.state === 'open' ? 'Em aberto' : val(entry.end) ? `Fim sem confirmação (${val(entry.end)})` : 'Fim indisponível'
      const title = `${label} · ${val(entry.start) ?? dateText(first)}${last == null ? ` · ${finish}` : ` a ${val(entry.end) ?? dateText(last)}`}`
      return `<div class="gantt-row"><div><b>${esc(fn ?? label)}</b><small>${esc(fn ? label : entry.delivery ? `#${entry.delivery}` : '')}</small></div><div class="gantt-track"><i data-grow class="gantt-bar${last == null ? ' open' : ''}" title="${esc(title)}" style="--event:${color};left:${x(first)}%;width:${last == null ? 0 : Math.max(0, x(last) - x(first))}%"></i></div></div>`
    }).join('')}
    </div><p class="muted">As barras mostram tempo decorrido entre datas registradas. O ponto aberto indica início sem fim confirmado.</p>`
}

export function imagesView(project, visible, state) {
  const page = state.listPage
  const image = page ? state.imagePage?.detail : visible.images.find(entry => entry.id === state.image)
  const imageEdges = image ? image.relations ?? project.relations.filter(edge => val(edge.images)?.includes(image.id)) : []
  const routeIds = new Set(imageEdges.flatMap(edge => [edge.origin, edge.destination]))
  const routeNodes = project.deliveries.filter(node => routeIds.has(node.id))
  const personImages = state.selection?.type === 'participant' ? new Set(project.participants.filter(entry => entry.person === state.selection.id).map(entry => entry.image)) : null
  return `<div class="analysis-view"><div class="section-line"><div><h2>Rastreabilidade de imagens</h2><p>${page ? `${visible.images.length} registros carregados` : `${visible.images.length} imagens na amostra`}</p></div></div>
    ${visible.images.length || state.image || page?.loading || page?.error ? `<div class="split-view"><div class="master-list" aria-label="Imagens">${visible.images.map(entry => `<button type="button" data-action="image" data-value="${esc(entry.id)}" aria-pressed="${state.image === entry.id}" class="master-item${state.image === entry.id || personImages?.has(entry.id) ? ' selected' : ''}"><span class="list-icon">${icon('images')}</span><span><b>${esc(entry.name ?? `Imagem #${entry.id}`)}</b><small>#${esc(entry.id)}${val(entry.category) ? ` · ${esc(val(entry.category))}` : ''}${val(entry.bonus) ? ' · Bônus' : ''}${entry.membership === 'historical_only' ? ' · Somente histórico' : ''}</small></span>${val(entry.stage) ? stageBadge(val(entry.stage)) : ''}</button>`).join('')}${requestStatus(page, 'images', !visible.images.length ? blank('Nenhuma imagem encontrada') : '')}</div>
      <div class="inspection">${requestStatus(state.imagePage, 'image')}${image ? `<div class="section-line"><div><h3>${esc(image.name ?? `Imagem #${image.id}`)}</h3><p>#${esc(image.id)} ${image.divergence ? '· Escopo divergente' : ''}${image.membership === 'historical_only' ? ' · Somente histórico' : ''}</p></div>${button('locate-image', 'Ver no grafo', 'timeline', { value: image.id })}</div>
      ${image.divergence ? `<p class="notice">${icon('warn')}${esc(image.divergence)}</p>` : ''}
      ${image.alerts?.map(alert => `<div class="notice">${icon('warn')}<span>${esc(alert.description)}</span>${evidenceList({ evidenceRefs: alert.evidence_refs, evidence: image.evidence })}</div>`).join('') ?? ''}
      <dl class="key-values">${page ? item('Estado atual registrado', field(image.currentStatus, status => [status.status_id == null ? '' : `#${status.status_id}`, status.substatus_id == null ? '' : `Substatus #${status.substatus_id}`].filter(Boolean).join(' · ') || 'Desconhecido')) : ''}${[['Produção', 'production'], ['Entrega', 'delivery'], ['Retorno', 'feedback'], ['Encerramento', 'closure']].map(([label, key]) => item(label, field(image.states?.[key]))).join('')}</dl>
      <h4>Trajetória comprovada</h4>${routeNodes.length ? `<div class="relationship-preview">${relationMap(routeNodes, imageEdges, 'image')}</div>` : '<p class="muted">Os registros disponíveis não identificam liberações desta imagem.</p>'}
      ${imageEdges.length ? `<div class="route">${imageEdges.map(edge => button('edge', `#${edge.origin} → #${edge.destination}${fieldDay(edge.released) == null ? '' : ` · ${fieldDate(edge.released, shortDate)}`}`, 'branch', { value: edge.id })).join('')}</div>` : ''}
      ${image.memberships.length ? `<details><summary>Vínculos e datas dos ciclos</summary><dl class="key-values">${image.memberships.map(member => item(`#${member.delivery} · ${member.scope === 'current' ? 'Atual' : 'Histórico'}`, `Entrada ${dateField(member.entry)} · Saída ${dateField(member.exit)} · Primeira entrega ${dateField(member.firstDelivery)}`)).join('')}</dl></details>` : ''}
      <h4>Funções e intervalos</h4>${gantt(project.intervals.filter(entry => entry.image === image.id))}
      <h4>Responsáveis e papéis</h4>${participantList(project.participants.filter(entry => entry.image === image.id))}
      ${page ? ['functions','planning','approvals','obstacles','renders','attempts','postproduction','preparations','reviews'].map((key, index) => recordSection(
        ['Funções atuais','Planejamento','Aprovações','Impedimentos','Renders','Tentativas de render','Pós-produção','Preparação em alta','Retornos'][index],
        image[key] ?? image.rendering?.[key], key)).join('') + evidenceList(image) : ''}
      <h4>Acontecimentos da imagem</h4>${eventList(page ? state.imageHistory?.ready ? state.imageHistory.items : image.events : project.events.filter(entry => entry.image === image.id))}
      ${page ? requestStatus(state.imageHistory, 'image-history', state.imageHistory?.ready ? '' : button('more-data', 'Consultar histórico completo', 'calendar', { value: 'image-history' })) : ''}` : state.imagePage?.loading || state.imagePage?.error ? '' : blank('Selecione uma imagem', 'Explore seus vínculos, funções e acontecimentos.')}</div></div>` : requestStatus(page, 'images', blank('Nenhuma imagem disponível', 'A consulta não encontrou registros neste contexto.'))}</div>`
}

const groupLabels = { person: 'Colaborador', function: 'Função', delivery: 'Entrega', image: 'Imagem', role: 'Papel' }

export function participantList(entries) {
  if (!entries.length) return blank('Sem participações vinculadas nos registros disponíveis')
  return `<ul class="record-list">${entries.map(entry => `<li><button class="record-item" type="button" data-action="participant" data-value="${esc(entry.person)}"><span><b>${esc(entry.name)}</b><small>${esc(functionLabel(entry))} · ${esc(entry.role)}</small></span>${icon('arrow')}</button>${evidenceList(entry)}</li>`).join('')}</ul>`
}

const functionLabel = entry => entry.functionName ?? (entry.evidenceRefs && entry.function ? `Função #${entry.function}` : entry.function ?? 'Função indisponível')

export function teamView(project, visible, state) {
  const page = state.listPage
  const groups = new Map()
  for (const entry of visible.participants) {
    const key = state.grouping === 'role' && page ? entry.roleCode : entry[state.grouping]
    const label = state.grouping === 'person' ? entry.name : state.grouping === 'function' ? functionLabel(entry) :
      state.grouping === 'role' ? entry.role : key ? '#' + key : 'Vínculo não comprovado'
    if (!groups.has(key)) groups.set(key, { label, entries: [] })
    groups.get(key).entries.push(entry)
  }
  const selected = page ? state.personPage?.items ?? [] : visible.participants.filter(entry => entry.person === state.participant)
  const imageIds = [...new Set(selected.map(entry => entry.image).filter(Boolean))]
  const deliveryIds = [...new Set(selected.map(entry => entry.delivery).filter(Boolean))]
  return `<div class="analysis-view"><div class="section-line"><div><h2>Participação na obra</h2><p>${page ? `${visible.participants.length} registros carregados` : `${new Set(visible.participants.map(entry => entry.person)).size || '—'} colaboradores com registros nesta amostra`}</p></div>
    <label class="inline-field">Agrupar por <select data-input="grouping">${options(Object.entries(groupLabels), state.grouping)}</select></label></div>
    ${groups.size || state.participant || page?.loading || page?.error ? `<div class="split-view"><div class="master-list groups">${[...groups].map(([key, { label, entries }]) => {
      const total = page?.groups.find(group => String(group.key) === String(key))?.participation_count
      return `<section><h4>${esc(label)}${total != null ? ` · ${total} registros` : ''}</h4>${[...new Map(entries.map(entry => [entry.person, entry])).values()].map(entry => `<button type="button" data-action="participant" data-value="${esc(entry.person)}" class="master-item${state.participant === entry.person ? ' selected' : ''}"><span class="list-icon">${icon('team')}</span><span><b>${esc(entry.name)}</b><small>${esc(functionLabel(entry))}</small></span></button>`).join('')}</section>`
    }).join('')}${requestStatus(page, 'team', !groups.size ? blank('Sem participações na seleção') : '')}</div><div class="inspection">${requestStatus(state.personPage, 'person')}
    ${selected.length ? `<div class="section-line"><div><h3>${esc(selected[0].name)}</h3><p>${page ? 'Participações registradas na obra' : project.simulated ? 'Registros simulados' : selected[0].anonymized ? 'Participação homologada · identificação anonimizada' : 'Cobertura da amostra histórica'}</p></div><div class="action-row">${button('person-images', 'Ver imagens', 'images', { value: state.participant })}${button('locate-person', 'Ver no grafo', 'timeline', { value: state.participant })}</div></div>
    <h4>Entregas e imagens vinculadas</h4><div class="action-row">${deliveryIds.map(id => button('locate-delivery', `Entrega #${id}`, 'deliveries', { value: id })).join('')}${imageIds.map(id => button('image', `Imagem #${id}`, 'images', { value: id })).join('')}</div>
    <h4>Participações por função e papel</h4><div class="table-scroll"><table><thead><tr><th>Função</th><th>Papel</th><th>Entrega</th><th>Início disponível</th><th>Fim disponível</th><th>Prazo planejado</th></tr></thead><tbody>${selected.map(entry => `<tr><td>${esc(functionLabel(entry))}</td><td>${field(entry.roleEvidence ?? entry.evidence)}${evidenceList(entry)}</td><td>${entry.delivery ? button('delivery', `#${entry.delivery}`, '', { cls: 'text-button', value: entry.delivery }) : field()}</td><td>${dateField(entry.start)}</td><td>${dateField(entry.end)}</td><td>${dateField(entry.plannedEnd)}</td></tr>`).join('')}</tbody></table></div>
    <h4>Versões relacionadas</h4><div class="action-row">${deliveryIds.filter(id => project.deliveries.find(node => node.id === id)?.planning.length).map(id => button('planning', `Planejamento #${id}`, 'replan', { value: id })).join('') || '<p class="muted">Nenhuma versão vinculada às entregas da seleção.</p>'}</div>` : state.personPage?.loading || state.personPage?.error ? '' : blank('Selecione um colaborador', 'Veja as evidências associadas a cada papel.')}</div></div>` : requestStatus(page, 'team', blank('Sem participações na seleção', 'As evidências de participação variam conforme a cobertura da obra.'))}</div>`
}
