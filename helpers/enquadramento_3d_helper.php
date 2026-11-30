<?php
require_once __DIR__.'/referencia_arquitetonica_helper.php';
require_once __DIR__.'/mapa_espacial_helper.php';
require_once __DIR__.'/flow_angulo_contexto.php';

function enq_state(array $s): string {
    if (($s['schema'] ?? null) !== 1 || !in_array($s['source'] ?? '', ['orbit','josh','seagull'], true)
        || !is_bool($s['vertical'] ?? null) || ($s['unit'] ?? '') !== 'm' || ($s['projection'] ?? '') !== 'perspective')
        throw new InvalidArgumentException('Convenção de câmera inválida.');
    foreach (['local','modelToScene'] as $key) {
        if (!is_array($s[$key] ?? null) || !array_is_list($s[$key]) || count($s[$key]) !== 16) throw new InvalidArgumentException('Matriz de câmera inválida.');
        foreach ($s[$key] as $v) if (!is_numeric($v) || !is_finite((float)$v) || abs($v)>1e10) throw new InvalidArgumentException('Coordenada inválida.');
    }
    foreach (['focal','aspect','height','roll','shiftY','fov'] as $key)
        if (!is_numeric($s[$key] ?? null) || !is_finite((float)$s[$key])) throw new InvalidArgumentException('Parâmetros ópticos inválidos.');
    if ($s['focal']<=0 || $s['focal']>1000 || $s['aspect']<0.05 || $s['aspect']>20 || $s['fov']<=0 || $s['fov']>=180)
        throw new InvalidArgumentException('Lente ou proporção fora da faixa.');
    $solar = $s['solar'] ?? [];
    if (!is_bool($solar['enabled'] ?? null) || !array_key_exists('config',$solar)) throw new InvalidArgumentException('Configuração solar inválida.');
    if ($solar['config'] !== null) mpe_values($solar['config']);
    if ($solar['enabled']) {
        $date = DateTimeImmutable::createFromFormat('!Y-m-d',$solar['date'] ?? '');
        if (!$date || $date->format('Y-m-d') !== $solar['date'] || !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/D',$solar['time'] ?? '')
            || !isset($solar['config']['timezone'],$solar['config']['latitude'],$solar['config']['longitude'],$solar['config']['norte_graus']))
            throw new InvalidArgumentException('Data, horário ou referencial solar inválido.');
    }
    $json = json_encode($s,JSON_THROW_ON_ERROR);
    if (strlen($json)>32768) throw new InvalidArgumentException('Composição muito grande.');
    return $json;
}
function enq_version(mysqli $c,int $obra,int $id): array {
    $v=mp_row($c,'SELECT v.id,v.modelo_id,v.numero,v.arquivo FROM mapa_modelo_3d_versoes v JOIN mapa_modelos_3d m ON m.id=v.modelo_id WHERE v.id=? AND m.obra_id=?','ii',[$id,$obra]);
    if (!$v) throw new RuntimeException('Versão indisponível nesta obra.',404);
    return $v;
}
function enq_list(mysqli $c,int $obra,int $modelo): array {
    require_once __DIR__.'/../conexaoMain.php';
    $dimensions = improov_main_table_has_column($c,'imagens_cliente_obra','largura')
        && improov_main_table_has_column($c,'imagens_cliente_obra','altura') ? ',i.largura,i.altura' : '';
    $images=mp_rows($c,"SELECT i.idimagens_cliente_obra id,i.imagem_nome nome,i.tipo_imagem tipo,
        f.colaborador_id, co.nome_colaborador responsavel, s.nome_status etapa, f.status,
        ch.historico_id escolha_historico_id, chosen.id escolha_preview,
        CAST(chosen_media.imagem AS CHAR) escolha_imagem, chosen_media.media_tipo escolha_media_tipo,
        (chosen_media.caminho_imagem LIKE 'flow-angle/%') escolha_toon_privado,
        CASE WHEN ch.historico_id IS NOT NULL THEN 'escolhida'
             WHEN s.nome_status='P00' AND (f.status IN ('Em aprovação','Aguardando Direção') OR active.imagem_ativa IS NOT NULL) THEN 'revisao'
             WHEN s.nome_status='P00' AND f.status='Ajuste' THEN 'ajustes'
             WHEN s.nome_status='P00' THEN 'rascunho'
             ELSE 'historico' END estado $dimensions
        FROM imagens_cliente_obra i LEFT JOIN funcao_imagem f ON f.imagem_id=i.idimagens_cliente_obra AND f.funcao_id=4
        LEFT JOIN colaborador co ON co.idcolaborador=f.colaborador_id LEFT JOIN status_imagem s ON s.idstatus=i.status_id
        LEFT JOIN flow_angulo_escolha ch ON ch.imagem_id=i.idimagens_cliente_obra
        LEFT JOIN historico_aprovacoes_imagens chosen_media
          ON chosen_media.id=ch.historico_id AND chosen_media.funcao_imagem_id=f.idfuncao_imagem
        LEFT JOIN imagem_enquadramentos_3d chosen
          ON chosen.historico_id=chosen_media.id AND chosen.imagem_id=i.idimagens_cliente_obra
          AND chosen.captura IS NOT NULL AND chosen.excluido_em IS NULL
        LEFT JOIN flow_angulo_envio active ON active.imagem_ativa=i.idimagens_cliente_obra
        WHERE i.obra_id=? ORDER BY i.imagem_nome",'i',[$obra]);
    $versions=mp_rows($c,'SELECT v.id,v.numero FROM mapa_modelo_3d_versoes v JOIN mapa_modelos_3d m ON m.id=v.modelo_id WHERE m.id=? AND m.obra_id=? ORDER BY numero DESC','ii',[$modelo,$obra]);
    $summary=mp_rows($c,"SELECT lote.imagem_id,SUM(lote.total) total,MAX(lote.atualizado) atualizado,MAX(lote.preview) preview
        FROM (
            SELECT e.imagem_id,COUNT(*) total,MAX(e.atualizado_em) atualizado,MAX(IF(e.captura IS NOT NULL,e.id,NULL)) preview
            FROM imagem_enquadramentos_3d e WHERE e.obra_id=? AND e.imagem_id IS NOT NULL
              AND e.historico_id IS NULL AND e.excluido_em IS NULL GROUP BY e.imagem_id
            UNION ALL
            SELECT f.imagem_id,COUNT(*) total,MAX(h.data_envio) atualizado,MAX(e.id) preview
            FROM funcao_imagem f JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=f.imagem_id
            JOIN historico_aprovacoes_imagens h ON h.funcao_imagem_id=f.idfuncao_imagem
            LEFT JOIN imagem_enquadramentos_3d e ON e.historico_id=h.id
            LEFT JOIN flow_angulo_envio env ON env.imagem_id=f.imagem_id AND env.indice_envio=h.indice_envio
            LEFT JOIN status_imagem s ON s.idstatus=i.status_id
            WHERE i.obra_id=? AND f.funcao_id=4 AND (env.imagem_id IS NOT NULL OR s.nome_status='P00')
            GROUP BY f.imagem_id
        ) lote GROUP BY lote.imagem_id",'ii',[$obra,$obra]);
    $indexed=array_column($summary,null,'imagem_id');
    foreach ($images as &$image) {
        $data=$indexed[$image['id']]??[];
        $image['total']=(int)($data['total']??0);
        $image['atualizado']=$data['atualizado']??null;
        $image['preview']=(int)($data['preview']??0);
    }
    unset($image);
    $rows=mp_rows($c,'SELECT e.*,v.numero versao_numero,col.nome_colaborador autor,p.nome_colaborador preferencia_autor
        FROM imagem_enquadramentos_3d e JOIN mapa_modelo_3d_versoes v ON v.id=e.versao_id
        JOIN colaborador col ON col.idcolaborador=e.autor_id LEFT JOIN colaborador p ON p.idcolaborador=e.preferido_por
        WHERE e.obra_id=? AND v.modelo_id=? AND e.excluido_em IS NULL ORDER BY e.id DESC','ii',[$obra,$modelo]);
    foreach ($rows as &$row) {
        $row['composicao']=json_decode($row['composicao'],true,32,JSON_THROW_ON_ERROR);
        unset($row['chave_criacao'],$row['chave_gravacao'],$row['assinatura_gravacao']);
    }
    return ['imagens'=>$images,'versoes'=>$versions,'enquadramentos'=>$rows];
}
function enq_require_draft(mysqli $c, int $obra, int $image, int $actor): array {
    $context = flow_angulo_contexto($c, $image, true);
    if ((int)$context['obra_id'] !== $obra || (int)$context['colaborador_id'] !== $actor) {
        throw new RuntimeException('A imagem não está atribuída a você em Finalização.', 403);
    }
    $choice = flow_angulo_escolha($c, $image, $context);
    if ($context['etapa'] !== 'P00' || $choice['historico_id'] || $choice['ambiguo']) {
        throw new RuntimeException('A imagem está fora do ciclo de enquadramentos do P00.', 409);
    }
    return $context;
}

function enq_validate_name(mixed $input): string {
    if ($input !== null && !is_string($input)) {
        throw new InvalidArgumentException('Informe um nome de até 150 caracteres.');
    }
    $spaces = '[\x00\x09-\x0D\p{Z}\x{FEFF}]';
    $name = preg_replace("/\A$spaces+|$spaces+\z/u", '', (string)$input);
    if ($name === '' || $name === null) {
        throw new InvalidArgumentException('O nome do ângulo é obrigatório.');
    }
    if (mb_strlen($name, 'UTF-8') > 150) {
        throw new InvalidArgumentException('Informe um nome de até 150 caracteres.');
    }
    return $name;
}

function enq_write(mysqli $c,int $obra,int $actor,bool $admin,array $in,?array $media=null): int {
    if (!$actor) throw new RuntimeException('Colaborador necessário.',403);
    $op=$in['operacao'] ?? '';
    $name=$op==='excluir' ? '' : enq_validate_name($in['nome'] ?? null);
    $id=(int)($in['id'] ?? 0);
    $version=(int)($in['versao_id'] ?? 0);
    $image=empty($in['imagem_id']) ? null : (int)$in['imagem_id'];
    $files=[];
    $committing=false;
    $blocks=[];
    $c->begin_transaction();
    try {
        // Serializa salvamentos da biblioteca. Escritas vinculadas travam a imagem antes do enquadramento.
        mp_row($c,'SELECT idobra FROM obra WHERE idobra=? FOR UPDATE','i',[$obra]);
        $v=enq_version($c,$obra,$version);
        $row=$id ? mp_row($c,'SELECT * FROM imagem_enquadramentos_3d WHERE id=? AND obra_id=? AND excluido_em IS NULL','ii',[$id,$obra]) : null;
        $new=in_array($op,['criar','duplicar'],true);
        $chooseAfterSave=$op==='sugerir_e_escolher';
        $suggest=$op==='sugerir'||$chooseAfterSave;
        if (!in_array($op,['criar','duplicar','editar','excluir','sugerir','sugerir_e_escolher'],true)) {
            throw new InvalidArgumentException('Use o Flow Review para decidir o ângulo da imagem.');
        }
        $uuid=$in['chave'] ?? '';
        $signature = null;
        if ($op!=='excluir') {
            if (!$media) throw new InvalidArgumentException('Salve a composição com a captura automática.');
            if (!is_string($uuid) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/D',$uuid)) throw new InvalidArgumentException('Identificador de operação inválido.');
            $signature=hash('sha256',json_encode([$actor,$op,$id,$obra,$image,$version,$in['nome']??'',enq_state($in['composicao']??[]),$media['hash']],JSON_THROW_ON_ERROR));
        }
        if ($suggest) $context=flow_angulo_contexto($c,(int)$image,true);
        elseif ($image) enq_require_draft($c,$obra,$image,$actor);
        if (!$new && !$suggest && !empty($row['imagem_id']) && (int)$row['imagem_id']!==$image) {
            throw new RuntimeException('Duplique o enquadramento para trocar o vínculo.',409);
        }
        if ($row) $row=mp_row($c,'SELECT * FROM imagem_enquadramentos_3d WHERE id=? AND obra_id=? AND excluido_em IS NULL FOR UPDATE','ii',[$id,$obra]);
        if ($op==='editar' && $row && $row['chave_gravacao']===$uuid) {
            if ($row['assinatura_gravacao']!==$signature) throw new RuntimeException('Operação incompatível.',409);
            $c->commit();return $id;
        }
        if ($new || $suggest) {
            $prior=mp_row($c,'SELECT id,assinatura_gravacao,excluido_em FROM imagem_enquadramentos_3d WHERE autor_id=? AND chave_criacao=?','is',[$actor,$uuid]);
            if ($prior) {
                if ($prior['assinatura_gravacao']!==$signature || $prior['excluido_em']) throw new RuntimeException('Operação incompatível.',409);
                $c->commit(); return (int)$prior['id'];
            }
        }
        if ($op!=='criar') {
            if (!$row) throw new RuntimeException('Enquadramento indisponível.',404);
            if ((int)$row['revisao']!==(int)($in['revisao'] ?? 0)) throw new RuntimeException('Este enquadramento mudou. Atualize a lista.',409);
            $source=enq_version($c,$obra,$row['versao_id']);
            if ($source['modelo_id']!=$v['modelo_id'] || ($op!=='duplicar' && (int)$row['versao_id']!==$version)) throw new RuntimeException('Versão incompatível.',409);
        }
        if ($suggest) {
            $task=(int)$context['tarefa'];
            $target=mp_row($c,'SELECT indice_envio FROM historico_aprovacoes_imagens WHERE id=? AND funcao_imagem_id=?','ii',[(int)$row['historico_id'],$task]);
            if ((int)$context['obra_id']!==$obra || (int)$row['imagem_id']!==$image || $context['etapa']!=='P00'
                || !flow_angulo_pode_decidir($_SESSION,(int)$context['colaborador_id'],flow_angulo_pendente_direcao($c,$task))) {
                throw new RuntimeException('Você não pode sugerir um ângulo para esta imagem.',403);
            }
            if (!flow_angulo_em_revisao($c,$context) || !$target || (int)$target['indice_envio']!==flow_angulo_ultimo_envio($c,$task)) {
                throw new RuntimeException('A proposta original precisa estar em revisão.',409);
            }
        }
        if ($new || $suggest) {
            if ($op==='duplicar' && (int)$row['versao_id']!==$version && empty($in['validado'])) throw new RuntimeException('Revise a composição no modelo de destino.',409);
            $state=enq_state($in['composicao'] ?? []);
            $origin=$op==='criar' ? null : $id;
            mp_query($c,'INSERT INTO imagem_enquadramentos_3d(obra_id,imagem_id,versao_id,origem_id,autor_id,nome,composicao,chave_criacao,assinatura_gravacao) VALUES(?,?,?,?,?,?,?,?,?)','iiiiissss',[$obra,$image,$version,$origin,$actor,$name,$state,$uuid,$signature])->close();
            $id=(int)$c->insert_id;
        } else {
            if (!$row['imagem_id'] && ($image || (!$admin && (int)$row['autor_id']!==$actor))) throw new RuntimeException('Duplique o original para reaproveitá-lo.',403);
            if ($row['aprovado_em']!==null || $row['historico_id'] || $row['arquivado_em']) throw new RuntimeException('Composição preservada. Duplique para criar uma alternativa.',409);
            if ($op==='excluir') mp_query($c,'UPDATE imagem_enquadramentos_3d SET excluido_em=NOW(),revisao=revisao+1 WHERE id=?','i',[$id])->close();
            elseif ($op==='editar') {
                $state=enq_state($in['composicao'] ?? []);
                mp_query($c,'UPDATE imagem_enquadramentos_3d SET nome=?,composicao=?,chave_gravacao=?,assinatura_gravacao=?,revisao=revisao+1 WHERE id=?','ssssi',[$name,$state,$uuid,$signature,$id])->close();
            }
        }
        if ($media) {
            $files=enq_store_capture($obra,$id,$media,(float)$in['composicao']['aspect']);
            mp_query($c,'UPDATE imagem_enquadramentos_3d SET captura=? WHERE id=?','si',[$media['hash'],$id])->close();
        }
        if ($suggest) {
            $history=enq_add_review_media($c,$task,(int)$target['indice_envio'],$id,$name);
            if ($chooseAfterSave) {
                require_once __DIR__.'/flow_review_angulo_decisao.php';
                $r00=mp_row($c,"SELECT idstatus FROM status_imagem WHERE nome_status='R00' LIMIT 1");
                if (!$r00) throw new RuntimeException('Etapa R00 indisponível.',503);
                $work=mp_row($c,"SELECT COALESCE(NULLIF(nomenclatura,''),nome_obra) AS nome FROM obra WHERE idobra=?",'i',[$obra]);
                $logs=[];
                $choice=flow_review_decide_angle($c,[
                    'imagem_id'=>$image,'funcao_imagem_id'=>$task,'historico_id'=>$history,'acao'=>'escolhido','observacao'=>'',
                    'status_funcao_atual'=>$context['status'],'statusNovo'=>'Não iniciado','statusIdR00'=>(int)$r00['idstatus'],
                    'responsavelColab'=>$actor,'colaborador_id'=>(int)$context['colaborador_id'],'obra_id'=>$obra,'funcao_id'=>4,
                    'imagem_nome'=>$context['imagem_nome'],'funcao_nome'=>'Finalização','obra_nome'=>$work['nome']??'',
                ],$logs,false);
                $blocks=$choice['flowBlocksResolvidosPeloReview']??[];
            }
        }
        $committing=true;
        $c->commit();
    } catch(Throwable $e) {
        if (!$committing) foreach ($files as $path) if (is_file($path)) unlink($path);
        $c->rollback();
        throw $e;
    }
    foreach ($blocks as $block) {
        if (!empty($block['id']) && !empty($block['funcao_imagem_id'])) {
            flow_block_publish((int)$block['id'],(int)$block['funcao_imagem_id'],'review_angle_decided');
        }
    }
    return $id;
}
