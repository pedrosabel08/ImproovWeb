import { encodeDetails, encodeOverview } from '../frontend/contract.mjs'

export const evidence = (value, source, scope, confidence = 'confirmed', simulated = false) => ({
  value, source, scope, confidence, simulated, availability: 'available',
})
export const unavailable = (availability = 'unknown', reason) => ({ value: null, availability, confidence: null, ...(reason ? { reason } : {}) })

const confirmed = (value, source = 'Homologação', scope = 'historical') => evidence(value, source, scope)
const simulation = value => evidence(value, 'Cenário demonstrativo', 'fixture', 'confirmed', true)
const unknown = unavailable()
const delivery = (id, stage, fields = {}) => ({
  id, stage, name: null, nature: unknown, status: unknown, scope: { current: unknown, historical: unknown },
  dates: {}, planning: [], coverage: unknown, progress: unknown, closure: unknown, ...fields,
})
const relation = (origin, destination, count, fields = {}) => ({
  id: `${origin}-${destination}`, origin, destination, images: unknown,
  count: confirmed(count, 'Liberações homologadas'), records: unknown, released: unknown,
  destinationAvailability: 'available', divergence: null, ...fields,
})
const event = (id, category, title, date, fields = {}) => ({
  id, category, title, date, end: unknown, precision: date.value ? 'day' : 'unknown', nature: 'actual', ...fields,
})
const project = (id, name, fields = {}) => ({
  id, name, code: null, status: unknown, simulated: false, coverage: 'partial',
  deliveries: [], relations: [], images: [], events: [], participants: [], intervals: [], indicators: {}, ...fields,
})
const received353 = confirmed('2026-10-28', 'Recebimento homologado')
const completion353 = confirmed('2026-12-07', 'Conclusão registrada da entrega')
const itemCount = value => confirmed(value, 'entregas_itens', 'current')
const recorded = date => confirmed(date, 'entregas.data_conclusao')
const observedStatus = status => confirmed(status, 'entregas.status', 'current')
const confirmedPlanning = ['2026-11-04', '2026-11-11', '2026-11-19', '2026-11-23', '2026-11-30']
  .map((date, index) => ({ id: `353-v${index}`, baseline: index === 0, current: index === 4,
    forecast: confirmed(date, 'Planejamento versionado'), confirmedAt: unknown, author: unknown,
    reason: unknown, responsibility: unknown,
  }))

