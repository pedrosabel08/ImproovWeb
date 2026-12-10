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

// Verificar se o usuário está logado


include_once __DIR__ . '/../conexao.php';

include '../conexaoMain.php';

$idusuario = $_SESSION['idusuario'];
$tela_atual = basename($_SERVER['PHP_SELF']);
if (empty($_SESSION['render_ef_csrf'])) {
    $_SESSION['render_ef_csrf'] = bin2hex(random_bytes(32));
}
$renderEfCsrf = $_SESSION['render_ef_csrf'];
require_once __DIR__ . '/deadline_diagnostic_flow.php';
$diagnosticReady = render_diagnostic_ready($conn);
$diagnosticManager = false;
if (!empty($_SESSION['idcolaborador'])) {
    $roles = array_column(render_ef_rows($conn, 'SELECT c.nome FROM usuario_cargo uc
        JOIN cargo c ON c.id=uc.cargo_id WHERE uc.usuario_id=?', 'i', [(int) $idusuario]), 'nome');
    $diagnosticManager = render_ef_manager($_SESSION, $roles);
}
// Use DB server time for ultima_atividade to avoid clock/timezone mismatches
// $ultima_atividade = date('Y-m-d H:i:s');

// We already extracted needed session values; close the session to release the lock
// before performing heavier DB work below.
if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}

// Use MySQL NOW() so the database records its own current timestamp
$sql2 = "UPDATE logs_usuarios 
         SET tela_atual = ?, ultima_atividade = NOW()
         WHERE usuario_id = ?";
$stmt2 = $conn->prepare($sql2);

if (!$stmt2) {
    die("Erro no prepare: " . $conn->error);
}

// 'si' indica os tipos: string, integer
$stmt2->bind_param("si", $tela_atual, $idusuario);

if (!$stmt2->execute()) {
    die("Erro no execute: " . $stmt2->error);
}
$stmt2->close();

$conn = conectarBanco();

$clientes = obterClientes($conn);
$obras = obterObras($conn);
$obras_inativas = obterObras($conn, 1);
$colaboradores = obterColaboradores($conn);
$status_imagens = obterStatusImagens($conn);
$funcoes = obterFuncoes($conn);

$conn->close();

?>

<!DOCTYPE html>
<html lang="pt-br">

<head>
    <?= flow_auth_navigation_script() ?>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="stylesheet" href="<?php echo asset_url('style.css') . '&t=' . filemtime(__DIR__ . '/style.css'); ?>">
    <link rel="stylesheet" href="<?php echo asset_url('../css/styleSidebar.css'); ?>">
    <link rel="stylesheet" href="<?php echo asset_url('../css/modalSessao.css'); ?>">

    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/toastify-js/src/toastify.min.css">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/sweetalert2@11/dist/sweetalert2.min.css">


    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.6.0/css/all.min.css"
        integrity="sha512-Kc323vGBEqzTmouAECnVceyQqyqdsSiqLQISBL29aUW4U/M7pSPA/gEUZQqv1cwx4OnYxTxve5UMg5GT6L4JJg=="
        crossorigin="anonymous" referrerpolicy="no-referrer" />
    <link rel="stylesheet" href="<?php echo asset_url('center.css') . '&t=' . filemtime(__DIR__ . '/center.css'); ?>">
    <?php require __DIR__ . '/../includes/page-head.php'; ?>
</head>

<body>
    <?php include '../sidebar.php'; ?>

    <div class="container render-center">

        <!-- Page Header -->
        <div class="page-header" data-motion="header">
            <div class="page-header-left">
                <img src="../gif/assinatura_preto.gif" alt="Improov" class="page-header-logo" id="gif">
                <div class="page-title-wrap">
                    <h1 class="page-title">Renders</h1>
                    <span class="page-subtitle">Central de renderização e acompanhamento de jobs</span>
                </div>
            </div>
            <div class="results-summary">
                <?php if ($diagnosticReady && $diagnosticManager): ?>
                    <button type="button" class="btn-action" id="openDeadlineIncidents">
                        <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Incidentes do Deadline
                    </button>
                <?php endif; ?>
                <span class="results-badge" id="resultsBadge">
                    <i class="fa-solid fa-layer-group"></i>
                    <span id="resultsCount">—</span><span id="resultsTotal" class="results-total"></span> <span id="resultsUnit">renders</span>
                    <span class="filter-active-dot" id="filterDot"></span>
                </span>
            </div>
        </div>

        <?php require __DIR__ . '/overview-panel.php'; ?>
        <?php require __DIR__ . '/preparation-panel.php'; ?>
        <section id="renderLibrary" class="render-library" role="tabpanel" aria-labelledby="tabPending">
            <section class="overview-metrics" id="renderMetrics" aria-label="Indicadores de renders">
                <?php foreach ([
                    'rendering' => ['Em execução', 'fa-play', 'blue', 'Imagens únicas em renderização no Deadline'],
                    'queued' => ['Na fila', 'fa-list', 'slate', 'Imagens aguardando execução no Flow ou no Deadline'],
                    'rework' => ['Com retrabalho', 'fa-rotate-right', 'amber', 'Imagens reprovadas ou em retrabalho'],
                    'error' => ['Com erro', 'fa-triangle-exclamation', 'red', 'Imagens com falha de processamento'],
                ] as $key => [$label, $icon, $tone, $description]): ?>
                    <div class="overview-metric tone-<?= $tone ?>" title="<?= $description ?>">
                        <span><i class="fa-solid <?= $icon ?>" aria-hidden="true"></i><?= $label ?></span>
                        <strong data-render-metric="<?= $key ?>">—</strong>
                    </div>
                <?php endforeach; ?>
                <div class="overview-metrics-secondary">
                    <?php foreach ([
                        'success_rate' => ['Taxa de sucesso', 'fa-check', 'green', 'Imagens aprovadas entre as que têm resultado de aprovação, erro ou retrabalho'],
                        'per_day' => ['Média por dia', 'fa-chart-line', 'slate', 'Imagens únicas divididas pelos dias do período filtrado'],
                        'mean_seconds' => ['Tempo médio', 'fa-clock', 'slate', 'Duração média das execuções com início e conclusão registrados'],
                    ] as $key => [$label, $icon, $tone, $description]): ?>
                        <div class="overview-metric tone-<?= $tone ?>" title="<?= $description ?>">
                            <span><i class="fa-solid <?= $icon ?>" aria-hidden="true"></i><?= $label ?></span>
                            <strong data-render-metric="<?= $key ?>">—</strong>
                            <?php if ($key === 'success_rate'): ?>
                                <progress id="renderSuccessProgress" aria-label="Taxa de sucesso" max="100" hidden></progress>
                            <?php endif; ?>
                        </div>
                    <?php endforeach; ?>
                </div>
            </section>
        <button type="button" id="filter-toggle-btn" aria-expanded="false" aria-controls="filters" class="render-filter-toggle">
            <i class="fa-solid fa-filter" aria-hidden="true"></i> Filtros
        </button>
        <!-- Filter Bar -->
        <div class="filters" id="filters" data-motion="toolbar">

            <div class="filter-search">
                <label for="filterSearch"> <i class="fa-solid fa-magnifying-glass"></i> Buscar</label>
                <div class="input-wrap">
                    <i class="fa-solid fa-magnifying-glass search-icon"></i>
                    <input type="text" id="filterSearch" placeholder="Nome da imagem, obra, responsável…">
                </div>
            </div>

            <div class="filter-item">
                <label for="filterStatus"><i class="fa-solid fa-circle-dot"></i> Status</label>
                <select id="filterStatus"></select>
            </div>

            <div class="filter-item">
                <label for="filterStatusImagem"><i class="fa-solid fa-image"></i> Status Imagem</label>
                <select id="filterStatusImagem"></select>
            </div>

            <div class="filter-item">
                <label for="filterObra"><i class="fa-solid fa-building"></i> Obra</label>
                <select id="filterObra"></select>
            </div>

            <div class="filter-item">
                <label for="filterColaborador"><i class="fa-solid fa-user"></i> Responsável</label>
                <select id="filterColaborador"></select>
            </div>

            <div class="filter-date-group">
                <label><i class="fa-solid fa-calendar"></i> Período</label>
                <div class="filter-date-range">
                    <input type="date" id="filterDateFrom" aria-label="Data inicial" title="Data inicial">
                    <span>até</span>
                    <input type="date" id="filterDateTo" aria-label="Data final" title="Data final">
                </div>
            </div>

            <div class="filter-actions">
                <button type="button" class="btn-apply" id="btnAplicar">Aplicar</button>
                <button type="button" class="btn-clear" id="btnLimpar">Limpar</button>
            </div>

        </div>

        <!-- Render Grid + Load More (scrollable area) -->
        <div class="grid-scroll-area" data-motion="section">
            <div class="render-view-switch" id="renderViewSwitch" hidden aria-label="Visualização dos aprovados">
                <button type="button" data-library-layout="cards" aria-label="Cards" aria-pressed="true" title="Cards"><i class="fa-solid fa-table-cells-large" aria-hidden="true"></i></button>
                <button type="button" data-library-layout="list" aria-label="Lista" aria-pressed="false" title="Lista"><i class="fa-solid fa-list" aria-hidden="true"></i></button>
            </div>
            <div class="render-loading" id="renderLoading" role="status">
                <canvas data-thinking-orb data-orb-state="composing" data-orb-size="44" aria-label="Carregando renders"></canvas>
                <span>Carregando renders…</span>
            </div>
            <div id="renderGrid" class="render-grid" data-motion-group="cards" aria-busy="true"></div>

            <!-- Load more -->
            <div class="load-more-wrap" id="loadMoreWrap" style="display:none;">
                <button type="button" class="btn-load-more" id="btnLoadMore">
                    <i class="fa-solid fa-plus" aria-hidden="true"></i>
                    <canvas data-thinking-orb data-orb-state="composing" data-orb-size="21" aria-label="Carregando mais renders" hidden></canvas>
                    Carregar mais
                    <span class="load-more-counter" id="loadMoreCounter"></span>
                </button>
            </div>
        </div>

        </section>
        <?php require __DIR__ . '/farm-panel.php'; ?>
    </div><!-- /.container -->

    <!-- ===== CONTEXT MENU: TROCAR RESPONSÁVEL ===== -->
    <div id="ctxMenu" class="ctx-menu">
        <div class="ctx-menu-title">
            <i class="fa-solid fa-user-pen"></i> Trocar Responsável
        </div>
        <select id="ctxResponsavelSelect"></select>
        <button id="ctxSalvar" class="ctx-btn-salvar">
            <i class="fa-solid fa-check"></i> Salvar
        </button>
    </div>

    <!-- ===== JOB DETAILS MODAL ===== -->
    <div id="myModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="modal_imagem_id">
        <div class="modal-content">

            <!-- Header -->
            <div class="modal-header">
                <div class="modal-header-left">
                    <span class="modal-title" id="modal_imagem_id">—</span>
                    <span class="modal-subtitle">
                        <span id="modal_obra_nome"></span>
                        <span id="modal_stage"></span>
                        <span id="modal_status_badge"></span>
                    </span>
                </div>
                <div class="modal-header-right">
                    <button class="modal-close" id="closeModal" title="Fechar" aria-label="Fechar detalhes do render">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>

            <!-- Body: preview + details -->
            <div class="modal-body">

                <section id="modalDeadline" class="deadline-summary" aria-labelledby="deadlineSummaryTitle" hidden>
                    <div class="deadline-summary-heading">
                        <h2 id="deadlineSummaryTitle">Renderização</h2>
                        <small id="modal_deadline_sync">Sincronização indisponível</small>
                    </div>
                    <dl class="deadline-summary-metrics">
                        <div><dt>Status no Deadline</dt><dd id="modal_deadline_state">—</dd></div>
                        <div><dt>Worker em uso</dt><dd id="modal_deadline_worker">—</dd></div>
                        <div><dt>Tarefas em execução</dt><dd id="modal_deadline_running">—</dd></div>
                        <div><dt>Tarefas com erro</dt><dd id="modal_deadline_failed">—</dd></div>
                    </dl>
                    <?php if ($diagnosticManager || $diagnosticReady): ?>
                        <button type="button" class="errors-toggle deadline-summary-action" id="openDeadlineRecovery" aria-haspopup="dialog">
                            Gerenciar job
                        </button>
                    <?php endif; ?>
                    <div id="modalDeadlineProgress"></div>
                    <div class="deadline-detail-times" id="modalDeadlineTimes" hidden>
                        <div><span>Decorrido</span><strong id="modalDeadlineElapsed">—</strong></div>
                        <div><span>Restante estimado</span><strong id="modalDeadlineRemaining">—</strong></div>
                    </div>
                </section>

                <!-- Left: image preview + gallery -->
                <div class="modal-preview-panel">
                    <img id="modalPreviewImg" class="modal-main-img" src="../assets/logo.jpg" alt="Prévia do render" tabindex="0" role="button" aria-label="Ampliar prévia do render">
                    <div class="modal-gallery" id="modalGallery"></div>
                </div>

                <!-- Right: info panels -->
                <div class="modal-details-panel">

                    <!-- Section: Identificação -->
                    <div class="detail-section">
                        <div class="detail-section-title">
                            <i class="fa-solid fa-fingerprint"></i> Identificação
                        </div>
                        <div class="detail-grid">
                            <div class="detail-row">
                                <span class="detail-label">ID do render</span>
                                <span class="detail-value" id="modal_idrender">—</span>
                            </div>
                            <div class="detail-row">
                                <span class="detail-label">Número BG</span>
                                <span class="detail-value" id="modal_numero_bg">—</span>
                            </div>
                            <div class="detail-row"><span class="detail-label">Tipo</span><span class="detail-value" id="modal_image_type">—</span></div>
                            <div class="detail-row">
                                <span class="detail-label">Resolução</span>
                                <span class="detail-value" id="modal_resolution">Não informada</span>
                            </div>
                        </div>
                    </div>

                    <!-- Section: Processo -->
                    <div class="detail-section">
                        <div class="detail-section-title">
                            <i class="fa-solid fa-gears"></i> Processo
                        </div>
                        <div class="detail-grid">
                            <div class="detail-row">
                                <span class="detail-label">Status</span>
                                <span class="detail-value" id="modal_status">—</span>
                            </div>
                            <div class="detail-row">
                                <span class="detail-label">Etapa da imagem</span>
                                <span class="detail-value" id="modal_status_id">—</span>
                            </div>
                            <div class="detail-row">
                                <span class="detail-label">Responsável</span>
                                <span class="detail-value" id="modal_responsavel_id">—</span>
                            </div>
                            <div class="detail-row">
                                <span class="detail-label">Computador</span>
                                <span class="detail-value" id="modal_computer">—</span>
                            </div>
                            <div class="detail-row manual-completion-detail" id="manualCompletionDetail" style="display:none;">
                                <span class="detail-label">Execução</span>
                                <span class="detail-value" id="modal_manual_completion">—</span>
                            </div>
                            <div class="detail-row" id="errorsContainer" style="display:none;">
                                <span class="detail-label">Erros</span>
                                <button class="errors-toggle" id="toggleErrors">
                                    <i class="fa-solid fa-triangle-exclamation"></i>
                                    Ver erros
                                    <i class="fa-solid fa-chevron-down chevron" style="margin-left:auto;"></i>
                                </button>
                                <div class="errors-body" id="modal_errors"></div>
                            </div>
                        </div>
                    </div>

                    <!-- Section: Técnico -->
                    <div class="detail-section">
                        <div class="detail-section-title">
                            <i class="fa-solid fa-folder-open"></i> Arquivos
                        </div>
                        <div class="detail-grid">
                            <div class="detail-row">
                                <span class="detail-label">Pasta Render</span>
                                <span class="detail-value path" id="modal_job_folder">—</span>
                            </div>
                            <div class="detail-row">
                                <span class="detail-label">Prévia JPG</span>
                                <span class="detail-value path" id="modal_previa_jpg">—</span>
                            </div>
                        </div>
                    </div>

                </div><!-- /.modal-details-panel -->
                <section class="render-history" aria-label="Histórico de processamento">
                    <div class="history-tabs" role="group" aria-label="Histórico do render">
                        <button type="button" data-history-tab="timeline" aria-controls="historyTimeline" aria-pressed="true"><i class="fa-regular fa-clock" aria-hidden="true"></i> Linha do tempo</button>
                        <button type="button" data-history-tab="attempts" aria-controls="historyAttempts" aria-pressed="false"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Tentativas <span id="attemptCount"></span></button>
                        <button type="button" data-history-tab="logs" aria-controls="historyLogs" aria-pressed="false"><i class="fa-regular fa-file-lines" aria-hidden="true"></i> Logs</button>
                    </div>
                    <div id="historyTimeline">
                        <div id="timelineLoading" class="render-loading" role="status" hidden>
                            <canvas data-thinking-orb data-orb-state="composing" data-orb-size="32" aria-label="Carregando linha do tempo"></canvas>
                            <span>Carregando linha do tempo…</span>
                        </div>
                        <div id="renderTimeline" class="render-timeline"></div>
                    </div>
                    <div id="historyAttempts" class="history-entries" hidden></div>
                    <div id="historyLogs" class="history-entries" hidden></div>
                </section>
            </div><!-- /.modal-body -->

            <!-- Footer: actions -->
            <div class="modal-footer">
                <div class="modal-more-actions">
                    <button type="button" class="modal-more-trigger" id="modalMoreActions" aria-label="Mais ações" aria-haspopup="menu" aria-expanded="false">
                        <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
                    </button>
                    <div class="modal-more-menu" id="modalMoreMenu" role="menu" aria-hidden="true">
                        <button type="button" class="btn-action btn-render-ef" id="renderHighResolution" role="menuitem" disabled>
                            <i class="fa-solid fa-expand" aria-hidden="true"></i> Enviar render em alta
                        </button>
                        <button type="button" class="btn-action btn-excluir" id="deleteRender" role="menuitem">
                            <i class="fa-solid fa-trash"></i> Excluir
                        </button>
                    </div>
                </div>
                <button type="button" class="btn-action btn-reprovar" id="reprovarRender">
                    <i class="fa-solid fa-rotate-right"></i> Reprovar
                </button>
                <button type="button" class="btn-action btn-manual" id="completeRenderManually" style="display:none;">
                    <i class="fa-solid fa-hand"></i> Feito manualmente
                </button>
                <button type="button" class="btn-action btn-aprovar" id="aprovarRender">
                    <i class="fa-solid fa-check"></i> Aprovar
                </button>
                <button type="button" class="btn-action" id="openRenderReferences">
                    <i class="fa-solid fa-images"></i> Referências
                </button>
            </div>

        </div><!-- /.modal-content -->
    </div><!-- /#myModal -->


    <?php if ($diagnosticManager || $diagnosticReady): ?>
        <dialog id="deadlineRecovery" class="modal-content deadline-recovery" aria-labelledby="deadlineRecoveryTitle"
            data-manager="<?= $diagnosticManager ? '1' : '0' ?>"
            data-csrf="<?= htmlspecialchars($renderEfCsrf, ENT_QUOTES, 'UTF-8') ?>">
            <header class="deadline-recovery-header">
                <div>
                    <h2 id="deadlineRecoveryTitle">Gerenciamento do job</h2>
                    <p id="deadlineRecoveryImage"></p>
                </div>
                <button type="button" class="modal-close" id="closeDeadlineRecovery" aria-label="Fechar gerenciamento do job">
                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                </button>
            </header>
            <div class="deadline-recovery-toolbar deadline-recovery-jobbar">
                <label>Job selecionado <select id="deadlineRecoveryJob"></select></label>
                <dl class="deadline-recovery-metrics">
                    <div><dt>Situação</dt><dd><span id="deadlineRecoveryState" class="deadline-badge">—</span></dd></div>
                    <div><dt>Worker atual</dt><dd id="deadlineRecoveryWorker">—</dd></div>
                    <div><dt>Em execução</dt><dd id="deadlineRecoveryRunning">—</dd></div>
                    <div><dt>Falhas</dt><dd id="deadlineRecoveryFailed">—</dd></div>
                </dl>
                <?php if ($diagnosticManager): ?>
                    <button type="button" class="errors-toggle" id="deadlineRecoveryRefresh"><i class="fa-solid fa-rotate" aria-hidden="true"></i> Atualizar</button>
                <?php endif; ?>
            </div>
            <div class="deadline-recovery-tabs" role="tablist" aria-label="Gerenciamento do job">
                <button type="button" role="tab" id="deadlineActionsTab" aria-controls="deadlineActions" aria-selected="true"><i class="fa-solid fa-play" aria-hidden="true"></i> Ações</button>
                <button type="button" role="tab" id="deadlineMachinesTab" aria-controls="deadlineMachines" aria-selected="false" tabindex="-1"><i class="fa-solid fa-server" aria-hidden="true"></i> Máquinas</button>
                <button type="button" role="tab" id="deadlineHistoryTab" aria-controls="deadlineHistory" aria-selected="false" tabindex="-1"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Histórico</button>
            </div>
            <div class="deadline-recovery-scroll">
                <div class="deadline-recovery-feedback" role="status">
                    <canvas id="deadlineRecoveryLoading" data-thinking-orb data-orb-state="composing" data-orb-size="26" aria-label="Consultando o Deadline" hidden></canvas>
                    <span id="deadlineRecoveryStatus"></span>
                </div>
                <div id="deadlineRecoveryContent">
                    <div id="deadlineActions" role="tabpanel" aria-labelledby="deadlineActionsTab" tabindex="0"></div>
                    <div id="deadlineMachines" role="tabpanel" aria-labelledby="deadlineMachinesTab" tabindex="0" hidden></div>
                    <div id="deadlineHistory" role="tabpanel" aria-labelledby="deadlineHistoryTab" tabindex="0" hidden>
                        <?php if ($diagnosticReady): ?>
                            <button type="button" class="errors-toggle" id="openRenderDiagnoses">Ver diagnóstico completo da imagem</button>
                        <?php endif; ?>
                        <div id="deadlineRecoveryHistory"></div>
                    </div>
                </div>
            </div>
        </dialog>
    <?php endif; ?>

    <?php if ($diagnosticReady): ?>
        <dialog id="deadlineDiagnosis" class="modal-content deadline-diagnosis" aria-labelledby="deadlineDiagnosisTitle">
            <div class="modal-header dd-header">
                <h2 class="modal-title" id="deadlineDiagnosisTitle"><i class="fa-solid fa-wave-square" aria-hidden="true"></i> Diagnóstico do Deadline</h2>
                <div id="deadlineDiagnosisStatus" class="dd-load" role="status" hidden>
                    <canvas data-thinking-orb data-orb-state="composing" data-orb-size="26" aria-label="Carregando diagnóstico"></canvas>
                    <span>Carregando diagnóstico…</span>
                </div>
                <form method="dialog"><button class="modal-close" aria-label="Fechar diagnóstico" autofocus>&times;</button></form>
            </div>
            <nav class="dd-tabs" id="deadlineDiagnosisTabs" aria-label="Seções do diagnóstico"></nav>
            <div class="modal-details-panel dd-scroll">
                <section id="deadlineDiagnosisDashboard" hidden>
                    <h3>Resumo <span id="deadlineDiagnosisPeriod"></span></h3>
                    <div class="dd-metrics" id="deadlineDiagnosisMetrics"></div>
                    <form id="deadlineDiagnosisFilters" class="dd-filters">
                        <div class="dd-filter-heading">
                            <h3><i class="fa-solid fa-filter" aria-hidden="true"></i> Filtros</h3>
                            <button class="dd-button dd-clear" type="button">Limpar filtros</button>
                        </div>
                        <div class="dd-filter-grid">
                            <label>Período <select name="period">
                                <option value="1">Últimas 24 horas</option><option value="7">Últimos 7 dias</option>
                                <option value="30" selected>Últimos 30 dias</option><option value="custom">Intervalo personalizado</option>
                            </select></label>
                            <label>Worker <select name="worker"><option value="">Todos</option></select></label>
                            <label>Renderer <select name="renderer"><option value="">Todos</option></select></label>
                            <label>Tipo de ocorrência <select name="category"><option value="">Todos</option></select></label>
                            <label>Status <select name="state"><option value="">Todos</option><option value="open">Aberto</option>
                                <option value="monitoring">Em monitoramento</option><option value="resolved">Resolvido</option>
                            </select></label>
                            <button type="submit" class="dd-button dd-primary"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i> Aplicar filtros</button>
                        </div>
                        <div class="dd-dates" hidden>
                            <label>De <input type="date" name="start" disabled></label>
                            <label>Até <input type="date" name="end" disabled></label>
                            <small>Horário de São Paulo</small>
                        </div>
                    </form>
                </section>
                <div id="deadlineDiagnosisContent"></div>
            </div>
        </dialog>
    <?php endif; ?>
    <?php if ($diagnosticManager || $diagnosticReady): ?>
        <script src="<?= asset_url('deadline-recovery.js') . '&t=' . filemtime(__DIR__ . '/deadline-recovery.js') ?>" defer></script>
    <?php endif; ?>
    <div id="renderEfModal" class="render-ef-overlay" hidden>
        <section class="render-ef-dialog" role="dialog" aria-modal="true" aria-labelledby="renderEfTitle" data-csrf="<?php echo htmlspecialchars($renderEfCsrf, ENT_QUOTES, 'UTF-8'); ?>">
            <header><div><h2 id="renderEfTitle">Enviar render em alta</h2><p>Configuração do render aprovado · arquivo final confirmado</p></div><button type="button" id="renderEfClose" class="modal-close" aria-label="Fechar render em alta"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></header>
            <div class="render-ef-status" role="status" aria-live="polite" aria-atomic="true">
                <canvas id="renderEfOrb" data-thinking-orb data-orb-state="composing" data-orb-size="56" aria-label="Conferindo o render"></canvas>
                <div><strong id="renderEfStage">Conferindo o render</strong><p id="renderEfMessage"></p></div>
            </div>
            <p id="renderEfWorkerWarning" class="render-ef-warning" role="alert" hidden>O worker atualizado não confirmou atividade recentemente. A solicitação permanecerá na fila até ele ficar disponível.</p>
            <ol class="render-ef-steps" aria-label="Etapas do envio"><li data-ef-step="0">Recuperar configuração</li><li data-ef-step="1">Revisar destino</li><li data-ef-step="2">Criar Job em alta</li><li data-ef-step="3">Registrar no Flow</li><li data-ef-step="4">Liberar render</li></ol>
            <dl id="renderEfContext" class="render-ef-details"></dl>
            <form id="renderEfSource" class="render-ef-form" hidden>
                <input type="hidden" name="origin" value="NAS">
                <label id="renderEfFileLabel">Arquivo .max final<select id="renderEfFile" name="file_id" required><option value="">Selecione o arquivo aprovado</option></select></label>
                <label>Maior dimensão da alta (px)<input id="renderEfTargetEdge" name="edge" type="number" min="1" max="65536" value="5000" required></label>
                <p id="renderEfFileInfo" class="render-ef-notice"></p>
                <label class="render-ef-check"><input name="file_confirmed" type="checkbox" value="1" required> Confirmo que este é o arquivo .max final desta imagem.</label>
                <button type="submit" class="btn-action">Preparar render em alta</button>
            </form>
            <form id="renderEfConfiguration" class="render-ef-form" hidden>
                <p class="render-ef-notice">O Deadline não informou a resolução original. Preencha as dimensões comprovadas do render aprovado para preservar sua proporção.</p>
                <label>Largura original (px)<input name="source_width" type="number" min="1" max="65536" required></label>
                <label>Altura original (px)<input name="source_height" type="number" min="1" max="65536" required></label>
                <label class="render-ef-check"><input name="dimensions_confirmed" type="checkbox" value="1" required> Confirmo as dimensões originais do render aprovado.</label>
                <button type="submit" class="btn-action">Confirmar dimensões</button>
            </form>
            <ul id="renderEfBlockers" class="render-ef-warning" hidden></ul>
            <dl id="renderEfDetails" class="render-ef-details" hidden></dl>
            <details id="renderEfDependencies" hidden><summary>Saídas do render</summary><div></div></details>
            <details id="renderEfHistory"><summary>Histórico de solicitações</summary><ol></ol></details>
            <p id="renderEfBackground" class="render-ef-notice" hidden>A solicitação continua após fechar esta janela. Use Render em alta novamente para acompanhar.</p>
            <p id="renderEfNotice" class="render-ef-notice" hidden>O Job será criado suspenso e liberado somente após validação e vínculo no Flow. A submissão real depende da habilitação autorizada no serviço.</p>
            <footer><button type="button" id="renderEfCancel" class="btn-action">Fechar</button><button type="button" id="renderEfAbandon" class="btn-action" hidden>Encerrar preparação</button><button type="button" id="renderEfNew" class="btn-action" hidden>Nova preparação</button><button type="button" id="renderEfRetry" class="btn-action" hidden>Reconciliar o mesmo Job</button><button type="button" id="renderEfConfirm" class="btn-action btn-render-ef" hidden>Enviar render em alta</button><button type="button" id="renderEfOpen" class="btn-action btn-render-ef" hidden>Abrir render em alta</button></footer>
        </section>
    </div>

    <!-- ===== POS MODAL ===== -->
    <div id="modalPOS" class="modal">
        <div class="modal-pos-content">
            <h2><i class="fa-solid fa-wand-magic-sparkles" style="color:var(--accent);margin-right:8px;"></i>Referências de Pós-Produção</h2>
            <input type="hidden" id="pos_render_id">
            <div class="modal-pos-field">
                <label for="pos_caminho">Caminho / Referências</label>
                <textarea id="pos_caminho" placeholder="Cole o caminho ou link das referências…"></textarea>
            </div>
            <div class="modal-pos-field">
                <label for="pos_referencias">Observações</label>
                <textarea id="pos_referencias" placeholder="Observações adicionais…"></textarea>
            </div>
            <div class="modal-pos-field">
                <label for="pos_references_files">Imagens de referência</label>
                <input id="pos_references_files" type="file" accept="image/jpeg,image/png,image/webp" multiple>
                <small class="reference-help">JPG, PNG ou WEBP, até 10 MB por arquivo.</small>
                <div id="posReferencesPreview" class="pos-references-preview" aria-live="polite"></div>
            </div>
            <div class="modal-pos-actions">
                <button class="btn-pos-fechar" id="fecharPOS">Fechar</button>
                <button class="btn-pos-enviar" id="enviarPOS">
                    <i class="fa-solid fa-paper-plane"></i> Enviar
                </button>
            </div>
        </div>
    </div>

    <div id="renderReferenceReviewModal" class="modal render-reference-review" aria-hidden="true">
        <section class="render-reference-review__dialog" aria-labelledby="rrTitle">
            <header class="render-reference-review__header">
                <div>
                    <h2 id="rrTitle">Referências e revisão</h2>
                    <p>Prepare as referências, comentários e anotações antes de enviar para a Pós.</p>
                </div><button type="button" id="rrClose" class="modal-close" aria-label="Fechar"><i class="fa-solid fa-xmark"></i></button>
            </header>
            <div class="render-reference-review__body">
                <aside class="rr-sidebar"><label class="rr-upload"><i class="fa-solid fa-plus"></i> Adicionar referências<input id="rrFiles" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>
                    <div id="rrReferenceList" class="rr-reference-list"></div>
                </aside>
                <main class="rr-workspace">
                    <div class="rr-toolbar" role="toolbar"><button type="button" data-rr-tool="select" class="is-active"><i class="fa-solid fa-arrow-pointer"></i> Selecionar</button><button type="button" data-rr-tool="pencil"><i class="fa-solid fa-pen"></i> Lápis</button><button type="button" data-rr-tool="arrow"><i class="fa-solid fa-arrow-right"></i> Seta</button><button type="button" data-rr-tool="rectangle"><i class="fa-regular fa-square"></i> Retângulo</button><button type="button" data-rr-tool="circle"><i class="fa-regular fa-circle"></i> Círculo</button><button type="button" data-rr-tool="eraser"><i class="fa-solid fa-eraser"></i> Apagar</button><label class="rr-toolbar-control"><span>Cor</span><input id="rrColor" type="color" value="#f59e0b"></label><label class="rr-toolbar-control"><span>Espessura</span><select id="rrWidth">
                                <option value="2">2px</option>
                                <option value="4">4px</option>
                                <option value="6">6px</option>
                            </select></label></div>
                    <div id="rrStage" class="rr-stage" data-tool="select">
                        <div id="rrLayer" class="rr-layer"><img id="rrImage" alt="Referência selecionada"><canvas id="rrCanvas"></canvas></div><span id="rrZoomLabel" class="rr-zoom-label">100%</span>
                    </div>
                    <p class="rr-help">Ctrl + roda do mouse amplia no ponto do cursor. Arraste a imagem para navegar quando estiver ampliada.</p>
                </main>
                <aside class="rr-comments">
                    <h3>Comentários</h3>
                    <div id="rrCommentList"></div><textarea id="rrCommentText" maxlength="1000" placeholder="Comentário sobre esta referência..."></textarea>
                    <p id="rrCommentBinding" class="rr-comment-binding">O comentário será salvo sem desenho.</p><button type="button" id="rrSaveCurrent" class="btn-pos-enviar">Salvar alterações desta referência</button>
                </aside>
            </div>
            <footer class="render-reference-review__footer"><button type="button" id="rrCancel" class="btn-pos-fechar">Cancelar</button><button type="button" id="rrConfirm" class="btn-pos-enviar">Confirmar envio para Pós</button></footer>
        </section>
    </div>


    <!-- ===== SESSION MODAL ===== -->
    <div id="modalSessao" class="modal-sessao">
        <div class="modal-conteudo">
            <h2>Sessão Expirada</h2>
            <p>Sua sessão expirou. Deseja continuar?</p>
            <button onclick="renovarSessao()">Continuar Sessão</button>
            <button onclick="sair()">Sair</button>
        </div>
    </div>


    <script src="https://code.jquery.com/jquery-3.6.0.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/toastify-js"></script>
    <script src="https://cdn.jsdelivr.net/npm/sweetalert2@11"></script>
    <?php flow_motion_assets('../'); ?>
    <script src="<?php echo asset_url('script.js') . '&t=' . filemtime(__DIR__ . '/script.js'); ?>"></script>
    <?php if ($diagnosticReady): ?>
        <script src="<?= asset_url('deadline-diagnostic.js') . '&t=' . filemtime(__DIR__ . '/deadline-diagnostic.js') ?>" defer></script>
    <?php endif; ?>
    <script src="<?php echo asset_url('reference-review.js') . '&t=' . filemtime(__DIR__ . '/reference-review.js'); ?>"></script>
    <script src="<?php echo asset_url('../assets/js/thinking-orbs.js'); ?>"></script>
    <script src="<?php echo asset_url('render-ef.js') . '&t=' . filemtime(__DIR__ . '/render-ef.js'); ?>"></script>
    <script src="<?php echo asset_url('render-preparation.js') . '&t=' . filemtime(__DIR__ . '/render-preparation.js'); ?>"></script>
    <script src="<?php echo asset_url('render-manual-high.js') . '&t=' . filemtime(__DIR__ . '/render-manual-high.js'); ?>"></script>
    <script src="<?php echo asset_url('farm.js') . '&t=' . filemtime(__DIR__ . '/farm.js'); ?>"></script>
    <script>window.FlowMotion && window.FlowMotion.init();</script>
    <script src="<?php echo asset_url('../script/sidebar.js'); ?>"></script>
    <script src="<?php echo asset_url('../script/controleSessao.js'); ?>&authReturn=1"></script>

</body>

</html>
