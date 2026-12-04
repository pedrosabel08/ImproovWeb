<?php

require_once __DIR__ . '/enquadramento_3d_revisao.php';

function sanitize_dir_name($str)
{
    $str = preg_replace(['/[áàãâä]/ui', '/[éèêë]/ui', '/[íìîï]/ui', '/[óòõôö]/ui', '/[úùûü]/ui', '/[ç]/ui'], ['a', 'e', 'i', 'o', 'u', 'c'], (string)$str);
    $str = preg_replace('/[^A-Za-z0-9 _-]/', '', $str);
    $str = preg_replace('/\s+/', '_', trim($str));
    return $str;
}

function resolve_categoria_dir($sftp, $pastaBase, $categoriaNome)
{
    $candidates = [
        $categoriaNome,
        str_replace(' ', '', $categoriaNome),
        str_replace(' ', '_', $categoriaNome),
        sanitize_dir_name($categoriaNome),
    ];

    foreach ($candidates as $cand) {
        $path = rtrim($pastaBase, '/') . '/' . $cand;
        if ($sftp->is_dir($path)) {
            return $cand;
        }
    }

    $safe = sanitize_dir_name($categoriaNome);
    $pathSafe = rtrim($pastaBase, '/') . '/' . $safe;
    if (!$sftp->is_dir($pathSafe)) {
        $sftp->mkdir($pathSafe, 0777, true);
    }

    return $safe;
}

function buscar_pasta_base_sftp($sftp, $conn, $obra_id)
{
    $nomen = null;
    if ($st = $conn->prepare('SELECT nomenclatura FROM obra WHERE idobra = ? LIMIT 1')) {
        $st->bind_param('i', $obra_id);
        $st->execute();
        $st->bind_result($nomen);
        $st->fetch();
        $st->close();
    }
    if (!$nomen) {
        return null;
    }

    $bases = ['/mnt/clientes/2024', '/mnt/clientes/2025', '/mnt/clientes/2026'];
    $clientesRoot = '/mnt/clientes';
    $list = @$sftp->nlist($clientesRoot);
    if (is_array($list)) {
        foreach ($list as $item) {
            $name = basename((string)$item);
            if (preg_match('/^20\d{2}$/', $name)) {
                $bases[] = $clientesRoot . '/' . $name;
            }
        }
    }
    $bases = array_values(array_unique($bases));
    foreach ($bases as $base) {
        $candidate = $base . '/' . $nomen . '/05.Exchange/01.Input';
        if ($sftp->is_dir($candidate)) {
            return $candidate;
        }
    }

    return null;
}

function sftp_put_with_fallback($sftp, $remotePath, $localPath, &$logs)
{
    try {
        if ($sftp->put($remotePath, $localPath, phpseclib3\Net\SFTP::SOURCE_LOCAL_FILE)) {
            return true;
        }
    } catch (Throwable $e) {
        $logs[] = 'sftp_put_local_exception=' . $e->getMessage();
    }

    if (file_exists($localPath) && is_readable($localPath)) {
        $content = @file_get_contents($localPath);
        if ($content !== false) {
            try {
                if ($sftp->put($remotePath, $content)) {
                    $logs[] = 'sftp_fallback_content_ok';
                    return true;
                }
            } catch (Throwable $e) {
                $logs[] = 'sftp_put_content_exception=' . $e->getMessage();
            }
        }
    }

    return false;
}