const obra116 = project('116', 'Obra #116', {
  deliveries: [
    delivery('293', 'R00', { status: observedStatus('Entrega antecipada'), scope: { current: itemCount(23), historical: unknown }, dates: { completionRecorded: recorded('2026-10-09') } }),
    delivery('353', 'R01', {
      scope: { current: confirmed(19, 'Escopo atual homologado', 'current'), historical: confirmed(20, 'Liberações históricas homologadas') },
      status: observedStatus('Entregue com atraso'), type: 'PADRAO', nature: confirmed('Alteração', 'Proposta de contrato homologado'),
      dates: { received: received353, deadline: confirmed('2026-11-06', 'Prazo registrado'), completionRecorded: completion353,
        contractualDeadline: unavailable('unknown', 'Referência contratual histórica sem homologação'),
        p00Deadline: unavailable('not_applicable', 'A etapa da entrega é R01'),
      },
      planning: confirmedPlanning, coverage: evidence({ covered: 11, total: 19, universe: 'itens atuais' }, 'Ciclos diretamente vinculados', 'current', 'partial'),
      divergence: 'Imagem #3151 presente na evidência histórica e fora do escopo atual da #353.',
    }),
    delivery('368', 'R01', { status: observedStatus('Entregue com atraso') }), delivery('370', 'R01'),
    delivery('405', 'EF', { status: observedStatus('Entrega antecipada'), scope: { current: itemCount(8), historical: unknown }, dates: { completionRecorded: recorded('2026-12-09') } }),
    delivery('406', 'R02', { status: confirmed('Parcial', 'Status agregado homologado', 'current'),
      scope: { current: confirmed(11, 'Itens homologados', 'current'), historical: unknown },
      progress: confirmed({ delivered: 1, total: 11 }, 'Itens homologados', 'current'),
      dates: { completionRecorded: recorded('2026-12-09') },
      itemStates: [['Entregue no prazo', 1], ['Pendente', 9], ['Entrega pendente', 1]].map(([label, count]) => confirmed({ label, count }, 'entregas_itens', 'current')),
    }),
    delivery('407', 'EF'), delivery('408', 'R02'), delivery('409', 'R02'), delivery('357', 'EF'),
  ],
  relations: [relation('293', '353', 20, { divergence: 'A #353 tem 20 imagens no histórico e 19 no escopo atual.',
    images: evidence(['3151'], 'Triagem #536 e liberação homologada', 'historical', 'partial'),
    records: evidence(20, 'pre_alt_itens + pre_alt_liberacao_itens', 'historical', 'derived'),
    releases: unavailable('not_loaded'), released: evidence('2026-10-28', 'Liberação da #3151 homologada', 'image:3151', 'partial'), result: 'ALTERACAO',
  }),
    relation('293', '368', 2), relation('293', '370', 1), relation('353', '405', 7), relation('353', '406', 11),
    relation('353', '408', 1), relation('368', '405', 1), relation('368', '407', 1), relation('370', '409', 1)],
  images: [{ id: '3151', name: null, category: unknown, bonus: unknown, stage: unknown,
    memberships: [{ delivery: '293', scope: 'current' }, { delivery: '353', scope: 'historical', entry: confirmed('2026-10-28', 'Triagem #536') }, { delivery: '357', scope: 'current' }],
    divergence: 'Liberação comprovada da #293 para a #353. A imagem está fora do escopo atual da #353. Seus vínculos atuais com #293 e #357 aparecem separadamente.',
  }, { id: '3148', name: null, category: unknown, bonus: unknown, stage: unknown, memberships: [{ delivery: '353', scope: 'current' }] }],
  events: [event('353-received', 'files', 'Recebimento da entrega #353', received353, { delivery: '353' }),
    event('353-recorded', 'delivery', 'Conclusão registrada da #353', completion353, { delivery: '353', description: 'Campo de conclusão registrada. Cobertura de conclusão integral desconhecida.' }),
    event('406-delivered', 'delivery', 'Primeira entrega de um item na #406', confirmed('2026-12-09', 'entregas_itens'), { delivery: '406', description: 'A entrega estava parcial, com 1 de 11 itens entregues.' }),
    event('3148-approval-quality', 'approval', 'Possível duplicidade de aprovação', confirmed('2026-11-30', 'historico_aprovacoes #25857 e #25858'), {
      image: '3148', function: 'Alteração', time: '12:01:16', precision: 'second', timezone: null, possibleDuplicate: true,
      description: 'Duas linhas equivalentes na tarefa e um registro no log. A atribuição à rodada da #353 permanece indeterminada.',
    })],
  indicators: { deliveryCount: confirmed(11, 'Entregas observadas na homologação', 'historical') },
  participants: [
    ['participant-a', 'Colaborador A', 'Responsável planejado', 'entrega_planejamento_item'],
    ['participant-a', 'Colaborador A', 'Responsável de ciclo', 'janela_operacional_ciclo'],
    ['participant-b', 'Colaborador B', 'Responsável de ciclo', 'janela_operacional_ciclo'],
  ].map(([person, name, role, source], index) => ({
    id: `116-p${index}`, person, name, role, function: 'Alteração', delivery: '353', image: '3148',
    start: unknown, end: unknown, plannedEnd: unknown, evidence: confirmed(role, source, 'delivery_item:353:3148'), anonymized: true,
  })),
})

