import assert from 'node:assert/strict'
import test from 'node:test'
import { fixtures } from '../fixtures/projects.mjs'
import { decodeProject } from '../frontend/contract.mjs'
import { anchor, dateRange, dayOf, projectMetrics, trace, val } from '../frontend/model.mjs'
import { dateLayout, groupEvents, makeTicks, openingRange, undatedLayout } from '../frontend/layout.mjs'
import { edgeLayout } from '../frontend/edge-layout.mjs'
import { emptyFilters, filtered } from '../frontend/state.mjs'

const projects = new Map(fixtures.map(({ overview, detail }) => [overview.obra.id, decodeProject(overview, detail)]))

test('obra #116 conserva a convergência, a divergência individual e as semânticas de conclusão', () => {
  const project = projects.get('116')
  assert.equal(project.relations.length, 9)
  assert.deepEqual(project.relations.filter(edge => edge.destination === '405').map(edge => edge.origin), ['353', '368'])
  const node = project.deliveries.find(entry => entry.id === '353')
  assert.equal(val(node.scope.current), 19)
  assert.equal(val(node.scope.historical), 20)
  assert.equal(val(node.dates.completionRecorded), '2026-12-07')
  assert.equal(val(node.dates.integralCompletion), null)
  assert.equal(node.planning.length, 5)
  assert.equal(node.planning.some(version => val(version.confirmedAt) !== null), false)
  assert.deepEqual(val(node.coverage), { covered: 11, total: 19, universe: 'itens atuais' })
  const imageEdges = trace(project, { type: 'image', id: '3151' }, true).edges
  assert.deepEqual([...imageEdges], ['293-353'])
  assert.equal(project.relations.some(edge => edge.destination === '357'), false)
  assert.deepEqual(val(project.deliveries.find(entry => entry.id === '406').progress), { delivered: 1, total: 11 })
})

test('obras #85 e #133 preservam ciclos, datas e escopos', () => {
  const project = projects.get('85')
  assert.equal(project.deliveries.length, 4)
  assert.equal(project.relations.length, 0)
  const partial = project.deliveries.find(entry => entry.id === '137')
  assert.equal(val(partial.status), 'Parcial')
  assert.equal(val(partial.itemStates[0]).count, 18)
  assert.equal(val(partial.dates.integralCompletion), null)
  assert.equal(anchor(partial).key, 'received')
  const third = projects.get('133')
  assert.equal(val(third.relations[0].released), '2026-12-02')
  assert.equal(val(third.images[0].states.closure), null)
  assert.equal(val(third.images[0].states.feedback), 'Retorno aberto')
  assert.equal(third.events.filter(event => event.id === '3292-approval').length, 1)
  assert.match(third.events.find(event => event.id === '3292-rendered').description, /4\.000 × 5\.000/)
})

test('autorreferência e ciclo finito mantêm contagem de registros separada', () => {
  const project = projects.get('demo')
  const self = project.relations.find(edge => edge.origin === edge.destination)
  assert.equal(val(self.records), 2)
  assert.equal(val(self.count), 1)
  const withCycle = { ...project, relations: [...project.relations, { id: 'cycle', origin: '215', destination: '210' }] }
  const paths = trace(withCycle, { type: 'delivery', id: '210' }, true)
  assert.equal(paths.edges.has(self.id), true)
  assert.equal(paths.edges.has('cycle'), true)
  assert.equal(project.relations.find(edge => edge.destination === '219').destinationAvailability, 'missing')
})

test('filtros respeitam evidência, período e indicadores globais', () => {
  const project = projects.get('demo')
  const metrics = projectMetrics(project)
  const filters = { ...emptyFilters(), image: '4107', stage: 'R02' }
  const subset = filtered(project, filters, new Set())
  assert.deepEqual(subset.deliveries.map(node => node.id), ['214'])
  assert.deepEqual(subset.relations.map(edge => edge.id), ['214-214'])
  const category = filtered(project, { ...emptyFilters(), event: 'block' }, new Set())
  assert.deepEqual(category.deliveries.map(node => node.id), ['211'])
  assert.equal(filtered(project, { ...emptyFilters(), from: '2026-12-01', to: '2026-11-05' }, new Set()).events.length, 0)
  assert.deepEqual(projectMetrics(project), metrics)
  assert.equal(dayOf('2026-02-30'), null)
  assert.equal(dayOf('0000-00-00'), null)
  assert.equal(anchor({ dates: { created: { value: '2026-10-28', availability: 'available' } } }), null)
})

