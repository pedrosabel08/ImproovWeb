<?php

require_once __DIR__ . '/../conexao.php';
require_once __DIR__ . '/ws_notify.php';
require_once __DIR__ . '/../config/session_bootstrap.php';
require_once __DIR__ . '/../helpers/flow_angulo_contexto.php';

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['id'])) {
    $id = intval($_POST['id']);
    flow_angulo_guard_review_media($conn,$id,true);
    $realtimeContext = flowReviewResolveRealtimeContext($conn, [
        'historico_id' => $id,
    ]);


    $conn->begin_transaction();
    $image = (int)($realtimeContext['imagem_id'] ?? 0);
    if ($image) flow_angulo_contexto($conn,$image,true);
    if (flow_angulo_midia_preservada($conn,$id)) {
        $conn->rollback();
        http_response_code(409);
        exit('A mídia pertence ao histórico de um envio de ângulos.');
    }
    $sql = "DELETE FROM historico_aprovacoes_imagens WHERE id = ?";
    $stmt = $conn->prepare($sql);
    $stmt->bind_param('i', $id);

    if ($stmt->execute()) {
        $conn->commit();
        notifyFlowReviewUpdate($conn, 'media.deleted', array_merge(
            $realtimeContext,
            ['historico_id' => $id]
        ));
        echo "Imagem excluída com sucesso.";
    } else {
        $conn->rollback();
        echo "Erro ao excluir imagem.";
    }

    $stmt->close();
    $conn->close();
} else {
    echo "Requisição inválida.";
}
