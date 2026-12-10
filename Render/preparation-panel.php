<section id="renderPreparation" role="tabpanel" aria-labelledby="tabPreparation" hidden>
    <header class="ef-preparation-heading">
        <div><h2>Preparação de renders em alta</h2><p>Entregas EF são analisadas automaticamente. Solicitações manuais podem usar qualquer etapa.</p><button type="button" class="btn-action btn-render-ef" id="manualHighOpen">Preparar render em alta</button></div>
        <div class="ef-preparation-runtime"><span id="efPreparationWorker" role="status">Consultando automação</span><small id="efPreparationUpdated"></small></div>
    </header>
    <section class="overview-metrics" aria-label="Indicadores da preparação EF">
        <?php foreach (['preparing' => 'Em preparação','ready' => 'Aguardando autorização','blocked' => 'Com impedimento','submitting' => 'Aguardando submissão'] as $key => $label): ?>
            <div class="overview-metric ef-metric-<?= $key ?>"><span><?= $label ?></span><strong data-preparation-metric="<?= $key ?>">0</strong></div>
        <?php endforeach; ?>
    </section>
    <div class="filters ef-preparation-filters">
        <div class="filter-search"><label for="efPreparationSearch">Buscar imagem, obra ou entrega</label><input id="efPreparationSearch" type="text" placeholder="Imagem, obra ou entrega"></div>
        <div class="filter-item"><label for="efPreparationWork">Obra</label><select id="efPreparationWork"><option value="">Todas</option></select></div>
        <div class="filter-item"><label for="efPreparationState">Situação</label><select id="efPreparationState"><option value="">Todas</option><option value="PRONTO">Aguardando autorização</option><option value="EM_PREPARACAO">Em preparação</option><option value="AGUARDANDO_MAX">Aguardando arquivo</option><option value="IMPEDIMENTO">Com impedimento</option><option value="AGUARDANDO_SUBMISSAO">Aguardando submissão</option><option value="RECONCILIACAO">Conferindo submissão</option><optgroup id="efPreparationResultStates" label="Resultados da análise" hidden><option value="NAO_ANALISADA">Sem análise registrada</option><option value="NAO_APLICAVEL">Não aplicável</option><option value="DISPENSADO">Dispensada por resolução atendida</option><option value="RENDER_EXISTENTE">Render equivalente existente</option><option value="ENVIADO">Render submetido</option><option value="DESCARTADO">Descartada manualmente</option></optgroup></select></div>
        <div class="filter-item"><label for="efPreparationView">Exibir</label><select id="efPreparationView"><option value="">Pendências</option><option value="coverage">Resultados por entrega</option><option value="manual_history">Histórico manual</option><option value="discarded">Descartadas</option></select></div>
        <button type="button" class="btn-action" id="efPreparationRefresh">Atualizar</button>
    </div>
    <p id="efPreparationFeedback" role="status" aria-live="polite"></p>
    <div id="efPreparationLoading" class="ef-preparation-loading"><canvas data-thinking-orb data-orb-state="composing" data-orb-size="44" aria-label="Carregando preparações"></canvas><span>Carregando preparações…</span></div>
    <div id="efPreparationGroups"></div>
    <button id="efPreparationMore" type="button" class="btn-action" hidden>Consultar mais entregas</button>
    <div id="efPreparationEmpty" class="ef-preparation-empty" hidden><strong>Nenhuma preparação pendente</strong><p>As novas entregas EF serão analisadas automaticamente pelo sistema.</p></div>
</section>
<div id="manualHighModal" class="render-ef-overlay" hidden>
    <section class="render-ef-dialog" role="dialog" aria-modal="true" aria-labelledby="manualHighTitle" data-csrf="<?= htmlspecialchars($renderEfCsrf, ENT_QUOTES, 'UTF-8') ?>">
        <header><div><h2 id="manualHighTitle">Preparar render em alta</h2><p>Manual — Render em alta. Selecione até 50 imagens de qualquer etapa.</p></div><button type="button" class="modal-close" id="manualHighClose" aria-label="Fechar seleção de imagens">×</button></header>
        <form id="manualHighSearchForm" class="render-ef-form"><label>Buscar imagem ou obra<input id="manualHighSearch" type="search" maxlength="100" placeholder="Nome da imagem ou obra"></label><button class="btn-action" type="submit">Buscar imagens</button></form>
        <p class="render-ef-notice">A solicitação entra na fila existente. O worker confere aprovação, snapshot, arquivos, resolução e MAX. Após a preparação, confira o plano e autorize o envio. A etapa produtiva permanece preservada.</p>
        <p id="manualHighFeedback" role="status" aria-live="polite"></p>
        <div id="manualHighLoading" class="ef-preparation-loading" hidden><canvas data-thinking-orb data-orb-state="searching" data-orb-size="44" aria-label="Buscando imagens"></canvas><span>Buscando imagens…</span></div>
        <div id="manualHighImages"></div>
        <footer><span id="manualHighSelected">0 selecionadas</span><button type="button" class="btn-action" id="manualHighReview" disabled>Conferir solicitação</button><button type="button" class="btn-action btn-render-ef" id="manualHighSubmit" hidden>Confirmar preparação</button></footer>
    </section>
</div>
