import { anchor, categories, dayOf, fieldDay, val } from './model.mjs'
import { roles } from './api-model.mjs'

export const emptyFilters = () => ({ query: '', stage: '', status: '', from: '', to: '', delivery: '', image: '', category: '', fn: '', person: '', role: '', nature: '', event: '', block: '', bonus: '', divergence: '' })
export const filterNames = { query: 'Busca', stage: 'Etapa', status: 'Status da entrega', from: 'A partir de', to: 'Até',
  delivery: 'Entrega', image: 'Imagem', category: 'Categoria da imagem', fn: 'Função', person: 'Colaborador', role: 'Papel',
  nature: 'Natureza', event: 'Acontecimento', block: 'Impedimentos', bonus: 'Imagens bônus', divergence: 'Divergências', }
export const tabs = { timeline: ['Timeline', 'timeline'], deliveries: ['Entregas', 'deliveries'], images: ['Imagens', 'images'], team: ['Equipe', 'team'] }
export const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
export const matches = (search, ...values) => !search || values.some(value => normalize(value).includes(normalize(search)))
export function createState() {
  return { view: 'timeline', filters: emptyFilters(), compare: new Set(), hiddenCategories: new Set(), selection: null,
    panel: false, panelTab: 'summary', historyFilters: { category: '', image: '', fn: '' }, fullTrace: false,
    grouping: 'person', sort: { field: 'id', direction: 1 }, image: null, participant: null, density: null,
    scale: 'week', fitted: true, fitWhole: false, map: false, scroll: { left: 0, top: 0 }, filterPanel: false, layers: false,
  }
}

export function filterOptions(project) {
  const options = entries => [...new Set(entries.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })).map(value => [value, value])
  return {
    stage: options([...project.deliveries.map(node => node.stage), ...project.images.map(image => val(image.stage))]),
    status: options(project.deliveries.map(node => val(node.status))),
    delivery: project.deliveries.map(node => [node.id, `${node.stage} #${node.id}`]),
    image: project.images.map(image => [image.id, `${image.name ?? 'Imagem'} #${image.id}`]),
    category: options(project.images.map(image => val(image.category))),
    fn: options([...project.participants.map(entry => entry.function), ...project.intervals.map(entry => entry.function), ...project.events.map(entry => entry.function)]),
    person: [...new Map(project.participants.map(entry => [entry.person, entry.name]))],
    nature: options(project.deliveries.map(node => val(node.nature))),
    event: (project.source === 'flow' ? Object.keys(categories).filter(id => !['execution', 'other'].includes(id)) : [...new Set(project.events.map(event => event.category))]).map(id => [id, categories[id][0]]),
    role: Object.entries(roles),
    block: [['yes', 'Com impedimento registrado']], bonus: [['yes', 'Somente bônus'], ['no', 'Somente escopo regular']],
    divergence: [['yes', 'Com divergência registrada']],
  }
}

