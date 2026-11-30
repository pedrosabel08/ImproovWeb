<?php

declare(strict_types=1);

require_once __DIR__ . '/../config/session_bootstrap.php';
require_once __DIR__ . '/../helpers/flow_angulo_revisao_especial.php';
require_once __DIR__ . '/ws_notify.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
try {
    if (($_SESSION['logado'] ?? false) !== true) throw new RuntimeException('Sua sessão expirou.',401);
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') throw new RuntimeException('Método não permitido.',405);
    if (!flow_angulo_csrf($_SESSION)) throw new RuntimeException('Atualize a página e tente novamente.',403);
    $body = json_decode(file_get_contents('php://input'),true,32,JSON_THROW_ON_ERROR);
    if (!is_array($body)) throw new InvalidArgumentException('Informe os dados da operação.');
    $op = $body['acao'] ?? 'troca';
    $image = (int)($body['imagem_id'] ?? 0);
    $task = (int)($body['funcao_imagem_id'] ?? 0);
    $expected = (int)($body['historico_atual_id'] ?? 0);
    $next = $op === 'reabertura' ? null : (int)($body['novo_historico_id'] ?? 0);
    if (!$image || !$task || !in_array($op,['troca','reabertura'],true) || ($op === 'troca' && !$next)) {
        throw new InvalidArgumentException('Informe a imagem, a tarefa e a proposta.');
    }
    $conn = conectarBanco();
    $result = flow_angulo_alterar_escolha($conn,$image,$task,$expected,$next,trim((string)($body['observacao'] ?? '')));
    if (empty($result['repetida'])) notifyFlowReviewUpdate($conn,'approval.changed',[
        'funcao_imagem_id'=>$task,'imagem_id'=>$image,'historico_id'=>$next ?? $expected,'decision'=>$op,
    ]);
    echo json_encode(['success'=>true]+$result);
} catch (Throwable $error) {
    $status = $error instanceof InvalidArgumentException || $error instanceof JsonException ? 400 : (int)$error->getCode();
    if (!in_array($status,[400,401,403,404,405,409,503],true)) {
        $status=500;
        error_log($error->getMessage());
    }
    http_response_code($status);
    echo json_encode(['success'=>false,'message'=>$status===500?'Falha ao alterar a escolha.':$error->getMessage()]);
}