function resolver_arquivo_angulo_local($pathAngulo, &$logs)
{
    $relative = ltrim(str_replace('\\', '/', (string)$pathAngulo), '/');
    $localPath = dirname(__DIR__) . '/' . $relative;
    if (is_file($localPath)) {
        return [$localPath, null];
    }

    $tmpPath = tempnam(sys_get_temp_dir(), 'ang_');
    if ($tmpPath === false) {
        $logs[] = 'tmp_file_create_failed';
        return [null, null];
    }

    $host = trim((string)($_SERVER['HTTP_HOST'] ?? ''));
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
    $scheme = $isHttps ? 'https' : 'http';
    $requestUri = (string)($_SERVER['REQUEST_URI'] ?? '');
    $basePrefix = (strpos($requestUri, '/flow/ImproovWeb/') !== false) ? '/flow/ImproovWeb/' : '/ImproovWeb/';

    $candidateUrls = [];
    if ($host !== '') {
        $candidateUrls[] = $scheme . '://' . $host . $basePrefix . $relative;
    }
    $candidateUrls[] = 'https://improov.com.br/flow/ImproovWeb/' . $relative;
    if (preg_match('/^https?:\/\//i', (string)$pathAngulo)) {
        $candidateUrls[] = (string)$pathAngulo;
    }

    $content = false;
    $usedUrl = '';
    foreach (array_values(array_unique($candidateUrls)) as $urlRaw) {
        $url = str_replace(' ', '%20', $urlRaw);
        $content = false;

        if (function_exists('curl_init')) {
            $ch = curl_init($url);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 8);
            curl_setopt($ch, CURLOPT_TIMEOUT, 20);
            $content = curl_exec($ch);
            $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            if (curl_errno($ch) || $httpCode >= 400 || $content === false) {
                $logs[] = 'download_angle_curl_failed=' . $url . '|' . (curl_errno($ch) ? curl_error($ch) : ('http_' . $httpCode));
                $content = false;
            }
            curl_close($ch);
        }

        if ($content === false) {
            $context = stream_context_create(['http' => ['timeout' => 20]]);
            $content = @file_get_contents($url, false, $context);
        }

        if ($content !== false && strlen((string)$content) > 0) {
            $usedUrl = $url;
            break;
        }
    }

    if ($content === false || strlen((string)$content) === 0) {
        @unlink($tmpPath);
        $logs[] = 'download_angle_failed_all_urls';
        return [null, null];
    }

    if (@file_put_contents($tmpPath, $content) === false) {
        @unlink($tmpPath);
        $logs[] = 'tmp_file_write_failed';
        return [null, null];
    }

    $logs[] = 'angle_downloaded_tmp=' . $usedUrl;
    return [$tmpPath, $tmpPath];
}

function resolver_nome_arquivo_angulo($pathAngulo, $localPath)
{
    $fromPath = basename(str_replace('\\', '/', (string)$pathAngulo));
    if ($fromPath !== '' && strpos($fromPath, '.') !== false) {
        return $fromPath;
    }

    return basename((string)$localPath);
}

function sanitize_nome_padrao_token($value)
{
    $value = sanitize_dir_name((string)$value);
    $value = strtoupper(str_replace(' ', '_', $value));
    $value = preg_replace('/[^A-Z0-9_-]/', '', $value);
    return trim((string)$value, '_-');
}

function resolver_extensao_arquivo($pathAngulo, $localPath)
{
    $ext = strtolower((string)pathinfo((string)$pathAngulo, PATHINFO_EXTENSION));
    if ($ext !== '') {
        return $ext;
    }

    $extLocal = strtolower((string)pathinfo((string)$localPath, PATHINFO_EXTENSION));
    if ($extLocal !== '') {
        return $extLocal;
    }

    return 'jpeg';
}

function gerar_nome_padrao_angulo($nomenclatura, $tipoImagem, $indiceEnvio, $ext, int $publicacaoId)
{
    $nomen = sanitize_nome_padrao_token($nomenclatura);
    if ($nomen === '') {
        $nomen = 'OBRA';
    }

    $sufixo = sanitize_nome_padrao_token($tipoImagem);
    $envio = sprintf('env%02d', max(1, (int)$indiceEnvio));

    $base = $nomen . '-ANG-IMG';
    if ($sufixo !== '') {
        $base .= '-' . $sufixo;
    }
    $base .= '-' . $envio;

    // Nomes estáveis em todas as tentativas, em uma faixa separada dos uploads legados.
    $versao = 10000 + $publicacaoId;
    return [$base . '-v' . $versao . '.' . strtolower($ext), $versao];
}

function carregar_config_sftp_vps(&$logs)
{
    try {
        $vpsCfg = improov_sftp_config('IMPROOV_VPS_SFTP');
        return [
            'host' => (string)$vpsCfg['host'],
            'port' => (int)$vpsCfg['port'],
            'username' => (string)$vpsCfg['user'],
            'password' => (string)$vpsCfg['pass'],
            'remotePath' => rtrim((string)improov_env('IMPROOV_VPS_SFTP_REMOTE_PATH'), '/'),
        ];
    } catch (RuntimeException $e) {
        $logs[] = 'vps_sftp_env_missing=' . $e->getMessage();
    }

    return [
        'host' => '',
        'port' => 22,
        'username' => '',
        'password' => '',
        'remotePath' => '',
    ];
}

