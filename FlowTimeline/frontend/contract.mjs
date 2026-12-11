// Phase 1 response names stay at the data boundary. Rendering uses string IDs
// so API numeric IDs and demonstrative IDs work with the same DOM controls.
const dateKeys = {
  received: 'received', created: 'created', productionRelease: 'production_release', plannedStart: 'planned_start',
  incomingItemRelease: 'incoming_item_release',
  effectiveStart: 'confirmed_effective_start', deadline: 'recorded_delivery_deadline',
  recordedDelivery: 'first_registered_delivery', completionRecorded: 'recorded_completion',
  integralCompletion: 'confirmed_integral_completion',
  contractualDeadline: 'original_contractual_deadline', p00Deadline: 'p00_version_deadline',
}
const roleKeys = {
  'Responsável planejado': 'planned_responsible', 'Responsável originalmente atribuído': 'assigned_responsible',
  'Responsável de ciclo': 'operational_cycle_responsible', 'Executor comprovado': 'proven_executor',
  'Responsável pela conclusão': 'completion_responsible', 'Participante de aprovação': 'approval_participant',
  'Responsável atual': 'current_responsible',
}
const imageStates = { production: 'internal_production', delivery: 'customer_delivery', feedback: 'customer_response', closure: 'trajectory_closure' }
const counts = { deliveryCount: 'delivery_count', currentImages: 'current_image_count', bonus: 'bonus_image_count',
  impediments: 'impediment_count', replans: 'replanning_count', deliveriesMade: 'deliveries_with_registered_delivery', }
const mapFields = (entries, keys, reverse = false) => Object.fromEntries(Object.entries(keys).flatMap(([key, wire]) => {
  const value = entries?.[reverse ? wire : key]
  return value === undefined ? [] : [[reverse ? key : wire, value]]
}))
const id = value => value == null ? null : String(value)
const collection = (items, complete) => ({ availability: 'available', loaded: true, complete, items })

export function encodeOverview(project) {
  const complete = project.simulated
  const scope = { obra_id: project.id }
  return {
    schema_version: '1.0', scope, snapshot: { observed_at: null, consistency: 'fixture' },
    obra: { id: project.id, name: project.name, code: project.code, current_status: project.status, simulated: project.simulated, coverage: project.coverage },
    indicators: mapFields(project.indicators, counts),
    deliveries: collection(project.deliveries.map(node => ({
      id: node.id, stage: node.stage, name: node.name, type: node.type, nature: node.nature, status: node.status,
      dates: mapFields(node.dates, dateKeys), current_item_count: node.scope.current, historically_released_image_count: node.scope.historical,
      current_progress: node.progress, completion_state: { scope: { ...scope, type: 'delivery', delivery_id: node.id }, trajectory_closure: node.closure },
      coverage: node.coverage, item_status_distribution: node.itemStates, quality_alerts: node.divergence ? [{ confidence: 'divergent', description: node.divergence }] : [],
      planning: collection(node.planning.map((entry, index) => ({ id: entry.id, number: index + 1,
        type: entry.baseline ? 'BASELINE' : 'REPLANEJAMENTO', current: entry.current, forecast_end: entry.forecast, confirmed_at: entry.confirmedAt,
        confirmed_by: entry.author, reason: entry.reason, planned_responsible: entry.responsibility,
      })), complete),
    })), complete),
    connections: collection(project.relations.map(edge => ({
      id: edge.id, origin_delivery_id: edge.origin, destination_delivery_id: edge.destination, result: edge.result,
      destination_availability: edge.destinationAvailability === 'missing' ? 'missing' : 'present', partial: edge.partial,
      distinct_image_count: edge.count, release_record_count: edge.records, image_ids: edge.images, release_date: edge.released,
      scope_discrepancies: edge.divergence ? { availability: 'available', confidence: 'divergent', description: edge.divergence } : undefined,
      releases: edge.releases, simulated: edge.simulated,
    })), complete),
    events: collection(project.events.map(event => ({
      id: event.id, category: event.category, title: event.title, description: event.description, type: event.type,
      date: event.date, end_date: event.end, time: event.time, precision: event.precision, timezone: event.timezone,
      temporal_nature: event.nature === 'actual' ? 'occurred' : 'planned', author: event.author, source: event.source,
      relations: { ...scope, delivery_id: event.delivery, image_id: event.image, function_id: event.function },
      confidence: event.confidence, possible_duplicate: event.possibleDuplicate, simulated: event.simulated,
    })), complete),
  }
}

