<?php
require_once __DIR__ . '/../config/session_bootstrap.php';

if (!isset($_SESSION['logado']) || $_SESSION['logado'] !== true) {
    // Se não estiver logado, redirecionar para a página de login
    flow_auth_redirect_to_login();
    exit();
}

require_once __DIR__ . '/../config/kpi_access.php';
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


$idusuario = $_SESSION['idusuario'];
$_SESSION['flow_angulo_csrf'] ??= bin2hex(random_bytes(32));
$flowAngleCsrf = $_SESSION['flow_angulo_csrf'];
$frKpiPermissions = improov_kpi_permissions_for_user((int) $idusuario);
$tela_atual = basename($_SERVER['PHP_SELF']);
// Use DB server time for ultima_atividade to avoid clock/timezone mismatches
// $ultima_atividade = date('Y-m-d H:i:s');

// We already extracted needed session values; close the session to release the lock
// before performing heavier DB work below.
if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}

// Carrega conexão com o banco antes de executar atualizações de logs
include '../conexaoMain.php';
$conn = conectarBanco();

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

$clientes = obterClientes($conn);
$obras = obterObras($conn);
$obras_inativas = obterObras($conn, 1);
$colaboradores = obterColaboradores($conn);

$conn->close();
?>

<!DOCTYPE html>
<html lang="en">

<head>
    <?= flow_auth_navigation_script() ?>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="stylesheet" href="<?php echo asset_url('style.css'); ?>&fr_rt=<?php echo filemtime(__DIR__ . '/style.css'); ?>">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.1/css/all.min.css"
        integrity="sha512-5Hs3dF2AEPkpNAR7UiOHba+lRSJNeM2ECkwxUIxC1Q/FLycGTbNapWXB4tP889k5T5Ju8fs4b1P5z/iB4nMfSQ=="
        crossorigin="anonymous" referrerpolicy="no-referrer" />

    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/toastify-js/src/toastify.min.css">
    <link rel="stylesheet" href="https://cdn.datatables.net/1.13.6/css/jquery.dataTables.min.css">

    <link rel="stylesheet" href="<?php echo asset_url('../css/styleSidebar.css'); ?>">
    <link href="https://cdn.quilljs.com/1.3.6/quill.snow.css" rel="stylesheet">
    <script src="https://cdn.quilljs.com/1.3.6/quill.js"></script>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.css" />
    <link rel="stylesheet" href="https://unpkg.com/tributejs@5.1.3/dist/tribute.css" />
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/sweetalert2@11/dist/sweetalert2.min.css">
    <link href="https://unpkg.com/tabulator-tables@5.5.0/dist/css/tabulator.min.css" rel="stylesheet">


    <?php require __DIR__ . '/../includes/page-head.php'; ?>
    <link rel="stylesheet" href="<?php echo asset_url('../css/modalSessao.css'); ?>">
</head>

