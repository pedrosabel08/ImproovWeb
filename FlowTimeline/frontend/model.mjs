export const DAY = 86_400_000
export const val = field => field?.availability === 'available' ? field.value : null
export const states = { unknown: 'Desconhecido', not_applicable: 'Não aplicável', not_loaded: 'Não carregado' }
export const confidence = { confirmed: 'Confirmado', derived: 'Derivado', partial: 'Parcial', divergent: 'Divergente' }
export const dateLabels = {
  created: 'Criação registrada', received: 'Recebimento', productionRelease: 'Liberação da produção', incomingItemRelease: 'Liberação histórica de item', plannedStart: 'Início planejado',
  effectiveStart: 'Início comprovado', deadline: 'Prazo registrado', baseline: 'Planejamento inicial',
  forecast: 'Previsão vigente', recordedDelivery: 'Primeiro envio registrado', completionRecorded: 'Conclusão registrada',
  integralCompletion: 'Conclusão integral',
}
export const categories = {
  files: ['Recebimento', '#65b6fb'], materials: ['Materiais', '#6aacc6'], release: ['Liberação', '#47d4ae'],
  feedback: ['Retorno', '#b5a4ff'], scope: ['Escopo', '#bb8be9'], delivery: ['Entrega', '#48d4a5'],
  block: ['Impedimento', '#f1a966'], hold: ['Suspensão / HOLD', '#eb927b'], resume: ['Retomada', '#57cdbc'],
  contract: ['Contrato / adendo', '#9caec8'], manual: ['Registro manual', '#a8b3c6'], replan: ['Replanejamento', '#e4ba69'],
  approval: ['Aprovação', '#a29bff'], render: ['Renderização', '#79b9ff'], post: ['Pós-produção', '#55c4cf'],
  execution: ['Execução registrada', '#67a3ee'], operations: ['Movimentação operacional', '#67a3ee'], other: ['Outros registros', '#a8b3c6'],
}
const stageColors = { P00: '#a3aebd', R00: '#62afff', R01: '#a996ff', R02: '#edae64', EF: '#60d8ac' }
export function stageColor(stage) {
  if (stageColors[stage]) return stageColors[stage]
  const palette = ['#e6a3cd', '#76c5db', '#b0c777', '#ed998e', '#a9a6ea']
  return palette[(Number(stage?.replace(/^R/, '')) || 0) % palette.length]
}
export function statusTone(status) {
  if (/atraso|cancelada/i.test(status)) return 'bad'
  if (/\bno prazo\b|antecipada|comprovado/i.test(status) && !/desconhecido/i.test(status)) return 'good'
  if (/parcial|aguardando/i.test(status)) return 'warn'
  if (/andamento/i.test(status)) return 'info'
  return 'quiet'
}
export const numeric = new Intl.NumberFormat('pt-BR')
export const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
export const shortDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'UTC' })
export const fullDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
export const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })
export const currentDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())
export function dayOf(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:[ T](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?)?$/.test(date) || date.startsWith('0000')) return null
  const calendarDay = date.slice(0, 10)
  const timestamp = Date.parse(`${calendarDay}T00:00:00Z`)
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === calendarDay ? timestamp / DAY : null
}
export const fieldDay = field => dayOf(val(field))
export const dateText = (day, formatter = fullDate) => day == null ? '—' : formatter.format(day * DAY).replace('.', '')
export const fieldDate = (field, formatter) => dateText(fieldDay(field), formatter)
export function periodText(range) {
  if (!range) return 'Período desconhecido'
  const startYear = new Date(range.min * DAY).getUTCFullYear()
  const endYear = new Date(range.max * DAY).getUTCFullYear()
  return startYear === endYear ? `${dateText(range.min, shortDate)} a ${dateText(range.max, shortDate)} de ${endYear}` : `${dateText(range.min)} a ${dateText(range.max)}`
}

export function deliveryDates(node) {
  const baseline = node.planning.find(v => v.baseline)
  const current = node.planning.find(v => v.current)
  return { ...node.dates, baseline: baseline?.forecast ?? node.dates.baseline, forecast: current && !current.baseline ? current.forecast : node.dates.forecast }
}

export function anchor(node) {
  for (const key of ['effectiveStart', 'productionRelease', 'received', 'incomingItemRelease', 'recordedDelivery', 'integralCompletion', 'completionRecorded', 'plannedStart', 'deadline']) {
    const day = fieldDay(node.dates[key])
    if (day != null) return { day, key }
  }
  return null
}

export function dateRange(project) {
  const dates = [
    ...Object.values(project.milestones ?? {}),
    ...project.deliveries.flatMap(node => [...Object.values(node.dates), ...node.planning.flatMap(v => [v.forecast, v.confirmedAt])]),
    ...project.events.flatMap(event => [event.date, event.end]), ...project.relations.map(edge => edge.released),
    ...project.intervals.flatMap(interval => [interval.start, interval.end]),
  ].map(fieldDay).filter(day => day != null)
  let min = Infinity
  let max = -Infinity
  for (const day of dates) { min = Math.min(min, day); max = Math.max(max, day) }
  return dates.length ? { min, max } : null
}

