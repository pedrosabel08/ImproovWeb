<?php

declare(strict_types=1);
require_once __DIR__ . '/render_finalidade_helper.php';

require_once __DIR__ . '/flow_angulo_contexto.php';
require_once __DIR__ . '/../conexaoMain.php';
require_once __DIR__ . '/angulo_ciencia_helper.php';
require_once __DIR__ . '/../FlowConnect/bootstrap.php';

function flow_angulo_pode_reabrir(mysqli $conn, array $session): bool
{
    $actor = (int)($session['idcolaborador'] ?? 0);
    return $actor > 0 && (improov_usuario_eh_gestor_sidebar($conn) || in_array($actor,[21,9,31],true));
}

function flow_angulo_pode_trocar(array $session, int $finalizer): bool
{
    $actor = (int)($session['idcolaborador'] ?? 0);
    return $actor > 0 && ($actor === $finalizer || flow_angulo_pode_decidir($session,$finalizer,false));
}

function flow_angulo_restricao_r00(mysqli $conn, int $image, array $context, bool $lock=false): ?string
{
    if ($context['etapa'] !== 'R00') return 'A operação está disponível no R00.';
    if (!in_array($context['status'], ['Não iniciado','Em andamento','Aprovado com ajustes'], true)) {
        return 'O estado atual da Finalização exige avaliação da produção.';
    }
    $suffix = $lock ? ' FOR UPDATE' : '';
    $render = mp_row($conn, "SELECT r.idrender_alta FROM render_alta r JOIN status_imagem s ON s.idstatus=r.status_id
        WHERE r.imagem_id=? AND r.excluido_em IS NULL AND s.nome_status='R00' AND " . flow_render_productive_sql($conn, 'r') . "
        AND COALESCE(r.status,'') NOT IN ('Cancelado','Cancelada','Removido') LIMIT 1" . $suffix, 'i', [$image]);
    if ($render) return 'Há renderização registrada no R00. Confira o estado com a produção.';
    $post = mp_row($conn, 'SELECT status FROM funcao_imagem WHERE imagem_id=? AND funcao_id=5 LIMIT 1' . $suffix, 'i', [$image]);
    if ($post && !in_array($post['status'] ?? '', ['','Não iniciado','Pendente'], true)) {
        return 'Há atividade de pós-produção registrada.';
    }
    $delivered = mp_row($conn, "SELECT ei.id FROM entregas_itens ei JOIN entregas e ON e.id=ei.entrega_id
        WHERE ei.imagem_id=? AND ei.data_entregue IS NOT NULL AND COALESCE(e.tipo_entrega,'PADRAO')<>'P00' LIMIT 1"
        . $suffix, 'i', [$image]);
    return $delivered ? 'Já houve uma entrega aplicável ao cliente.' : null;
}

function flow_angulo_alterar_escolha(mysqli $conn, int $image, int $task, int $expected, ?int $next, string $note): array
{
    $actor = (int)($_SESSION['idcolaborador'] ?? 0);
    if (!$expected || !$actor || $note === '' || mb_strlen($note) > 4000 || $expected === $next) {
        throw new InvalidArgumentException('Informe a escolha atual, uma justificativa e, para troca, uma proposta diferente.');
    }
    $reopen = $next === null;
    $op = $reopen ? 'reabertura' : 'troca';
    $conn->begin_transaction();
    try {
        $context = flow_angulo_contexto($conn,$image,true);
        mp_require_obra($conn,(int)$context['obra_id']);
        $finalizer = (int)$context['colaborador_id'];
        if ((int)$context['tarefa'] !== $task || !($reopen ? flow_angulo_pode_reabrir($conn,$_SESSION) : flow_angulo_pode_trocar($_SESSION,$finalizer))) {
            throw new RuntimeException('Você não tem competência para esta operação.',403);
        }
        $official = flow_angulo_escolha($conn,$image,$context);
        $latest = $official['geracao'] ? mp_row($conn, 'SELECT * FROM flow_angulo_decisao WHERE imagem_id=? AND geracao=?',
            'ii', [$image,(int)$official['geracao']]) : null;
        if ($latest && (int)$latest['anterior_id'] === $expected && (int)$latest['historico_id'] === (int)$next
            && $latest['acao'] === $op && $latest['observacao'] === $note && (int)$latest['ator_id'] === $actor) {
            $conn->commit();
            return ['repetida'=>true,'publicacao_pendente'=>!$reopen&&(!$latest['publicado_nas']||!$latest['publicado_vps'])];
        }
        if ($official['ambiguo'] || (int)$official['historico_id'] !== $expected) {
            throw new RuntimeException('A escolha vigente mudou ou precisa de conferência. Atualize o histórico.',409);
        }
        $restriction = flow_angulo_restricao_r00($conn,$image,$context,true);
        if ($restriction) throw new RuntimeException($restriction,409);
        if (!$reopen) {
            $candidate = mp_row($conn, "SELECT h.id,h.imagem,h.caminho_imagem,e.captura FROM historico_aprovacoes_imagens h
                LEFT JOIN imagem_enquadramentos_3d e ON e.historico_id=h.id AND e.imagem_id=?
                WHERE h.id=? AND h.funcao_imagem_id=? AND (e.id IS NOT NULL OR h.caminho_imagem LIKE 'flow-angle/%' OR EXISTS (
                    SELECT 1 FROM historico_imagens hi JOIN status_imagem s ON s.idstatus=hi.status_id
                    WHERE hi.idhistorico=(SELECT hist.idhistorico FROM historico_imagens hist
                        WHERE hist.imagem_id=? AND hist.data_movimento<=h.data_envio
                        ORDER BY hist.data_movimento DESC,hist.idhistorico DESC LIMIT 1) AND s.nome_status='P00'
                )) FOR UPDATE", 'iiii', [$image,$next,$task,$image]);
            if (!$candidate || (!$candidate['imagem'] && !$candidate['captura'] && !str_starts_with((string)$candidate['caminho_imagem'],'flow-angle/'))) {
                throw new RuntimeException('Selecione uma proposta com mídia de um envio histórico do P00.',409);
            }
        } else {
            $p00 = mp_row($conn, "SELECT idstatus FROM status_imagem WHERE nome_status='P00' LIMIT 1");
            if (!$p00) throw new RuntimeException('Etapa P00 indisponível.',503);
            mp_query($conn, 'UPDATE imagens_cliente_obra SET status_id=? WHERE idimagens_cliente_obra=?',
                'ii', [(int)$p00['idstatus'],$image])->close();
            mp_query($conn, "UPDATE funcao_imagem SET status='Ajuste' WHERE idfuncao_imagem=?", 'i', [$task])->close();
        }
        mp_query($conn, 'UPDATE angulos_imagens SET liberada=0 WHERE imagem_id=? AND historico_id=? AND entrega_item_id IS NULL',
            'ii', [$image,$expected])->close();
        if ($next) {
            if (!$candidate['captura'] && !str_starts_with((string)$candidate['caminho_imagem'],'flow-angle/')) {
                mp_query($conn, "INSERT INTO angulos_imagens (imagem_id,historico_id,liberada,sugerida,motivo_sugerida)
                    VALUES (?, ?, 1, 0, '') ON DUPLICATE KEY UPDATE liberada=1", 'ii', [$image,$next])->close();
            }
            flow_angulo_ciencia_registrar($conn,$task,$next,$finalizer,$actor);
        }
        $generation = (int)$official['geracao']+1;
        mp_query($conn, 'INSERT INTO flow_angulo_escolha (imagem_id,historico_id,geracao) VALUES (?,?,?)
            ON DUPLICATE KEY UPDATE historico_id=VALUES(historico_id),geracao=VALUES(geracao)',
            'iii', [$image,$next,$generation])->close();
        mp_query($conn, 'INSERT INTO flow_angulo_decisao (imagem_id,anterior_id,historico_id,ator_id,acao,observacao,geracao,tentar_em)
            VALUES (?,?,?,?,?,?,?,IF(? IS NULL,NULL,NOW()))', 'iiiissii', [$image,$expected,$next,$actor,$op,$note,$generation,$next])->close();
        $decisionId = (int)$conn->insert_id;
        $status = $reopen ? 'P00 reaberto' : 'Ângulo definitivo alterado';
        $observation = $note . PHP_EOL . 'Revisar impacto no planejamento.';
        mp_query($conn, 'INSERT INTO historico_aprovacoes (funcao_imagem_id,status_anterior,status_novo,colaborador_id,responsavel,observacoes)
            VALUES (?,?,?,?,?,?)', 'issiis', [$task,$context['status'],$status,$finalizer,$actor,$observation])->close();
        $logs = [];
        $event = \FlowConnect\Application\FlowReviewEventFactory::angle([
            'angulo_id'=>$decisionId, 'decisao'=>$op, 'historico_id'=>$next ?? $expected,
            'funcao_imagem_id'=>$task, 'imagem_id'=>$image, 'obra_id'=>(int)$context['obra_id'],
            'imagem_nome'=>$context['imagem_nome'], 'colaborador_responsavel_id'=>$finalizer, 'revisor_id'=>$actor,
            'observacao'=>$observation, 'flow_review_url'=>flow_connect_config()['flow_review']['url'],
        ]);
        $published = flow_connect_publish_if_enabled($conn,'angle',$event,$logs);
        if (!$published && flow_connect_review_mode('angle') !== 'off') {
            mp_query($conn,'UPDATE flow_angulo_decisao SET evento_pendente=?,evento_tentar_em=NOW() WHERE id=?','si',
                [json_encode($event,JSON_THROW_ON_ERROR),$decisionId])->close();
        }
        $conn->commit();
        return ['publicacao_pendente'=>!$reopen];
    } catch (Throwable $error) {
        $conn->rollback();
        throw $error;
    }
}