for (const size of [10, 30, 60]) test(`layout sem sobreposição de nós para ${size} entregas`, () => {
  const project = projects.get(`volume-${size}`)
  assert.equal(project.images.length, size * 4)
  for (const density of [2.4, 12, 84]) {
    const layout = dateLayout(project.deliveries, project.relations, dateRange(project), density, 1360)
    const nodes = [...layout.nodes.values()]
    assert.equal(nodes.length, size)
    for (const [index, node] of nodes.entries()) {
      assert.equal(node.anchorX, layout.x(node.position.day))
      assert.ok(Math.abs(node.left - node.anchorX) <= 54)
      for (const marker of node.markers) assert.equal(marker.x, layout.x(marker.day))
      for (const other of nodes.slice(index + 1)) if (other.row === node.row) assert.ok(node.left + node.width <= other.left)
    }
  }
})

test('posicionamento topológico admite vínculos com e sem datas', () => {
  const project = projects.get('116')
  const dated = new Set(project.deliveries.filter(node => anchor(node)).map(node => node.id))
  const undated = undatedLayout(project.deliveries, project.relations, dated)
  assert.ok(undated.nodes.get('293').proxy)
  assert.equal(undated.nodes.get('368').position, null)
  const groups = groupEvents(projects.get('demo').events, day => day * 10, 10)
  assert.ok(groups.groups.some(group => group.events.length > 1))
  assert.ok(groups.groups.some(group => group.right != null))
})

test('agrupamento contém a altura e conserva inícios e registros em diferentes escalas', () => {
  const events = Array.from({ length: 90 }, (_, index) => ({ id: index, title: 'Registro operacional',
    category: ['execution', 'block', 'hold', 'files', 'release'][index % 5],
    date: { value: '2026-12-01', availability: 'available' },
    end: { value: '2026-12-08', availability: 'available' } }))
  for (const [width, density, limit] of [[390, 2.4, 3], [1440, 84, 4]]) {
    const { groups, lanes } = groupEvents(events, day => (day - dayOf('2026-12-01')) * density + 20, density, width)
    assert.ok(lanes <= limit)
    assert.deepEqual(groups.flatMap(group => group.events.map(event => event.id)).sort((a, b) => a - b), events.map(event => event.id))
    assert.ok(groups.every(group => group.left === 20 && group.right == null))
  }
})

test('enquadramento de abertura mantém a escala linear quando há uma data muito distante', () => {
  const project = projects.get('116')
  const range = { min: dayOf('2013-02-01'), max: dayOf('2050-02-01') }
  const focus = openingRange(range, project.deliveries, project.events)
  assert.ok(focus.min > range.min && focus.max < range.max)
  assert.ok(project.deliveries.map(anchor).filter(Boolean).every(({ day }) => day >= focus.min && day <= focus.max))
  assert.ok(makeTicks({ min: dayOf('9999-12-10'), max: dayOf('9999-12-31') }, 'month', 8).months.length)
})

test('rota contorna card intermediário e preserva direção, laço e ponta histórica ausente', () => {
  const layout = { width: 750, height: 210, nodes: new Map([
    ['1', { left: 28, top: 28, width: 164 }], ['middle', { left: 268, top: 28, width: 164 }], ['2', { left: 510, top: 28, width: 164 }],
  ]) }
  const edges = [{ id: 'direct', origin: '1', destination: '2' }, { id: 'self', origin: '2', destination: '2' },
    { id: 'missing', origin: '2', destination: '3', destinationAvailability: 'missing' },
    { id: 'missing-origin', origin: '3', destination: '1', originAvailability: 'missing' }]
  const routes = edgeLayout(edges, layout, new Map(edges.map(edge => [edge.id, 26])))
  assert.equal(routes.size, 4)
  const points = routes.get('direct').points
  assert.ok(points[0].x < points.at(-1).x)
  assert.ok(points.slice(1).every((point, index) => {
    const previous = points[index]
    return !(Math.max(point.x, previous.x) > 268 && Math.min(point.x, previous.x) < 432 &&
      Math.max(point.y, previous.y) > 28 && Math.min(point.y, previous.y) < 104)
  }))
  assert.match(routes.get('self').path, / Q /)
  assert.equal(routes.get('missing').points[0].x, 674)
  assert.equal(routes.get('missing-origin').points.at(-1).x, 28)
})
