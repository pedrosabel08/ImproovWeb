<section id="renderPreparation" role="tabpanel" aria-labelledby="tabPreparation" hidden>
    <section class="overview-metrics" aria-label="Indicadores da preparação EF">
        <?php foreach (['preparing' => 'Em preparação','ready' => 'Aguardando autorização','blocked' => 'Com impedimento','deliveries' => 'Entregas EF'] as $key => $label): ?>
            <div class="overview-metric tone-slate"><span><?= $label ?></span><strong data-preparation-metric="<?= $key ?>">0</strong></div>
        <?php endforeach; ?>
    </section>
    <div class="filters ef-preparation-filters">
        <div class="filter-search"><label for="efPreparationSearch">Buscar imagem ou obra</label><input id="efPreparationSearch" type="text" placeholder="Nome da imagem ou obra"></div>
        <div class="filter-item"><label for="efPreparationWork">Obra</label><select id="efPreparationWork"><option value="">Todas</option></select></div>
        <div class="filter-item"><label for="efPreparationState">Situação</label><select id="efPreparationState"><option value="">Todas</option><option value="PRONTO">Pronto</option><option value="EM_PREPARACAO">Em preparação</option><option value="AGUARDANDO_MAX">Aguardando seleção do MAX</option><option value="IMPEDIMENTO">Com impedimento</option></select></div>
    </div>
    <p id="efPreparationFeedback" role="status" aria-live="polite"></p>
    <div id="efPreparationGroups"></div>
    <p id="efPreparationEmpty" class="ef-preparation-empty" hidden>Não existem renders EF aguardando preparação ou autorização.</p>
</section>
