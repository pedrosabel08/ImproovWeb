<?php

require_once __DIR__ . '/../config/session_bootstrap.php';
require_once __DIR__ . '/../config/secure_env.php';

header('Content-Type: application/json; charset=utf-8');

if (!isset($_SESSION['logado']) || $_SESSION['logado'] !== true) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Usuário não autenticado.']);
    exit;
}

include_once __DIR__ . '/../conexao.php';
require_once __DIR__ . '/../conexaoMain.php';
require_once __DIR__ . '/../helpers/flow_block_helper.php';
require_once __DIR__ . '/../helpers/angulo_ciencia_helper.php';
require_once __DIR__ . '/../helpers/flow_review_angulo_decisao.php';
require_once __DIR__ . '/../helpers/janela_operacional_helper.php';
require_once __DIR__ . '/ws_notify.php';
require_once __DIR__ . '/../FlowConnect/bootstrap.php';

$logs = [];
$slackToken = getenv('SLACK_TOKEN') ?: null;

try {
    $autoload = __DIR__ . '/vendor/autoload.php';
    if (file_exists($autoload)) {
        require_once $autoload;
        if (class_exists('Dotenv\\Dotenv')) {
            $dotenv = Dotenv\Dotenv::createImmutable(__DIR__);
            $dotenv->safeLoad();
            $slackToken = $_ENV['SLACK_TOKEN'] ?? $slackToken;
        }
    }
} catch (Throwable $e) {
    $logs[] = 'dotenv_error=' . $e->getMessage();
}

function normalize_name($s)
{
    if (!$s) {
        return '';
    }
    $s = @iconv('UTF-8', 'ASCII//TRANSLIT', $s);
    $s = strtolower((string)$s);
    $s = preg_replace('/[^a-z0-9\s]/', '', $s);
    $s = preg_replace('/\s+/', ' ', trim($s));
    return $s;
}

function slack_post_message($token, $channel, $text, &$logs)
{
    if (!$token || !$channel) {
        $logs[] = 'slack_skip_missing_token_or_channel';
        return false;
    }

    $payload = ['channel' => $channel, 'text' => $text];
    $ch = curl_init('https://slack.com/api/chat.postMessage');
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'Authorization: Bearer ' . $token,
        'Content-Type: application/json',
    ]);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
    curl_setopt($ch, CURLOPT_TIMEOUT, 10);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload));
    $resp = curl_exec($ch);
    if (curl_errno($ch)) {
        $logs[] = 'slack_curl_error=' . curl_error($ch);
        curl_close($ch);
        return false;
    }
    curl_close($ch);

    $data = json_decode((string)$resp, true);
    if (!is_array($data) || empty($data['ok'])) {
        $logs[] = 'slack_not_ok=' . (is_array($data) ? ($data['error'] ?? 'unknown') : 'invalid_json');
        return false;
    }

    $logs[] = 'slack_ok';
    return true;
}

function resolve_slack_user_id_by_colaborador($conn, $colaborador_id, $token, &$logs)
{
    $nomeSlack = null;
    $nomeColab = null;

    if ($st = $conn->prepare('SELECT nome_slack FROM usuario WHERE idcolaborador = ? LIMIT 1')) {
        $st->bind_param('i', $colaborador_id);
        $st->execute();
        $st->bind_result($nomeSlack);
        $st->fetch();
        $st->close();
    }

    if ($st2 = $conn->prepare('SELECT nome_colaborador FROM colaborador WHERE idcolaborador = ? LIMIT 1')) {
        $st2->bind_param('i', $colaborador_id);
        $st2->execute();
        $st2->bind_result($nomeColab);
        $st2->fetch();
        $st2->close();
    }

    $nomeSlack = trim((string)$nomeSlack);
    if ($nomeSlack !== '' && preg_match('/^U[A-Z0-9]+$/', $nomeSlack)) {
        return $nomeSlack;
    }

    $target = $nomeSlack !== '' ? $nomeSlack : (string)$nomeColab;
    $targetNorm = normalize_name($target);
    if (!$token || $targetNorm === '') {
        return null;
    }

    $ch = curl_init('https://slack.com/api/users.list');
    curl_setopt($ch, CURLOPT_HTTPHEADER, ['Authorization: Bearer ' . $token]);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
    curl_setopt($ch, CURLOPT_TIMEOUT, 10);
    $resp = curl_exec($ch);
    if (curl_errno($ch)) {
        $logs[] = 'slack_users_list_curl_error=' . curl_error($ch);
        curl_close($ch);
        return null;
    }
    curl_close($ch);

    $data = json_decode((string)$resp, true);
    if (!is_array($data) || empty($data['ok']) || !is_array($data['members'] ?? null)) {
        return null;
    }

    foreach ($data['members'] as $m) {
        $candidates = [];
        if (!empty($m['real_name'])) {
            $candidates[] = $m['real_name'];
        }
        if (!empty($m['profile']['real_name_normalized'])) {
            $candidates[] = $m['profile']['real_name_normalized'];
        }
        if (!empty($m['profile']['display_name'])) {
            $candidates[] = $m['profile']['display_name'];
        }
        if (!empty($m['profile']['display_name_normalized'])) {
            $candidates[] = $m['profile']['display_name_normalized'];
        }

        foreach ($candidates as $cand) {
            if (normalize_name($cand) === $targetNorm) {
                return $m['id'] ?? null;
            }
        }
    }

    return null;
}

