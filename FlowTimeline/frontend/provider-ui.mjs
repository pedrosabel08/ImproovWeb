import { blank, button, dateField, esc } from './ui.mjs'
import { ProviderError } from './providers.mjs'

export function requestStatus(entry, key, empty = '') {
  if (entry?.error) {
    const error = entry.error instanceof ProviderError ? entry.error : new ProviderError('contract')
    return `<div class="request-status" role="alert"><span>${esc(error.message)}</span>${error.retryable ? button('retry-data', 'Tentar novamente', 'refresh', { value: key }) : error.code === 401 ? '<a href="../index.html">Entrar no Flow</a>' : ''}</div>`
  }
  if (entry?.loading) return '<p class="request-status" role="status">Carregando dados…</p>'
  if (entry?.next) return `<div class="request-status">${button('more-data', 'Carregar mais', 'down', { value: key })}</div>`
  if (entry?.availability === 'unknown') return '<p class="request-status">Fonte indisponível para este contexto.</p>'
  return empty
}

export function evidenceList(row) {
  if (!row?.evidenceRefs?.length) return ''
  return `<details class="trace-evidence"><summary>Evidências</summary><ul>${row.evidenceRefs.map(ref => {
    const evidence = row.evidence?.[ref]
    return `<li>${esc(evidence ? evidence.source + ' #' + evidence.record_id : ref)}</li>`
  }).join('')}</ul></details>`
}

const fields = {
  functions: [['Função', 'nome_funcao'], ['Estado', 'status'], ['Prazo', 'prazo']],
  planning: [['Versão', 'versao_id'], ['Responsável', 'person_name'], ['Prazo previsto', 'fim_planejado']],
  approvals: [['Estado anterior', 'status_anterior'], ['Estado registrado', 'status_novo'], ['Data', 'data_aprovacao']],
  obstacles: [['Estado', 'status'], ['Abertura', 'criado_em'], ['Resolução', 'resolvido_em'], ['Confirmação', 'confirmada_em']],
  renders: [['Estado', 'status'], ['Tentativa aprovada', 'approved_attempt_id'], ['Data registrada', 'data']],
  attempts: [['Estado', 'status'], ['Início', 'iniciado_em'], ['Conclusão registrada', 'concluido_em'], ['Resolução', 'resolution']],
  postproduction: [['Estado registrado', 'status_pos'], ['Render', 'render_id'], ['Data registrada', 'data_pos']],
  preparations: [['Estado', 'estado'], ['Entrega', 'entrega_id'], ['Data registrada', 'criado_em']],
  reviews: [['Estado do lote', 'status'], ['Rodada', 'review_round'], ['Entrada', 'entered_rvw_at'], ['Saída', 'left_rvw_at']],
}

export function recordSection(title, section, kind) {
  if (!section) return ''
  if (section.availability !== 'available') return `<h4>${esc(title)}</h4>${blank('Fonte indisponível para este contexto')}`
  return `<details class="trace-evidence"><summary>${esc(title)} · ${section.items.length}</summary>${section.items.length
    ? `<ul class="record-list">${section.items.map(row => `<li class="record-item"><span><b>#${esc(row.id)}</b><small>${fields[kind].flatMap(([label, key]) => {
      const raw = row[key]
      if (raw == null) return []
      if (key === 'resolution') return raw.value ? [esc('Resolução ' + raw.value.width + ' × ' + raw.value.height)] : []
      return [esc(label + ' ' + raw)]
    }).join(' · ')}</small></span></li>`).join('')}</ul>` : '<p class="muted">Consulta sem registros.</p>'}</details>`
}

export function releaseDate(release) {
  return release.released ? dateField(release.released) : esc(release.date?.split('-').reverse().join('/') ?? '—')
}