export function projectMetrics(project) {
  const { indicators, deliveries, relations, participants } = project
  if (project.source === 'flow') {
    return [
      ['Entregas', 'delivery_count', 'Entregas da obra', 'deliveries'],
      ['Imagens no escopo', 'current_image_count', 'Escopo atual da obra', 'images'],
      ['Imagens bônus', 'bonus_image_count', 'Imagens bônus no escopo atual', 'bonus'],
      ['Janela registrada', 'chronological_days', 'Janela de marcos registrados', 'calendar', ' dias'],
      ['Dias úteis', 'business_days_current_calendar', 'Cálculo gerencial pelo calendário atual do Flow', 'calendar', ' dias'],
      ['Participantes', 'participant_count', 'Participações identificadas no planejamento e nos ciclos', 'team'],
      ['Replanejamentos', 'replanning_count', 'Versões de replanejamento registradas', 'replan'],
      ['Impedimentos', 'impediment_count', 'Impedimentos registrados nas funções da obra', 'warn'],
      ['Com entrega registrada', 'deliveries_with_registered_delivery', 'Entregas com registro de envio', 'check'],
      ['Liberações', 'release_count', 'Ocorrências de liberação registradas', 'branch'],
    ].flatMap(([label, key, help, glyph, suffix]) => {
      const indicator = indicators?.[key]
      const value = val(indicator)
      return typeof value === 'number' && Number.isFinite(value)
        ? [[label, value, [help, confidence[indicator.confidence], indicator.source].filter(Boolean).join(' · '), glyph, suffix]] : []
    })
  }
  const range = dateRange(project)
  const observed = new Set(participants.filter(entry => ['Executor comprovado', 'Responsável pela conclusão', 'Participante de aprovação'].includes(entry.role)).map(entry => entry.person))
  let weekdays = null
  if (project.simulated && range) {
    weekdays = 0
    for (let day = range.min; day < range.max; day++) {
      const weekday = new Date(day * DAY).getUTCDay()
      if (weekday > 0 && weekday < 6) weekdays++
    }
  }
  return [
    ['Entregas', val(indicators.deliveryCount) ?? deliveries.length, val(indicators.deliveryCount) != null ? 'Entregas observadas na homologação. A visualização exibe uma amostra.' : 'Entregas presentes nesta fixture', 'deliveries'],
    ['Imagens no escopo', val(indicators.currentImages), 'Escopo atual da obra', 'images'],
    ['Imagens bônus', val(indicators.bonus), 'Imagens bônus no escopo atual', 'bonus'],
    ['Janela registrada', range ? range.max - range.min : null, 'Dias corridos entre as datas extremas disponíveis, inclusive datas planejadas', 'calendar', ' dias'],
    ['Seg. a sex.', weekdays, 'Dias da janela demonstrativa de segunda a sexta, sem calendário de feriados', 'calendar', ' dias'],
    ['Participantes', observed.size || null, 'Participantes com evidência de execução, conclusão ou aprovação na amostra', 'team'],
    ['Replanejamentos', val(indicators.replans) ?? (deliveries.some(node => node.planning.length > 1) ? deliveries.reduce((sum, node) => sum + node.planning.filter(v => !v.baseline).length, 0) : null), 'Versões posteriores à baseline disponíveis na amostra', 'replan'],
    ['Impedimentos', val(indicators.impediments), 'Impedimentos registrados na obra', 'warn'],
    ['Com entrega registrada', val(indicators.deliveriesMade), 'Entregas com ao menos um registro de envio', 'check'],
    ['Liberações', relations.length || null, 'Conexões explícitas presentes na amostra', 'branch'],
  ].filter(([, value]) => value != null)
}

export function trace(project, { type, id }, full = false) {
  const nodes = new Set()
  const edges = new Set()
  if (type === 'image') {
    const image = project.images.find(item => item.id === id)
    for (const item of image?.memberships ?? []) nodes.add(item.delivery)
    for (const edge of project.relations) {
      if (!val(edge.images)?.includes(id)) continue
      edges.add(edge.id)
      nodes.add(edge.origin)
      nodes.add(edge.destination)
    }
  }
  if (type === 'participant') {
    for (const entry of project.participants) if (entry.person === id) nodes.add(entry.delivery)
  }
  if (type === 'edge') {
    const edge = project.relations.find(item => item.id === id)
    if (edge) { edges.add(id); nodes.add(edge.origin); nodes.add(edge.destination) }
  }
  if (type === 'delivery') {
    nodes.add(id)
    for (const key of ['origin', 'destination']) {
      const other = key === 'origin' ? 'destination' : 'origin'
      const visited = new Set()
      const queue = [id]
      for (let index = 0; index < queue.length; index++) {
        const next = queue[index]
        if (visited.has(next)) continue
        visited.add(next)
        for (const edge of project.relations) {
          if (edge[key] !== next) continue
          edges.add(edge.id)
          nodes.add(edge[other])
          if (full) queue.push(edge[other])
        }
      }
    }
  }
  return { nodes, edges }
}
