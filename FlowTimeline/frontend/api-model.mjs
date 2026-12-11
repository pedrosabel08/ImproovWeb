import { decodeProject } from './contract.mjs'
import { categories, dayOf, val } from './model.mjs'

const id = value => value == null ? null : String(value)
const items = section => section?.items ?? []
const fact = (value, template) => value == null ? { availability: 'unknown', value: null } : { ...template, availability: 'available', value }
export const roles = {
  planned_responsible: 'Responsável planejado', assigned_responsible: 'Responsável originalmente atribuído',
  operational_cycle_responsible: 'Responsável de ciclo', proven_executor: 'Executor comprovado',
  completion_responsible: 'Responsável pela conclusão', approval_participant: 'Participante de aprovação',
  current_responsible: 'Responsável atual',
}
const progressStates = { recorded: 'Entrega registrada', awaiting_response: 'Aguardando retorno', unproven: 'Sem comprovação' }
const groupFields = { person: 'collaborator_id', function: 'function_id', delivery: 'delivery_id', image: 'image_id', role: 'role' }

const metadata = (row, envelope) => ({
  evidenceRefs: row.evidence_refs ?? [],
  evidence: envelope?.evidence ?? {},
  context: row.navigation_context ?? row.relations ?? envelope?.navigation_context,
  confidence: row.confidence,
})

function stateFields(state) {
  return Object.fromEntries(Object.entries({
    production: state?.internal_production, delivery: state?.customer_delivery,
    feedback: state?.customer_response, closure: state?.trajectory_closure,
  }).map(([key, value]) => [key, value?.availability === 'available'
    ? fact(progressStates[value.value] ?? value.value, value) : value]))
}

export function eventModel(row, envelope) {
  const author = val(row.author)
  const category = Object.hasOwn(categories, row.category) ? row.category : 'other'
  return {
    id: id(row.id), category, originalCategory: row.category, title: row.title, description: row.description,
    date: row.date, end: row.end_date, time: row.time, precision: row.precision, timezone: row.timezone,
    nature: { occurred: 'actual', planned: 'planned' }[row.temporal_nature] ?? 'unknown',
    author: author == null ? null : '#' + author, source: row.source, possibleDuplicate: row.possible_duplicate,
    delivery: id(row.relations?.delivery_id), image: id(row.relations?.image_id), function: id(row.relations?.function_id),
    ...metadata(row, envelope),
  }
}

export function participantModel(row, envelope) {
  const role = roles[row.role] ?? row.role
  return {
    id: id(row.id), person: id(row.collaborator_id), name: row.name || '#' + row.collaborator_id,
    role, roleCode: row.role, function: id(row.function_id), functionName: row.function_name,
    delivery: id(row.delivery_id), image: id(row.image_id), cycle: id(row.cycle_id),
    start: row.effective_start, end: row.effective_end, plannedStart: row.planned_start, plannedEnd: row.planned_end,
    roleEvidence: fact(role, { confidence: row.confidence }), ...metadata(row, envelope),
  }
}

export function imageModel(row, envelope) {
  return {
    id: id(row.id), name: row.name, category: row.category, bonus: row.is_bonus, stage: row.last_known_stage,
    membership: row.membership, currentStatus: row.current_status,
    memberships: items(row.deliveries).map(member => ({ delivery: id(member.delivery_id), scope: member.scope,
      entry: member.entry, exit: member.exit, firstDelivery: member.first_registered_delivery, planned: member.planned_delivery })),
    states: stateFields(row.completion_state), ...metadata(row, envelope),
  }
}

function connected(rows, envelope) {
  return rows.map(edge => ({
    id: id(edge.id), origin: id(edge.origin_delivery_id), destination: id(edge.destination_delivery_id),
    originAvailability: edge.origin_availability,
    destinationAvailability: edge.destination_availability === 'missing' ? 'missing' : 'available',
    result: edge.result, partial: edge.partial, count: edge.distinct_image_count, records: edge.release_record_count,
    images: { ...edge.image_ids, value: val(edge.image_ids)?.map(id) ?? null },
    released: edge.release_date, lastReleased: edge.last_release_date, divergence: edge.scope_discrepancies?.description,
    releases: { ...edge.releases, value: items(edge.releases).map(r => ({
      image: id(r.image_id), released: r.released_at, result: edge.result, ...metadata(r, envelope),
    })) }, ...metadata(edge, envelope),
  }))
}

function deliveryModel(node, envelope) {
  const normalized = decodeProject({ obra: {}, deliveries: { items: [node] }, connections: {}, events: {} }).deliveries[0]
  return {
    ...normalized, unit: node.unit, unitCount: node.unit_count, distinctImages: node.distinct_image_count,
    stage: node.stage ?? 'Etapa desconhecida', coverage: node.coverage,
    dates: { ...normalized.dates, baseline: node.dates?.internal_baseline, forecast: node.dates?.internal_current_forecast },
    deviations: node.first_recorded_delivery_deviation_days, states: stateFields(node.completion_state),
    alerts: node.quality_alerts ?? [],
    divergence: node.quality_alerts?.find(alert => alert.code === 'aggregate_status_discrepancy')?.description,
    closure: stateFields(node.completion_state).closure, ...metadata(node, envelope),
    planning: normalized.planning.map((version, index) => {
      const raw = node.planning.items[index]
      return { ...version, number: raw.number, changes: raw.changes, plannedItems: raw.planned_items,
        functions: raw.planned_functions, state: raw.state,
        author: version.author?.availability === 'available' ? fact('#' + val(version.author), version.author) : version.author,
        ...metadata(raw, envelope) }
    }),
  }
}