$data = json_decode(file_get_contents('php://input'), true);
$imagem_id = isset($data['imagem_id']) ? intval($data['imagem_id']) : 0;
$funcao_imagem_id = isset($data['funcao_imagem_id']) ? intval($data['funcao_imagem_id']) : 0;
$historico_id = isset($data['historico_id']) ? intval($data['historico_id']) : 0;
$acaoRaw = isset($data['acao']) ? trim((string)$data['acao']) : '';
$observacao = trim((string)($data['observacao'] ?? $data['motivo'] ?? ''));
$debug = isset($_GET['debug']) && (string)$_GET['debug'] === '1';
if (defined('FLOW_REVIEW_LEGACY_ANGULO') && $historico_id && isset($data['liberada'], $data['sugerida'])) {
    $legacy = mp_row($conn, 'SELECT funcao_imagem_id FROM historico_aprovacoes_imagens WHERE id=?', 'i', [$historico_id]);
    $funcao_imagem_id = (int)($legacy['funcao_imagem_id'] ?? 0);
    $acaoRaw = $data['liberada'] ? ($data['sugerida'] ? 'escolhido_com_ajustes' : 'escolhido') : ($data['sugerida'] ? 'ajustes' : '');
    $observacao = trim((string)($data['motivo_sugerida'] ?? ''));
}

$mapAcao = [
    'aprovar' => 'escolhido',
    'ajuste' => 'ajustes',
    'escolhido' => 'escolhido',
    'escolhido_com_ajustes' => 'escolhido_com_ajustes',
    'ajustes' => 'ajustes',
];
$acao = $mapAcao[$acaoRaw] ?? '';

if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !flow_angulo_csrf($_SESSION)) {
    http_response_code($_SERVER['REQUEST_METHOD'] === 'POST' ? 403 : 405);
    echo json_encode(['success' => false, 'message' => 'Atualize a página e tente novamente.']);
    exit;
}
if (
    !$imagem_id || !$funcao_imagem_id || !$historico_id || $acao === ''
    || mb_strlen($observacao) > 4000 || ($acao === 'ajustes' && $observacao === '')
) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Dados incompletos.']);
    exit;
}

$responsavelColab = isset($_SESSION['idcolaborador']) ? (int)$_SESSION['idcolaborador'] : 0;
if ($responsavelColab <= 0 && isset($_SESSION['idusuario'])) {
    $idusuarioSess = (int)$_SESSION['idusuario'];
    if ($idusuarioSess > 0 && ($stResp = $conn->prepare('SELECT idcolaborador FROM usuario WHERE idusuario = ? LIMIT 1'))) {
        $stResp->bind_param('i', $idusuarioSess);
        $stResp->execute();
        $tmpColab = null;
        $stResp->bind_result($tmpColab);
        if ($stResp->fetch()) {
            $responsavelColab = (int)$tmpColab;
        }
        $stResp->close();
    }
}

$okHist = false;
if ($st = $conn->prepare('SELECT 1 FROM historico_aprovacoes_imagens WHERE id = ? AND funcao_imagem_id = ? LIMIT 1')) {
    $st->bind_param('ii', $historico_id, $funcao_imagem_id);
    $st->execute();
    $res = $st->get_result();
    $okHist = $res && $res->num_rows > 0;
    $st->close();
}
if (!$okHist) {
    echo json_encode(['success' => false, 'message' => 'Imagem/Histórico inválido para esta função.']);
    exit;
}

$funcao_id = 0;
$colaborador_id = 0;
$status_funcao_atual = '';
$imagem_nome = '';
$status_nome = '';
$funcao_nome = '';
$obra_id = 0;
$obra_nome = '';

