<?php

// Loaded only by the existing upload worker (or isolated tests).
require_once __DIR__ . '/janela_operacional_helper.php';

function flow_ef_sql(mysqli $db, string $sql, array $args = []): mysqli_stmt
{
    $s = $db->prepare($sql);
    $s->execute($args);
    return $s;
}

function flow_ef_event(mysqli $db, int $id, string $stage, array $data, string $status = 'CONCLUIDO'): void
{
    flow_ef_sql(
        $db,
        'INSERT INTO render_ef_eventos (solicitacao_id,etapa,status,mensagem) VALUES (?,?,?,?)',
        [$id, $stage, $status, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)]
    );
}

function flow_ef_productive_request(array $request): bool
{
    return ($request['preparacao_origem'] ?? '') !== 'MANUAL_ALTA';
}

function flow_ef_task(mysqli $db, array $p): array
{
    $requests = flow_ef_sql($db, 'SELECT * FROM render_ef_solicitacoes WHERE render_ef_id=? AND novo_job_id=?', [$p['render_id'], $p['job_id']])->get_result()->fetch_all(MYSQLI_ASSOC);
    foreach ($requests as $request) {
        if (!flow_ef_productive_request($request)) {
            throw new RuntimeException('Render manual em alta não altera atividades nem arquivos produtivos EF.');
        }
    }
    $image = flow_ef_sql($db, 'SELECT i.status_id,i.obra_id,s.nome_status FROM imagens_cliente_obra i JOIN status_imagem s ON s.idstatus=i.status_id WHERE i.idimagens_cliente_obra=? FOR UPDATE', [$p['imagem_id']])->get_result()->fetch_assoc();
    if (!$image || (int)$image['status_id'] !== (int)$p['status_id'] || strtoupper(trim($image['nome_status'])) !== 'EF') {
        throw new RuntimeException('A imagem não está mais na atividade EF submetida.');
    }
    $render = flow_ef_sql($db, 'SELECT idrender_alta FROM render_alta WHERE idrender_alta=? AND imagem_id=? AND deadline_job_id=? AND excluido_em IS NULL', [$p['render_id'], $p['imagem_id'], $p['job_id']])->get_result()->fetch_assoc();
    if (!$render) {
        throw new RuntimeException('Vínculo com o render EF submetido mudou; atividade preservada.');
    }
    $tasks = flow_ef_sql($db, 'SELECT * FROM funcao_imagem WHERE imagem_id=? AND funcao_id=6 FOR UPDATE', [$p['imagem_id']])->get_result()->fetch_all(MYSQLI_ASSOC);
    if (count($tasks) !== 1) {
        throw new RuntimeException('Função Alteração ausente ou ambígua; regularize a atividade EF.');
    }
    $task = $tasks[0];
    $stage = flow_ef_sql($db, 'SELECT status_id FROM alteracoes WHERE funcao_id=? AND status_id=?', [$task['idfuncao_imagem'], $p['status_id']])->get_result()->fetch_assoc();
    if (!$stage) {
        throw new RuntimeException('A função Alteração não possui registro para a etapa EF.');
    }
    return $task;
}

