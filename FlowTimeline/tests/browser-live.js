(async () => {
  const qs = selector => document.querySelector(selector)
  const all = selector => [...document.querySelectorAll(selector)]
  const check = (condition, message) => { if (!condition) throw Error(message) }
  const wait = async (predicate, name) => {
    const end = performance.now() + 8000
    while (!predicate()) {
      if (performance.now() > end) throw Error('Tempo excedido: ' + name + ' / ' + qs('#view')?.innerText.slice(0, 160))
      await new Promise(resolve => setTimeout(resolve, 25))
    }
  }
  const act = (action, value) => {
    const element = all('[data-action="' + action + '"]').find(row => value === undefined || row.dataset.value === value)
    check(element && !element.disabled, 'Controle ausente: ' + action + ' ' + value)
    element.click()
  }
  const change = (input, value, event = 'change') => {
    const control = qs('[data-input="' + input + '"]')
    check(control, 'Filtro ausente: ' + input)
    control.value = value
    control.dispatchEvent(new Event(event, { bubbles: true }))
  }
  const switchWork = async id => {
    change('project', id)
    await wait(() => qs('#app').dataset.project === id, 'obra ' + id)
  }
  const results = []
  await wait(() => qs('#app').dataset.project === '116', 'overview inicial')
  check(qs('#app').dataset.mode === 'api' && qs('.provenance').innerText.includes('Dados do Flow'), 'Entrada integrada')
  check(!qs('#project-select option[value="demo"]'), 'Obra fictícia em seletor real')
  check(qs('[data-node="353"]') && all('.edge-line').length > 0, 'Grafo SVG ausente')
  results.push('Entrada e grafo')

  act('delivery', '353')
  await wait(() => qs('#detail').innerText.includes('Escopo histórico'), 'resumo da entrega')
  act('panel-tab', 'planning')
  await wait(() => all('.plan-forecast').length === 2, 'baseline e replanejamento')
  check(!qs('#detail').innerText.includes('undefined'), 'Versão com dados faltantes mal apresentada')
  act('panel-tab', 'images')
  await wait(() => qs('#detail').innerText.includes('Imagem #3148'), 'itens reais da entrega')
  check(qs('#detail').innerText.includes('#3151'), 'Liberação histórica ausente')
  act('panel-tab', 'team')
  await wait(() => qs('#detail').innerText.includes('Responsável planejado'), 'equipe da entrega')
  act('panel-tab', 'history')
  await wait(() => qs('#detail .record-list'), 'histórico da entrega paginado')
  act('close-panel')
  results.push('Painel com cinco abas')

  act('history')
  await wait(() => qs('#detail .record-list'), 'histórico da obra')
  change('history-category', 'files')
  await wait(() => qs('#detail .record-list')?.innerText.includes('Arquivo recebido'), 'filtro de acontecimentos')
  act('close-panel')
  act('view', 'deliveries')
  check(all('tr[data-row]').length === 4, 'Tabela de entregas incompleta')
  for (const id of ['353', '368']) qs('input[data-input="compare"][value="' + id + '"]').click()
  check(qs('.comparison-table').innerText.includes('Conclusão integral'), 'Comparação sem distinção de marcos')
  act('delivery-images', '353')
  await wait(() => all('.master-item').length >= 2, 'listagem filtrada por entrega')
  act('image', '3151')
  await wait(() => qs('.inspection')?.innerText.includes('Trajetória comprovada'), 'trajetória da imagem histórica')
  check(qs('.inspection .relationship-preview'), 'Grafo individual de origem e destino')
  results.push('Histórico, comparação e imagem histórica')

  act('view', 'team')
  await wait(() => qs('.master-list.groups .master-item'), 'grupos da equipe')
  const entry = qs('.master-list.groups .master-item')
  act('participant', entry.dataset.value)
  await wait(() => qs('.inspection')?.innerText.includes('Participações por função e papel'), 'detalhe do colaborador')
  check(all('.inspection tbody tr td:nth-child(2)').some(cell => /Responsável|Executor|Participante/.test(cell.innerText)), 'Papel registrado ausente da tabela')
  act('locate-person', entry.dataset.value)
  await wait(() => qs('[data-node].highlight'), 'destaque de entregas da equipe')
  results.push('Equipe e navegação para grafo')

  await switchWork('85')
  act('view', 'deliveries')
  check(!!qs('[data-row="121"]') && !!qs('[data-row="137"]'), 'R00 independentes')
  await switchWork('133')
  act('view', 'images')
  await wait(() => qs('.master-item[data-value="3292"]'), 'listagem da obra C')
  act('image', '3292')
  await wait(() => qs('.gantt-bar'), 'Gantt da imagem 3292')
  check(qs('.inspection').textContent.includes('4000 × 5000') && qs('.inspection').innerText.includes('Sem comprovação'), 'Render e encerramento sem prova')
  results.push('Obras sintéticas 85 e 133')

  await switchWork('250')
  await wait(() => all('.master-list .master-item').length === 50, 'primeira página de imagens')
  act('more-data', 'images')
  await wait(() => all('.master-list .master-item').length === 100, 'segunda página de imagens')
  change('query', 'inexistente-123', 'input')
  await wait(() => qs('#view').innerText.includes('Nenhuma imagem disponível'), 'pesquisa sem resultados')
  change('query', '', 'input')
  await wait(() => all('.master-list .master-item').length === 50, 'reinício de paginação')
  act('view', 'timeline')
  check(all('[data-node]').length >= 60, 'Grafo de volume incompleto')
  act('history')
  await wait(() => all('#detail .record-list > li').length === 50, 'primeira página de acontecimentos')
  act('more-data', 'history')
  await wait(() => all('#detail .record-list > li').length === 100, 'segunda página de acontecimentos')
  act('close-panel')
  results.push('Volume e paginação')

  change('project', '116')
  change('project', '133')
  await wait(() => qs('#app').dataset.project === '133', 'troca rápida')
  await new Promise(resolve => setTimeout(resolve, 200))
  check(qs('#app').dataset.project === '133', 'Resposta atrasada substituiu a obra atual')
  change('work-query', 'F-B', 'input')
  await wait(() => !!qs('#project-select option[value="85"]') && !qs('#project-select option[value="116"]'), 'busca por código')
  act('theme')
  results.push('Troca rápida, seletor e tema')

  return { results, requests: performance.getEntriesByType('resource').filter(e => e.name.includes('/api/')).map(e => ({
    endpoint: new URL(e.name).pathname.split('/').at(-1), ms: Math.round(e.duration), bytes: e.decodedBodySize,
  })) }
})()
