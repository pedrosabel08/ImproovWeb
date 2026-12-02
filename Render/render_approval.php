<?php

/** No DDL or automatic backfill. Approval callers own the transaction. */
function deadline_flow_approval_pointer_ready(mysqli $conn): bool
{
    $result = $conn->query("SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='render_alta' AND COLUMN_NAME='tentativa_aprovada_id'");
    return $result && $result->num_rows === 1;
}

function deadline_flow_select_approved_attempt(array $render, array $attempts, ?int $expectedId = null): array
{
    if (($render['status'] ?? '') !== 'Aprovado' || !empty($render['excluido_em'])) {
        throw new RuntimeException('O render de origem precisa permanecer aprovado e disponível.');
    }
    $pointer = $render['tentativa_aprovada_id'] ?? null;
    $candidates = array_values(array_filter($attempts, static function (array $attempt) use ($render, $pointer): bool {
        if ((int)$attempt['render_id'] !== (int)$render['idrender_alta'] || (int)$attempt['imagem_id'] !== (int)$render['imagem_id']) {
            return false;
        }
        if ($pointer !== null) {
            return (int)$attempt['id'] === (int)$pointer;
        }
        return !empty($attempt['deadline_job_id'])
            && (($attempt['status'] ?? '') === 'APROVADA' || ($attempt['motivo_encerramento'] ?? '') === 'APROVADA_NO_FLOW')
            && (empty($render['deadline_job_id']) || $render['deadline_job_id'] === $attempt['deadline_job_id']);
    }));
    if (count($candidates) !== 1) {
        throw new RuntimeException('Não há uma única tentativa vinculada ao render aprovado. A configuração não será escolhida pela data.');
    }
    $attempt = $candidates[0];
    if (empty($attempt['deadline_job_id']) || (($attempt['status'] ?? '') !== 'APROVADA' && ($attempt['motivo_encerramento'] ?? '') !== 'APROVADA_NO_FLOW')) {
        throw new RuntimeException('A tentativa aprovada vigente não possui configuração de Job comprovada.');
    }
    if ($expectedId !== null && $expectedId !== (int)$attempt['id']) {
        throw new RuntimeException('A tentativa aprovada mudou. Prepare e confira novamente.');
    }
    return $attempt;
}

function deadline_flow_approved_attempt(mysqli $conn, int $renderId, int $imageId, ?int $expectedId = null): array
{
    $stmt = $conn->prepare('SELECT * FROM render_alta WHERE idrender_alta=? AND imagem_id=? FOR UPDATE');
    $stmt->bind_param('ii', $renderId, $imageId);
    $stmt->execute();
    $render = $stmt->get_result()->fetch_assoc();
    $stmt->close();
    if (!$render) {
        throw new RuntimeException('Render de origem indisponível.');
    }
    $stmt = $conn->prepare('SELECT * FROM render_tentativas WHERE render_id=? AND imagem_id=? FOR UPDATE');
    $stmt->bind_param('ii', $renderId, $imageId);
    $stmt->execute();
    $attempts = $stmt->get_result()->fetch_all(MYSQLI_ASSOC);
    $stmt->close();
    return deadline_flow_select_approved_attempt($render, $attempts, $expectedId);
}

function deadline_flow_save_approval_pointer(mysqli $conn, array $render, int $attemptId): void
{
    // Rolling deployment: manual approval remains usable before migration.
    if (!deadline_flow_approval_pointer_ready($conn)) {
        return;
    }
    $stmt = $conn->prepare('UPDATE render_alta r JOIN render_tentativas rt ON rt.render_id=r.idrender_alta AND rt.imagem_id=r.imagem_id SET r.tentativa_aprovada_id=rt.id WHERE r.idrender_alta=? AND rt.id=?');
    $renderId = (int)$render['idrender_alta'];
    $stmt->bind_param('ii', $renderId, $attemptId);
    if (!$stmt->execute()) {
        throw new RuntimeException('Não foi possível registrar a tentativa aprovada.');
    }
    $stmt->close();
    $stmt = $conn->prepare('SELECT tentativa_aprovada_id FROM render_alta WHERE idrender_alta=?');
    $stmt->bind_param('i', $renderId);
    $stmt->execute();
    $saved = $stmt->get_result()->fetch_assoc();
    $stmt->close();
    if (!$saved || (int)$saved['tentativa_aprovada_id'] !== $attemptId) {
        throw new RuntimeException('A tentativa aprovada não pertence ao mesmo render e imagem.');
    }
}
