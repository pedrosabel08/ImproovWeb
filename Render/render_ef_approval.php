<?php

const FLOW_EF_TECHNICAL_NOTE = 'Aprovação técnica do render em alta resolução (EF). A aprovação do cliente foi registrada em etapa anterior.';

/** Read-only policy for worker-linked EF renders; never creates a customer approval. */
function render_ef_technical_context(mysqli $conn, int $renderId): bool
{
    $s = $conn->prepare('SELECT r.imagem_id,r.submitted,s.nome_status FROM render_alta r JOIN status_imagem s ON s.idstatus=r.status_id WHERE r.idrender_alta=?');
    $s->bind_param('i', $renderId);
    $s->execute();
    $r = $s->get_result()->fetch_assoc();
    $s->close();
    if (!$r || strtoupper(trim($r['nome_status'])) !== 'EF') {
        return false;
    }
    $s = $conn->prepare('SELECT render_origem_id,origem_tentativa_id,criado_em FROM render_ef_solicitacoes WHERE render_ef_id=?');
    $s->bind_param('i', $renderId);
    $s->execute();
    $requests = $s->get_result()->fetch_all(MYSQLI_ASSOC);
    $s->close();
    if (count($requests) > 1) {
        throw new RuntimeException('Origem da aprovação EF ambígua.');
    }
    // EF is also used for conventional submissions. Only a persisted worker
    // request authorizes the technical-only workflow; manual renders keep the
    // normal internal approval checks in the callers.
    if (!$requests) {
        return false;
    }
    $source = $requests[0]['render_origem_id'] ?? null;
    $sourceAttempt = $requests[0]['origem_tentativa_id'] ?? null;
    $s = $conn->prepare("SELECT DISTINCT old.idrender_alta
        FROM render_alta old
        JOIN status_imagem st ON st.idstatus=old.status_id
        WHERE old.imagem_id=? AND old.idrender_alta<>? AND old.status='Aprovado'
          AND old.excluido_em IS NULL AND UPPER(TRIM(st.nome_status))<>'EF'
          AND (? IS NULL OR old.idrender_alta=?)
          AND EXISTS (SELECT 1 FROM render_tentativas t WHERE t.render_id=old.idrender_alta AND t.imagem_id=old.imagem_id
              AND (t.status='APROVADA' OR t.motivo_encerramento IN ('APROVADA_NO_FLOW','APROVADA_SEM_JOB'))
              AND (? IS NULL OR t.id=?)
              AND (old.tentativa_aprovada_id=t.id OR (old.tentativa_aprovada_id IS NULL AND
                (SELECT COUNT(*) FROM render_tentativas t2 WHERE t2.render_id=old.idrender_alta AND
                  (t2.status='APROVADA' OR t2.motivo_encerramento IN ('APROVADA_NO_FLOW','APROVADA_SEM_JOB')))=1)))");
    $s->bind_param('iiiiii', $r['imagem_id'], $renderId, $source, $source, $sourceAttempt, $sourceAttempt);
    $s->execute();
    $rows = $s->get_result()->fetch_all(MYSQLI_ASSOC);
    $s->close();
    if (count($rows) !== 1) {
        throw new RuntimeException('Aprovação técnica EF impedida: aprovação anterior válida da imagem ausente ou ambígua.');
    }

    // Client decisions live on the external review item/version. The internal
    // Alteração approval ledger is a different workflow and is not universal.
    $approvalCutoff = $requests[0]['criado_em'] ?? $r['submitted'];
    if (empty($approvalCutoff)) {
        throw new RuntimeException('Aprovação técnica EF impedida: não foi possível verificar quando o render EF foi submetido.');
    }
    $s = $conn->prepare("SELECT d.id
        FROM imagem_decisoes d
        JOIN entregas_itens ei ON ei.id=d.entrega_item_id
        JOIN historico_aprovacoes_imagens hi ON hi.id=d.historico_imagem_id
        JOIN funcao_imagem fi ON fi.idfuncao_imagem=hi.funcao_imagem_id AND fi.imagem_id=ei.imagem_id
        WHERE ei.imagem_id=?
          AND d.decisao IN ('aprovado','aprovado_com_ajustes')
          AND d.created_at<=?
        ORDER BY d.created_at DESC, d.id DESC LIMIT 1");
    $s->bind_param('is', $r['imagem_id'], $approvalCutoff);
    $s->execute();
    $clientApproval = $s->get_result()->fetch_assoc();
    $s->close();
    if (!$clientApproval) {
        throw new RuntimeException('Aprovação técnica EF impedida: aprovação anterior do cliente não comprovada no Flow Review Externo.');
    }
    return true;
}

function render_ef_record_technical_approval(mysqli $conn, int $attemptId): void
{
    $actor = (int)($_SESSION['idcolaborador'] ?? 0);
    if ($actor < 1) {
        throw new RuntimeException('Colaborador da aprovação técnica não identificado.');
    }
    $data = json_encode(['colaborador_id' => $actor, 'observacao' => FLOW_EF_TECHNICAL_NOTE], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    $s = $conn->prepare("INSERT IGNORE INTO render_tentativa_eventos (tentativa_id,tipo,chave,dados_json) VALUES (?,'APROVACAO_TECNICA_EF','aprovacao_tecnica_ef',?)");
    $s->bind_param('is', $attemptId, $data);
    $s->execute();
    $s->close();
}