function flow_ef_assign(mysqli $db, int $id, array $p): void
{
    $db->begin_transaction();
    try {
        $task = flow_ef_task($db, $p);
        $owners = flow_ef_sql($db, "SELECT idcolaborador FROM colaborador WHERE LOWER(TRIM(nome_colaborador))='flow' AND ativo=1")->get_result()->fetch_all(MYSQLI_ASSOC);
        if (count($owners) !== 1 || (int)$owners[0]['idcolaborador'] !== (int)$p['owner']) {
            throw new RuntimeException('Colaborador Flow ausente ou ambíguo.');
        }
        $fid = (int)$task['idfuncao_imagem'];
        $previous = $task['colaborador_id'];
        if ((int)$previous !== (int)$p['owner']) {
            if (!in_array($task['status'], ['Não iniciado', 'Finalizado', 'Aprovado'], true)) {
                throw new RuntimeException('Atividade anterior de Alteração ainda em andamento; responsável preservado.');
            }
            if (flow_janela_ciclo_ativo_por_tarefa($db, $fid, true)) {
                throw new RuntimeException('Alteração possui ciclo operacional ativo; conclua ou transfira pelo fluxo existente.');
            }
            $context = flow_planejamento_alteracao_contexto_operacional($db, $fid, true);
            flow_planejamento_alteracao_validar_operacao($context, (int)$p['actor'], (int)$p['owner']);
            flow_ef_sql($db, 'UPDATE funcao_imagem SET colaborador_id=? WHERE idfuncao_imagem=?', [$p['owner'], $fid]);
            flow_ef_event($db, $id, 'ATRIBUICAO_EF', ['funcao_imagem_id' => $fid, 'anterior' => $previous, 'novo' => $p['owner'], 'autorizado_por' => $p['actor'], 'job_id' => $p['job_id']]);
        }
        flow_ef_sql($db, "UPDATE render_ef_complementos SET atribuicao_status='CONCLUIDO',atribuicao_erro=NULL,funcao_imagem_id=? WHERE solicitacao_id=?", [$fid, $id]);
        $db->commit();
    } catch (Throwable $e) {
        $db->rollback();
        throw $e;
    }
}

/** Same filename components used by conventional Alteração uploads. */
function flow_ef_max_name(string $image, string $work): string
{
    $parts = explode('.', $image, 2);
    if (count($parts) !== 2 || !ctype_digit(trim($parts[0]))) {
        throw new RuntimeException('Nome da imagem sem número oficial.');
    }
    if (!preg_match('/^\d+\.\s*[A-Z0-9_]+\s+([^\s]+)/i', $image, $m)) {
        throw new RuntimeException('Descrição da imagem fora da nomenclatura oficial.');
    }
    $name = flow_upload_image_filename(trim($parts[0]), removerTodosAcentos_worker($work), removerTodosAcentos_worker($m[1]), 'MAX', 'ALT', 'EF', 'max');
    if (preg_match('/[<>:"\/\\\\|?*\x00-\x1f]/', $name)) {
        throw new RuntimeException('Nome oficial do MAX inválido.');
    }
    return $name;
}

function flow_upload_image_filename(string $number, string $work, string $word, string $type, string $process, string $revision, string $extension): string
{
    return "{$number}.{$work}-{$word}-{$type}-{$process}-{$revision}.{$extension}";
}

function flow_ef_paths(array $p, string $image, string $work, ?string $imageType = null): array
{
    $source = str_replace('\\', '/', (string)($p['source'] ?? ''));
    // Canonical scene allowlist already used by DeadlineWorker. No arbitrary roots.
    if (!preg_match('#^//192\.168\.0\.250/clientes/(202[4-6]/[^/]+/03\.Models/[^/]+/)(Final|Comp|MT|PH)/((?:(?:R\d{2}|P\d{2}|EF)/)?[^/]+\.max)$#iD', $source, $m)
        || preg_match('/[\x00-\x1f]/', $source) || array_intersect(explode('/', $source), ['.', '..'])) {
        throw new RuntimeException('MAX sem caminho inequívoco no armazenamento oficial de Alteração.');
    }
    if (strcasecmp(explode('/', $m[1])[1], $work) !== 0 || strcasecmp(explode('/', $m[1])[3], sanitizeFilename_worker($image)) !== 0) {
        throw new RuntimeException('Origem MAX não corresponde à obra/imagem da solicitação.');
    }
    $fp = $p['fingerprint'] ?? [];
    if (!preg_match('/^[a-f0-9]{64}$/D', $fp['sha256'] ?? '') || (int)($fp['size'] ?? 0) < 1) {
        throw new RuntimeException('Fingerprint do MAX submetido indisponível.');
    }
    $source = '/mnt/clientes/' . $m[1] . $m[2] . '/' . $m[3];
    $context = contexto_por_funcao_id_worker(6, $imageType);
    $folder = ($context['codigo'] ?? '') === 'PLANTA' ? $context['subpasta'].'/' : 'Final/EF/';
    $dest = '/mnt/clientes/' . $m[1] . $folder . flow_ef_max_name($image, $work);
    return [$source, $dest];
}

