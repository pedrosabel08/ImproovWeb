<?php

declare(strict_types=1);

require_once __DIR__ . '/referencia_arquitetonica_helper.php';
require_once __DIR__ . '/flow_review_eligibility_helper.php';

function flow_angulo_contexto(mysqli $conn, int $image, bool $lock = false): array
{
    if ($lock && !mp_row($conn, 'SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE idimagens_cliente_obra=? FOR UPDATE', 'i', [$image])) {
        throw new RuntimeException('Imagem indisponível.', 404);
    }
    $row = mp_row($conn, 'SELECT i.obra_id, i.imagem_nome, i.tipo_imagem, s.nome_status AS etapa,
        f.idfuncao_imagem AS tarefa, f.status, f.colaborador_id, c.nome_colaborador AS responsavel
        FROM imagens_cliente_obra i LEFT JOIN status_imagem s ON s.idstatus=i.status_id
        LEFT JOIN funcao_imagem f ON f.imagem_id=i.idimagens_cliente_obra AND f.funcao_id=4
        LEFT JOIN colaborador c ON c.idcolaborador=f.colaborador_id WHERE i.idimagens_cliente_obra=?'
        . ($lock ? ' FOR UPDATE' : ''), 'i', [$image]);
    if (!$row) {
        throw new RuntimeException('Imagem indisponível.', 404);
    }
    return $row;
}

function flow_angulo_pode_decidir(array $session, int $finalizador, bool $pendenteDirecao): bool
{
    $user = (int)($session['idusuario'] ?? 0);
    $actor = (int)($session['idcolaborador'] ?? 0);
    $direcao = in_array($actor, [21, 9, 31], true);
    if ($pendenteDirecao) {
        return $direcao || in_array($user, [1, 2], true);
    }
    return in_array($user, [1, 2, 3, 9, 20], true)
        || ($user === 8 && in_array($finalizador, [23, 40], true));
}

function flow_angulo_em_revisao(mysqli $conn, array $context): bool
{
    if (in_array($context['status'], ['Em aprovação', 'Aguardando Direção'], true)) {
        return true;
    }
    if ($context['status'] !== 'HOLD') {
        return false;
    }
    return (bool)mp_row($conn, 'SELECT 1 FROM funcao_imagem f WHERE f.idfuncao_imagem=? AND '
        . flow_review_hold_approval_block_sql(), 'i', [(int)$context['tarefa']]);
}

function flow_angulo_pendente_direcao(mysqli $conn, int $task): bool
{
    $history = mp_row($conn, 'SELECT status_novo FROM historico_aprovacoes WHERE funcao_imagem_id=? ORDER BY id DESC LIMIT 1', 'i', [$task]);
    return ($history['status_novo'] ?? '') === 'Aguardando Direção';
}

/** O valor nulo em uma linha existente representa reabertura explícita. */
function flow_angulo_escolha(mysqli $conn, int $image, array $context): array
{
    $current = mp_row($conn, 'SELECT historico_id, geracao FROM flow_angulo_escolha WHERE imagem_id=?', 'i', [$image]);
    if ($current) {
        return $current + ['ambiguo' => false];
    }
    if ($context['etapa'] === 'P00') {
        return ['historico_id' => null, 'geracao' => 0, 'ambiguo' => false];
    }
    $legacy = mp_rows($conn, 'SELECT ai.historico_id FROM angulos_imagens ai
        JOIN historico_aprovacoes_imagens h ON h.id=ai.historico_id AND h.funcao_imagem_id=?
        WHERE ai.imagem_id=? AND ai.liberada=1 AND ai.entrega_item_id IS NULL LIMIT 2',
        'ii', [(int)$context['tarefa'], $image]);
    return ['historico_id' => count($legacy) === 1 ? $legacy[0]['historico_id'] : null,
        'geracao' => 0, 'ambiguo' => count($legacy) > 1];
}

function flow_angulo_ultimo_envio(mysqli $conn, int $task): int
{
    $row = mp_row($conn, 'SELECT MAX(indice_envio) AS ultimo FROM historico_aprovacoes_imagens WHERE funcao_imagem_id=?', 'i', [$task]);
    return (int)($row['ultimo'] ?? 0);
}

function flow_angulo_csrf(array $session): bool
{
    $provided = (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    foreach (['flow_angulo_csrf', 'mapa_pavimento_csrf'] as $name) {
        if (!empty($session[$name]) && hash_equals($session[$name], $provided)) {
            return true;
        }
    }
    return false;
}

/** Aplica o escopo de obra aos comentários e mídias do Review interno de Finalização. */
function flow_angulo_guard_review_media(mysqli $conn, int $history, bool $write): void
{
    $error = null;
    if (($_SESSION['logado'] ?? false) !== true || ($write && empty($_SESSION['idcolaborador']))) {
        $error = [401,'Sua sessão expirou.'];
    } elseif ($write && !flow_angulo_csrf($_SESSION)) {
        $error = [403,'Atualize a página e tente novamente.'];
    } elseif ($history > 0) {
        $row = mp_row($conn, 'SELECT f.funcao_id,i.obra_id FROM historico_aprovacoes_imagens h
            LEFT JOIN funcao_imagem f ON f.idfuncao_imagem=h.funcao_imagem_id
            LEFT JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=f.imagem_id WHERE h.id=?', 'i', [$history]);
        if (!$row) $error = [404,'Mídia indisponível.'];
        elseif ((int)$row['funcao_id'] === 4) {
            require_once __DIR__ . '/../conexaoMain.php';
            if (!improov_usuario_pode_acessar_obra($conn,(int)$row['obra_id'])) $error = [403,'Obra indisponível.'];
        }
    }
    if ($error) {
        header('Content-Type: application/json; charset=utf-8');
        http_response_code($error[0]);
        echo json_encode(['sucesso'=>false,'erro'=>$error[1]]);
        exit;
    }
}

function flow_angulo_midia_preservada(mysqli $conn, int $history): bool
{
    return (bool)mp_row($conn, 'SELECT 1 FROM historico_aprovacoes_imagens h
        JOIN funcao_imagem f ON f.idfuncao_imagem=h.funcao_imagem_id AND f.funcao_id=4
        WHERE h.id=? AND (
            EXISTS (SELECT 1 FROM flow_angulo_envio e WHERE e.imagem_id=f.imagem_id AND e.indice_envio=h.indice_envio)
            OR EXISTS (SELECT 1 FROM flow_angulo_decisao d WHERE d.imagem_id=f.imagem_id AND (d.historico_id=h.id OR d.anterior_id=h.id))
            OR EXISTS (SELECT 1 FROM angulos_imagens a WHERE a.historico_id=h.id AND a.imagem_id=f.imagem_id AND a.liberada=1)
        )', 'i', [$history]);
}
