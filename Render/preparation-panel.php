<section id="renderPreparation" role="tabpanel" aria-labelledby="tabPreparation" hidden>
    <header class="ef-preparation-heading">
        <div><h2>Preparação EF</h2><p>Análise automática das entregas finais. Você confere e autoriza o envio.</p></div>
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
        <div class="filter-item"><label for="efPreparationView">Exibir</label><select id="efPreparationView"><option value="">Pendências</option><option value="coverage">Resultados por entrega</option><option value="discarded">Descartadas</option></select></div>
        <button type="button" class="btn-action" id="efPreparationRefresh">Atualizar</button>
    </div>
    <p id="efPreparationFeedback" role="status" aria-live="polite"></p>
    <div id="efPreparationLoading" class="ef-preparation-loading"><canvas data-thinking-orb data-orb-state="composing" data-orb-size="44" aria-label="Carregando preparações"></canvas><span>Carregando preparações…</span></div>
    <div id="efPreparationGroups"></div>
    <button id="efPreparationMore" type="button" class="btn-action" hidden>Consultar mais entregas</button>
    <div id="efPreparationEmpty" class="ef-preparation-empty" hidden><strong>Nenhuma preparação pendente</strong><p>As novas entregas EF serão analisadas automaticamente pelo sistema.</p></div>
</section>
