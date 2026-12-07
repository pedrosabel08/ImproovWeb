<?php
require_once __DIR__ . '/../config/session_bootstrap.php';

if (!isset($_SESSION['logado']) || $_SESSION['logado'] !== true) {
    // Se não estiver logado, redirecionar para a página de login
    flow_auth_redirect_to_login();
    exit();
}

require_once __DIR__ . '/../includes/flow-motion-assets.php';
$__root = rtrim($_SERVER['DOCUMENT_ROOT'] ?? '', '/\\');
foreach ([$__root . '/flow/ImproovWeb/config/version.php', $__root . '/ImproovWeb/config/version.php'] as $__p) {
    if ($__p && is_file($__p)) {
        require_once $__p;
        break;
    }
}
unset($__root, $__p);

// session_start();
// $nome_usuario = $_SESSION['nome_usuario'];

include '../conexaoMain.php';
require_once __DIR__ . '/../conexao.php';




$conn = conectarBanco();

$clientes = obterClientes($conn);
$obras = obterObras($conn);
$obras_inativas = obterObras($conn, 1);
$colaboradores = obterColaboradores($conn);
$status_imagens = obterStatusImagens($conn);
$funcoes = obterFuncoes($conn);
$imagens = obterImagens($conn);
$status_etapa = obterStatus($conn);

$conn->close();
?>

<!DOCTYPE html>
<html lang="pt-BR">

<head>
    <?= flow_auth_navigation_script() ?>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <?php require __DIR__ . '/../includes/page-head.php'; ?>
    <!-- Fonts & icons -->
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.6.0/css/all.min.css">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/toastify-js/src/toastify.min.css">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/sweetalert2@11/dist/sweetalert2.min.css">
    <!-- Project CSS -->
    <link rel="stylesheet" href="<?php echo asset_url('../css/styleSidebar.css'); ?>">
    <link rel="stylesheet" href="<?php echo asset_url('../css/modalSessao.css'); ?>">
    <link rel="stylesheet" href="<?php echo asset_url('styleCard.css') . '&t=' . filemtime(__DIR__ . '/styleCard.css'); ?>">
    <link rel="stylesheet" href="<?php echo asset_url('style.css') . '&t=' . filemtime(__DIR__ . '/style.css'); ?>">
    <link rel="stylesheet" href="<?php echo asset_url('detalhes.css') . '&t=' . filemtime(__DIR__ . '/detalhes.css'); ?>">
    <link rel="stylesheet" href="<?php echo asset_url('central.css') . '&t=' . filemtime(__DIR__ . '/central.css'); ?>">
    <link rel="stylesheet" href="<?php echo asset_url('card-ui.css') . '&t=' . filemtime(__DIR__ . '/card-ui.css'); ?>">
    <script defer src="<?php echo asset_url('../assets/js/thinking-orbs.js'); ?>"></script>

</head>

