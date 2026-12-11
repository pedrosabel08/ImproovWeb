import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiProvider, FixtureProvider, RequestSlots, allPages } from '../frontend/providers.mjs'
import { dayOf, projectMetrics } from '../frontend/model.mjs'
import { participantModel, eventModel, imageParams, peopleParams } from '../frontend/api-model.mjs'
import { fixtures } from '../fixtures/projects.mjs'

const wrap = (data, obra_id = 116) => ({ schema_version: '1.0', scope: { obra_id }, data })
const cell = value => ({ availability: value === null ? 'unknown' : 'available', value, confidence: 'confirmed' })

test('API scope, filters, pagination and same-origin session', async () => {
  const provider = new ApiProvider(undefined, async (url, options) => {
    assert.equal(url.pathname.split('/').at(-1), 'imagens.php')
    assert.equal(url.searchParams.get('obra_id'), '116')
    assert.equal(url.searchParams.get('bonus'), '0')
    assert.equal(url.searchParams.get('cursor'), '5')
    assert.equal(options.credentials, 'same-origin')
    return Response.json(wrap({ items: [{ id: 6, membership: 'historical_only' }], page: { next_cursor: '6' }, availability: 'available' }))
  })
  assert.deepEqual(await provider.images('116', { bonus: 0, cursor: '5' }).then(page => [page.items[0].id, page.items[0].membership, page.next]), ['6', 'historical_only', '6'])
  assert.equal(imageParams({ query: '', bonus: 'no' }).bonus, 0)
  assert.equal(peopleParams({ query: '', role: 'planned_responsible' }, 'function').agrupar, 'function_id')
})

test('overview adapts relationships, evidence and unknown global metrics', async () => {
  const provider = new ApiProvider(undefined, async () => Response.json(wrap({
    obra: { id: 116, name: 'Obra', current_status: cell(0) },
    deliveries: { items: [{ id: 353, stage: 'R01', dates: { received: cell('2026-12-01 23:59:59') } }] },
    connections: { items: [{ id: 'release', origin_delivery_id: 293, destination_delivery_id: 355,
      destination_availability: 'missing', distinct_image_count: cell(1), release_record_count: cell(2), image_ids: cell([3151]),
      evidence_refs: ['pre_alt_liberacao_itens:1'] }] },
    events: { items: [] }, intervals: { items: [{ id: 'cycle:9', type: 'operational_cycle', state: 'unknown',
      start: cell('2026-12-01 16:00:00'), end: cell('2026-12-01 15:00:00') }] },
    indicators: { delivery_count: cell(12), current_image_count: cell(null) },
  })))
  const project = await provider.overview('116')
  assert.equal(project.relations[0].destinationAvailability, 'missing')
  assert.deepEqual(project.relations[0].images.value, ['3151'])
  assert.equal(project.relations[0].records.value, 2)
  assert.deepEqual(project.relations[0].evidenceRefs, ['pre_alt_liberacao_itens:1'])
  assert.equal(project.deliveries[0].dates.received.value, '2026-12-01 23:59:59')
  assert.equal(project.intervals[0].end.value, '2026-12-01 15:00:00')
  assert.equal(project.events.find(event => event.id === 'interval:cycle:9').end, null)
  assert.equal(dayOf(project.deliveries[0].dates.received.value), dayOf('2026-12-01'))
  assert.equal(dayOf('0000-00-00'), null)
  assert.equal(dayOf('2026-02-31'), null)
  assert.deepEqual(projectMetrics(project).map(([label, value]) => [label, value]), [['Entregas', 12]])
})

test('404, authentication, bad contracts and unavailable network never read fixtures', async () => {
  for (const status of [400, 401, 403, 404, 405, 500]) {
    const provider = new ApiProvider(undefined, async () => new Response('sensitive internal text', { status }))
    await assert.rejects(provider.overview('116'), error => error.code === status && !error.message.includes('sensitive'))
  }
  for (const [body, code] of [[{ code: 'AUTH_REQUIRED' }, 401], [{ ...wrap({}), schema_version: '2.0' }, 'contract'], [wrap({}, 133), 'contract']]) {
    await assert.rejects(new ApiProvider(undefined, async () => Response.json(body)).overview('116'), error => error.code === code)
  }
  await assert.rejects(new ApiProvider(undefined, async () => { throw new TypeError() }).overview('116'), error => error.code === 'network')
  await assert.rejects(new ApiProvider(undefined, async () => Response.json(wrap({ items: {} }))).images('116', {}), error => error.code === 'contract')
  const demo = new FixtureProvider(fixtures)
  assert.equal((await demo.overview('demo')).simulated, true)
  await assert.rejects(demo.overview('unknown'), error => error.code === 404)
})

test('stale response cannot update the selected work even if fetch ignores abort', async () => {
  const requests = new RequestSlots()
  let finish
  let signal
  const updates = []
  const first = requests.run('overview', current => {
    signal = current
    return new Promise(resolve => { finish = resolve })
  }, result => updates.push(result), assert.fail)
  await requests.run('overview', async () => '133', result => updates.push(result), assert.fail)
  assert.equal(signal.aborted, true)
  finish('116')
  await first
  assert.deepEqual(updates, ['133'])
})

test('scoped filter traversal follows every cursor and deduplicates stable IDs', async () => {
  const visited = []
  const result = await allPages(async params => {
    visited.push(params)
    return params.cursor ? { items: [{ id: '2' }, { id: '3' }], next: null } : { items: [{ id: '1' }, { id: '2' }], next: 'b' }
  }, { entrega_id: '353' })
  assert.deepEqual(result.map(row => row.id), ['1', '2', '3'])
  assert.equal(visited[1].entrega_id, '353')
  assert.equal(visited[1].cursor, 'b')
  await assert.rejects(allPages(async () => ({ items: [], next: 'b' }), {}), error => error.code === 'contract')
})

test('historical participants and event lack of timezone stay explicit', () => {
  const event = eventModel({ id: 'event:1', category: 'operations', date: cell('2026-10-28'),
    time: '22:30:00', temporal_nature: 'unknown', relations: { obra_id: 116 }, timezone: null })
  const entry = participantModel({ id: 'role:9', collaborator_id: 42, role: 'planned_responsible', delivery_id: null })
  assert.equal(event.nature, 'unknown')
  assert.equal(event.timezone, null)
  assert.equal(entry.name, '#42')
  assert.equal(entry.delivery, null)
  assert.equal(entry.role, 'Responsável planejado')
  assert.equal(entry.roleEvidence.value, entry.role)
})
