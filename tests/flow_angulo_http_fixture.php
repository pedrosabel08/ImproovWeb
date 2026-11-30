<?php

declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

function flowAngleCgi(string $action, array $query, array $env, ?array $body=null, array $files=[]): array
{
    $env['QUERY_STRING'] = http_build_query(['action'=>$action]+$query);
    $env['REQUEST_URI'] = $env['SCRIPT_NAME'].'?'.$env['QUERY_STRING'];
    $env['REQUEST_METHOD'] = $body === null ? 'GET' : 'POST';
    $bytes = '';
    if ($files) {
        $boundary = 'fixture-'.bin2hex(random_bytes(16));
        foreach ($body as $field=>$value) {
            $bytes.="--$boundary\r\nContent-Disposition: form-data; name=\"$field\"\r\n\r\n$value\r\n";
        }
        foreach ($files as $field=>$bytesFile) {
            $bytes.="--$boundary\r\nContent-Disposition: form-data; name=\"$field\"; filename=\"fixture.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".$bytesFile."\r\n";
        }
        $bytes.="--$boundary--\r\n";
        $env['CONTENT_TYPE']='multipart/form-data; boundary='.$boundary;
    } elseif ($body !== null) {
        $bytes=json_encode($body,JSON_THROW_ON_ERROR);
        $env['CONTENT_TYPE']='application/json';
    }
    $env['CONTENT_LENGTH']=(string)strlen($bytes);
    $process=proc_open([getenv('FLOW_ANGLE_QA_PHP_CGI'),'-d','session.save_path='.$env['FLOW_PHOTO_STORAGE_ROOT'],'-d','display_errors=0'],
        [['pipe','r'],['pipe','w'],['pipe','w']],$pipes,dirname(__DIR__),$env);
    if (!is_resource($process)) throw new RuntimeException('PHP-CGI indisponível.');
    if ($bytes!=='') fwrite($pipes[0],$bytes);
    fclose($pipes[0]);
    $output=stream_get_contents($pipes[1]);fclose($pipes[1]);
    $errors=stream_get_contents($pipes[2]);fclose($pipes[2]);
    $exit=proc_close($process);
    if ($exit || !str_contains($output,"\r\n\r\n")) throw new RuntimeException('Falha PHP-CGI: '.$errors);
    [$headers,$result]=explode("\r\n\r\n",$output,2);
    preg_match('/^Status: (\d+)/mi',$headers,$match);
    return [(int)($match[1]??200),$headers,$result];
}