const obra85 = project('85', 'Obra #85', {
  deliveries: [
    ['121', '2026-03-27', '2026-03-25', 'Entregue com atraso', 21], ['136', '2026-04-07', '2026-04-10', 'Entregue com atraso', 16],
    ['137', '2026-04-07', '2026-04-17', 'Parcial', 18], ['356', '2026-10-21', '2026-10-28', 'Entregue no prazo', 1],
  ].map(([id, received, deadline, status, size]) => delivery(id, 'R00', {
    status: observedStatus(status), scope: { current: itemCount(size), historical: unknown },
    dates: { received: confirmed(received, 'entregas.data_recebimento'), deadline: confirmed(deadline, 'Previsão vigente observada no cadastro da entrega') },
    ...(id === '137' ? {
      progress: confirmed({ delivered: 18, total: 18 }, 'Situação dos itens atuais, independente do status agregado', 'current'),
      itemStates: [confirmed({ label: 'Entregues com atraso', count: 18 }, 'Estados dos itens homologados', 'current')],
      divergence: 'O agregado está Parcial e 18 itens atuais estão entregues com atraso. A conclusão integral é desconhecida.',
    } : {}),
  })),
  indicators: { deliveryCount: confirmed(7, 'Entregas R00 observadas na homologação', 'historical') },
})

const obra133Date = confirmed('2026-12-09', 'Primeira entrega do item em R01')
const obra133Previous = confirmed('2026-11-13', 'Primeira entrega do item em R00')
const obra133Release = confirmed('2026-12-02', 'Liberação para alteração homologada')
const approvalDate = confirmed('2026-12-07', 'historico_aprovacoes #26048')
const obra133 = project('133', 'Obra #133', {
  deliveries: [delivery('343', 'R00', { dates: { recordedDelivery: obra133Previous } }), delivery('397', 'R01', { dates: { incomingItemRelease: obra133Release, recordedDelivery: obra133Date } })],
  relations: [relation('343', '397', 1, { images: confirmed(['3292'], 'Trajetória homologada da imagem #3292'), released: obra133Release, result: 'ALTERACAO' })],
  images: [{ id: '3292', name: null, category: unknown, bonus: unknown, stage: confirmed('R01', 'Última entrega homologada'),
    memberships: [{ delivery: '343', scope: 'historical', firstDelivery: obra133Previous }, { delivery: '397', scope: 'historical', entry: obra133Release, firstDelivery: obra133Date }],
    states: { production: confirmed('Pós-produção do render concluída', 'Pós-produção #115283', 'render:358633'), delivery: confirmed('Entrega R01 registrada', 'entregas_itens', 'delivery_item:397:3292'), feedback: confirmed('Retorno aberto', 'review_batch #292', 'delivery:397'), closure: unavailable('unknown', 'Encerramento da trajetória não comprovado') },
  }],
  events: [
    event('3292-previous', 'delivery', 'Primeira entrega R00 registrada', obra133Previous, { image: '3292', delivery: '343', time: '17:12:51', precision: 'second', timezone: null }),
    event('3292-approval', 'approval', 'Aprovação interna com ajustes', approvalDate, { image: '3292', delivery: '397', time: '18:36:15', precision: 'second', timezone: null, description: 'O mesmo registro indica encaminhamento para render.' }),
    event('3292-rendered', 'render', 'Render #358633', unknown, { image: '3292', delivery: '397', description: 'Render aprovado. Tentativa #4955. Resolução registrada de 4.000 × 5.000.' }),
    event('3292-post', 'post', 'Pós-produção', confirmed('2026-12-09', 'Pós-produção #115283'), { image: '3292', delivery: '397', time: '13:22:19', precision: 'second', timezone: null }),
    event('3292-delivered', 'delivery', 'Entrega R01 registrada', obra133Date, { image: '3292', delivery: '397', time: '18:05:20', precision: 'second', timezone: null }),
    event('3292-feedback', 'feedback', 'Retorno do cliente aberto', confirmed('2026-12-09', 'review_batch #292'), { image: '3292', delivery: '397' }),
  ],
})