<body>

    <?php

    include '../sidebar.php';

    ?>


    <div class="main">
        <div class="fr-layout">

            <!-- ══ SIDEBAR LATERAL DE FILTROS ══ -->
            <aside class="fr-sidebar" id="fr-sidebar" data-motion="sidebar">

                <!-- Seção 1: visão geral (lista de obras) -->
                <div class="fr-sidebar-section" id="fr-section-obras">
                    <div class="fr-sidebar-brand">
                        <i class="fa-solid fa-eye"></i>
                        <span>Flow Review</span>
                    </div>
                    <div class="fr-divider"></div>
                    <p class="fr-section-label">Filtros</p>

                    <div class="fr-filter-group">
                        <label for="fr-obra-home">
                            <i class="fa-solid fa-building"></i> Obra
                        </label>
                        <select id="fr-obra-home">
                            <option value="">Todas as obras</option>
                        </select>
                    </div>

                    <div class="fr-filter-group">
                        <label for="fr-search-imagem-home">
                            <i class="fa-solid fa-image"></i> Imagem
                        </label>
                        <div class="fr-input-wrap">
                            <i class="fa-solid fa-magnifying-glass fr-input-icon"></i>
                            <input type="search" id="fr-search-imagem-home" placeholder="Buscar imagem...">
                        </div>
                    </div>

                    <div class="fr-filter-group">
                        <label for="fr-funcao-home">
                            <i class="fa-solid fa-layer-group"></i> Função
                        </label>
                        <select id="fr-funcao-home">
                            <option value="">Todas</option>
                        </select>
                    </div>

                    <div class="fr-filter-group">
                        <label for="fr-colaborador-home">
                            <i class="fa-solid fa-user"></i> Colaborador
                        </label>
                        <select id="fr-colaborador-home">
                            <option value="">Todos</option>
                        </select>
                    </div>

                    <div class="fr-filter-group">
                        <label for="fr-status-home">
                            <i class="fa-solid fa-tasks"></i> Status da Tarefa
                        </label>
                        <select id="fr-status-home">
                            <option value="">Todos</option>
                        </select>
                    </div>
                </div>

                <!-- Seção 2: tarefas da obra selecionada -->
                <div class="fr-sidebar-section hidden" id="fr-section-tarefas">
                    <button class="fr-back-btn" id="fr-back-btn">
                        <i class="fa-solid fa-arrow-left"></i> Voltar
                    </button>
                    <div class="fr-divider"></div>
                    <p class="fr-section-label">Filtros</p>

                    <div class="fr-filter-group">
                        <label for="nome_funcao">
                            <i class="fa-solid fa-layer-group"></i> Imagem
                        </label>
                        <div class="fr-input-wrap" style="margin-bottom:4px">
                            <i class="fa-solid fa-magnifying-glass fr-input-icon"></i>
                            <input type="search" id="fr-search-funcao" placeholder="Buscar imagem...">
                        </div>
                        <select name="nome_funcao" id="nome_funcao">
                            <option value="Todos">Todos</option>
                        </select>
                    </div>

                    <div class="fr-filter-group">
                        <label for="filtro_colaborador">
                            <i class="fa-solid fa-user"></i> Colaborador
                        </label>
                        <select name="filtro_colaborador" id="filtro_colaborador">
                            <option value="">Todos</option>
                        </select>
                    </div>

                    <div class="fr-filter-group">
                        <label for="filtro_status">
                            <i class="fa-solid fa-tasks"></i> Status da Tarefa
                        </label>
                        <select name="filtro_status" id="filtro_status">
                            <option value="">Todos</option>
                        </select>
                    </div>

                    <input type="hidden" name="filtro_obra" id="filtro_obra">
                </div>

            </aside>
            <!-- ══ FIM SIDEBAR ══ -->

            <!-- Conteúdo principal -->
            <div class="fr-content">
                <div class="container-main" data-motion="section">
                    <select id="filtroFuncao" style="display: none;">
                        <option value="">Todas as funções</option>
                    </select>
                    <div id="metrics-panel" style="margin-bottom:8px; display:none;"></div>
                    <div id="fr-kpi-bar" class="fr-kpi-bar hidden"></div>
                    <section class="fr-queue-toolbar" aria-label="Fila de aprovação">
                        <div class="fr-queue-toolbar-copy">
                            <strong>Fila de aprovação</strong>
                            <span id="fr-queue-count">Preparando aprovações…</span>
                        </div>
                        <div class="fr-view-switch" role="group" aria-label="Visualização das obras">
                            <button type="button" data-fr-view="pending" aria-pressed="true">Pendências</button>
                            <button type="button" data-fr-view="all" aria-pressed="false">Todas as obras</button>
                        </div>
                        <button type="button" id="fr-review-next-global" class="fr-queue-cta" disabled>
                            <canvas data-thinking-orb data-orb-state="working" data-orb-size="18" data-orb-speed="1" data-orb-theme="auto" aria-label="Atualizando fila" hidden></canvas>
                            <i class="fa-solid fa-play" aria-hidden="true"></i>
                            <span>Revisar próxima</span>
                        </button>
                    </section>
                    <div class="containerObra" aria-busy="true">
                        <div id="fr-home-loading" class="fr-home-loading" role="status" aria-live="polite" aria-atomic="true">
                            <div class="fr-loading-signature">
                                <canvas data-thinking-orb data-orb-state="composing" data-orb-size="42" data-orb-speed="1" data-orb-theme="auto" aria-label="Carregando fila de aprovação"></canvas>
                                <span class="fr-loading-copy">
                                    <strong class="fr-home-loading-title">Preparando a fila de aprovação…</strong>
                                    <small class="fr-home-loading-detail">Buscando tarefas e organizando prioridades.</small>
                                </span>
                            </div>
                            <div class="fr-home-skeleton-grid" aria-hidden="true">
                                <?php for ($i = 0; $i < 6; $i++): ?>
                                    <div class="fr-work-card-skeleton">
                                        <span class="fr-skeleton-block fr-skeleton-preview"></span>
                                        <span class="fr-skeleton-block fr-skeleton-title"></span>
                                        <span class="fr-skeleton-block fr-skeleton-count"></span>
                                        <span class="fr-skeleton-block fr-skeleton-summary"></span>
                                    </div>
                                <?php endfor; ?>
                            </div>
                            <button type="button" class="fr-loading-retry" hidden>Tentar novamente</button>
                        </div>
                    </div>
                    <div class="tarefasObra hidden">
                        <div class="header">
                            <!-- <nav class="breadcrumb-nav">
                                <a href="https://improov.com.br/flow/ImproovWeb/FlowReview/index.php">Flow Review</a>
                                <a id="obra_id_nav" class="obra_nav"
                                    href="https://improov.com.br/flow/ImproovWeb/FlowReview/index.php?obra_id=''">Obra</a>
                            </nav> -->
                        </div>
                        <div class="tarefasImagensObra"></div>
                    </div>
                </div>
            </div>

        </div><!-- /.fr-layout -->
    </div>

    <div class="container-aprovacao hidden">
        <div id="fr-review-loading" class="fr-review-loading" role="status" aria-live="polite" aria-atomic="true" hidden>
            <canvas data-thinking-orb data-orb-state="working" data-orb-size="18" data-orb-speed="1" data-orb-theme="auto" aria-hidden="true"></canvas>
            <span class="fr-review-loading-title">Carregando revisão…</span>
            <span class="fr-review-loading-detail">Buscando imagens e histórico da tarefa.</span>
            <span class="fr-review-loading-error" hidden>
                <button type="button" class="fr-review-loading-retry">Tentar novamente</button>
                <button type="button" class="fr-review-loading-back">Voltar à fila</button>
            </span>
        </div>
        <header class="fr-header" data-motion="header">
            <!-- Breadcrumb: home → obra -->
            <div class="fr-header-start">
                <a href="https://improov.com.br/flow/ImproovWeb/FlowReview/index.php"
                    class="fr-header-home" title="Flow Review">
                    <i class="fa-solid fa-house"></i>
                </a>
                <i class="fa-solid fa-chevron-right fr-header-crumb-arrow" aria-hidden="true"></i>
                <a id="obra_id_nav" class="fr-header-obra obra_nav"
                    href="https://improov.com.br/flow/ImproovWeb/FlowReview/index.php">Obra</a>
            </div>

            <!-- Secondary info: inline on desktop, second row on mobile portrait -->
            <div class="fr-header-secondary">
                <span class="fr-header-sep" aria-hidden="true"></span>

                <!-- Colaborador — Função -->
                <span id="funcao_nome" class="fr-header-funcao"></span>

                <span class="fr-header-sep" aria-hidden="true"></span>

                <!-- Nome da imagem -->
                <span id="imagem_nome" class="fr-header-imagem"></span>
                <span id="fr-task-priority" class="fr-task-priority" hidden></span>
            </div>

            <!-- Empurra data + histórico para a direita -->
            <div class="fr-header-spacer"></div>

            <!-- Data de envio -->
            <div class="fr-header-date-wrap">
                <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                <span id="header_data_envio" class="fr-header-data"></span>
            </div>

            <button type="button" id="fr-review-next-task" class="fr-next-task-cta" hidden>
                <span class="fr-next-task-label">Revisar próxima</span>
                <span id="fr-next-task-name" class="fr-next-task-name"></span>
                <canvas data-thinking-orb data-orb-state="working" data-orb-size="18" data-orb-speed="1" data-orb-theme="auto" aria-label="Atualizando fila" hidden></canvas>
            </button>

            <!-- Histórico de processos -->
            <div class="process-history" id="process-history">
                <button
                    type="button"
                    class="history-trigger"
                    id="history-trigger"
                    aria-haspopup="true"
                    aria-expanded="false"
                    aria-controls="history-dropdown">
                    <span class="history-trigger-icon" aria-hidden="true">
                        <i class="fa-solid fa-clock-rotate-left"></i>
                    </span>
                    <span class="history-trigger-chevron" aria-hidden="true">
                        <i class="fa-solid fa-chevron-down"></i>
                    </span>
                </button>
                <div class="history-dropdown" id="history-dropdown" aria-hidden="true">
                    <div class="history-dropdown-header">Histórico de processos</div>
                    <div class="history-dropdown-body" id="history-dropdown-body"></div>
                </div>
            </div>

            <!-- IDs legados preservados fora do fluxo visual -->
            <span id="colaborador_nome" style="display:none"></span>
            <div id="task-info" style="display:none">
                <div id="buttons-task"></div>
            </div>
        </header>



        <div class="imagens">
            <button id="stab-toggle-btn" class="tooltip" data-tooltip="Ver tarefas" aria-label="Ver tarefas da função">
                <i class="fa-solid fa-list"></i>
            </button>
            <div class="wrapper-sidebar" id="wrapper-sidebar">
                <button class="sidebar-collapse-btn" id="left-collapse-btn" title="Recolher painel">
                    <i class="fa-solid fa-chevron-left"></i>
                </button>
                <div class="stab-sheet-handle"></div>
                <div class="fr-review-inline-skeleton fr-review-sidebar-skeleton" aria-hidden="true">
                    <i class="fr-skeleton-line"></i><i class="fr-skeleton-line"></i>
                    <i class="fr-skeleton-line"></i><i class="fr-skeleton-line"></i>
                    <i class="fr-skeleton-line"></i><i class="fr-skeleton-line"></i>
                </div>
                <div id="sidebarTabulator"></div>
            </div>
            <nav>
                <div id="comentario-geral-envio" class="comentario-geral-envio hidden"></div>
                <div id="imagens"></div>
                <div class="fr-review-inline-skeleton fr-review-thumbs-skeleton" aria-hidden="true">
                    <i></i><i></i><i></i><i></i>
                </div>
                <button id="add-angulo-btn" class="tooltip" data-tooltip="Adicionar ângulos">+</button>
            </nav>
            <div id="imagem_completa">
                <div class="nav-select">
                    <div class="drawing-tools" id="drawing-tools">
                        <button id="tool-ponto" class="draw-tool-btn active" title="Comentário (ponto)"><i class="fa-solid fa-location-dot"></i></button>
                        <button id="tool-rect" class="draw-tool-btn" title="Retângulo"><i class="fa-regular fa-square"></i></button>
                        <button id="tool-circle" class="draw-tool-btn" title="Círculo"><i class="fa-regular fa-circle"></i></button>
                        <button id="tool-freehand" class="draw-tool-btn" title="Desenho livre"><i class="fa-solid fa-pencil"></i></button>
                        <input type="color" id="draw-color" value="#000000" title="Cor do desenho" style="width:32px;height:32px;border:none;background:none;cursor:pointer;padding:0;">
                    </div>
                    <select id="indiceSelect"></select>
                    <div class="buttons">
                        <button type="button" id="compare-envios-btn" class="compare-envios-btn" aria-label="Comparar envios" data-tooltip="Comparar envios" hidden>
                            <i class="fa-solid fa-code-compare"></i>
                            <span>Comparar envios</span>
                        </button>
                        <button type="button" id="compare-slider-btn" class="compare-envios-btn" aria-label="Comparar antes e depois" data-tooltip="Comparar antes e depois" hidden><i class="fa-solid fa-sliders" aria-hidden="true"></i></button>
                        <button id="reset-zoom"><i class="fa-solid fa-compress"></i></button>
                        <button id="btn-menos-zoom"><i class="fa-solid fa-magnifying-glass-minus"></i></button>
                        <button id="btn-mais-zoom"><i class="fa-solid fa-magnifying-glass-plus"></i></button>
                        <button id="btn-download-imagem"><i class="fa-solid fa-download"></i></button>
                    </div>
                </div>
                <div id="image_wrapper" class="image_wrapper"></div>
                <section id="envios-comparison" class="envios-comparison" hidden aria-label="Comparação de envios">
                    <div class="envios-comparison-toolbar">
                        <strong>Comparar envios</strong>
                        <span>Selecione um envio em cada lado. Zoom e movimento são independentes.</span>
                    </div>
                    <div id="comparison-slider-stage" hidden style="--split:50%">
                        <div data-slider-layer="b"></div>
                        <div data-slider-layer="a"></div>
                        <div class="comparison-slider-zoom" role="group" aria-label="Zoom da comparação">
                            <button type="button" data-slider-zoom="out" aria-label="Diminuir zoom" title="Diminuir zoom"><i class="fa-solid fa-magnifying-glass-minus" aria-hidden="true"></i></button>
                            <button type="button" data-slider-zoom="reset" aria-label="Restaurar zoom" title="Restaurar zoom"><i class="fa-solid fa-compress" aria-hidden="true"></i></button>
                            <button type="button" data-slider-zoom="in" aria-label="Aumentar zoom" title="Aumentar zoom"><i class="fa-solid fa-magnifying-glass-plus" aria-hidden="true"></i></button>
                        </div>
                        <span class="slider-label before">Antes</span>
                        <span class="slider-label after">Depois</span>
                        <div class="slider-divider" aria-hidden="true"><span>‹ ›</span></div>
                        <input id="comparison-slider-range" type="range" min="0" max="100" value="50" aria-label="Divisão entre antes e depois">
                    </div>
                    <div class="envios-comparison-grid">
                        <article class="envios-comparison-side" data-compare-side="a">
                            <header class="envios-comparison-side-toolbar">
                                <label for="compare-envio-a">Envio A</label>
                                <select id="compare-envio-a"></select>
                                <div class="envios-comparison-zoom" aria-label="Zoom do envio A">
                                    <button type="button" data-compare-action="zoom-out" title="Diminuir zoom"><i class="fa-solid fa-magnifying-glass-minus"></i></button>
                                    <button type="button" data-compare-action="zoom-reset" title="Restaurar zoom"><i class="fa-solid fa-compress"></i></button>
                                    <button type="button" data-compare-action="zoom-in" title="Aumentar zoom"><i class="fa-solid fa-magnifying-glass-plus"></i></button>
                                </div>
                            </header>
                            <div class="envios-comparison-previews" aria-label="Prévias do envio A"></div>
                            <div class="envios-comparison-viewport">
                                <div class="envios-comparison-content"></div>
                            </div>
                            <div class="envios-comparison-comment-cache" aria-hidden="true"></div>
                        </article>
                        <article class="envios-comparison-side" data-compare-side="b">
                            <header class="envios-comparison-side-toolbar">
                                <label for="compare-envio-b">Envio B</label>
                                <select id="compare-envio-b"></select>
                                <div class="envios-comparison-zoom" aria-label="Zoom do envio B">
                                    <button type="button" data-compare-action="zoom-out" title="Diminuir zoom"><i class="fa-solid fa-magnifying-glass-minus"></i></button>
                                    <button type="button" data-compare-action="zoom-reset" title="Restaurar zoom"><i class="fa-solid fa-compress"></i></button>
                                    <button type="button" data-compare-action="zoom-in" title="Aumentar zoom"><i class="fa-solid fa-magnifying-glass-plus"></i></button>
                                </div>
                            </header>
                            <div class="envios-comparison-previews" aria-label="Prévias do envio B"></div>
                            <div class="envios-comparison-viewport">
                                <div class="envios-comparison-content"></div>
                            </div>
                            <div class="envios-comparison-comment-cache" aria-hidden="true"></div>
                        </article>
                    </div>
                </section>
            </div>
            <div class="sidebar-direita">
                <div class="fr-review-inline-skeleton fr-review-actions-skeleton" aria-hidden="true">
                    <div class="fr-review-actions-skeleton-heading"><canvas data-thinking-orb data-orb-state="working" data-orb-size="18" data-orb-speed="1" data-orb-theme="auto" aria-hidden="true"></canvas><i></i></div>
                    <i class="fr-skeleton-line"></i><i class="fr-skeleton-line"></i>
                    <i class="fr-skeleton-line"></i><i class="fr-skeleton-line"></i>
                    <i class="fr-skeleton-line"></i><i class="fr-skeleton-line"></i>
                    <i class="fr-skeleton-line"></i>
                </div>
                <button class="sidebar-collapse-btn sidebar-collapse-right" id="right-collapse-btn" title="Recolher painel">
                    <i class="fa-solid fa-chevron-right"></i>
                </button>

                <div id="approval_info"
                    style="display:none;margin-bottom:10px;padding:8px;border-radius:6px;background:#f5f7fa;font-size:14px;color:#222">
                </div>
                <div id="approval_adjustment_action" class="approval-adjustment-action" hidden></div>

                <div class="angulo-actions-group">
                    <span class="angulo-actions-group-label">Decisão do ângulo</span>
                    <button id="submit_decision"><i class="fa-solid fa-check"></i> Escolher ângulo</button>
                    <button id="submit_ajustes_funcao"><i class="fa-solid fa-rotate-left"></i> Enviar para Ajustes</button>
                </div>

                <!-- Modal -->
                <div id="decisionModal" class="modal-decision hidden">
                    <div class="modal-content-decision">
                        <span class="close">&times;</span>
                        <div class="modal-decision-title">Enviar aprovação</div>
                        <label><input type="radio" name="decision" value="aprovado"> Aprovado</label>
                        <label><input type="radio" name="decision" value="aprovado_com_ajustes"> Aprovado com Ajustes</label>
                        <label><input type="radio" name="decision" value="ajuste"> Ajuste</label>

                        <div class="modal-footer">
                            <button id="cancelBtn" class="cancel-btn">Cancelar</button>
                            <button id="confirmBtn" class="confirm-btn hidden">Confirmar</button>
                        </div>
                    </div>
                </div>
                <div id="trocarAnguloModal" class="modal-angle-change hidden">
                    <div class="modal-angle-change-panel">
                        <div class="modal-angle-change-header">
                            <div>
                                <div class="modal-angle-change-kicker">Ângulo definitivo</div>
                                <h3>Escolher outro ângulo</h3>
                            </div>
                            <button type="button" id="trocarAnguloClose" class="modal-angle-change-close" aria-label="Fechar">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <div id="trocarAnguloList" class="modal-angle-change-list"></div>
                        <textarea id="trocarAnguloObservacao" class="modal-angle-change-observation" placeholder="Observação da troca (opcional)"></textarea>
                        <div id="trocarAnguloFeedback" class="modal-angle-change-feedback"></div>
                        <div class="modal-angle-change-actions">
                            <button type="button" id="trocarAnguloCancel" class="cancel-btn">Cancelar</button>
                            <button type="button" id="trocarAnguloConfirm" class="confirm-btn" disabled>Confirmar troca</button>
                        </div>
                    </div>
                </div>
                <div class="comentarios"></div>
            </div>
        </div>
    </div>
    <ul id="menuContexto">
        <li onclick="excluirImagem()">Excluir <span>🗑️</span></li>
    </ul>
    <ul id="menuContextoImagem">
        <!-- <li onclick="marcarPrioridadeAprovacao()">Aprovação com prioridade <span>🔥</span></li> -->
    </ul>
    <div id="comentarioModal" class="modal" style="display: none;">
        <div class="modal-content">
            <h3>Novo Comentário</h3>
            <div id="reply-context" style="display:none; margin-bottom:10px; padding:8px 10px; background:#f0f4f8; border-left:3px solid #2980b9; border-radius:4px; font-size:13px; color:#444; max-height:80px; overflow:auto;"></div>
            <div id="comentario-quill-editor"></div>
            <input type="hidden" id="comentarioTexto">
            <input type="file" id="imagemComentario" accept="image/*" />
            <div class="modal-actions">
                <button id="enviarComentario" style="background-color: green;">Enviar</button>
                <button id="fecharComentarioModal" style="background-color: red;">Cancelar</button>
            </div>
        </div>
    </div>


    <div id="modal-imagem" class="modal-imagem" onclick="fecharImagemModal()">
        <img id="imagem-ampliada" src="" alt="Imagem ampliada">
    </div>

    <!-- Modal -->
    <div id="imagem-modal" class="modal" style="display:none;">
        <div class="modal-content">
            <span class="close">&times;</span>
            <h2>Enviar Imagens</h2>
            <input type="file" id="input-imagens" multiple accept="image/*">
            <div id="preview" class="preview-container"></div>
            <button id="btn-enviar-imagens">Enviar</button>
        </div>
    </div>


    <script src="https://cdn.jsdelivr.net/npm/toastify-js"></script>
    <script src="https://code.jquery.com/jquery-3.6.0.min.js"></script>
    <script src="https://cdn.datatables.net/1.13.6/js/jquery.dataTables.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.js"></script>
    <script src="https://unpkg.com/tributejs@5.1.3/dist/tribute.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/sweetalert2@11"></script>
    <script src="https://unpkg.com/tabulator-tables@5.5.0/dist/js/tabulator.min.js"></script>

    <script src="<?php echo asset_url('../assets/pdfjs/pdf.min.js'); ?>"></script>
    <?php flow_motion_assets('../'); ?>
    <script src="<?php echo asset_url('../assets/js/thinking-orbs.js'); ?>&build=<?php echo filemtime(__DIR__ . '/../assets/js/thinking-orbs.js'); ?>"></script>

    <script>
        window.FR_ANGLE_CSRF = <?= json_encode($flowAngleCsrf) ?>;
        window.FR_KPI_CONFIG = <?php echo json_encode([
                                    'endpointScope' => 'management',
                                    'permissions' => $frKpiPermissions,
                                ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); ?>;
    </script>


    <script src="<?php echo asset_url('script.js'); ?>&fr_rt=<?php echo filemtime(__DIR__ . '/script.js'); ?>"></script>
    <script>
        window.FlowMotion && window.FlowMotion.init();
    </script>
    <script src="<?php echo asset_url('../script/sidebar.js'); ?>"></script>

    <script src="<?php echo asset_url('../script/controleSessao.js'); ?>&authReturn=1"></script>
</body>

</html>