function intervalModel(row, envelope) {
  const type = { operational_cycle: 'execution', external_review: 'feedback', obstacle: 'block' }[row.type] ?? row.type
  return { id: id(row.id), image: id(row.image_id), delivery: id(row.delivery_id), function: id(row.function_id),
    type: Object.hasOwn(categories, type) ? type : 'other', start: row.start, end: row.end, state: row.state,
    source: row.source, duration: row.duration_seconds, ...metadata(row, envelope) }
}

export function overviewModel(envelope) {
  const data = envelope.data
  const work = data.obra
  const status = { 0: 'Ativa', 1: 'Inativa / concluída', 2: 'Onboarding' }[val(work.current_status)]
  const intervals = items(data.intervals).map(row => intervalModel(row, envelope))
  const intervalEvents = intervals.map(row => ({ ...row, id: 'interval:' + row.id, category: row.type,
    title: categories[row.type][0], date: row.start, end: row.state === 'closed' ? row.end : null, nature: 'actual' }))
  const milestoneEvents = Object.entries({ recorded_file_receipt: ['files', 'Recebimento registrado na obra'],
    recorded_project_end: ['manual', 'Encerramento registrado na obra'] }).flatMap(([key, [category, title]]) => {
    const date = data.milestones?.[key]
    return val(date) == null ? [] : [{ id: 'milestone:' + key, category, title, date, end: null, nature: 'unknown', source: date.source,
      evidence: envelope.evidence, evidenceRefs: work.evidence_refs ?? [] }]
  })
  return {
    id: id(work.id), name: work.name ?? 'Obra #' + work.id, code: work.code,
    status: fact(status, work.current_status), source: 'flow', simulated: false, coverage: envelope.coverage,
    indicators: data.indicators, period: data.represented_period, milestones: data.milestones, packages: work.packages,
    deliveries: items(data.deliveries).map(node => deliveryModel(node, envelope)),
    relations: connected(items(data.connections), envelope), connectionAvailability: data.connections.availability,
    events: [...milestoneEvents, ...intervalEvents, ...items(data.events).map(event => eventModel(event, envelope))], eventSummary: data.events.summary,
    intervals, participants: [], images: [],
    alerts: envelope.quality_alerts ?? [], snapshot: envelope.snapshot, ...metadata(work, envelope),
  }
}

export function deliveryDetail(envelope) {
  const data = envelope.data
  return {
    id: id(data.delivery.id), node: deliveryModel(data.delivery, envelope),
    items: items(data.current_items).map(row => ({ id: id(row.id), image: id(row.image_id),
      status: row.status, planned: row.recorded_deadline, firstDelivery: row.first_registered_delivery,
      version: row.versao_label, ...metadata(row, envelope) })),
    next: data.current_items?.page?.next_cursor ?? null, itemAvailability: data.current_items?.availability,
    historical: (val(data.historical_image_ids) ?? []).map(id), relations: connected(items(data.connections), envelope),
    participants: items(data.participants).map(row => participantModel(row, envelope)),
    events: items(data.events).map(row => eventModel(row, envelope)), obstacles: data.obstacles,
    intervals: items(data.intervals).map(row => intervalModel(row, envelope)),
    alerts: envelope.quality_alerts ?? [], related: envelope.related_ids, evidence: envelope.evidence,
  }
}

export function imageDetail(envelope) {
  const data = envelope.data
  return {
    ...imageModel(data.image, envelope), loaded: true, relations: connected(items(data.connections), envelope),
    participants: items(data.participants).map(row => participantModel(row, envelope)),
    intervals: items(data.intervals).map(row => intervalModel(row, envelope)),
    events: items(data.events).map(row => eventModel(row, envelope)),
    functions: data.functions, planning: data.planning, approvals: data.approvals, obstacles: data.obstacles,
    rendering: data.rendering, reviews: data.reviews, alerts: envelope.quality_alerts ?? [],
  }
}

export function representedRange(field) {
  const range = val(field)
  const min = dayOf(range?.start)
  const max = dayOf(range?.end)
  return min != null && max != null && min <= max ? { min, max } : null
}

export function imageParams(f) {
  return { q: f.query.trim(), categoria: f.category, etapa: f.stage, bonus: f.bonus === 'yes' ? 1 : f.bonus === 'no' ? 0 : '',
    entrega_id: f.delivery, colaborador_id: f.person, imagem_id: f.image, funcao_id: f.fn }
}

export function peopleParams(f, grouping) {
  return { q: f.query.trim(), entrega_id: f.delivery, imagem_id: f.image, funcao_id: f.fn, colaborador_id: f.person, papel: f.role,
    inicio: f.from, fim: f.to, agrupar: groupFields[grouping] }
}

export function eventParams(f) {
  return { q: f.query.trim(), categoria: f.block ? 'block' : f.event, inicio: f.from, fim: f.to, entrega_id: f.delivery, imagem_id: f.image, funcao_id: f.fn }
}