const simDelivery = (id, stage, name, start, deadline, size, status, delivered, options = {}) => {
  const { dates, ...fields } = options
  return delivery(id, stage, { name, nature: simulation(stage === 'EF' || id === '216' ? 'Alta resolução' : 'Produção'),
    status: simulation(status), scope: { current: simulation(size), historical: simulation(size) },
    progress: simulation({ delivered, total: size }), dates: {
      effectiveStart: simulation(start), deadline: simulation(deadline), ...dates,
    }, ...fields,
  })
}
const simEvent = (id, category, title, day, fields) => event(id, category, title, day ? simulation(day) : unknown, {
  source: 'Cenário demonstrativo', simulated: true, ...fields,
})
const simRelation = (origin, destination, ids, date, fields = {}) => relation(origin, destination, ids.length, {
  images: simulation(ids), count: simulation(ids.length), records: simulation(ids.length), released: simulation(date), simulated: true, ...fields,
})
const interval = (id, image, deliveryId, type, start, end, fields = {}) => ({
  id, image, delivery: deliveryId, type, start: simulation(start), end: end ? simulation(end) : unknown,
  state: end ? 'closed' : 'open', precision: 'day', source: 'Cenário demonstrativo', simulated: true, ...fields,
})

const simImages = ['Fachada principal', 'Acesso residencial', 'Área de convivência', 'Vista aérea', 'Lounge', 'Piscina', 'Hall social', 'Acesso sul', 'Terraço', 'Varanda', 'Praça interna', 'Jardim noturno']
  .map((name, index) => {
    const id = String(4101 + index)
    const routes = index < 5 ? ['210', '211', '215'] : index < 8 ? ['210', '212', '214', '215'] : index < 11 ? ['210', '213', '216'] : ['213', '216']
    return { id, name, category: simulation(index < 4 || index > 8 ? 'Exterior' : 'Interior'), bonus: simulation(index === 11),
      stage: simulation(index < 8 ? 'EF' : 'R02'), memberships: routes.map(d => ({ delivery: d, scope: 'current' })),
      states: { production: simulation('Concluída'), delivery: simulation('Registrada'), feedback: simulation(index < 5 ? 'Aguardando retorno' : 'Recebido'), closure: index < 5 ? unknown : simulation('Comprovado') },
    }
  })