function flow_ef_remote_hash($sftp, string $path): array
{
    $hash = hash_init('sha256');
    $size = 0;
    $ok = $sftp->get($path, function ($bytes) use ($hash, &$size) {
        hash_update($hash, $bytes);
        $size += strlen($bytes);
    });
    if (!$ok) {
        throw new RuntimeException('Não foi possível ler o MAX no NAS.');
    }
    return ['sha256' => hash_final($hash), 'size' => $size];
}

function flow_ef_match(array $actual, array $expected): void
{
    if ((int)$actual['size'] !== (int)$expected['size'] || !hash_equals($expected['sha256'], $actual['sha256'])) {
        throw new RuntimeException('Integridade do MAX divergente do arquivo submetido.');
    }
}

function flow_ef_store_staged($sftp, array $cfg, string $local, string $dest, array $fp, int $id, ?callable $transfer = null): string
{
    if (!is_file($local) || is_link($local)) {
        throw new RuntimeException('MAX temporário não localizado na VPS; reenvio necessário.');
    }
    flow_ef_match(['size' => filesize($local),'sha256' => hash_file('sha256', $local)], $fp);
    $parent = $sftp->realpath(dirname($dest));
    if ($parent !== false && $parent !== dirname($dest)) {
        throw new RuntimeException('Pasta EF redirecionada.');
    }
    if ($sftp->file_exists($dest)) {
        if ($sftp->realpath($dest) !== $dest) {
            throw new RuntimeException('Arquivo EF redirecionado.');
        }
        flow_ef_match(flow_ef_remote_hash($sftp, $dest), $fp);
        return 'REUTILIZADO';
    }
    if (!$sftp->is_dir(dirname($dest)) && !$sftp->mkdir(dirname($dest), -1, true)) {
        throw new RuntimeException('Pasta EF indisponível.');
    }
    if ($sftp->realpath(dirname($dest)) !== dirname($dest)) {
        throw new RuntimeException('Pasta EF redirecionada.');
    }
    $temp = $dest.'.flow-ef-'.$id.'-'.bin2hex(random_bytes(8)).'.part';
    try {
        $transfer = $transfer ?? 'enviarArquivoSFTP';
        [$ok,$message] = $transfer($cfg['host'], $cfg['user'], $cfg['pass'], $local, $temp, $cfg['port']);
        if (!$ok) {
            throw new RuntimeException($message);
        }
        flow_ef_match(flow_ef_remote_hash($sftp, $temp), $fp);
        flow_ef_match(['size' => filesize($local),'sha256' => hash_file('sha256', $local)], $fp);
        if (!$sftp->rename($temp, $dest) && !$sftp->file_exists($dest)) {
            throw new RuntimeException('Publicação atômica do MAX falhou.');
        }
        flow_ef_match(flow_ef_remote_hash($sftp, $dest), $fp);
        return 'UPLOAD_VPS';
    } finally {
        if ($sftp->file_exists($temp)) {
            $sftp->delete($temp);
        }
    }
}

