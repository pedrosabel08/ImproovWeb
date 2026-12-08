<?php
/** SELECT-only investigation; never served over HTTP. */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__.'/../../conexao.php';
require __DIR__.'/../render_ef_helpers.php';
$conn->query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
$conn->query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
try {
    $out = ['observed_at' => render_ef_rows($conn, 'SELECT NOW() observed_at')[0]['observed_at']];
    foreach ([402,405] as $delivery) {
        $images = render_ef_rows($conn, 'SELECT i.idimagens_cliente_obra id,i.imagem_nome,i.status_id,ei.id item_id FROM entregas_itens ei JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=ei.imagem_id WHERE ei.entrega_id=?', 'i', [$delivery]);
        foreach ($images as &$image) {
            $id = (int)$image['id'];
            $image['renders'] = render_ef_rows($conn, 'SELECT r.idrender_alta,r.status,r.status_id,s.nome_status revision,r.deadline_job_id,r.tentativa_aprovada_id,r.excluido_em,r.data FROM render_alta r LEFT JOIN status_imagem s ON s.idstatus=r.status_id WHERE r.imagem_id=? ORDER BY r.idrender_alta', 'i', [$id]);
            $image['attempts'] = render_ef_rows($conn, 'SELECT id,render_id,status_id,numero_tentativa,deadline_job_id,status,ativa,motivo_encerramento,vinculado_em,encerrado_em FROM render_tentativas WHERE imagem_id=? ORDER BY id', 'i', [$id]);
            $image['snapshots'] = render_ef_rows($conn, 'SELECT id,tentativa_id,deadline_job_id,estado,conteudo_sha256,normalizado_json FROM render_job_snapshots WHERE imagem_id=?', 'i', [$id]);
            $image['captures'] = render_ef_rows($conn, 'SELECT deadline_job_id,tentativa_id,estado,tentativas,ultimo_erro,disponivel_em FROM render_job_snapshot_capturas WHERE imagem_id=?', 'i', [$id]);
            $image['requests'] = render_ef_rows($conn, 'SELECT id,status,render_origem_id,origem_tentativa_id,snapshot_id,novo_job_id,render_ef_id,preparacao_origem,entrega_id FROM render_ef_solicitacoes WHERE imagem_id=?', 'i', [$id]);
            $image['preparations'] = render_ef_rows($conn, 'SELECT id,estado,reprocessar,mensagem,evidencia_json,atualizado_em FROM render_ef_preparacoes WHERE imagem_id=?', 'i', [$id]);
        } unset($image);
        $out['deliveries'][$delivery] = $images;
    }
    $out['workers'] = render_ef_rows($conn, 'SELECT status,ultimo_heartbeat,detalhes FROM deadline_workers ORDER BY ultimo_heartbeat DESC LIMIT 1');
    $out['similar_candidates'] = render_ef_rows($conn, "SELECT DISTINCT p.id preparation_id,p.imagem_id,p.entrega_id,r.idrender_alta ef_render,r.status FROM render_ef_preparacoes p JOIN render_alta r ON r.imagem_id=p.imagem_id JOIN status_imagem s ON s.idstatus=r.status_id WHERE p.estado='IMPEDIMENTO' AND UPPER(s.nome_status)='EF' AND r.excluido_em IS NULL ORDER BY p.id");
    $out['missing_classifications'] = render_ef_rows($conn, "SELECT e.id entrega_id,ei.id item_id,i.idimagens_cliente_obra imagem_id,i.imagem_nome,i.tipo_imagem FROM entregas e JOIN entregas_itens ei ON ei.entrega_id=e.id JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=ei.imagem_id JOIN obra o ON o.idobra=e.obra_id JOIN status_imagem s ON s.idstatus=e.status_id WHERE UPPER(s.nome_status)='EF' AND e.created_at>='2026-12-02 16:00:00' AND o.status_obra=0 AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0 AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%' AND NOT EXISTS(SELECT 1 FROM render_ef_preparacoes p WHERE p.entrega_id=e.id AND p.entrega_item_id=ei.id AND p.imagem_id=ei.imagem_id) ORDER BY e.id,ei.id");
    echo json_encode($out, JSON_UNESCAPED_UNICODE|JSON_PRETTY_PRINT|JSON_INVALID_UTF8_SUBSTITUTE);
} finally { $conn->rollback(); }