const demo = project('demo', 'Residencial Horizonte', {
  code: 'HZ–026', status: simulation('Em andamento'), simulated: true, coverage: 'demonstrative',
  deliveries: [
    simDelivery('210', 'R00', 'Apresentação inicial', '2026-11-03', '2026-11-12', 11, 'Entregue no prazo', 11,
      { dates: { received: simulation('2026-11-02'), productionRelease: simulation('2026-11-03'), plannedStart: simulation('2026-11-03'), recordedDelivery: simulation('2026-11-12') } }),
    simDelivery('211', 'R01', 'Revisão de fachadas', '2026-11-15', '2026-11-22', 5, 'Entregue com atraso', 5, {
      dates: { recordedDelivery: simulation('2026-11-25') }, planning: [
        ['2026-11-22', '2026-11-13', 'Plano inicial', 'Lia Monteiro'],
        ['2026-11-24', '2026-11-18', 'Atualização de materiais', 'Lia Monteiro'],
        ['2026-11-25', '2026-11-23', 'Ajustes após retorno', 'Caio Reis'],
      ].map(([forecast, confirmedAt, reason, responsibility], index) => ({ id: `211-v${index}`, baseline: index === 0, current: index === 2,
        forecast: simulation(forecast), confirmedAt: simulation(confirmedAt), reason: simulation(reason),
        author: simulation('Maya Lima'), responsibility: simulation(responsibility),
      })),
    }),
    simDelivery('212', 'R01', 'Interiores e áreas comuns', '2026-11-15', '2026-11-25', 3, 'Parcial', 2),
    simDelivery('213', 'R01', 'Vistas complementares', '2026-11-18', '2026-11-29', 4, 'Entregue antecipadamente', 4,
      { dates: { recordedDelivery: simulation('2026-11-27') } }),
    simDelivery('214', 'R02', 'Ajustes de interiores', '2026-11-27', '2026-12-04', 3, 'Aguardando retorno', 3,
      { dates: { recordedDelivery: simulation('2026-12-04') } }),
    simDelivery('215', 'EF', 'Entrega final em alta', '2026-12-04', '2026-12-07', 8, 'Entregue com atraso', 8,
      { dates: { recordedDelivery: simulation('2026-12-08'), integralCompletion: simulation('2026-12-08') }, closure: simulation('Comprovado') }),
    simDelivery('216', 'R02', 'Alterações em alta', '2026-12-03', '2026-12-07', 4, 'Encerramento comprovado', 4,
      { dates: { recordedDelivery: simulation('2026-12-07'), integralCompletion: simulation('2026-12-09') }, closure: simulation('Comprovado') }),
  ],
  images: simImages,
  relations: [simRelation('210', '211', ['4101', '4102', '4103', '4104', '4105'], '2026-11-15'),
    simRelation('210', '212', ['4106', '4107', '4108'], '2026-11-15', { partial: true }),
    simRelation('210', '213', ['4109', '4110', '4111'], '2026-11-18'),
    simRelation('211', '215', ['4101', '4102', '4103', '4104', '4105'], '2026-12-04'),
    simRelation('212', '214', ['4106', '4107', '4108'], '2026-11-27'),
    simRelation('214', '215', ['4106', '4107', '4108'], '2026-12-04'),
    simRelation('213', '216', ['4109', '4110', '4111', '4112'], '2026-12-03'),
    simRelation('214', '214', ['4107'], '2026-12-02', { records: simulation(2), result: 'Reabertura', releases: simulation([
      { date: '2026-12-02', image: '4107', result: 'Reabertura' }, { date: '2026-12-03', image: '4107', result: 'Nova liberação' },
    ]) }),
    simRelation('216', '219', ['4112'], '2026-12-08', { destinationAvailability: 'missing', result: 'Registro de liberação preservado' }),
  ],
  events: [
    simEvent('base', 'files', 'Arquivos base', '2026-11-02', { delivery: '210' }),
    simEvent('start', 'release', 'Produção liberada', '2026-11-03', { delivery: '210' }),
    simEvent('contract', 'contract', 'Contrato da obra', '2026-11-03'),
    simEvent('ref', 'materials', 'Materiais complementares', '2026-11-09', { delivery: '210' }),
    simEvent('extra-base', 'files', 'Arquivos da revisão', '2026-11-14', { delivery: '211' }),
    simEvent('sent', 'delivery', 'Apresentação enviada', '2026-11-12', { delivery: '210' }),
    simEvent('feedback', 'feedback', 'Retorno parcial', '2026-11-15', { delivery: '211', image: '4101' }),
    simEvent('hold', 'block', 'Aguardando arquivos', '2026-11-19', { end: simulation('2026-11-23'), delivery: '211', image: '4101', function: 'Modelagem' }),
    simEvent('stopped', 'hold', 'Produção suspensa', '2026-11-19', { end: simulation('2026-11-22'), delivery: '212', image: '4106' }),
    simEvent('resume', 'resume', 'Produção retomada', '2026-11-23', { delivery: '212' }),
    simEvent('plan-first', 'replan', 'Primeira revisão da previsão', '2026-11-18', { delivery: '211', author: 'Maya Lima' }),
    simEvent('plan', 'replan', 'Previsão revisada', '2026-11-23', { delivery: '211', author: 'Maya Lima' }),
    simEvent('bonus', 'scope', 'Imagem bônus incluída', '2026-11-26', { delivery: '213', image: '4112' }),
    simEvent('review', 'approval', 'Aprovação interna', '2026-11-28', { delivery: '214', image: '4106', function: 'Aprovação' }),
    simEvent('reject', 'approval', 'Aprovação interna reprovada', '2026-11-29', { delivery: '214', image: '4107', function: 'Aprovação' }),
    simEvent('rerun', 'release', 'Reabertura de ciclo', '2026-12-02', { delivery: '214', image: '4107' }),
    simEvent('high', 'delivery', 'Entrega em alta', '2026-12-08', { delivery: '215' }),
    simEvent('manual', 'manual', 'Registro manual de alinhamento', null, { precision: 'unknown', confidence: 'partial' }),
  ],
  participants: [
    ['p1', 'Lia Monteiro', 'Modelagem', 'Executor comprovado', '210', '4101', '2026-11-03', '2026-11-07'],
    ['p1', 'Lia Monteiro', 'Modelagem', 'Responsável de ciclo', '211', '4101', null, null],
    ['p2', 'Caio Reis', 'Composição', 'Executor comprovado', '210', '4101', '2026-11-04', '2026-11-09'],
    ['p2', 'Caio Reis', 'Composição', 'Responsável planejado', '211', '4101', null, null],
    ['p3', 'Maya Lima', 'Aprovação', 'Participante de aprovação', '214', '4106', null, '2026-11-28'],
    ['p4', 'Noa Alves', 'Pós-produção', 'Responsável pela conclusão', '215', '4101', '2026-12-06', '2026-12-08'],
    ['p5', 'Ivo Nunes', 'Renderização', 'Responsável originalmente atribuído', '215', '4101', null, null],
    ['p5', 'Ivo Nunes', 'Renderização', 'Responsável atual', '216', '4112', null, null],
  ].map(([person, name, fn, role, delivery, image, start, end], index) => ({ id: `participant-${index}`,
    person, name, function: fn, role, delivery, image, start: start ? simulation(start) : unknown,
    end: end ? simulation(end) : unknown, plannedEnd: role === 'Responsável planejado' ? simulation('2026-11-25') : unknown,
    evidence: simulation(role),
  })),
  intervals: [
    interval('i1', '4101', '210', 'execution', '2026-11-03', '2026-11-07', { function: 'Modelagem', person: 'p1' }),
    interval('i2', '4101', '210', 'execution', '2026-11-04', '2026-11-09', { function: 'Composição', person: 'p2' }),
    interval('i3', '4101', '211', 'block', '2026-11-19', '2026-11-23', { function: 'Modelagem' }),
    interval('i4', '4101', '211', 'approval', '2026-11-23', '2026-11-25'),
    interval('i5', '4101', '215', 'render', '2026-12-04', '2026-12-06'),
    interval('i6', '4101', '215', 'post', '2026-12-06', '2026-12-08', { function: 'Pós-produção', person: 'p4' }),
    interval('i7', '4101', '215', 'feedback', '2026-12-08', null),
    interval('i8', '4106', '212', 'hold', '2026-11-19', '2026-11-22'),
  ],
  indicators: { currentImages: simulation(12), bonus: simulation(1), impediments: simulation(1), replans: simulation(2), deliveriesMade: simulation(6) },
})