if (
    $st = $conn->prepare("SELECT f.funcao_id, f.colaborador_id, f.status, i.imagem_nome, s.nome_status,
            fun.nome_funcao, o.idobra, COALESCE(NULLIF(o.nomenclatura, ''), o.nome_obra)
        FROM funcao_imagem f
        JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = f.imagem_id
        JOIN status_imagem s ON s.idstatus = i.status_id
        LEFT JOIN funcao fun ON fun.idfuncao = f.funcao_id
        JOIN obra o ON o.idobra = i.obra_id
        WHERE f.idfuncao_imagem = ? AND f.imagem_id = ?
        LIMIT 1")
) {
    $st->bind_param('ii', $funcao_imagem_id, $imagem_id);
    $st->execute();
    $st->bind_result($funcao_id, $colaborador_id, $status_funcao_atual, $imagem_nome, $status_nome, $funcao_nome, $obra_id, $obra_nome);
    $st->fetch();
    $st->close();
}

$statusNovo = '';
$mensagemSlack = '';
$statusIdR00 = 0;

if ($acao === 'ajustes') {
    $statusNovo = 'Ajuste';
    $mensagemSlack = "⚠️ Ajustes solicitados para o ângulo da imagem {$imagem_nome} (P00).";
} elseif ($acao === 'escolhido_com_ajustes') {
    $statusNovo = 'Aprovado com ajustes';
    $mensagemSlack = "✅ Ângulo escolhido com ajustes para a imagem {$imagem_nome} (P00).";
} else {
    $statusNovo = 'Não iniciado';
    $mensagemSlack = "✅ Ângulo escolhido para a imagem {$imagem_nome} (P00).";
}

if (in_array($acao, ['escolhido', 'escolhido_com_ajustes'], true)) {
    if ($stR00 = $conn->prepare('SELECT idstatus FROM status_imagem WHERE UPPER(nome_status) = "R00" LIMIT 1')) {
        $stR00->execute();
        $tmpStatusR00 = null;
        $stR00->bind_result($tmpStatusR00);
        if ($stR00->fetch()) {
            $statusIdR00 = (int)$tmpStatusR00;
        }
        $stR00->close();
    }

    if ($statusIdR00 <= 0) {
        echo json_encode(['success' => false, 'message' => 'Status R00 não encontrado em status_imagem.']);
        exit;
    }
}

try {
    $decision = flow_review_decide_angle($conn, [
        'imagem_id' => $imagem_id,
        'funcao_imagem_id' => $funcao_imagem_id,
        'historico_id' => $historico_id,
        'acao' => $acao,
        'observacao' => $observacao,
        'status_funcao_atual' => $status_funcao_atual,
        'statusNovo' => $statusNovo,
        'statusIdR00' => $statusIdR00,
        'responsavelColab' => $responsavelColab,
        'colaborador_id' => $colaborador_id,
        'obra_id' => $obra_id,
        'funcao_id' => $funcao_id,
        'imagem_nome' => $imagem_nome,
        'funcao_nome' => $funcao_nome,
        'obra_nome' => $obra_nome,
    ], $logs);
    if (!empty($decision['repetida'])) {
        echo json_encode([
            'success' => true,
            'status' => $statusNovo,
            'sftp_inserido' => (bool)$decision['publicado_nas'],
            'vps_inserido' => (bool)$decision['publicado_vps']
        ]);
        exit;
    }
    $flowConnectAngleEventId = $decision['flowConnectAngleEventId'];
    $historicoAprovacaoId = $decision['historicoAprovacaoId'];
    $flowBlocksResolvidosPeloReview = $decision['flowBlocksResolvidosPeloReview'];
    $histStatusNovo = $decision['histStatusNovo'];
} catch (Throwable $e) {
    $status = (int)$e->getCode();
    http_response_code(in_array($status, [403, 404, 409], true) ? $status : 500);
    if ($status >= 500 || $status < 400) error_log($e->getMessage());
    echo json_encode(['success' => false, 'message' => $status >= 400 && $status < 500
        ? $e->getMessage() : 'Não foi possível registrar a decisão.']);
    exit;
}

foreach ($flowBlocksResolvidosPeloReview as $flowBlockResolvido) {
    $issueId = (int) ($flowBlockResolvido['id'] ?? 0);
    $taskId = (int) ($flowBlockResolvido['funcao_imagem_id'] ?? 0);
    if ($issueId > 0 && $taskId > 0) {
        flow_block_publish($issueId, $taskId, 'review_angle_decided');
    }
}

$legacyAngleBypassed = flow_connect_review_mode('angle') === 'active'
    || flow_connect_should_bypass_legacy('angle', $flowConnectAngleEventId);
if ($legacyAngleBypassed) {
    $logs[] = 'legacy_slack_bypassed:event=' . $flowConnectAngleEventId;
} else {
    $uidSlack = null;
    if ($colaborador_id) {
        $uidSlack = resolve_slack_user_id_by_colaborador($conn, (int)$colaborador_id, $slackToken, $logs);
    }
    if ($uidSlack) {
        $msg = $mensagemSlack;
        if ($observacao !== '') {
            $msg .= "\nObservação: {$observacao}";
        }
        slack_post_message($slackToken, $uidSlack, $msg, $logs);
    }
}

$response = [
    'success' => true,
    'status' => $statusNovo,
    'sftp_inserido' => false,
    'vps_inserido' => false,
    'publicacao_pendente' => $acao !== 'ajustes',
];
notifyFlowReviewUpdate($conn, 'approval.changed', [
    'funcao_imagem_id' => (int) $funcao_imagem_id,
    'imagem_id' => (int) $imagem_id,
    'historico_id' => (int) $historico_id,
    'status_anterior' => $status_funcao_atual,
    'status_novo' => $histStatusNovo,
    'decision' => $acao,
]);
if ($debug) {
    $response['debug'] = $logs;
}

echo json_encode($response);
$conn->close();