export function encodeDetails(project) {
  return {
    scope: { obra_id: project.id },
    images: collection(project.images.map(image => ({
      id: image.id, name: image.name, category: image.category, is_bonus: image.bonus, last_known_stage: image.stage,
      quality_alerts: image.divergence ? [{ confidence: 'divergent', description: image.divergence }] : [],
      deliveries: collection(image.memberships.map(member => ({ delivery_id: member.delivery, scope: member.scope,
        entry: member.entry, exit: member.exit, first_registered_delivery: member.firstDelivery, planned_delivery: member.planned,
      })), project.simulated),
      completion_state: { scope: { type: 'image', obra_id: project.id, image_id: image.id }, ...mapFields(image.states, imageStates) },
    })), project.simulated),
    participants: collection([...new Map(project.participants.map(entry => [entry.person, entry.name]))].map(([person, name]) => ({
      collaborator_id: person, name, anonymized: project.participants.some(entry => entry.person === person && entry.anonymized), participations: project.participants.filter(entry => entry.person === person).map(entry => ({
        id: entry.id, function_id: entry.function, delivery_id: entry.delivery, image_id: entry.image, role: roleKeys[entry.role],
        effective_start: entry.start, effective_end: entry.end, planned_end: entry.plannedEnd, evidence: entry.evidence,
      })),
    })), project.simulated),
    intervals: collection(project.intervals.map(entry => ({ id: entry.id, image_id: entry.image, delivery_id: entry.delivery,
      function_id: entry.function, collaborator_id: entry.person, type: entry.type, start: entry.start, end: entry.end,
      state: entry.state, precision: entry.precision, source: entry.source, simulated: entry.simulated,
    })), project.simulated),
  }
}

export function decodeProject(overview, detail) {
  const { obra, indicators, deliveries, connections, events } = overview
  return {
    id: id(obra.id), name: obra.name ?? `Obra #${obra.id}`, code: obra.code, status: obra.current_status,
    simulated: obra.simulated, coverage: obra.coverage, indicators: mapFields(indicators, counts, true),
    deliveries: (deliveries.items ?? []).map(node => ({
      id: id(node.id), stage: node.stage, name: node.name, nature: node.nature, type: node.type, status: node.status,
      scope: { current: node.current_item_count, historical: node.historically_released_image_count },
      dates: mapFields(node.dates, dateKeys, true), progress: node.current_progress, closure: node.completion_state?.trajectory_closure,
      coverage: node.coverage, itemStates: node.item_status_distribution, divergence: node.quality_alerts?.[0]?.description,
      planning: (node.planning?.items ?? []).map(entry => ({ id: id(entry.id ?? entry.number), baseline: entry.type === 'BASELINE',
        current: entry.current, forecast: entry.forecast_end, confirmedAt: entry.confirmed_at, author: entry.confirmed_by,
        reason: entry.reason, responsibility: entry.planned_responsible,
      })),
    })),
    relations: (connections.items ?? []).map(edge => ({ id: id(edge.id), origin: id(edge.origin_delivery_id), destination: id(edge.destination_delivery_id),
      destinationAvailability: edge.destination_availability === 'missing' ? 'missing' : 'available', result: edge.result, partial: edge.partial,
      divergence: edge.scope_discrepancies?.description, count: edge.distinct_image_count, records: edge.release_record_count,
      images: { ...edge.image_ids, value: edge.image_ids?.value?.map(id) ?? null }, released: edge.release_date, releases: edge.releases, simulated: edge.simulated,
    })),
    events: (events.items ?? []).map(event => ({ id: id(event.id), category: event.category, title: event.title, description: event.description,
      date: event.date, end: event.end_date, time: event.time, precision: event.precision, timezone: event.timezone,
      nature: event.temporal_nature === 'occurred' ? 'actual' : 'planned', author: event.author, source: event.source, simulated: event.simulated,
      delivery: id(event.relations?.delivery_id), image: id(event.relations?.image_id), function: event.relations?.function_id,
      confidence: event.confidence, possibleDuplicate: event.possible_duplicate,
    })),
    images: (detail?.images?.items ?? []).map(image => ({ id: id(image.id), name: image.name, category: image.category, bonus: image.is_bonus,
      stage: image.last_known_stage, divergence: image.quality_alerts?.[0]?.description, states: mapFields(image.completion_state, imageStates, true),
      memberships: (image.deliveries?.items ?? []).map(member => ({ delivery: id(member.delivery_id), scope: member.scope,
        entry: member.entry, exit: member.exit, firstDelivery: member.first_registered_delivery, planned: member.planned_delivery,
      })),
    })),
    participants: (detail?.participants?.items ?? []).flatMap(person => person.participations.map(entry => ({
      id: id(entry.id), person: id(person.collaborator_id), name: person.name, anonymized: person.anonymized, role: Object.keys(roleKeys).find(key => roleKeys[key] === entry.role) ?? entry.role,
      function: entry.function_id, delivery: id(entry.delivery_id), image: id(entry.image_id), start: entry.effective_start, end: entry.effective_end,
      plannedEnd: entry.planned_end, evidence: entry.evidence,
    }))),
    intervals: (detail?.intervals?.items ?? []).map(entry => ({ id: id(entry.id), image: id(entry.image_id), delivery: id(entry.delivery_id),
      person: id(entry.collaborator_id), function: entry.function_id, type: entry.type, start: entry.start, end: entry.end,
      state: entry.state, precision: entry.precision, source: entry.source, simulated: entry.simulated,
    })),
  }
}