function flowAngleCheckHttp(mysqli $db,string $schema,int $port,string $directory,array $state,string $photo): void
{
    $token=bin2hex(random_bytes(32));
    $session=bin2hex(random_bytes(16));
    file_put_contents($directory.'/sess_'.$session,'logado|b:1;idusuario|i:7;idcolaborador|i:1;nivel_acesso|i:1;mapa_pavimento_csrf|s:64:"'.$token.'";');
    $root=dirname(__DIR__);
    $env=[
        'SystemRoot'=>(string)getenv('SystemRoot'),'TEMP'=>$directory,'TMP'=>$directory,
        'DB_HOST'=>'127.0.0.1','DB_PORT'=>(string)$port,'DB_USERNAME'=>'qa','DB_PASSWORD'=>'fixture','DB_DATABASE'=>$schema,
        'FLOW_PHOTO_STORAGE_ROOT'=>$directory,'SCRIPT_FILENAME'=>$root.'/MapaPavimento/api.php',
        'SCRIPT_NAME'=>'/ImproovWeb/MapaPavimento/api.php','DOCUMENT_ROOT'=>dirname($root),'SERVER_PROTOCOL'=>'HTTP/1.1',
        'SERVER_NAME'=>'localhost','SERVER_PORT'=>'8066','REMOTE_ADDR'=>'127.0.0.1',
        'REDIRECT_STATUS'=>'1','GATEWAY_INTERFACE'=>'CGI/1.1','HTTP_COOKIE'=>'PHPSESSID='.$session,'HTTP_ACCEPT'=>'application/json',
        'HTTP_X_CSRF_TOKEN'=>$token,'FLOW_CONNECT_REVIEW_ANGLE_MODE'=>'off',
    ];
    $db->query("INSERT INTO imagens_cliente_obra (idimagens_cliente_obra,cliente_id,obra_id,imagem_nome,status_id,antecipada,dias_trabalhados,clima)
        VALUES(40,1,1,'Fixture HTTP',1,0,0,'')");
    $db->query("INSERT INTO funcao_imagem (idfuncao_imagem,imagem_id,colaborador_id,funcao_id,status) VALUES (400,40,1,4,'Não iniciado')");
    $jpeg=file_get_contents($photo);
    $take=['operacao'=>'criar','imagem_id'=>40,'versao_id'=>71,'nome'=>'Fachada HTTP',
        'chave'=>'01234567-aaaa-4aaa-aaaa-aaaaaaaaaaaa','composicao'=>$state];
    $body=['obra_id'=>1,'dados'=>json_encode($take,JSON_THROW_ON_ERROR)];
    try {
        $response=flowAngleCgi('enquadramento_salvar',[],array_replace($env,['HTTP_COOKIE'=>'']),$body,['captura'=>$jpeg]);
        expect($response[0]===401,'CGI sem sessão recebe 401');
        $response=flowAngleCgi('enquadramento_salvar',[],array_replace($env,['HTTP_X_CSRF_TOKEN'=>'inválido']),$body,['captura'=>$jpeg]);
        expect($response[0]===403,'CGI rejeita CSRF inválido');
        $response=flowAngleCgi('enquadramento_salvar',[],$env,$body,['captura'=>'inválida']);
        expect($response[0]===422 || $response[0]===400,'CGI rejeita captura inválida');
        foreach ([null, '', " \t\u{00a0} ", str_repeat('a',151)] as $name) {
            $data = $take;
            if ($name === null) unset($data['nome']);
            else $data['nome'] = $name;
            $invalid = flowAngleCgi('enquadramento_salvar', [], $env,
                ['obra_id'=>1, 'dados'=>json_encode($data, JSON_THROW_ON_ERROR)], ['captura'=>'inválida']);
            $message = strlen($name ?? '') > 150 ? 'Informe um nome de até 150 caracteres.' : 'O nome do ângulo é obrigatório.';
            expect($invalid[0] === 422 && json_decode($invalid[2], true)['erro'] === $message,
                'O nome inválido recebe erro específico antes de processar a captura');
        }
        expect(!mp_row($db,'SELECT id FROM imagem_enquadramentos_3d WHERE imagem_id=40'),'Captura inválida não cria registro');
        $response=flowAngleCgi('enquadramento_salvar',[],$env,$body,['captura'=>$jpeg]);
        expect($response[0]===200,'CGI multipart salva a composição e a captura: '.$response[2]);
        $id=(int)json_decode($response[2],true,32,JSON_THROW_ON_ERROR)['id'];
        $again=flowAngleCgi('enquadramento_salvar',[],$env,$body,['captura'=>$jpeg]);
        expect((int)json_decode($again[2],true,32,JSON_THROW_ON_ERROR)['id']===$id,'CGI multipart retenta o mesmo salvamento');
        $thumb=flowAngleCgi('enquadramento_arquivo',['obra_id'=>1,'id'=>$id,'tipo'=>'miniatura'],$env);
        $size=getimagesizefromstring($thumb[2]);
        expect($thumb[0]===200 && $size[0]===320 && $size[1]===320,'Miniatura autenticada tem 320px');
        $save = static function (array $payload) use ($env, $jpeg, $take): array {
            $result = flowAngleCgi('enquadramento_salvar', [], $env,
                ['obra_id'=>1, 'dados'=>json_encode($payload + $take, JSON_THROW_ON_ERROR)], ['captura'=>$jpeg]);
            return [$result[0], json_decode($result[2], true, 32, JSON_THROW_ON_ERROR)];
        };
        $ids = [$id];
        foreach ([40, 40, null, null] as $index => $imageId) {
            $composition = $state;
            $composition['local'][12] += $index + 1;
            [$status, $created] = $save([
                'imagem_id'=>$imageId, 'composicao'=>$composition, 'nome'=>"  Rascunho {$index}  ",
                'chave'=>sprintf('01234567-aaaa-4aaa-aaaa-%012d', $index),
            ]);
            expect($status === 200, 'Criação consecutiva com e sem vínculo');
            $ids[] = (int)$created['id'];
            $record = mp_row($db, 'SELECT nome,imagem_id,composicao FROM imagem_enquadramentos_3d WHERE id=?', 'i', [end($ids)]);
            expect($record['nome'] === "Rascunho {$index}" && $record['imagem_id'] === $imageId
                && json_decode($record['composicao'], true)['local'][12] == $composition['local'][12], 'Nome normalizado, vínculo e câmera persistidos');
        }
        expect(count(array_unique($ids)) === 5, 'Os cinco rascunhos têm IDs independentes');
        [$status, $copy] = $save(['operacao'=>'duplicar','id'=>$id,'revisao'=>1,'nome'=>'Cópia',
            'chave'=>'01234567-aaaa-4aaa-aaaa-cccccccccccc']);
        expect($status === 200 && !in_array((int)$copy['id'], $ids, true), 'Duplicação cria um registro independente');
        [$status, $edited] = $save(['operacao'=>'editar','id'=>$ids[1],'revisao'=>1,'nome'=>'  0  ',
            'chave'=>'01234567-aaaa-4aaa-aaaa-dddddddddddd']);
        expect($status === 200 && (int)$edited['id'] === $ids[1], 'Edição explícita atualiza apenas o ID selecionado');
        $record = mp_row($db, 'SELECT nome,composicao FROM imagem_enquadramentos_3d WHERE id=?', 'i', [$id]);
        $reloaded = flowAngleCgi('enquadramento_arquivo', ['obra_id'=>1,'id'=>$id,'tipo'=>'miniatura'], $env);
        expect($record['nome'] === 'Fachada HTTP' && json_decode($record['composicao'], true)['local'] == $state['local']
            && $reloaded[2] === $thumb[2], 'Composição e captura originais permanecem após criar, duplicar e editar outros ângulos');
        $deny=flowAngleCgi('enquadramento_arquivo',['obra_id'=>2,'id'=>$id,'tipo'=>'captura'],$env);
        expect($deny[0]===403,'Captura bloqueada em outra obra');
        $batch=['obra_id'=>1,'dados'=>json_encode(['imagem_id'=>40,'enquadramentos'=>[$id],
            'chave'=>'01234567-bbbb-4bbb-bbbb-bbbbbbbbbbbb'],JSON_THROW_ON_ERROR)];
        $mixed=flowAngleCgi('enquadramento_enviar_misto',[],$env,$batch,['toons[]'=>$jpeg]);
        expect($mixed[0]===200,'CGI cria envio misto: '.$mixed[2]);
        $infos=json_decode($mixed[2],true,32,JSON_THROW_ON_ERROR);
        $history=$infos['historicos'];
        expect(count($history)===2 && (int)$infos['indice_envio']===1,'Captura e toon compartilham número do envio');
        $submitted = mp_row($db, 'SELECT revisao FROM imagem_enquadramentos_3d WHERE id=?', 'i', [$id]);
        [$status] = $save(['operacao'=>'editar','id'=>$id,'revisao'=>(int)$submitted['revisao'],'nome'=>'Alteração após envio',
            'chave'=>'01234567-aaaa-4aaa-aaaa-eeeeeeeeeeee']);
        expect($status === 409, 'O backend impede mudanças no ângulo enviado');
        $toon=flowAngleCgi('enquadramento_toon',['obra_id'=>1,'id'=>$history[1]],$env);
        expect($toon[0]===200 && $toon[2]===$jpeg,'Toon privado preserva mídia original');
        $_SESSION=['logado'=>true,'idusuario'=>1,'idcolaborador'=>21,'nivel_acesso'=>1];
        $review=enq_review_detail($db,1,40);
        expect((int)$review['propostas'][0]['enquadramento_id']===$id && (int)$review['propostas'][1]['toon_privado']===1,
            'As duas origens chegam ao Review interno');
        $logs=[];
        flow_review_decide_angle($db,[
            'imagem_id'=>40,'funcao_imagem_id'=>400,'historico_id'=>(int)$history[0],'acao'=>'escolhido_com_ajustes',
            'observacao'=>'Reduzir exposição','status_funcao_atual'=>'Em aprovação','statusNovo'=>'Aprovado com ajustes','statusIdR00'=>2,
            'responsavelColab'=>21,'colaborador_id'=>1,'obra_id'=>1,'funcao_id'=>4,'imagem_nome'=>'Fixture HTTP',
            'funcao_nome'=>'Finalização','obra_nome'=>'QA',
        ],$logs);
        $download=flowAngleCgi('enquadramento_exportar',['obra_id'=>1,'imagem_id'=>40],$env);
        $camera=json_decode($download[2],true,32,JSON_THROW_ON_ERROR);
        expect($download[0]===200 && str_contains($download[1],'Content-Disposition: attachment'), 'Exportação oficial autenticada');
        expect($camera['schema']==='flow.photo/1' && $camera['composicao']['local']===$state['local']
            && (float)$camera['composicao']['aspect']===(float)$state['aspect'] && $camera['composicao']['focal']===$state['focal'],
            'Exportação preserva local, lente e proporção do Flow Import v0.2');
        file_put_contents($directory.'/camera-testada.flow.json',$download[2]);
        flow_angulo_alterar_escolha($db,40,400,(int)$history[0],(int)$history[1],'Substitui por toon da mesma revisão');
        expect(flowAngleCgi('enquadramento_exportar',['obra_id'=>1,'imagem_id'=>40],$env)[0]===404,
            'Escolha trocada para toon não exporta câmera antiga');
        $listing=flowAngleCgi('enquadramentos_listar',['obra_id'=>1,'modelo_id'=>7],$env);
        $listed=array_column(json_decode($listing[2],true,32,JSON_THROW_ON_ERROR)['imagens'],null,'id')[40];
        expect($listing[0]===200 && (int)$listed['escolha_historico_id']===(int)$history[1]
            && $listed['escolha_preview']===null && (int)$listed['escolha_toon_privado']===1,
            'A Central aponta para o toon escolhido sem carregar a captura anterior');
    } finally {
        unlink($directory.'/sess_'.$session);
    }
}