function ensure_sftp_dir_recursive($sftp, $path, &$logs)
{
    $parts = array_filter(explode('/', (string)$path), 'strlen');
    $cur = '';
    foreach ($parts as $p) {
        $cur .= '/' . $p;
        if (!$sftp->is_dir($cur)) {
            if (!$sftp->mkdir($cur, 0777, true)) {
                $logs[] = 'sftp_mkdir_failed=' . $cur;
                return false;
            }
            $logs[] = 'sftp_dir_created=' . $cur;
        }
    }
    return true;
}

function enviar_angulo_para_vps($localPath, $nomenclatura, $categoriaDir, $tipoImagem, $nomeImagemDir, $fileName, &$logs)
{
    $cfg = carregar_config_sftp_vps($logs);
    if (empty($cfg['host']) || empty($cfg['username']) || empty($cfg['password']) || empty($cfg['remotePath'])) {
        $logs[] = 'vps_sftp_config_invalid';
        return ['remote' => false, 'local' => false];
    }

    $targetDirRel = '/uploads/angulo_definido/' . sanitize_dir_name((string)$nomenclatura) . '/' . $categoriaDir . '/' . $tipoImagem . '/IMG/' . $nomeImagemDir;
    $localFallbackOk = false;

    try {
        $sftp = new phpseclib3\Net\SFTP((string)$cfg['host'], (int)$cfg['port']);
    } catch (Throwable $e) {
        $logs[] = 'vps_sftp_connection_exception=' . $e->getMessage();
        return ['remote' => false, 'local' => false];
    }

    if (!$sftp->login((string)$cfg['username'], (string)$cfg['password'])) {
        $lastErrors = method_exists($sftp, 'getErrors') ? $sftp->getErrors() : [];
        $errorStr = !empty($lastErrors) ? implode('|', (array)$lastErrors) : 'unknown';
        $logs[] = 'vps_sftp_login_failed|' . $errorStr;
        $logs[] = 'vps_sftp_host=' . (string)$cfg['host'];
        $logs[] = 'vps_sftp_user=' . (string)$cfg['username'];
        $logs[] = 'vps_sftp_port=' . (int)$cfg['port'];
    } else {
        $base = rtrim((string)$cfg['remotePath'], '/');
        $targetDir = $base . $targetDirRel;
        if (!ensure_sftp_dir_recursive($sftp, $targetDir, $logs)) {
            $logs[] = 'vps_sftp_dir_failed=' . $targetDir;
        } else {
            $oldDir = rtrim($targetDir, '/') . '/OLD';
            if (!ensure_sftp_dir_recursive($sftp, $oldDir, $logs)) {
                $logs[] = 'vps_sftp_old_dir_failed=' . $oldDir;
            } else {
                $targetFile = rtrim($targetDir, '/') . '/' . $fileName;
                $ok = flow_angulo_put_once($sftp, $targetFile, $localPath, $logs);
                if ($ok) {
                    if (method_exists($sftp, 'chmod')) {
                        @$sftp->chmod(0777, $targetFile);
                    }
                    $logs[] = 'vps_sftp_upload_ok=' . $targetFile;
                    return ['remote' => true, 'local' => false];
                }

                $logs[] = 'vps_sftp_put_failed=' . $targetFile;
            }
        }
    }

    // fallback local APENAS se solicitado explicitamente
    $allowLocalFallback = isset($_GET['vps_local_fallback']) && (string)$_GET['vps_local_fallback'] === '1';
    if ($allowLocalFallback) {
        $localBase = dirname(__DIR__);
        $localTargetDir = rtrim($localBase, '/') . str_replace('/', DIRECTORY_SEPARATOR, $targetDirRel);
        if (!is_dir($localTargetDir) && !@mkdir($localTargetDir, 0777, true)) {
            $logs[] = 'vps_local_mkdir_failed=' . $localTargetDir;
        } else {
            $localTargetFile = rtrim($localTargetDir, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . $fileName;
            if (@copy($localPath, $localTargetFile)) {
                $localFallbackOk = true;
                $logs[] = 'vps_local_copy_ok=' . $localTargetFile;
            } else {
                $logs[] = 'vps_local_copy_failed=' . $localTargetFile;
            }
        }
    } else {
        $logs[] = 'vps_local_fallback_disabled';
    }

    return ['remote' => false, 'local' => $localFallbackOk];
}

function buscar_tipo_imagem_id_por_nome($conn, $nomeTipo)
{
    $idTipo = null;
    if ($st = $conn->prepare('SELECT id_tipo_imagem FROM tipo_imagem WHERE nome = ? LIMIT 1')) {
        $st->bind_param('s', $nomeTipo);
        $st->execute();
        $st->bind_result($idTipo);
        $st->fetch();
        $st->close();
    }
    return $idTipo ? (int)$idTipo : 0;
}

function inserir_arquivo_angulo_no_banco($conn, $obraId, $tipoImagemNome, $imagemId, $nomeOriginal, $nomeInterno, $caminhoRemoto, $versao, $localPath, $observacao, $colaboradorId, &$logs)
{
    $tipoImagemId = buscar_tipo_imagem_id_por_nome($conn, $tipoImagemNome);
    if ($tipoImagemId <= 0) {
        $logs[] = 'tipo_imagem_id_not_found=' . $tipoImagemNome;
        return false;
    }

    $tipo = 'IMG';
    $categoriaId = 7;
    $origem = 'upload_web';
    $recebidoPor = 'sistema';
    $status = 'atualizado';
    $sufixo = '';
    $descricao = trim((string)$observacao) !== '' ? trim((string)$observacao) : 'Ângulo definido via Flow Review';
    $tamanho = (is_file($localPath) ? (string)filesize($localPath) : '0');
    $recebidoEm = date('Y-m-d H:i:s');
    $colabBind = ((int)$colaboradorId > 0) ? (int)$colaboradorId : null;

    $sql = "INSERT INTO arquivos
        (obra_id, tipo_imagem_id, imagem_id, nome_original, nome_interno, caminho, tipo, versao, status, origem, recebido_por, recebido_em, categoria_id, sufixo, descricao, tamanho, colaborador_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

    if ($st = $conn->prepare($sql)) {
        $st->bind_param(
            'iiissssissssisssi',
            $obraId,
            $tipoImagemId,
            $imagemId,
            $nomeOriginal,
            $nomeInterno,
            $caminhoRemoto,
            $tipo,
            $versao,
            $status,
            $origem,
            $recebidoPor,
            $recebidoEm,
            $categoriaId,
            $sufixo,
            $descricao,
            $tamanho,
            $colabBind
        );

        $ok = $st->execute();
        if (!$ok) {
            $logs[] = 'insert_arquivos_error=' . $st->error;
        } else {
            $logs[] = 'insert_arquivos_ok_id=' . $conn->insert_id;
        }
        $st->close();
        return $ok;
    }

    $logs[] = 'insert_arquivos_prepare_error=' . $conn->error;
    return false;
}

function flow_angulo_put_once($sftp, string $destination, string $localPath, array &$logs): bool
{
    if ($sftp->file_exists($destination)) {
        return $sftp->filesize($destination) === filesize($localPath);
    }
    $temporary = $destination . '.part';
    return sftp_put_with_fallback($sftp, $temporary, $localPath, $logs)
        && $sftp->filesize($temporary) === filesize($localPath)
        && $sftp->rename($temporary, $destination);
}

function inserir_angulo_servidor_clientes($conn, $imagem_id, $historico_id, $pathAngulo, $observacao, $colaboradorId, &$logs, array $job, ?string $capture = null)
{
    if (!class_exists('phpseclib3\\Net\\SFTP')) {
        $autoload = __DIR__ . '/../FlowReview/vendor/autoload.php';
        if (file_exists($autoload)) {
            require_once $autoload;
        }
    }

    if (!class_exists('phpseclib3\\Net\\SFTP')) {
        $logs[] = 'sftp_class_missing';
        return false;
    }

    [$localPath, $tmpToDelete] = $capture ? [$capture, null] : resolver_arquivo_angulo_local($pathAngulo, $logs);
    if (!$localPath || !is_file($localPath)) {
        $logs[] = 'angle_source_not_found';
        return false;
    }

    $obraId = 0;
    $tipoImagem = '';
    $nomeImagem = '';
    if ($st = $conn->prepare('SELECT obra_id, tipo_imagem, imagem_nome FROM imagens_cliente_obra WHERE idimagens_cliente_obra = ? LIMIT 1')) {
        $st->bind_param('i', $imagem_id);
        $st->execute();
        $st->bind_result($obraId, $tipoImagem, $nomeImagem);
        $st->fetch();
        $st->close();
    }

    if (!$obraId) {
        $logs[] = 'obra_not_found_for_imagem';
        return false;
    }

    try {
        $sftpCfg = improov_sftp_config();
    } catch (RuntimeException $e) {
        $logs[] = 'sftp_env_missing';
        return false;
    }
    $host = $sftpCfg['host'];
    $port = (int)$sftpCfg['port'];
    $user = $sftpCfg['user'];
    $pass = $sftpCfg['pass'];

    $sftp = new phpseclib3\Net\SFTP($host, $port);
    if (!$sftp->login($user, $pass)) {
        $logs[] = 'sftp_login_failed';
        return false;
    }

    $base = buscar_pasta_base_sftp($sftp, $conn, (int)$obraId);
    if (!$base) {
        $logs[] = 'base_cliente_not_found';
        return false;
    }

    $categoriaDir = resolve_categoria_dir($sftp, $base, 'Angulo definido');
    $tipoDir = trim((string)$tipoImagem) !== '' ? trim((string)$tipoImagem) : 'SemTipo';
    $nomeImagemDir = trim((string)$nomeImagem) !== '' ? sanitize_dir_name($nomeImagem) : ('imagem_' . (int)$imagem_id);
    $destDir = rtrim($base, '/') . '/' . $categoriaDir . '/' . $tipoDir . '/IMG/' . $nomeImagemDir;

    if (!$sftp->is_dir($destDir)) {
        $sftp->mkdir($destDir, 0777, true);
    }

    $oldDir = $destDir . '/OLD';
    if (!$sftp->is_dir($oldDir)) {
        $sftp->mkdir($oldDir, 0777, true);
    }

    $nomenclatura = '';
    if ($stN = $conn->prepare('SELECT nomenclatura FROM obra WHERE idobra = ? LIMIT 1')) {
        $stN->bind_param('i', $obraId);
        $stN->execute();
        $stN->bind_result($nomenclatura);
        $stN->fetch();
        $stN->close();
    }

    $indiceEnvio = 1;
    if ($stEnv = $conn->prepare('SELECT indice_envio FROM historico_aprovacoes_imagens WHERE id = ? LIMIT 1')) {
        $stEnv->bind_param('i', $historico_id);
        $stEnv->execute();
        $stEnv->bind_result($indiceEnvioDb);
        if ($stEnv->fetch() && $indiceEnvioDb !== null) {
            $indiceEnvio = (int)$indiceEnvioDb;
        }
        $stEnv->close();
    }

    $ext = $capture ? pathinfo($capture, PATHINFO_EXTENSION) : resolver_extensao_arquivo($pathAngulo, $localPath);
    list($fileName, $versaoNome) = gerar_nome_padrao_angulo($nomenclatura, $tipoImagem, $indiceEnvio, $ext, (int)$job['id']);
    $logs[] = 'nome_padrao_gerado=' . $fileName;
    $destFile = $destDir . '/' . $fileName;
    $ok = !empty($job['publicado_nas']) || flow_angulo_put_once($sftp, $destFile, $localPath, $logs);
    $vpsOk = !empty($job['publicado_vps']);
    if ($ok) {
        $logs[] = 'sftp_upload_ok=' . $destFile;

        $nomeOriginal = resolver_nome_arquivo_angulo($pathAngulo, $localPath);
        $logged = mp_row(
            $conn,
            'SELECT idarquivo FROM arquivos WHERE imagem_id=? AND categoria_id=7 AND caminho=?',
            'is',
            [$imagem_id, $destFile]
        ) || inserir_arquivo_angulo_no_banco(
            $conn,
            (int)$obraId,
            (string)$tipoImagem,
            (int)$imagem_id,
            (string)$nomeOriginal,
            (string)$fileName,
            (string)$destFile,
            (int)$versaoNome,
            (string)$localPath,
            (string)$observacao,
            (int)$colaboradorId,
            $logs
        );

        if (!$logged) return ['clientes' => false, 'vps' => $vpsOk];
        mp_query(
            $conn,
            "UPDATE arquivos SET status='antigo' WHERE imagem_id=? AND categoria_id=7 AND caminho<>? AND status='atualizado'",
            'is',
            [$imagem_id, $destFile]
        )->close();
        $vpsUploadResult = $vpsOk ? ['remote' => true] : enviar_angulo_para_vps(
            (string)$localPath,
            (string)$nomenclatura,
            (string)$categoriaDir,
            (string)$tipoDir,
            (string)$nomeImagemDir,
            (string)$fileName,
            $logs
        );
        $vpsOk = is_array($vpsUploadResult) ? (bool)($vpsUploadResult['remote'] ?? false) : (bool)$vpsUploadResult;
        if (is_array($vpsUploadResult) && !empty($vpsUploadResult['local'])) {
            $logs[] = 'vps_local_only_success';
        }
    }

    if (!empty($tmpToDelete) && is_file($tmpToDelete)) {
        @unlink($tmpToDelete);
    }

    return ['clientes' => (bool)$ok, 'vps' => (bool)$vpsOk];
}

function flow_angulo_publicar_job(mysqli $conn, int $image, int $jobId, ?callable $publisher = null): string
{
    $conn->begin_transaction();
    try {
        $context = flow_angulo_contexto($conn, $image, true);
        $job = mp_row($conn, 'SELECT * FROM flow_angulo_decisao WHERE id=? AND imagem_id=? AND tentar_em<=NOW() FOR UPDATE', 'ii', [$jobId, $image]);
        if (!$job) {
            $conn->commit();
            return 'ignorado';
        }
        $current = mp_row($conn, 'SELECT historico_id, geracao FROM flow_angulo_escolha WHERE imagem_id=?', 'i', [$image]);
        if (!$current || (int)$current['geracao'] !== (int)$job['geracao'] || (int)$current['historico_id'] !== (int)$job['historico_id']) {
            mp_query($conn, 'UPDATE flow_angulo_decisao SET tentar_em=NULL WHERE id=?', 'i', [$jobId])->close();
            $conn->commit();
            return 'superado';
        }
        $media = mp_row($conn, 'SELECT h.imagem, h.caminho_imagem, h.nome_arquivo, e.obra_id, e.id AS enquadramento, e.captura FROM historico_aprovacoes_imagens h
            LEFT JOIN imagem_enquadramentos_3d e ON e.historico_id=h.id WHERE h.id=?', 'i', [(int)$job['historico_id']]);
        $logs = [];
        try {
            $capture = !empty($media['captura']) ? enq_capture_path((int)$media['obra_id'], (int)$media['enquadramento'], $media['captura']) : null;
            if (!$capture && str_starts_with((string)($media['caminho_imagem'] ?? ''), 'flow-angle/')) {
                $capture = enq_toon_path((int)$context['obra_id'], $media['caminho_imagem']);
            }
            $publisher ??= 'inserir_angulo_servidor_clientes';
            $result = $media && ($capture || $media['imagem']) ? $publisher(
                $conn,
                $image,
                (int)$job['historico_id'],
                (string)($media['imagem'] ?: $media['nome_arquivo']),
                $job['observacao'],
                (int)$job['ator_id'],
                $logs,
                $job,
                $capture
            ) : [];
        } catch (Throwable $error) {
            error_log('Publicação de ângulo pendente: ' . get_class($error));
            $result = [];
        }
        $nas = (int)(!empty($job['publicado_nas']) || !empty($result['clientes']));
        $vps = (int)(!empty($job['publicado_vps']) || !empty($result['vps']));
        $done = (int)($nas && $vps);
        $delay = min(3600, 30 * (2 ** min(7, (int)$job['tentativas'])));
        mp_query($conn, 'UPDATE flow_angulo_decisao SET publicado_nas=?, publicado_vps=?, tentativas=tentativas+1,
            tentar_em=IF(?,NULL,DATE_ADD(NOW(),INTERVAL ? SECOND)) WHERE id=?', 'iiiii', [$nas, $vps, $done, $delay, $jobId])->close();
        $conn->commit();
        return $done ? 'publicado' : 'pendente';
    } catch (Throwable $error) {
        $conn->rollback();
        throw $error;
    }
}
