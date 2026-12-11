import { allPages, mergeRows, RequestSlots } from './providers.mjs'
import { eventParams, imageParams, peopleParams } from './api-model.mjs'

const resource = () => ({ items: [], next: null, loading: false, error: null, ready: false, availability: 'not_loaded' })

// Slots are scoped to the displayed work. Cursor pages never outlive their query.
export class DataState {
  requests = new RequestSlots()
  pages = {}
  work = null

  constructor(provider, changed) {
    this.provider = provider
    this.changed = changed
  }

  reset(id = null) {
    this.requests.reset()
    this.pages = {}
    this.work = id
  }

  state(key) { return this.pages[key] ?? resource() }

  clear(key) {
    this.requests.cancel(key)
    delete this.pages[key]
  }

  load(key, signature, fetchPage, append = false, force = false) {
    const current = this.state(key)
    if (append && (current.loading || !current.next || current.signature !== signature)) return
    if (!append && !force && current.signature === signature && (current.ready || current.loading) && !current.error) return
    const next = { ...(append ? current : resource()), signature, loading: true, error: null }
    this.pages[key] = next
    this.changed(key, false)
    return this.requests.run(key, signal => fetchPage(append ? current.next : null, signal), result => {
      const rows = result.items ? (append ? mergeRows(current.items, result.items) : result.items) : []
      this.pages[key] = { ...next, ...result, items: rows, loading: false, ready: true }
      this.changed(key, true)
    }, error => {
      this.pages[key] = { ...next, loading: false, error }
      this.changed(key, false)
    })
  }

  list(view, filters, grouping, append, force) {
    const method = view === 'team' ? 'participants' : 'images'
    const params = view === 'team' ? peopleParams(filters, grouping) : imageParams(filters)
    return this.load(view, JSON.stringify(params), (cursor, signal) => this.provider[method](this.work, { ...params, cursor }, signal), append, force)
  }

  delivery(id, append = false, force = false) {
    return this.load('delivery:' + id, id, async (cursor, signal) => {
      const data = await this.provider.delivery(this.work, id, cursor, signal)
      return { ...data, availability: data.itemAvailability }
    }, append, force)
  }

  image(id, force = false) {
    return this.load('image:' + id, id, async (_, signal) => ({ detail: await this.provider.image(this.work, id, signal) }), false, force)
  }

  history(key, params, append, force) {
    return this.load(key, JSON.stringify(params), (cursor, signal) => this.provider.events(this.work, { ...params, cursor }, signal), append, force)
  }

  participant(id, force = false) {
    return this.load('person:' + id, id, async (_, signal) => ({
      items: await allPages((params, nextSignal) => this.provider.participants(this.work, params, nextSignal),
        { colaborador_id: id }, signal),
    }), false, force)
  }

  graphFilters(filters, force = false) {
    const hasQuery = !!filters.query.trim()
    const useImages = hasQuery || !!(filters.image || filters.category || filters.bonus)
    const usePeople = hasQuery || !!(filters.person || filters.fn)
    const useEvents = hasQuery || !!(filters.event || filters.block || filters.from || filters.to || filters.fn)
    const validPeriod = !(filters.from && filters.to && filters.from > filters.to)
    const imageQuery = imageParams({ ...filters, stage: '' })
    const peopleQuery = peopleParams(filters, 'person')
    const eventQuery = eventParams(filters)
    const signature = JSON.stringify([imageQuery, peopleQuery, eventQuery, validPeriod])
    if ((!useImages && !usePeople && !useEvents) || !validPeriod) {
      this.requests.cancel('graph')
      delete this.pages.graph
      return
    }
    return this.load('graph', signature, async (_, signal) => {
      const work = this.work
      const query = (method, params) => allPages((page, pageSignal) => this.provider[method](work, page, pageSignal), params, signal)
      const [images, participants, events] = await Promise.all([
        useImages ? query('images', imageQuery) : undefined,
        usePeople ? query('participants', peopleQuery) : undefined,
        useEvents ? query('events', eventQuery) : undefined,
      ])
      return { data: { images, participants, events } }
    }, false, force)
  }
}
