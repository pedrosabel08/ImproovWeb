<?php

/** Exceções são restritas a dependências de tarefas com retorno de ajuste registrado. */
function flow_excecao_requisito_elegivel(array $requisito): bool
{
    return !empty($requisito['bloqueia_inicio'])
        && in_array($requisito['codigo'] ?? '', ['FUNCAO_ANTERIOR_CONCLUIDA', 'APROVACAO_ETAPA_ANTERIOR', 'ENVIO_APROVACAO_ETAPA_ANTERIOR'], true)
        && (int) ($requisito['origem_tarefa']['id'] ?? 0) > 0;
}

function flow_excecao_ajuste_atual(mysqli $conn, int $predecessoraId): ?int
{
    $stmt = $conn->prepare("SELECT id, status_novo FROM historico_aprovacoes WHERE funcao_imagem_id = ? AND status_novo IN ('Ajuste', 'Aprovado', 'Aprovado com ajustes', 'Finalizado') ORDER BY id DESC LIMIT 1");
    $stmt->bind_param('i', $predecessoraId);
    $stmt->execute();
    $row = $stmt->get_result()->fetch_assoc();
    $stmt->close();
    return ($row['status_novo'] ?? '') === 'Ajuste' ? (int) $row['id'] : null;
}

function flow_excecao_aplicar(mysqli $conn, int $tarefaId, array $requisito): array
{
    if (!flow_excecao_requisito_elegivel($requisito)
        || !pendencias_operacionais_table_exists($conn, 'liberacao_excepcional_dependencia')) return $requisito;
    $predecessoraId = (int) $requisito['origem_tarefa']['id'];
    $ajusteId = flow_excecao_ajuste_atual($conn, $predecessoraId);
    if (!$ajusteId) return $requisito;
    $stmt = $conn->prepare('SELECT e.id, e.motivo, e.liberado_em, c.nome_colaborador AS gestor FROM liberacao_excepcional_dependencia e LEFT JOIN colaborador c ON c.idcolaborador=e.liberado_por WHERE e.tarefa_id=? AND e.predecessora_id=? AND e.ajuste_historico_id=? AND e.ativo=1 LIMIT 1');
    $stmt->bind_param('iii', $tarefaId, $predecessoraId, $ajusteId);
    $stmt->execute();
    $liberacao = $stmt->get_result()->fetch_assoc() ?: null;
    $stmt->close();
    $requisito['excecao'] = ['predecessora_id' => $predecessoraId, 'ajuste_historico_id' => $ajusteId, 'liberacao' => $liberacao];
    if ($liberacao) {
        $requisito['estado'] = 'DISPENSADO';
        $requisito['bloqueia_inicio'] = false;
        $requisito['nao_confirmavel'] = false;
    }
    return $requisito;
}