export function filtered(project, filters, hiddenCategories) {
  const f = filters
  const hasDates = Boolean(f.from || f.to)
  const after = dayOf(f.from) ?? -Infinity
  const before = dayOf(f.to) ?? Infinity
  if (after > before) return { deliveries: [], images: [], participants: [], relations: [], events: [] }
  const dateAllowed = (day, end = day) => day != null && (end ?? day) >= after && day <= before
  const people = project.participants.filter(entry => (!f.fn || entry.function === f.fn) && (!f.person || entry.person === f.person))
  const functions = f.fn && !f.person ? [...people, ...project.intervals.filter(entry => entry.function === f.fn), ...project.events.filter(entry => entry.function === f.fn)] : people
  const eventSubset = project.events.filter(event => (!f.event || event.category === f.event) && (!f.block || event.category === 'block') &&
    (!f.fn || !event.function || event.function === f.fn) && (!hasDates || dateAllowed(fieldDay(event.date), fieldDay(event.end))))
  const imageMatches = project.images.filter(image => (!f.image || image.id === f.image) && (!f.category || val(image.category) === f.category) &&
    (!f.bonus || val(image.bonus) === (f.bonus === 'yes')) && (!f.delivery || image.memberships.some(member => member.delivery === f.delivery)) &&
    (!(f.fn || f.person) || functions.some(entry => entry.image === image.id)))
  const imageConstraint = f.image || f.category || f.bonus
  const deliveryIdsFor = images => new Set(images.flatMap(image => [...image.memberships.map(member => member.delivery),
    ...project.relations.filter(edge => val(edge.images)?.includes(image.id)).flatMap(edge => [edge.origin, edge.destination])]))
  const imageDeliveries = imageConstraint ? deliveryIdsFor(imageMatches) : null
  const queryImages = f.query ? imageMatches.filter(image => matches(f.query, image.id, image.name)) : []
  const queryImageDeliveries = deliveryIdsFor(queryImages)
  const queryPeople = f.query ? people.filter(entry => matches(f.query, entry.name, entry.function, entry.role)) : []
  const baseDeliveries = project.deliveries.filter(node => (!f.stage || node.stage === f.stage) && (!f.status || val(node.status) === f.status) &&
    (!f.delivery || node.id === f.delivery) && (!f.nature || val(node.nature) === f.nature) &&
    (!hasDates || Object.values(node.dates).some(field => dateAllowed(fieldDay(field))) || node.planning.some(version => dateAllowed(fieldDay(version.forecast))) ||
      dateAllowed(anchor(node)?.day, Math.max(...Object.values(node.dates).map(fieldDay).filter(day => day != null)))) &&
    (!imageConstraint || imageDeliveries.has(node.id)) && (!(f.fn || f.person) || functions.some(entry => entry.delivery === node.id)) &&
    (!(f.event || f.block) || eventSubset.some(event => event.delivery === node.id)) &&
    (!f.divergence || node.divergence || project.relations.some(edge => edge.divergence && [edge.origin, edge.destination].includes(node.id)) ||
      project.images.some(image => image.divergence && image.memberships.some(member => member.delivery === node.id))))
  const deliveries = baseDeliveries.filter(node => matches(f.query, node.id, node.stage, node.name, val(node.status), `${node.stage} #${node.id}`) ||
    queryImageDeliveries.has(node.id) || queryPeople.some(entry => entry.delivery === node.id))
  const baseIds = new Set(baseDeliveries.map(node => node.id))
  const ids = new Set(deliveries.map(node => node.id))
  const deliveryConstraint = f.status || f.nature || f.delivery || f.event || f.block || hasDates
  const images = imageMatches.filter(image => (!f.stage || val(image.stage) === f.stage) &&
    (!f.divergence || image.divergence) && (!deliveryConstraint || image.memberships.some(member => baseIds.has(member.delivery)) || eventSubset.some(event => event.image === image.id)) &&
    (matches(f.query, image.id, image.name) || image.memberships.some(member => ids.has(member.delivery))))
  const participants = people.filter(entry => ids.has(entry.delivery) && (!imageConstraint || images.some(image => image.id === entry.image)))
  const relations = project.relations.filter(edge => ((ids.has(edge.origin) && (edge.destinationAvailability === 'missing' || ids.has(edge.destination))) ||
    (edge.originAvailability === 'missing' && ids.has(edge.destination))) &&
    (!imageConstraint || imageMatches.some(image => val(edge.images)?.includes(image.id))))
  const events = eventSubset.filter(event => !hiddenCategories.has(event.category) && (!f.delivery || event.delivery === f.delivery) &&
    (!imageConstraint || imageMatches.some(image => image.id === event.image)) && (!f.divergence || event.divergence || ids.has(event.delivery)) &&
    (!(f.stage || f.status || f.nature || f.person || f.fn) || ids.has(event.delivery)) &&
    (matches(f.query, event.title, event.description, event.delivery, event.image) || ids.has(event.delivery)))
  return { deliveries, images, participants, relations, events }
}
