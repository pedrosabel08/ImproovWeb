<?php

declare(strict_types=1);

require_once __DIR__ . '/flow_angulo_contexto.php';
require_once __DIR__ . '/flow_block_helper.php';
require_once __DIR__ . '/angulo_ciencia_helper.php';
require_once __DIR__ . '/janela_operacional_helper.php';
require_once __DIR__ . '/../FlowConnect/bootstrap.php';

/** Executa a decisão de ângulo do Flow Review em uma transação. */
function flow_review_decide_angle(mysqli $conn, array $context, array &$logs, bool $ownsTransaction = true): array
{
    $imagem_id = $context['imagem_id'];
    $funcao_imagem_id = $context['funcao_imagem_id'];
    $historico_id = $context['historico_id'];
    $acao = $context['acao'];
    $observacao = $context['observacao'];
    $status_funcao_atual = $context['status_funcao_atual'];
    $statusNovo = $context['statusNovo'];
    $statusIdR00 = $context['statusIdR00'];
    $responsavelColab = $context['responsavelColab'];
    $colaborador_id = $context['colaborador_id'];
    $obra_id = $context['obra_id'];
    $funcao_id = $context['funcao_id'];
    $imagem_nome = $context['imagem_nome'];
    $funcao_nome = $context['funcao_nome'];
    $obra_nome = $context['obra_nome'];

    $flowConnectAngleEventId = 0;
    $historicoAprovacaoId = 0;
    $flowBlocksResolvidosPeloReview = [];
    if ($ownsTransaction) $conn->begin_transaction();
    try {
        $current = flow_angulo_contexto($conn, (int)$imagem_id, true);
        if ((int)$current['tarefa'] !== (int)$funcao_imagem_id) {
            throw new RuntimeException('Imagem e tarefa incompatíveis.', 404);
        }
        mp_require_obra($conn, (int)$current['obra_id']);
        $colaborador_id = (int)$current['colaborador_id'];
        if ($responsavelColab <= 0 || !flow_angulo_pode_decidir($_SESSION, $colaborador_id,
            flow_angulo_pendente_direcao($conn, (int)$funcao_imagem_id))) {
            throw new RuntimeException('Você não pode decidir o ângulo desta imagem.', 403);
        }
        $candidate = mp_row($conn, 'SELECT h.indice_envio, h.caminho_imagem, h.imagem, e.captura
            FROM historico_aprovacoes_imagens h LEFT JOIN imagem_enquadramentos_3d e ON e.historico_id=h.id
            WHERE h.id=? AND h.funcao_imagem_id=? FOR UPDATE',
            'ii', [$historico_id, $funcao_imagem_id]);
        if (!$candidate) {
            throw new RuntimeException('Proposta indisponível nesta tarefa.', 404);
        }
        $index = (int)$candidate['indice_envio'];
        $previous = mp_row($conn, 'SELECT historico_id, acao, observacao, publicado_nas, publicado_vps FROM flow_angulo_decisao WHERE imagem_id=? AND indice_envio=?',
            'ii', [$imagem_id, $index]);
        if ($previous) {
            if ((int)$previous['historico_id'] !== $historico_id || $previous['acao'] !== $acao || $previous['observacao'] !== $observacao) {
                throw new RuntimeException('Este envio já recebeu uma decisão.', 409);
            }
            if ($ownsTransaction) $conn->commit();
            return ['repetida' => true] + $previous;
        }
        if ($current['etapa'] !== 'P00' || !flow_angulo_em_revisao($conn, $current)) {
            throw new RuntimeException('A imagem precisa estar em revisão de ângulos no P00.', 409);
        }
        $active = mp_row($conn, 'SELECT indice_envio FROM flow_angulo_envio WHERE imagem_ativa=?', 'i', [$imagem_id]);
        if ($index <= 0 || $index !== ($active ? (int)$active['indice_envio'] : flow_angulo_ultimo_envio($conn, $funcao_imagem_id))) {
            throw new RuntimeException('A proposta não pertence ao envio em revisão.', 409);
        }
        $official = flow_angulo_escolha($conn, (int)$imagem_id, $current);
        if ($official['historico_id'] || $official['ambiguo']) {
            throw new RuntimeException('A imagem já possui uma escolha vigente.', 409);
        }
        $private = $candidate['captura'] || str_starts_with((string)$candidate['caminho_imagem'],'flow-angle/');
        if (!$private && !$candidate['imagem']) throw new RuntimeException('A mídia da proposta está indisponível.',409);
        if (!$private) mp_query($conn,
            'INSERT IGNORE INTO angulos_imagens (imagem_id, historico_id, liberada, sugerida, motivo_sugerida) VALUES (?, ?, 0, 0, ?)',
            'iis', [$imagem_id, $historico_id, ''])->close();
        if (!$private && $acao === 'ajustes') {
            if ($up = $conn->prepare('UPDATE angulos_imagens SET liberada = 0, sugerida = 1, motivo_sugerida = ? WHERE imagem_id = ? AND historico_id = ?')) {
                $up->bind_param('sii', $observacao, $imagem_id, $historico_id);
                if (!$up->execute()) {
                    throw new Exception('Erro ao salvar ajuste: ' . $up->error);
                }
                $up->close();
            }
        } elseif (!$private && $acao === 'escolhido_com_ajustes') {
            if ($up = $conn->prepare('UPDATE angulos_imagens SET liberada = 1, sugerida = 1, motivo_sugerida = ? WHERE imagem_id = ? AND historico_id = ?')) {
                $up->bind_param('sii', $observacao, $imagem_id, $historico_id);
                if (!$up->execute()) {
                    throw new Exception('Erro ao salvar escolhido com ajustes: ' . $up->error);
                }
                $up->close();
            }
        } elseif (!$private) {
            if ($up = $conn->prepare('UPDATE angulos_imagens SET liberada = 1, sugerida = 0, motivo_sugerida = "" WHERE imagem_id = ? AND historico_id = ?')) {
                $up->bind_param('ii', $imagem_id, $historico_id);
                if (!$up->execute()) {
                    throw new Exception('Erro ao salvar escolhido: ' . $up->error);
                }
                $up->close();
            }
        }

        $statusAnterior = $status_funcao_atual;
        if ($stStatus = $conn->prepare('SELECT status FROM funcao_imagem WHERE idfuncao_imagem = ? LIMIT 1 FOR UPDATE')) {
            $stStatus->bind_param('i', $funcao_imagem_id);
            $stStatus->execute();
            $stStatus->bind_result($statusDb);
            if ($stStatus->fetch()) {
                $statusAnterior = $statusDb;
            }
            $stStatus->close();
        }

        if ($stFi = $conn->prepare('UPDATE funcao_imagem SET status = ? WHERE idfuncao_imagem = ?')) {
            $stFi->bind_param('si', $statusNovo, $funcao_imagem_id);
            if (!$stFi->execute()) {
                throw new Exception('Erro ao atualizar status da função: ' . $stFi->error);
            }
            $stFi->close();
        }

        // A decisão de ângulo também pode devolver a tarefa para Ajuste. Mantém
        // o ciclo operacional coerente mesmo sendo uma rota própria do Review.
        if (
            $statusNovo === 'Ajuste'
            && mb_strtolower(trim((string)$statusAnterior),'UTF-8') === 'em aprovação'
            && flow_janela_schema_disponivel($conn)
        ) {
            flow_janela_garantir_ciclo_ajuste_aguardando_inicio(
                $conn,
                (int) $funcao_imagem_id,
                $responsavelColab > 0 ? $responsavelColab : null,
                (int) ($_SESSION['idusuario'] ?? 0) ?: null
            );
        }

        if (in_array($acao, ['escolhido', 'escolhido_com_ajustes'], true)) {
            if ($stImg = $conn->prepare('UPDATE imagens_cliente_obra SET status_id = ? WHERE idimagens_cliente_obra = ?')) {
                $stImg->bind_param('ii', $statusIdR00, $imagem_id);
                if (!$stImg->execute()) {
                    throw new Exception('Erro ao atualizar etapa da imagem para R00: ' . $stImg->error);
                }
                $stImg->close();
            }
        }

        $respHist = $responsavelColab > 0 ? $responsavelColab : (int)$colaborador_id;
        if ($respHist <= 0) {
            throw new Exception('Responsável inválido para histórico.');
        }

        $revisorNome = '';
        if ($stReviewer = $conn->prepare('SELECT nome_colaborador FROM colaborador WHERE idcolaborador = ? LIMIT 1')) {
            $stReviewer->bind_param('i', $respHist);
            $stReviewer->execute();
            $stReviewer->bind_result($revisorNomeDb);
            if ($stReviewer->fetch()) {
                $revisorNome = (string)$revisorNomeDb;
            }
            $stReviewer->close();
        }

        $histStatusNovo = ($acao === 'escolhido') ? 'Aprovado' : $statusNovo;
        if ($insHist = $conn->prepare('INSERT INTO historico_aprovacoes (funcao_imagem_id, status_anterior, status_novo, colaborador_id, responsavel, observacoes) VALUES (?, ?, ?, ?, ?, ?)')) {
            $sa = $statusAnterior ?? '';
            $colabHist = $colaborador_id ? (int)$colaborador_id : 0;
            $insHist->bind_param('issiis', $funcao_imagem_id, $sa, $histStatusNovo, $colabHist, $respHist, $observacao);
            if (!$insHist->execute()) {
                throw new Exception('Erro ao inserir histórico: ' . $insHist->error);
            }
            $historicoAprovacaoId = (int)$conn->insert_id;
            $insHist->close();
        }

        if (in_array($acao, ['escolhido', 'escolhido_com_ajustes'], true)) {
            flow_angulo_ciencia_registrar(
                $conn,
                (int) $funcao_imagem_id,
                (int) $historico_id,
                (int) $colaborador_id,
                $respHist > 0 ? (int) $respHist : null
            );
        }

        $flowBlocksResolvidosPeloReview = flow_block_resolve_review_approval_blocks(
            $conn,
            (int) $funcao_imagem_id,
            (int) $respHist,
            (int) $historicoAprovacaoId,
            (string) $histStatusNovo
        );

        $flowConnectAngleEvent = \FlowConnect\Application\FlowReviewEventFactory::angle([
            'angulo_id' => null,
            'historico_id' => (int)$historico_id,
            'historico_aprovacao_id' => $historicoAprovacaoId,
            'funcao_imagem_id' => (int)$funcao_imagem_id,
            'imagem_id' => (int)$imagem_id,
            'obra_id' => (int)$obra_id,
            'funcao_id' => (int)$funcao_id,
            'colaborador_responsavel_id' => (int)$colaborador_id,
            'revisor_id' => (int)$respHist,
            'revisor_nome' => $revisorNome,
            'status_anterior' => (string)$statusAnterior,
            'status_novo' => (string)$histStatusNovo,
            'decisao' => (string)$acao,
            'observacao' => (string)$observacao,
            'tipo_fluxo' => 'imagem',
            'imagem_nome' => (string)$imagem_nome,
            'funcao_nome' => (string)$funcao_nome,
            'obra_nome' => (string)$obra_nome,
            'flow_review_url' => flow_connect_config()['flow_review']['url'],
            'producer' => 'FlowReview/atualizar_angulo.php',
        ]);
        $flowConnectAngleEventId = flow_connect_publish_if_enabled($conn, 'angle', $flowConnectAngleEvent, $logs);
        $pendingEvent = !$flowConnectAngleEventId && flow_connect_review_mode('angle') !== 'off'
            ? json_encode($flowConnectAngleEvent,JSON_THROW_ON_ERROR) : null;

        $generation = null;
        if ($acao !== 'ajustes') {
            $generation = (int)$official['geracao'] + 1;
            mp_query($conn, 'INSERT INTO flow_angulo_escolha (imagem_id, historico_id, geracao) VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE historico_id=VALUES(historico_id), geracao=VALUES(geracao)',
                'iii', [$imagem_id, $historico_id, $generation])->close();
            mp_query($conn, 'UPDATE imagem_enquadramentos_3d SET arquivado_em=COALESCE(arquivado_em,NOW())
                WHERE imagem_id=? AND (historico_id IS NULL OR historico_id<>?) AND excluido_em IS NULL',
                'ii', [$imagem_id, $historico_id])->close();
        }
        mp_query($conn, 'INSERT INTO flow_angulo_envio (imagem_id, indice_envio, autor_id, encerrado_em)
            VALUES (?, ?, ?, NOW()) ON DUPLICATE KEY UPDATE encerrado_em=NOW()',
            'iii', [$imagem_id, $index, $colaborador_id])->close();
        mp_query($conn, 'INSERT INTO flow_angulo_decisao (imagem_id, indice_envio, historico_id, ator_id, acao, observacao, geracao, tentar_em, evento_pendente, evento_tentar_em)
            VALUES (?, ?, ?, ?, ?, ?, ?, IF(? IS NULL, NULL, NOW()), ?, IF(? IS NULL,NULL,NOW()))',
            'iiiissiiss', [$imagem_id, $index, $historico_id, $responsavelColab, $acao, $observacao, $generation, $generation, $pendingEvent, $pendingEvent])->close();
        if ($ownsTransaction) $conn->commit();
    } catch (Throwable $e) {
        if ($ownsTransaction) $conn->rollback();
        throw $e;
    }


    return compact('flowConnectAngleEventId', 'historicoAprovacaoId', 'flowBlocksResolvidosPeloReview', 'histStatusNovo');
}
