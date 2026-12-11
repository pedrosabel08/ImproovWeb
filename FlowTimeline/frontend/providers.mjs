import { decodeProject } from './contract.mjs'
import { overviewModel, deliveryDetail, imageDetail, imageModel, participantModel, eventModel } from './api-model.mjs'

export class ProviderError extends Error {
  constructor(code) {
    super({
      400: 'Confira os parâmetros informados.',
      401: 'Entre no Flow para continuar.',
      403: 'Seu perfil não tem acesso à Timeline.',
      404: 'O recurso não está disponível no contexto desta obra.',
      405: 'A operação não está disponível.',
      500: 'A API não conseguiu consultar os dados da Timeline.',
      network: 'A conexão com o Flow falhou.',
      contract: 'A resposta da API usa um contrato incompatível.',
    }[code] ?? 'O serviço da Timeline está indisponível.')
    this.name = 'ProviderError'
    this.code = code
  }

  get retryable() { return this.code === 'network' || (typeof this.code === 'number' && this.code >= 500) }
}

export class RequestSlots {
  #active = new Map()

  async run(key, request, success, failure) {
    this.cancel(key)
    const controller = new AbortController()
    this.#active.set(key, controller)
    try {
      const result = await request(controller.signal)
      if (this.#active.get(key) === controller) success(result)
    } catch (error) {
      if (this.#active.get(key) === controller && error.name !== 'AbortError') failure(error)
    } finally {
      if (this.#active.get(key) === controller) this.#active.delete(key)
    }
  }

  cancel(key) {
    this.#active.get(key)?.abort()
    this.#active.delete(key)
  }

  reset() { for (const key of this.#active.keys()) this.cancel(key) }
}

function adapt(map, value) {
  try { return map(value) } catch { throw new ProviderError('contract') }
}

export function pageFrom(data, map = value => value) {
  if (!Array.isArray(data.items) || data.items.some(row => row?.id == null)) throw new ProviderError('contract')
  return {
    items: adapt(rows => rows.map(map), data.items),
    next: data.page?.next_cursor ?? null,
    availability: data.availability ?? 'unknown',
    complete: data.complete ?? false,
    groups: data.groups ?? [],
  }
}

export function mergeRows(previous, incoming) {
  return [...new Map([...previous, ...incoming].map(row => [row.id, row])).values()]
}

export class ApiProvider {
  paged = true

  constructor(base = new URL('../api/', import.meta.url), fetcher = globalThis.fetch.bind(globalThis)) {
    this.base = base
    this.fetcher = fetcher
  }

  async request(endpoint, params, signal) {
    const url = new URL(endpoint + '.php', this.base)
    for (const [key, value] of Object.entries(params)) if (value !== '' && value != null) url.searchParams.set(key, value)
    let response
    try {
      response = await this.fetcher(url, { signal, credentials: 'same-origin', headers: { Accept: 'application/json' }, cache: 'no-store' })
    } catch (error) {
      if (error.name === 'AbortError') throw error
      throw new ProviderError('network')
    }
    if (!response.ok) throw new ProviderError(response.status)
    let envelope
    try { envelope = await response.json() } catch (error) {
      if (error.name === 'AbortError') throw error
      throw new ProviderError('contract')
    }
    if (envelope?.code === 'AUTH_REQUIRED') throw new ProviderError(401)
    if (envelope?.schema_version !== '1.0' || !envelope.data || typeof envelope.data !== 'object' || Array.isArray(envelope.data)
      || (params.obra_id != null && String(envelope.scope?.obra_id) !== String(params.obra_id))) {
      throw new ProviderError('contract')
    }
    return envelope
  }

  async works(params, signal) {
    const { data } = await this.request('obras', params, signal)
    return pageFrom(data, row => ({ id: String(row.id), name: row.name ?? 'Obra #' + row.id, code: row.code }))
  }

  async overview(id, signal) {
    const envelope = await this.request('overview', { obra_id: id }, signal)
    if (!envelope.data.obra || String(envelope.data.obra.id) !== String(id) || !envelope.data.deliveries || !envelope.data.connections || !envelope.data.events) {
      throw new ProviderError('contract')
    }
    return adapt(overviewModel, envelope)
  }

  async delivery(id, deliveryId, cursor, signal) {
    const envelope = await this.request('entrega', { obra_id: id, entrega_id: deliveryId, cursor }, signal)
    if (String(envelope.data.delivery?.id) !== String(deliveryId)) throw new ProviderError('contract')
    return adapt(deliveryDetail, envelope)
  }

  async image(id, imageId, signal) {
    const envelope = await this.request('imagem', { obra_id: id, imagem_id: imageId }, signal)
    if (String(envelope.data.image?.id) !== String(imageId)) throw new ProviderError('contract')
    return adapt(imageDetail, envelope)
  }

  async images(id, params, signal) {
    const envelope = await this.request('imagens', { obra_id: id, ...params }, signal)
    return pageFrom(envelope.data, row => imageModel(row, envelope))
  }

  async participants(id, params, signal) {
    const envelope = await this.request('participantes', { obra_id: id, ...params }, signal)
    return pageFrom(envelope.data, row => participantModel(row, envelope))
  }

  async events(id, params, signal) {
    const envelope = await this.request('acontecimentos', { obra_id: id, ...params }, signal)
    return pageFrom(envelope.data, row => eventModel(row, envelope))
  }
}

export class FixtureProvider {
  paged = false

  constructor(fixtures) {
    this.projects = fixtures.map(({ overview, detail }) => decodeProject(overview, detail))
  }

  async works({ q = '' } = {}, signal) {
    signal?.throwIfAborted()
    const query = q.toLocaleLowerCase('pt-BR')
    const items = this.projects.filter(project => [project.id, project.code, project.name].some(value => String(value ?? '').toLocaleLowerCase('pt-BR').includes(query)))
    return pageFrom({ availability: 'available', complete: true, items })
  }

  async overview(id, signal) {
    signal?.throwIfAborted()
    const project = this.projects.find(entry => entry.id === String(id))
    if (!project) throw new ProviderError(404)
    return project
  }
}

export async function allPages(query, params, signal) {
  let cursor
  let items = []
  const seen = new Set()
  do {
    const page = await query({ ...params, limit: 200, cursor }, signal)
    items = mergeRows(items, page.items)
    cursor = page.next
    if (cursor && seen.has(cursor)) throw new ProviderError('contract')
    if (cursor) seen.add(cursor)
    signal?.throwIfAborted()
  } while (cursor)
  return items
}