const volumeProject = count => {
  const day = offset => new Date(Date.UTC(2026, 6, 1 + offset)).toISOString().slice(0, 10)
  const deliveries = Array.from({ length: count }, (_, index) => simDelivery(String(800 + index), ['R00', 'R01', 'R02', 'EF'][index % 4],
    `Lote ${index + 1}`, day(index * 3 + (index % 3)), day(index * 3 + 9), 4, 'Em andamento', 0))
  const images = Array.from({ length: count * 4 }, (_, index) => ({ id: String(9000 + index), name: `Imagem ${index + 1}`,
    category: simulation(index % 2 ? 'Exterior' : 'Interior'), bonus: simulation(false), stage: simulation(deliveries[Math.floor(index / 4)].stage),
    memberships: [{ delivery: deliveries[Math.floor(index / 4)].id, scope: 'current' }],
  }))
  const relations = deliveries.flatMap((node, index) => [1, 2].filter(step => index + step < count)
    .map(step => simRelation(node.id, deliveries[index + step].id, [images[index * 4].id], day((index + step) * 3))))
  const events = Array.from({ length: count * 3 }, (_, index) => simEvent(`volume-${index}`, ['files', 'feedback', 'block'][index % 3],
    `Registro ${index + 1}`, day(index), { delivery: deliveries[Math.floor(index / 3)].id }))
  return project(`volume-${count}`, `Teste de volume · ${count} entregas`, { simulated: true, coverage: 'demonstrative', deliveries, images, relations, events,
    indicators: { currentImages: simulation(images.length), bonus: simulation(0) },
  })
}

export const fixtures = [demo, obra116, obra85, obra133, project('empty', 'Obra sem entregas', { simulated: true }), ...[10, 30, 60].map(volumeProject)]
  .map(project => ({ overview: encodeOverview(project), detail: encodeDetails(project) }))
