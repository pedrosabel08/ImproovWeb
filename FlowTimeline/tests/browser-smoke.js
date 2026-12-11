(async () => {
  const results = []
  const qs = (selector, root = document) => root.querySelector(selector)
  const all = selector => [...document.querySelectorAll(selector)]
  const click = (action, value) => {
    const selector = `[data-action="${action}"]${value == null ? '' : `[data-value="${value}"]`}`
    const element = qs(selector)
    if (!element || element.disabled) throw new Error(`Controle indisponível ${selector}`)
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  }
  const change = (key, value) => {
    const element = qs(`[data-input="${key}"]`)
    if (!element) throw new Error(`Entrada ausente ${key}`)
    element.value = value
    element.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const expect = (condition, message) => { if (!condition) throw new Error(message) }
  const check = (name, run) => {
    const start = performance.now()
    run()
    results.push({ name, ms: Number((performance.now() - start).toFixed(1)) })
  }
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  const panel = () => qs('#detail').textContent
  const choose = id => change('project', id)
  if (qs('#app').dataset.project === 'demo' && qs('.edge-count')) {
    await pause(1150)
    expect(all('.edge-count').every(element => element.getAttribute('transform')?.startsWith('translate(')), 'Rótulos das curvas perderam sua posição após a animação')
  }
  choose('demo')
  if (qs('[aria-current="page"]').dataset.value !== 'timeline') click('view', 'timeline')
  check('GSAP local e grafo de demonstração', () => {
    expect(window.gsap?.version === '3.13.0', 'GSAP não carregou')
    expect(all('.node-plane [data-node]').length === 7, 'Número de nós incorreto')
    expect(all('.node-plane [data-edge]').length === 9, 'Número de vínculos incorreto')
    expect(qs('.provenance').textContent.includes('simulados'), 'Proveniência ausente')
  })
  check('Mapa, autorreferência e destino ausente', () => {
    click('toggle-map'); expect(all('.topology [data-edge]').length === 9, 'Mapa incompleto')
    click('edge', '214-214'); expect(panel().includes('Autorreferência') && panel().includes('Nova liberação'), 'Reabertura incompleta')
    click('edge', '216-219'); expect(panel().includes('Histórico ausente'), 'Destino ausente ocultado')
    click('close-panel'); click('toggle-map')
  })
  check('Seleção, destaque, planejamento e detalhe', () => {
    click('delivery', '211'); expect(qs('[data-node="211"]').classList.contains('selected'), 'Nó não selecionado')
    click('trace'); expect(qs('[data-edge="210-211"]').classList.contains('highlight'), 'Trajetória não destacada')
    click('panel-tab', 'planning'); expect(all('.plan-forecast').length === 3, 'Versões ausentes')
    expect(all('.plan-confirmed').length === 3, 'Confirmações ausentes')
    click('close-panel')
  })
  check('Zoom e encaixe do eixo', () => {
    const old = qs('.timed').offsetWidth
    click('scale', 'day'); expect(qs('.timed').offsetWidth > old, 'Escala de dia não ampliou')
    click('fit'); expect(qs('.timed').offsetWidth < old + 50, 'Encaixe não restaurou extensão')
  })
  check('Filtros persistem em Entregas', () => {
    click('toggle-filters'); change('filter-stage', 'R01')
    expect(all('.node-plane [data-node]').length === 3, 'Filtro de etapa incorreto')
    click('view', 'deliveries'); expect(all('tr[data-row]').length === 3, 'Filtro perdido ao navegar')
    const box = qs('[data-input="compare"][value="211"]'); box.click()
    qs('[data-input="compare"][value="212"]').click()
    expect(qs('.comparison-table'), 'Comparação ausente')
    click('sort', 'scope'); expect(qs('[data-action="sort"][data-value="scope"]').parentElement.getAttribute('aria-sort') === 'ascending', 'Ordenação ausente')
    click('clear-compare'); click('clear-filters'); click('toggle-filters')
  })
  check('Imagem, grafo individual e Gantt', () => {
    click('view', 'images'); click('image', '4101')
    expect(all('.relationship-preview [data-edge]').length === 2, 'Trajetória individual incompleta')
    expect(all('.gantt-bar').length === 7, 'Intervalos incompletos')
    click('locate-image', '4101'); expect(all('.node-plane [data-edge].highlight').length === 2, 'Vínculos indevidos no destaque')
  })
  check('Equipes, agrupamentos e navegação contextual', () => {
    click('view', 'team'); change('grouping', 'function'); click('participant', 'p1')
    expect(qs('.inspection').textContent.includes('Executor comprovado'), 'Papel sem distinção')
    click('person-images', 'p1'); expect(all('.master-item').length === 1, 'Imagens do participante não filtradas')
    click('remove-filter', 'person'); click('view', 'timeline')
  })
  check('Camadas e remoção do player', () => {
    click('toggle-layers')
    const block = qs('[data-input="layer"][value="block"]')
    expect(qs('[data-event="hold"]'), 'Impedimento ausente antes do filtro')
    block.click(); expect(!qs('[data-event="hold"]'), 'Camada de impedimentos continuou visível')
    block.click(); click('toggle-layers')
    expect(!qs('.transport, [data-input="scrub"], [data-input="speed"]'), 'Player ainda está presente')
  })
  check('Obra #116 com grafo íntegro e cobertura', () => {
    choose('116'); click('toggle-map')
    expect(all('.topology [data-edge]').length === 9, 'Relações homologadas incompletas')
    click('delivery', '353'); expect(panel().includes('11 de 19'), 'Cobertura histórica ausente')
    click('panel-tab', 'planning'); expect(all('.plan-forecast').length === 5 && all('.plan-confirmed').length === 0, 'Datas de confirmação inventadas')
    click('close-panel'); click('toggle-map'); expect(qs('.undated-graph'), 'Área sem data ausente')
  })
  check('Obras #85 e #133 mantêm suas evidências', () => {
    choose('85'); click('delivery', '137'); expect(panel().includes('18 · Entregues com atraso') && panel().includes('Parcial'), 'Divergência da #137 perdida')
    click('close-panel'); choose('133'); click('view', 'images'); click('image', '3292')
    expect(qs('.inspection').textContent.includes('4.000 × 5.000'), 'Render homologado ausente')
    expect(qs('.inspection').textContent.includes('Retorno aberto'), 'Retorno aberto ausente')
  })
  check('Estados vazios', () => {
    choose('empty'); expect(qs('#canvas').textContent.includes('Nenhum registro'), 'Estado de obra vazia ausente')
  })
  const volume = []
  for (const size of [10, 30, 60]) {
    check(`Volume de ${size} entregas`, () => {
      const start = performance.now()
      choose(`volume-${size}`)
      expect(all('.node-plane [data-node]').length === size, 'Amostra de volume incompleta')
      const graph = { nodes: all('#canvas [data-node]').length, edges: all('#canvas [data-edge]').length, events: all('.event-pin').length,
        dom: all('#canvas *').length, renderMs: Number((performance.now() - start).toFixed(1)) }
      click('zoom-in'); click('fit'); click('view', 'images')
      expect(all('.master-item').length === size * 4, 'Imagens do teste de volume incompletas')
      volume.push({ size, images: all('.master-item').length, ...graph })
    })
  }
  choose('demo')
  const search = qs('#quick-search')
  search.value = 'sem resultado nesta amostra'
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await pause(210)
  expect(qs('#canvas').textContent.includes('Nenhum registro'), 'Busca vazia sem retorno visual')
  click('remove-filter', 'query')
  return { results, volume }
})()
