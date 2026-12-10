(() => {
  const el = (id) => document.getElementById(id);
  const modal = el('manualHighModal'), chosen = new Map();
  let rows = [], busy = false, reviewing = false, focus = null, searchGeneration = 0;
  const node = (tag, text, className) => {
    const result = document.createElement(tag);
    if (text !== undefined) result.textContent = text;
    if (className) result.className = className;
    return result;
  };
  async function api(data, post = false) {
    const response = await fetch('render_manual_high.php' + (post ? '' : '?' + new URLSearchParams(data)), {
      method: post ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      ...(post ? {headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams({...data, csrf: modal.querySelector('[data-csrf]').dataset.csrf})} : {})
    });
    const result = await response.json();
    if (!response.ok || result.status !== 'sucesso') throw new Error(result.message || 'Não foi possível consultar as imagens.');
    return result;
  }
  function draw() {
    const container = el('manualHighImages'); container.replaceChildren();
    (reviewing ? [...chosen.values()] : rows).forEach((row) => {
      const label = node('label', undefined, 'manual-high-image'), check = node('input'), info = node('div');
      check.type = 'checkbox'; check.checked = chosen.has(row.imagem_id); check.disabled = busy || reviewing;
      check.setAttribute('aria-label', `Selecionar ${row.imagem_nome}`);
      check.addEventListener('change', () => {
        if (check.checked && chosen.size >= 50) {check.checked = false; el('manualHighFeedback').textContent = 'Selecione no máximo 50 imagens.'; return;}
        check.checked ? chosen.set(row.imagem_id, row) : chosen.delete(row.imagem_id); update();
      });
      info.append(node('strong', row.imagem_nome), node('small', `${row.nomenclatura} · ${row.nome_obra} · Etapa atual: ${row.etapa_atual}`),
        node('small', `Origem: ${row.revision || 'a conferir'} · Render: ${row.render_origem_id || 'a conferir'} · Tentativa: ${row.numero_tentativa || 'a conferir'} (ID ${row.tentativa_id || '—'})`),
        node('small', `Resolução atual registrada: ${row.original_resolution?.join(' × ') || 'indisponível'}`),
        node('small', `Resolução desejada: ${row.target_description}`), node('p', row.validation));
      label.append(check, info); container.append(label);
    });
    el('manualHighSearchForm').hidden = reviewing;
    el('manualHighReview').textContent = reviewing ? 'Voltar à seleção' : 'Conferir solicitação';
    el('manualHighSubmit').hidden = !reviewing;
    update();
  }
  function update() {
    el('manualHighSelected').textContent = `${chosen.size} selecionada${chosen.size === 1 ? '' : 's'}`;
    el('manualHighReview').disabled = busy || !chosen.size;
    el('manualHighSubmit').disabled = busy || !chosen.size;
    el('manualHighSearchForm').querySelector('button').disabled = busy;
  }
  async function search(imageId) {
    const generation = ++searchGeneration;
    busy = true; el('manualHighLoading').hidden = false; update();
    try {
      const data = await api({search: el('manualHighSearch').value, ...(imageId ? {image_id: imageId} : {})});
      if (generation !== searchGeneration) return;
      rows = data.items || [];
      el('manualHighFeedback').textContent = !data.schema_ready ? 'A migration de render manual em alta está pendente. Nenhuma solicitação pode ser criada.'
        : data.limited ? 'Exibindo até 100 imagens. Refine a busca para localizar outras imagens.'
        : !rows.length ? 'Nenhuma imagem disponível para suas permissões e filtros.' : 'Confira os dados registrados. As verificações técnicas de arquivos serão realizadas na fila.';
      if (imageId && rows.length === 1) chosen.set(rows[0].imagem_id, rows[0]);
    } catch (error) {el('manualHighFeedback').textContent = error.message; rows = [];}
    finally {if (generation === searchGeneration) {busy = false; el('manualHighLoading').hidden = true; draw();}}
  }
  window.openManualHighPreparation = (imageId) => {
    if (busy) return;
    focus = document.activeElement; chosen.clear(); rows = []; reviewing = false; el('manualHighSearch').value = '';
    modal.hidden = false; el('manualHighSearch').focus(); draw(); search(imageId);
  };
  function close() {if (busy) return; modal.hidden = true; focus?.focus();}
  el('manualHighOpen').addEventListener('click', () => window.openManualHighPreparation());
  el('manualHighClose').addEventListener('click', close);
  modal.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {event.preventDefault(); close();}
    if (event.key === 'Tab') {
      const controls = [...modal.querySelectorAll('button,input')].filter(n => !n.disabled && n.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) {event.preventDefault(); last?.focus();}
      if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first?.focus();}
    }
  });
  el('manualHighSearchForm').addEventListener('submit', e => {e.preventDefault(); if (!busy) search();});
  el('manualHighReview').addEventListener('click', () => {reviewing = !reviewing; draw(); el('manualHighReview').focus();});
  el('manualHighSubmit').addEventListener('click', async () => {
    if (busy || !reviewing || !chosen.size) return;
    busy = true; update();
    try {
      const data = await api({image_ids: JSON.stringify([...chosen.keys()])}, true);
      const results = data.results || [];
      const names = new Map([...chosen.values()].map(i => [i.imagem_id, i.imagem_nome]));
      results.filter(r => r.ok).forEach(r => chosen.delete(r.imagem_id));
      el('manualHighFeedback').textContent = results.map(r => `${names.get(r.imagem_id) || `Imagem #${r.imagem_id}`}: ${r.message}`).join('\n');
      await window.refreshRenderPreparations?.();
    } catch (error) {el('manualHighFeedback').textContent = error.message;}
    finally {busy = false; update();}
  });
})();