<body>
    <?php include '../sidebar.php'; ?>

    <div class="container delivery-central" id="deliveryCentral" data-user="<?= (int) ($_SESSION['idusuario'] ?? 0) ?>">

        <!-- Page Header -->
        <div class="page-header" data-motion="header">
            <div class="page-header-left">
                <div>
                    <h1 class="page-title">Central de Entregas</h1>
                    <p class="central-date"><i class="fa-regular fa-calendar" aria-hidden="true"></i> <time id="centralToday"></time></p>
                </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
                <button class="btn-relatorio" id="btnRelatorioProducao" title="Relatório de Produção">
                    <i class="fa-solid fa-chart-bar"></i> Relatório
                </button>
                <button class="btn-add" id="adicionar_entrega">
                    <i class="fa-solid fa-plus"></i> Nova Entrega
                </button>
            </div>
        </div>

        <!-- Filter Bar -->
        <div class="filters" id="centralFilters">
            <div class="filter-group">
                <label class="filter-label" for="filterObra">Obra</label>
                <select id="filterObra" class="filter-select">
                    <option value="">Todas as obras</option>
                </select>
            </div>
            <div class="filter-group">
                <label class="filter-label" for="filterStatus">Status / etapa</label>
                <select id="filterStatus" class="filter-select">
                    <option value="">Todos os status</option>
                </select>
            </div>
            <div class="filter-actions">
                <button class="btn-clear" id="btnLimparFiltros">
                    <i class="fa-solid fa-xmark"></i> Limpar
                </button>
            </div>
            <button type="button" class="toggle-planejamento" id="togglePlanejamento" aria-pressed="false"
                title="Ativar modo planejamento para selecionar entregas e gerar cronograma">
                <div class="toggle-track"></div>
                <span class="toggle-label">Planejamento</span>
            </button>
            <button class="btn-arquivadas" id="btnVerArquivadas" title="Ver entregas arquivadas e de obras inativas">
                <i class="fa-solid fa-box-archive"></i> Ver arquivadas
            </button>
        </div>

        <section id="pendenciasEntregaPanel" class="delivery-pending-panel" hidden>
            <div class="delivery-pending-header">
                <div>
                    <h2>Pendências de entrega</h2>
                    <p>Imagens aprovadas que ainda não têm entrega registrada na etapa atual.</p>
                </div>
                <button type="button" class="btn-clear" id="btnFecharPendenciasEntrega" title="Ocultar pendências">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            <div id="pendenciasEntregaList" class="delivery-pending-list"></div>
        </section>

        <section class="kpi-panel" aria-label="KPIs de entregas" data-motion="section">
            <div class="central-kpi-caption"><span>Desempenho das entregas realizadas</span><span id="entregasKpiPeriodLabel">Últimos 30 dias · vs. período anterior</span></div>
            <div class="kpi-grid" id="entregasKpiGrid">
                <div class="kpi-card kpi-blue" data-kpi-card="total">
                    <div class="kpi-card-top">
                        <span class="kpi-icon"><i class="fa-solid fa-clipboard-check"></i></span>
                        <span class="kpi-label">Entregas feitas</span>
                    </div>
                    <strong class="kpi-value" id="entregasKpiTotal">0</strong>
                    <div class="kpi-delta" id="entregasKpiTotalDelta">-</div>
                    <svg class="kpi-sparkline" id="entregasKpiTotalSpark" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"></svg>
                </div>
                <div class="kpi-card kpi-green" data-kpi-card="no_prazo">
                    <div class="kpi-card-top">
                        <span class="kpi-icon"><i class="fa-solid fa-circle-check"></i></span>
                        <span class="kpi-label">No prazo</span>
                    </div>
                    <strong class="kpi-value" id="entregasKpiNoPrazo">0</strong>
                    <div class="kpi-delta" id="entregasKpiNoPrazoDelta">-</div>
                    <svg class="kpi-sparkline" id="entregasKpiNoPrazoSpark" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"></svg>
                </div>
                <div class="kpi-card kpi-red" data-kpi-card="com_atraso">
                    <div class="kpi-card-top">
                        <span class="kpi-icon"><i class="fa-solid fa-clock-rotate-left"></i></span>
                        <span class="kpi-label">Com atraso</span>
                    </div>
                    <strong class="kpi-value" id="entregasKpiAtraso">0</strong>
                    <div class="kpi-delta" id="entregasKpiAtrasoDelta">-</div>
                    <svg class="kpi-sparkline" id="entregasKpiAtrasoSpark" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"></svg>
                </div>
                <div class="kpi-card kpi-blue" data-kpi-card="antecipadas">
                    <div class="kpi-card-top">
                        <span class="kpi-icon"><i class="fa-regular fa-paper-plane"></i></span>
                        <span class="kpi-label">Antecipadas</span>
                    </div>
                    <strong class="kpi-value" id="entregasKpiAntecipadas">0</strong>
                    <div class="kpi-delta" id="entregasKpiAntecipadasDelta">-</div>
                    <svg class="kpi-sparkline" id="entregasKpiAntecipadasSpark" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"></svg>
                </div>
                <div class="kpi-card kpi-purple" data-kpi-card="pontualidade">
                    <div class="kpi-card-top">
                        <span class="kpi-icon"><i class="fa-solid fa-bullseye"></i></span>
                        <span class="kpi-label">Pontualidade (SLA)</span>
                    </div>
                    <strong class="kpi-value" id="entregasKpiPontualidade">0%</strong>
                    <div class="kpi-delta" id="entregasKpiPontualidadeDelta">-</div>
                    <svg class="kpi-sparkline" id="entregasKpiPontualidadeSpark" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"></svg>
                </div>
            </div>
        </section>

        <section class="central-upcoming" id="centralUpcoming" aria-label="Próximas entregas">
            <div class="central-section-heading">
                <h2><i class="fa-regular fa-calendar-days" aria-hidden="true"></i> Próximas entregas</h2>
                <div class="central-period-actions"><button type="button" data-upcoming-shift="-7" aria-label="Sete dias anteriores"><i class="fa-solid fa-chevron-left"></i></button><button type="button" id="upcomingToday">Hoje</button><span id="upcomingPeriod"></span><button type="button" data-upcoming-shift="7" aria-label="Próximos sete dias"><i class="fa-solid fa-chevron-right"></i></button></div>
            </div>
            <div class="central-days" id="centralDays"></div>
        </section>

        <div class="central-toolbar">
            <div class="central-segment" role="group" aria-label="Modo de visualização">
                <button type="button" data-central-view="operational" aria-pressed="true"><i class="fa-solid fa-list-ul" aria-hidden="true"></i> Operacional</button>
                <button type="button" data-central-view="kanban" aria-pressed="false"><i class="fa-solid fa-table-columns" aria-hidden="true"></i> Kanban</button>
                <button type="button" data-central-view="calendar" aria-pressed="false"><i class="fa-regular fa-calendar" aria-hidden="true"></i> Calendário</button>
            </div>
            <label class="central-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" id="centralSearch" aria-label="Buscar entrega, obra, código ou nome da imagem" placeholder="Buscar entrega, obra, código ou imagem…" autocomplete="off"></label>
            <label class="central-sort">Ordenar <select id="centralSort">
                    <option value="recent">Últimas entregues</option>
                    <option value="deadline">Prazo</option>
                    <option value="progress">Progresso</option>
                    <option value="obra">Obra</option>
                </select></label>
        </div>
        <div class="central-quick-filters" role="group" aria-label="Filtros rápidos">
            <button type="button" data-quick="all">Todas <span></span></button><button type="button" data-quick="late">Atrasadas <span></span></button><button type="button" data-quick="today">Hoje <span></span></button><button type="button" data-quick="tomorrow">Amanhã <span></span></button><button type="button" data-quick="week">Próximos 7 dias <span></span></button><button type="button" data-quick="ready" title="Total de imagens disponíveis para envio nas entregas que correspondem aos filtros por obra, etapa e pesquisa">Prontas para envio <span></span><small></small></button>
            <span id="centralDaySelection" hidden></span><span id="centralResultCount" role="status" aria-live="polite"></span>
        </div>
        <div id="centralFeedback" class="central-feedback" role="status" hidden><canvas data-thinking-orb data-orb-state="composing" aria-label="Carregando entregas"></canvas><span id="centralFeedbackText">Carregando entregas…</span><button type="button" id="centralRetry" hidden>Tentar novamente</button></div>
        <p id="centralArchiveNotice" class="central-archive-notice" hidden><i class="fa-solid fa-box-archive" aria-hidden="true"></i> Entregas arquivadas e de obras inativas</p>
        <div class="central-workspace" id="centralWorkspace" aria-label="Entregas">
            <div id="centralOperational"></div>
            <section id="centralCalendar" hidden aria-label="Calendário de entregas">
                <div class="central-calendar-toolbar">
                    <div class="central-period-actions"><button type="button" data-calendar-shift="-1" aria-label="Período anterior"><i class="fa-solid fa-chevron-left"></i></button><button type="button" data-calendar-shift="1" aria-label="Próximo período"><i class="fa-solid fa-chevron-right"></i></button>
                        <h2 id="centralCalendarTitle"></h2>
                    </div>
                    <div class="central-period-actions"><button type="button" id="calendarToday">Hoje</button>
                        <div class="central-segment" role="group" aria-label="Período do calendário"><button type="button" data-calendar-mode="week">Semana</button><button type="button" data-calendar-mode="month">Mês</button></div>
                    </div>
                </div>
                <div class="central-legend"><span data-situation="atrasada">Atrasadas</span><span data-situation="pendente">A entregar</span><span data-situation="parcial">Em andamento</span><span data-situation="concluida">Enviadas</span><span data-situation="hold">HOLD</span></div>
                <p id="centralCalendarScrollHint" class="central-calendar-scroll-hint" hidden>Deslize horizontalmente para ver todos os dias.</p>
                <div id="centralCalendarGrid" tabindex="0" aria-label="Datas e entregas do calendário"></div>
            </section>

            <!-- Kanban Board -->
            <div class="kanban-scroll-area" id="centralKanban" hidden>
                <div class="kanban-board" id="kanban" data-motion-group="cards">
                    <div class="column" data-status="atrasada">
                        <div class="column-header">
                            <span class="column-title">
                                <i class="fa-solid fa-triangle-exclamation"
                                    style="color:var(--status-reprovado);margin-right:6px;"></i>
                                Atrasadas
                            </span>
                            <span class="column-count" id="count-atrasada">0</span>
                        </div>
                        <div class="column-cards"></div>
                    </div>
                    <div class="column" data-status="pendente,parcial,hold">
                        <div class="column-header">
                            <span class="column-title">
                                <i class="fa-solid fa-clock" style="color:var(--status-andamento);margin-right:6px;"></i>
                                A entregar
                            </span>
                            <span class="column-count" id="count-pendente">0</span>
                        </div>
                        <div class="column-cards"></div>
                    </div>
                    <div class="column" data-status="concluida">
                        <div class="column-header">
                            <span class="column-title">
                                <i class="fa-solid fa-paper-plane" style="color:var(--accent);margin-right:6px;"></i>
                                Enviado / Aguardando
                            </span>
                            <span class="column-count" id="count-concluida">0</span>
                        </div>
                        <div class="column-cards"></div>
                    </div>
                </div>
            </div>
        </div><!-- /.central-workspace -->

    </div><!-- /.container -->

    <dialog id="centralKpiDetail" class="central-kpi-dialog" aria-labelledby="centralKpiTitle">
        <div class="central-section-heading">
            <h2 id="centralKpiTitle"></h2><button type="button" id="closeCentralKpi" aria-label="Fechar indicador"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <p id="centralKpiDescription"></p>
        <p id="centralKpiValues"></p>
        <p id="centralKpiDates"></p>
        <div class="central-kpi-daily" id="centralKpiDaily"></div>
    </dialog>

    <!-- ====== Modal: Adicionar Entrega ====== -->
    <div id="modalAdicionarEntrega" class="modal">
        <div class="modal-content">
            <div class="modal-header">
                <h2 class="modal-title">
                    <i class="fa-solid fa-box" style="color:var(--accent);margin-right:8px;"></i>Nova Entrega
                </h2>
                <button class="modal-close fecharModal"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="modal-body">
                <form id="formAdicionarEntrega" style="display:contents;">
                    <div>
                        <label>Obra</label>
                        <select name="obra_id" id="obra_id" required>
                            <option value="">Selecione a obra</option>
                            <?php foreach ($obras as $obra): ?>
                                <option value="<?= $obra['idobra']; ?>"><?= htmlspecialchars($obra['nomenclatura']); ?>
                                </option>
                            <?php endforeach; ?>
                        </select>
                    </div>
                    <div>
                        <label>Etapa</label>
                        <select name="status_id" id="status_id" required>
                            <option value="">Selecione a etapa</option>
                            <?php foreach ($status_imagens as $status): ?>
                                <option value="<?= htmlspecialchars($status['idstatus']); ?>">
                                    <?= htmlspecialchars($status['nome_status']); ?>
                                </option>
                            <?php endforeach; ?>
                        </select>
                    </div>
                    <div>
                        <div class="delivery-image-picker-heading">
                            <label for="btnSelecionarImagensNova">Imagens</label>
                            <button type="button" class="btn-action btn-secondary delivery-image-picker-button" id="btnSelecionarImagensNova">
                                <i class="fa-solid fa-images"></i> Selecionar imagens
                            </button>
                        </div>
                        <div id="imagens_container" class="imagens-container new-delivery-image-summary" aria-live="polite">
                            <p class="selection-empty-state">Selecione uma obra e uma etapa para escolher as imagens.</p>
                        </div>
                        <div id="novas_entrega_imagem_ids"></div>
                    </div>
                    <div class="delivery-date-fields">
                        <div>
                            <label for="data_recebimento">Recebimento</label>
                            <input type="date" name="data_recebimento" id="data_recebimento" required>
                        </div>
                        <div>
                            <label for="prazo_contratual_info">Prazo usado no cálculo</label>
                            <output id="prazo_contratual_info" class="delivery-contract-deadline" aria-live="polite">Selecione a obra e a etapa.</output>
                        </div>
                    </div>
                    <div>
                        <label>Prazo previsto</label>
                        <input type="date" name="prazo" id="prazo" required>
                    </div>
                    <div>
                        <label>Observações</label>
                        <textarea name="observacoes" id="observacoes" placeholder="Observações opcionais..."></textarea>
                    </div>
                </form>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn-action btn-secondary fecharModal">Cancelar</button>
                <button type="submit" form="formAdicionarEntrega" class="btn-action btn-primary">
                    <i class="fa-solid fa-floppy-disk"></i> Salvar Entrega
                </button>
            </div>
        </div>
    </div>

    <!-- ====== Modal: Detalhe da Entrega ====== -->
    <?php require __DIR__ . '/../includes/entrega-detalhe-modal.php'; ?>

    <!-- ====== Modal: Selecionar Imagens ====== -->
    <div id="modalSelecionarImagens" class="modal">
        <div class="modal-content modal-selection-content">
            <div class="modal-header">
                <div class="selection-modal-heading">
                    <span class="selection-modal-icon" aria-hidden="true"><i class="fa-solid fa-images"></i></span>
                    <div>
                        <h2 class="modal-title" id="selecaoModalTitulo">Adicionar imagens</h2>
                        <p class="selection-modal-subtitle" id="selecaoModalSubtitulo">Escolha as imagens que farão parte desta entrega.</p>
                    </div>
                </div>
                <button type="button" class="modal-close fecharModal" aria-label="Fechar seleção de imagens">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            <div class="modal-body modal-selection-body">
                <div class="selection-toolbar">
                    <label class="selection-search" for="buscarImagens">
                        <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                        <input type="search" id="buscarImagens" aria-label="Buscar imagem" placeholder="Buscar imagem..." autocomplete="off">
                        <kbd>Ctrl K</kbd>
                    </label>
                </div>
                <div id="selecionar_imagens_stats" class="selection-stats" aria-live="polite"></div>
                <div id="selecionar_imagens_container" class="imagens-container">
                    <p class="selection-empty-state">Selecione uma entrega para carregar imagens.</p>
                </div>
            </div>
            <div class="modal-footer selection-footer">
                <span id="selectionFooterSummary" class="selection-footer-summary">Nenhuma imagem selecionada</span>
                <div class="selection-footer-actions">
                    <button type="button" class="btn-action btn-secondary fecharModal">Cancelar</button>
                    <button type="button" class="btn-action btn-primary" id="btnAdicionarSelecionadas" disabled>
                        <i class="fa-solid fa-check"></i> Adicionar selecionadas
                    </button>
                </div>
            </div>
        </div>
    </div>

    <!-- ====== Floating Bar (Planejamento) ====== -->
    <div class="floating-bar hidden" id="floatingBar">
        <span class="count-label"><strong id="floatingCount">0</strong> entrega(s) selecionada(s)</span>
        <button class="btn-action btn-primary" id="btnGerarCronograma">
            <i class="fa-solid fa-calendar-days"></i> Gerar Cronograma
        </button>
    </div>

    <!-- ====== Modal: Prioridade ====== -->
    <div id="modalPrioridade" class="modal">
        <div class="modal-content">
            <div class="modal-header">
                <h2 class="modal-title">
                    <i class="fa-solid fa-arrow-down-1-9" style="color:var(--accent);margin-right:8px;"></i>Defina a
                    prioridade de execução
                </h2>
                <button class="modal-close fecharModal"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="modal-body">
                <p style="font-size:12px;color:var(--text-tertiary);margin:0 0 12px;">Arraste para reordenar. A entrega
                    no topo será priorizada.</p>
                <ul class="priority-list" id="priorityList"></ul>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn-action btn-secondary fecharModal">Cancelar</button>
                <button type="button" class="btn-action btn-primary" id="btnConfirmarPrioridade">
                    <i class="fa-solid fa-calendar-days"></i> Gerar Cronograma
                </button>
            </div>
        </div>
    </div>

    <!-- ====== Modal: Cronograma ====== -->
    <div id="cronogramaModal" class="modal">
        <div class="modal-content modal-xl">
            <div class="modal-header">
                <h2 class="modal-title">
                    <i class="fa-solid fa-calendar-days" style="color:var(--accent);margin-right:8px;"></i>Cronograma de
                    Conclusão
                </h2>
                <button class="modal-close fecharModal"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="modal-body" id="cronogramaBody">
                <div class="cronograma-view-toggle" id="cronogramaViewToggle" style="display:none;">
                    <button class="vt-btn active" data-view="table"><i class="fa-solid fa-table-list"></i>
                        Tabela</button>
                    <button class="vt-btn" data-view="gantt"><i class="fa-solid fa-chart-gantt"></i> Gantt</button>
                </div>
                <div class="cronograma-tabs" id="cronogramaTabs"></div>
                <div id="cronogramaContent"></div>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn-action btn-secondary fecharModal">Fechar</button>
            </div>
        </div>
    </div>

    <!-- ====== Modal: Relatório de Produção ====== -->
    <div id="modalRelatorioProducao" class="modal">
        <div class="modal-content modal-relatorio">
            <div class="modal-header">
                <div class="relatorio-header-left">
                    <i class="fa-solid fa-chart-bar" style="color:var(--accent);font-size:18px;"></i>
                    <div>
                        <h2 class="modal-title" style="margin:0;">Relatório de Produção</h2>
                        <p class="relatorio-subtitle">Acompanhe o histórico de prazos e entregas do projeto</p>
                    </div>
                </div>
                <button class="modal-close fecharModal"><i class="fa-solid fa-xmark"></i></button>
            </div>

            <!-- Obra selector -->
            <div class="relatorio-obra-bar">
                <div class="filter-group" style="flex:1;">
                    <label class="filter-label">Obra</label>
                    <select id="relatorioObraSelect" class="filter-select">
                        <option value="">Selecione uma obra...</option>
                        <?php foreach ($obras as $o): ?>
                            <option value="<?= intval($o['idobra']); ?>"><?= htmlspecialchars($o['nomenclatura']); ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <button class="btn-apply" id="btnCarregarRelatorio">
                    <i class="fa-solid fa-magnifying-glass"></i> Carregar
                </button>
            </div>

            <div class="modal-body relatorio-body" id="relatorioBody">
                <div class="relatorio-empty" id="relatorioEmpty">
                    <i class="fa-solid fa-chart-bar" style="font-size:40px;color:var(--text-muted);margin-bottom:12px;"></i>
                    <p>Selecione uma obra para visualizar o relatório.</p>
                </div>

                <!-- Loaded content rendered by JS -->
                <div id="relatorioContent" style="display:none;">

                    <!-- Info geral -->
                    <div class="relatorio-info-bar" id="relatorioInfoBar"></div>

                    <!-- Summary cards -->
                    <div class="relatorio-summary" id="relatorioSummary"></div>

                    <!-- Etapas accordion -->
                    <div class="relatorio-etapas" id="relatorioEtapas"></div>

                </div>

                <!-- Loading -->
                <div class="relatorio-loading" id="relatorioLoading" style="display:none;">
                    <i class="fa-solid fa-circle-notch fa-spin" style="font-size:32px;color:var(--accent);"></i>
                    <p>Carregando dados…</p>
                </div>
            </div>

            <div class="modal-footer">
                <button type="button" class="btn-action btn-secondary fecharModal">Fechar</button>
                <button type="button" class="btn-action btn-primary" id="btnExportarRelatorio" style="display:none;">
                    <i class="fa-solid fa-file-pdf"></i> Exportar PDF
                </button>
            </div>
        </div>
    </div>

    <!-- Scripts -->
    <script>
        window.STATUS_IMAGENS = <?php
                                $statusArr = [];
                                foreach ($status_imagens as $s) {
                                    $statusArr[] = [
                                        'id' => intval($s['idstatus'] ?? $s['id'] ?? 0),
                                        'nome' => htmlspecialchars_decode($s['nome_status'] ?? $s['nome'] ?? '')
                                    ];
                                }
                                echo json_encode($statusArr);
                                ?>;
    </script>
    <script src="https://code.jquery.com/jquery-3.6.0.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/sweetalert2@11"></script>
    <script src="https://cdn.jsdelivr.net/npm/toastify-js"></script>
    <script src="https://cdn.jsdelivr.net/npm/sortablejs@1.15.6/Sortable.min.js"></script>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"></script>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.25/jspdf.plugin.autotable.min.js"></script>
    <?php flow_motion_assets('../'); ?>
    <script src="<?php echo asset_url('../assets/js/components/flow-task-overlay.js') . '&t=' . filemtime(__DIR__ . '/../assets/js/components/flow-task-overlay.js'); ?>"></script>
    <script src="<?php echo asset_url('central-model.js') . '&t=' . filemtime(__DIR__ . '/central-model.js'); ?>"></script>
    <script src="<?php echo asset_url('card-ui.js') . '&t=' . filemtime(__DIR__ . '/card-ui.js'); ?>"></script>
    <script src="<?php echo asset_url('central.js') . '&t=' . filemtime(__DIR__ . '/central.js'); ?>"></script>
    <script src="<?php echo asset_url('script.js') . '&t=' . filemtime(__DIR__ . '/script.js'); ?>"></script>
    <script>
        window.FlowMotion && window.FlowMotion.init();
    </script>
    <script src="<?php echo asset_url('../script/sidebar.js'); ?>"></script>
    <script src="<?php echo asset_url('../script/controleSessao.js'); ?>&authReturn=1"></script>
</body>

</html>