function process_ef_complements(?callable $storageFactory = null, ?callable $copy = null): void
{
    global $conn, $sftpCfg, $baseDir;
    // No DDL at runtime and no backfill of existing jobs.
    $exists = $conn->query("SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='render_ef_complementos'")->fetch_row();
    if (!$exists) {
        return;
    }
    $rows = $conn->query("SELECT c.* FROM render_ef_complementos c JOIN render_ef_solicitacoes s ON s.id=c.solicitacao_id WHERE s.render_ef_id IS NOT NULL AND s.novo_job_id IS NOT NULL AND c.tentar_em<=NOW() AND (c.atribuicao_status='PENDENTE' OR c.arquivo_status='PENDENTE') ORDER BY c.tentar_em LIMIT 1")->fetch_all(MYSQLI_ASSOC);
    foreach ($rows as $row) {
        $id = (int)$row['solicitacao_id'];
        $request = flow_ef_sql($conn, 'SELECT * FROM render_ef_solicitacoes WHERE id=?', [$id])->get_result()->fetch_assoc();
        if (!$request || !flow_ef_productive_request($request)) {
            continue;
        }
        $lock = 'flow_ef_complemento_' . $id;
        if (!(int)flow_ef_sql($conn, 'SELECT GET_LOCK(?,0)', [$lock])->get_result()->fetch_row()[0]) {
            continue;
        }
        try {
            $row = flow_ef_sql($conn, 'SELECT * FROM render_ef_complementos WHERE solicitacao_id=?', [$id])->get_result()->fetch_assoc();
            $p = json_decode($row['payload_json'], true, 512, JSON_THROW_ON_ERROR);
            flow_ef_sql($conn, 'UPDATE render_ef_complementos SET tentativas=tentativas+1,tentar_em=NOW()+INTERVAL 5 MINUTE WHERE solicitacao_id=?', [$id]);
            if ($row['atribuicao_status'] === 'PENDENTE') {
                try {
                    if ($p['automatic']) {
                        flow_ef_assign($conn, $id, $p);
                    } else {
                        flow_ef_sql($conn, "UPDATE render_ef_complementos SET atribuicao_status='DISPENSADO' WHERE solicitacao_id=?", [$id]);
                    }
                } catch (Throwable $e) {
                    flow_ef_sql($conn, 'UPDATE render_ef_complementos SET atribuicao_erro=? WHERE solicitacao_id=?', [$e->getMessage(), $id]);
                    if ($row['atribuicao_erro'] !== $e->getMessage()) {
                        flow_ef_event($conn, $id, 'ATRIBUICAO_EF', ['erro' => $e->getMessage()], 'ERRO');
                    }
                }
            }
            if ($row['arquivo_status'] !== 'PENDENTE') {
                continue;
            }
            if (empty($row['pendencia_registrada_em'])) {
                try {
                    $conn->begin_transaction();
                    $task = flow_ef_task($conn, $p);
                    flow_ef_sql($conn, 'UPDATE funcao_imagem SET requires_file_upload=1,file_uploaded_at=NULL WHERE idfuncao_imagem=?', [$task['idfuncao_imagem']]);
                    flow_ef_sql($conn, 'UPDATE render_ef_complementos SET pendencia_registrada_em=NOW() WHERE solicitacao_id=?', [$id]);
                    flow_ef_event($conn, $id, 'ARQUIVO_EF', ['funcao_imagem_id' => $task['idfuncao_imagem'],'acao' => 'PENDENCIA_REGISTRADA','job_id' => $p['job_id']], 'PENDENTE');
                    $conn->commit();
                } catch (Throwable $e) {
                    $conn->rollback();
                    flow_ef_sql($conn, 'UPDATE render_ef_complementos SET arquivo_erro=? WHERE solicitacao_id=?', [$e->getMessage(),$id]);
                    continue;
                }
            }
            if (empty($row['staged_path'])) {
                continue;
            }
            try {
                $conn->begin_transaction();
                $task = flow_ef_task($conn, $p);
                $info = flow_ef_sql($conn, 'SELECT i.imagem_nome,i.tipo_imagem,o.nomenclatura FROM imagens_cliente_obra i JOIN obra o ON o.idobra=i.obra_id WHERE i.idimagens_cliente_obra=?', [$p['imagem_id']])->get_result()->fetch_assoc();
                $conn->commit();
                [$source, $dest] = flow_ef_paths($p, $info['imagem_nome'], $info['nomenclatura'], $info['tipo_imagem']);
                $sftp = $storageFactory ? $storageFactory() : new \phpseclib3\Net\SFTP($sftpCfg['host'], (int)$sftpCfg['port'], 20);
                if (!$sftp->login($sftpCfg['user'], $sftpCfg['pass'])) {
                    throw new RuntimeException('Falha na autenticação do armazenamento.');
                }
                $staged = $row['staged_path'];
                if (realpath(dirname($staged)) !== realpath($baseDir) || basename($staged) !== 'ef-'.$id.'.max') {
                    throw new RuntimeException('Staging EF fora da fila autorizada.');
                }
                $copy = $copy ?? 'flow_ef_store_staged';
                $method = $copy($sftp, $sftpCfg, $staged, $dest, $p['fingerprint'], $id);
                $conn->begin_transaction();
                $task = flow_ef_task($conn, $p);
                $meta = ['dataIdFuncoes' => [(int)$task['idfuncao_imagem']], 'post' => ['idcolaborador' => $p['actor']], 'log_status' => 'concluido'];
                $unc = '\\\\192.168.0.250\\clientes' . str_replace('/', '\\', substr($dest, strlen('/mnt/clientes')));
                $existing = flow_ef_sql($conn, "SELECT id FROM arquivo_log WHERE funcao_imagem_id=? AND caminho IN (?,?,?) AND tamanho=? AND status IN ('concluido','atualizado','finalizado','historico') FOR UPDATE", [$task['idfuncao_imagem'], to_windows_access_path($dest), $unc, $dest, $p['fingerprint']['size']])->get_result()->fetch_all(MYSQLI_ASSOC);
                if (count($existing) > 1) {
                    throw new RuntimeException('Registros EF existentes ambíguos; nenhum registro duplicado foi criado.');
                }
                if ($existing) {
                    $meta['log_ids'] = [(int)$existing[0]['id']];
                }
                // DB insert, pending-file resolution and durable receipt share one transaction.
                create_log_entries_if_missing('', $meta, to_windows_access_path($dest), basename($dest), $p['fingerprint']['size'], 'MAX');
                if (count($meta['log_ids'] ?? []) !== 1) {
                    throw new RuntimeException('Registro do MAX não confirmado.');
                }
                mark_funcao_upload_quitado($meta);
                $check = flow_ef_sql($conn, 'SELECT requires_file_upload FROM funcao_imagem WHERE idfuncao_imagem=?', [$task['idfuncao_imagem']])->get_result()->fetch_row();
                if ((int)$check[0] !== 0) {
                    throw new RuntimeException('Pendência do MAX não pôde ser resolvida.');
                }
                flow_ef_sql($conn, "UPDATE render_ef_complementos SET arquivo_status='CONCLUIDO',arquivo_erro=NULL,arquivo_log_id=?,funcao_imagem_id=?,destino=? WHERE solicitacao_id=?", [$meta['log_ids'][0], $task['idfuncao_imagem'], $dest, $id]);
                flow_ef_event($conn, $id, 'ARQUIVO_EF', ['origem' => $source, 'destino' => $dest, 'sha256' => $p['fingerprint']['sha256'], 'metodo' => $method, 'arquivo_log_id' => $meta['log_ids'][0]]);
                $conn->commit();
                if (is_file($staged)) {
                    unlink($staged);
                }
            } catch (Throwable $e) {
                $conn->rollback();
                if (!empty($row['staged_path']) && !is_file($row['staged_path'])) {
                    flow_ef_sql($conn, 'UPDATE render_ef_complementos SET staged_path=NULL,envio_tentar_em=NOW() WHERE solicitacao_id=?', [$id]);
                }
                flow_ef_sql($conn, 'UPDATE render_ef_complementos SET arquivo_erro=? WHERE solicitacao_id=?', [$e->getMessage(), $id]);
                if ($row['arquivo_erro'] !== $e->getMessage()) {
                    flow_ef_event($conn, $id, 'ARQUIVO_EF', ['origem' => $p['source'], 'erro' => $e->getMessage()], 'ERRO');
                }
            }
        } finally {
            flow_ef_sql($conn, 'SELECT RELEASE_LOCK(?)', [$lock]);
        }
    }
}
