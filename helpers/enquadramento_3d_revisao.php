<?php

declare(strict_types=1);

require_once __DIR__ . '/enquadramento_3d_captura.php';
require_once __DIR__ . '/janela_operacional_helper.php';
require_once __DIR__ . '/../FlowConnect/bootstrap.php';

function enq_add_review_media(mysqli $conn, int $task, int $index, int $id, string $name): int
{
    // A mídia continua privada. O Flow Review obtém o URL a partir deste vínculo.
    mp_query($conn, "INSERT INTO historico_aprovacoes_imagens (funcao_imagem_id, indice_envio, nome_arquivo, media_tipo, mime_type)
        VALUES (?, ?, ?, 'imagem', 'image/jpeg')", 'iis', [$task, $index, $name . '.jpg'])->close();
    $history = (int)$conn->insert_id;
    mp_query($conn, 'UPDATE imagem_enquadramentos_3d SET historico_id=?, revisao=revisao+1 WHERE id=?',
        'ii', [$history, $id])->close();
    return $history;
}

function enq_toon_uploads(?array $upload): array
{
    if (!$upload || !is_array($upload['name'] ?? null)) return [];
    $types = [IMAGETYPE_JPEG=>'jpg',IMAGETYPE_PNG=>'png',IMAGETYPE_WEBP=>'webp'];
    $files = [];
    foreach ($upload['name'] as $i=>$name) {
        if (($upload['error'][$i] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) continue;
        $tmp = $upload['tmp_name'][$i] ?? '';
        if ($upload['error'][$i] !== UPLOAD_ERR_OK || !is_uploaded_file($tmp) || filesize($tmp) > 12582912) {
            throw new InvalidArgumentException('Envie imagens de até 12 MB.');
        }
        $info = @getimagesize($tmp);
        $extension = $types[$info[2] ?? 0] ?? null;
        if (!$extension || max($info[0],$info[1]) > 16000) throw new InvalidArgumentException('Use uma imagem JPG, PNG ou WebP válida.');
        $files[] = ['tmp'=>$tmp,'name'=>mb_substr(basename(str_replace(chr(92),'/',$name)),0,150),
            'reference'=>'flow-angle/'.hash_file('sha256',$tmp).'.'.$extension,'mime'=>$info['mime']];
    }
    return $files;
}

function enq_toon_path(int $obra, string $reference): string
{
    if (!preg_match('~^flow-angle/([a-f0-9]{64}\.(?:jpg|png|webp))$~D',$reference,$match)) {
        throw new RuntimeException('Mídia indisponível.',404);
    }
    return enq_media_dir($obra,0).'/toons/'.$match[1];
}

function enq_toon_stream(mysqli $conn, int $obra, int $history): never
{
    $row = mp_row($conn, 'SELECT h.caminho_imagem,h.mime_type FROM historico_aprovacoes_imagens h
        JOIN funcao_imagem f ON f.idfuncao_imagem=h.funcao_imagem_id AND f.funcao_id=4
        JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=f.imagem_id
        WHERE h.id=? AND i.obra_id=?', 'ii', [$history,$obra]);
    $path = enq_toon_path($obra,(string)($row['caminho_imagem'] ?? ''));
    if (!is_file($path)) throw new RuntimeException('Mídia indisponível.',404);
    header('Content-Type: '.$row['mime_type']);
    header('Content-Length: '.filesize($path));
    readfile($path);
    exit;
}

function enq_submit(mysqli $conn, int $obra, int $actor, array $input, array $toons=[]): array
{
    $image = (int)($input['imagem_id'] ?? 0);
    $key = $input['chave'] ?? '';
    $ids = $input['enquadramentos'] ?? [];
    if (!$actor || !$image || !is_string($key) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/D', $key)
        || !is_array($ids) || !array_is_list($ids) || (!$ids && !$toons) || count($ids)+count($toons) > 50) {
        throw new InvalidArgumentException('Selecione até 50 propostas da imagem.');
    }
    $ids = mp_image_ids($ids);
    sort($ids);
    $signature = hash('sha256', json_encode([$ids,array_column($toons,'reference'),array_column($toons,'name')],JSON_THROW_ON_ERROR));
    $conn->begin_transaction();
    try {
        $context = flow_angulo_contexto($conn,$image,true);
        if ((int)$context['obra_id']!==$obra || (int)$context['colaborador_id']!==$actor) {
            throw new RuntimeException('A imagem não está atribuída a você em Finalização.',403);
        }
        $task = (int)$context['tarefa'];
        $prior = mp_row($conn, 'SELECT indice_envio, autor_id, assinatura FROM flow_angulo_envio WHERE imagem_id=? AND chave=?',
            'is', [$image, $key]);
        if ($prior) {
            if ((int)$prior['autor_id'] !== $actor || $prior['assinatura'] !== $signature) {
                throw new RuntimeException('Este envio já foi usado com outra seleção.', 409);
            }
            $conn->commit();
            return ['indice_envio' => (int)$prior['indice_envio'], 'repetido' => true];
        }
        if ($context['etapa']!=='P00' || flow_angulo_escolha($conn,$image,$context)['historico_id']) {
            throw new RuntimeException('A imagem está fora do ciclo de enquadramentos do P00.',409);
        }
        if (flow_angulo_em_revisao($conn, $context) || mp_row($conn, 'SELECT 1 FROM flow_angulo_envio WHERE imagem_ativa=?', 'i', [$image])) {
            throw new RuntimeException('Já existe um envio em revisão nesta imagem.', 409);
        }
        $index = flow_angulo_ultimo_envio($conn, $task) + 1;
        mp_query($conn, 'INSERT INTO flow_angulo_envio (imagem_id, indice_envio, chave, assinatura, autor_id) VALUES (?, ?, ?, ?, ?)',
            'iissi', [$image, $index, $key, $signature, $actor])->close();
        $histories = [];
        foreach ($ids as $id) {
            $row = mp_row($conn, 'SELECT nome, captura, historico_id, aprovado_em, arquivado_em FROM imagem_enquadramentos_3d
                WHERE id=? AND obra_id=? AND imagem_id=? AND excluido_em IS NULL FOR UPDATE', 'iii', [$id, $obra, $image]);
            if (!$row || $row['historico_id'] || $row['aprovado_em'] || $row['arquivado_em'] || !$row['captura']
                || !is_file(enq_capture_path($obra, $id, $row['captura']))
                || !is_file(enq_capture_path($obra, $id, $row['captura'], 'miniatura'))) {
                throw new RuntimeException('Cada proposta precisa ser um rascunho da imagem com captura disponível.', 409);
            }
            $histories[] = enq_add_review_media($conn, $task, $index, $id, $row['nome']);
        }
        foreach ($toons as $toon) {
            $path = enq_toon_path($obra,$toon['reference']);
            $dir = dirname($path);
            if (!is_dir($dir) && !mkdir($dir,0750,true) && !is_dir($dir)) throw new RuntimeException('Pasta do envio indisponível.',503);
            if (!is_file($path) && !move_uploaded_file($toon['tmp'],$path)) throw new RuntimeException('Falha ao salvar a mídia.',503);
            mp_query($conn, "INSERT INTO historico_aprovacoes_imagens (funcao_imagem_id,indice_envio,nome_arquivo,caminho_imagem,media_tipo,mime_type,tamanho)
                VALUES (?,?,?,?,'imagem',?,?)", 'iisssi', [$task,$index,$toon['name'],$toon['reference'],$toon['mime'],filesize($path)])->close();
            $histories[] = (int)$conn->insert_id;
        }
        mp_query($conn, "UPDATE funcao_imagem SET status='Em aprovação' WHERE idfuncao_imagem=?", 'i', [$task])->close();
        mp_query($conn, "INSERT INTO historico_aprovacoes (funcao_imagem_id, status_anterior, status_novo, colaborador_id, responsavel)
            VALUES (?, ?, 'Em aprovação', ?, ?)", 'isii', [$task, $context['status'] ?? '', $actor, $actor])->close();
        flow_janela_sincronizar_envio_aprovacao($conn,$task,$actor,(int)($_SESSION['idusuario'] ?? 0) ?: null);
        $logs=[];
        $event=\FlowConnect\Application\FlowReviewEventFactory::angle([
            'decisao'=>'enviado','historico_id'=>$histories[0],'funcao_imagem_id'=>$task,'imagem_id'=>$image,
            'obra_id'=>$obra,'imagem_nome'=>$context['imagem_nome'],'colaborador_responsavel_id'=>$actor,
            'revisor_id'=>$actor,'indice_envio'=>$index,'flow_review_url'=>flow_connect_config()['flow_review']['url'],
        ]);
        flow_connect_publish_if_enabled($conn,'angle',$event,$logs);
        $conn->commit();
        return ['indice_envio' => $index, 'tarefa' => $task, 'historicos' => $histories];
    } catch (Throwable $e) {
        $conn->rollback();
        throw $e;
    }
}

function enq_review_detail(mysqli $conn, int $obra, int $image): array
{
    $context = flow_angulo_contexto($conn, $image);
    if ((int)$context['obra_id'] !== $obra) {
        throw new RuntimeException('Imagem indisponível nesta obra.', 404);
    }
    $task = (int)$context['tarefa'];
    $actor = (int)($_SESSION['idcolaborador'] ?? 0);
    $review = $context['etapa'] === 'P00' && flow_angulo_em_revisao($conn, $context);
    $approval = flow_angulo_pode_decidir($_SESSION, (int)$context['colaborador_id'], flow_angulo_pendente_direcao($conn, $task));
    $choice = flow_angulo_escolha($conn, $image, $context);
    $allowSpecial = $context['etapa'] === 'R00' && $choice['historico_id'] && !$choice['ambiguo'];
    if ($allowSpecial) require_once __DIR__ . '/flow_angulo_revisao_especial.php';
    $active = $review ? mp_row($conn, 'SELECT indice_envio FROM flow_angulo_envio WHERE imagem_ativa=?', 'i', [$image]) : null;
    $rows = mp_rows($conn, "SELECT h.id AS historico_id, h.indice_envio, h.data_envio, h.nome_arquivo,
        CAST(h.imagem AS CHAR) AS imagem, h.media_tipo, (h.caminho_imagem LIKE 'flow-angle/%') AS toon_privado,
        e.id AS enquadramento_id, v.modelo_id, e.versao_id, e.nome, c.nome_colaborador AS autor,
        (SELECT COUNT(*) FROM comentarios_imagem cm WHERE cm.ap_imagem_id=h.id) AS comentarios
        FROM historico_aprovacoes_imagens h
        LEFT JOIN imagem_enquadramentos_3d e ON e.historico_id=h.id
        LEFT JOIN mapa_modelo_3d_versoes v ON v.id=e.versao_id
        LEFT JOIN colaborador c ON c.idcolaborador=e.autor_id
        WHERE h.funcao_imagem_id=? AND (e.id IS NOT NULL OR h.caminho_imagem LIKE 'flow-angle/%'
        OR EXISTS (SELECT 1 FROM flow_angulo_envio env WHERE env.imagem_id=? AND env.indice_envio=h.indice_envio) OR EXISTS (
            SELECT 1 FROM historico_imagens hi JOIN status_imagem s ON s.idstatus=hi.status_id
            WHERE hi.idhistorico=(SELECT last.idhistorico FROM historico_imagens last WHERE last.imagem_id=? AND last.data_movimento<=h.data_envio
            ORDER BY last.data_movimento DESC,last.idhistorico DESC LIMIT 1) AND s.nome_status='P00'
        ) OR (?='P00' AND NOT EXISTS (SELECT 1 FROM historico_imagens hi WHERE hi.imagem_id=? AND hi.data_movimento<=h.data_envio)))
        ORDER BY h.indice_envio DESC, h.id", 'iiisi', [$task, $image, $image, $context['etapa'] ?? '', $image]);
    $decisions = mp_rows($conn, 'SELECT d.acao, d.observacao, d.criado_em, d.historico_id, d.anterior_id, c.nome_colaborador AS ator,
        d.publicado_nas, d.publicado_vps, d.geracao FROM flow_angulo_decisao d
        LEFT JOIN colaborador c ON c.idcolaborador=d.ator_id WHERE d.imagem_id=? ORDER BY d.id DESC', 'i', [$image]);
    return [
        'imagem' => $context, 'escolha' => $choice, 'propostas' => $rows, 'decisoes' => $decisions,
        'envio_ativo' => $review ? (int)($active['indice_envio'] ?? flow_angulo_ultimo_envio($conn, $task)) : null,
        'pode_decidir' => $review && $approval && $actor > 0,
        'pode_exportar' => $actor > 0 && ($approval || $actor === (int)$context['colaborador_id']),
        'pode_trocar' => $allowSpecial && flow_angulo_pode_trocar($_SESSION,(int)$context['colaborador_id']),
        'pode_reabrir' => $allowSpecial && flow_angulo_pode_reabrir($conn,$_SESSION),
    ];
}

function enq_download_official(mysqli $conn, int $obra, int $image): never
{
    $context = flow_angulo_contexto($conn, $image);
    if ((int)$context['obra_id'] !== $obra) {
        throw new RuntimeException('Imagem indisponível nesta obra.', 404);
    }
    $actor = (int)($_SESSION['idcolaborador'] ?? 0);
    if (!$actor || ($actor !== (int)$context['colaborador_id'] && !flow_angulo_pode_decidir(
        $_SESSION, (int)$context['colaborador_id'], flow_angulo_pendente_direcao($conn, (int)$context['tarefa'])))) {
        throw new RuntimeException('Você não pode exportar a câmera desta imagem.', 403);
    }
    $choice = flow_angulo_escolha($conn, $image, $context);
    $row = $choice['historico_id'] ? mp_row($conn, 'SELECT e.*, v.numero, v.modelo_id
        FROM imagem_enquadramentos_3d e JOIN mapa_modelo_3d_versoes v ON v.id=e.versao_id
        WHERE e.historico_id=? AND e.obra_id=? AND e.imagem_id=?', 'iii', [(int)$choice['historico_id'], $obra, $image]) : null;
    if (!$row) {
        throw new RuntimeException('A escolha vigente não possui câmera para exportar.', 404);
    }
    $payload = ['schema'=>'flow.photo/1', 'obra_id'=>$obra, 'imagem_id'=>$image, 'modelo_id'=>(int)$row['modelo_id'],
        'versao_id'=>(int)$row['versao_id'], 'versao'=>(int)$row['numero'], 'enquadramento_id'=>(int)$row['id'],
        'nome'=>$row['nome'], 'composicao'=>json_decode($row['composicao'], true, 32, JSON_THROW_ON_ERROR)];
    header('Content-Disposition: attachment; filename="camera-' . (int)$row['id'] . '.json"');
    echo json_encode($payload, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}
