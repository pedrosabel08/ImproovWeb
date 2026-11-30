<?php

require_once __DIR__ . '/../config/session_bootstrap.php';
require_once __DIR__ . '/../conexaoMain.php';
require_once __DIR__ . '/../helpers/mapa_permissoes_helper.php';
require_once __DIR__ . '/../helpers/referencia_arquitetonica_helper.php';
require_once __DIR__ . '/../helpers/pdf_reference_helper.php';
require_once __DIR__ . '/../helpers/subtipo_imagem_helper.php';
require_once __DIR__ . '/../helpers/mapa_modelo_3d_helper.php';
require_once __DIR__ . '/../helpers/modelo_3d_upload_helper.php';
require_once __DIR__ . '/../helpers/mapa_espacial_helper.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
$conn = null;
try {
    if (($_SESSION['logado'] ?? false) !== true) {
        throw new RuntimeException('Sua sessão expirou. Entre novamente.', 401);
    }
    $method = $_SERVER['REQUEST_METHOD'];
    $action = (string)($_GET['action'] ?? '');
    $writes = ['subtipo_salvar', 'documento_upload', 'pagina_vincular', 'legado_associar', 'referencia_configurar', 'ambiente_salvar', 'ambiente_excluir', 'modelo_3d_vincular', 'espacial_salvar', 'modelo_3d_upload', 'modelo_3d_ativar_versao'];
    if ($action === 'modelos_3d') {
        $_SESSION['mapa_pavimento_csrf'] ??= bin2hex(random_bytes(32));
    }
    $photoWrite = in_array($action, ['enquadramento_gravar','enquadramento_salvar','enquadramento_enviar','enquadramento_enviar_misto'], true);
    if (in_array($action, $writes, true) || $photoWrite) {
        if ($method !== 'POST') {
            throw new RuntimeException('Use POST para esta operação.', 405);
        }
        if (!$photoWrite) {
            mp_require_admin($_SESSION);
        }
        if (empty($_SESSION['mapa_pavimento_csrf']) || !hash_equals($_SESSION['mapa_pavimento_csrf'], (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ''))) {
            throw new RuntimeException('Atualize a página e tente novamente.', 403);
        }
    } elseif ($method !== 'GET') {
        throw new RuntimeException('Método não permitido.', 405);
    }
    if ($action === 'modelo_3d_versoes') {
        mp_require_admin($_SESSION);
    }
    $author = (int)($_SESSION['idcolaborador'] ?? 0);
    if ($action === 'modelo_3d_upload' && empty($_POST) && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
        throw new RuntimeException('O envio excede o limite do servidor. Verifique post_max_size e o limite do proxy no VPS.', 413);
    }
    $input = $method === 'POST' ? (in_array($action, ['documento_upload', 'modelo_3d_upload','enquadramento_salvar','enquadramento_enviar_misto'], true) ? $_POST : json_decode(file_get_contents('php://input'), true, 64, JSON_THROW_ON_ERROR)) : $_GET;
    if (!is_array($input)) {
        throw new InvalidArgumentException('Dados inválidos.');
    }
    $obra = (int)($input['obra_id'] ?? 0);
    $subtype = (int)($input['subtipo_id'] ?? 0);
    // These GETs use the authenticated session snapshot. Persist the CSRF token
    // above and release the session before concurrent requests enter the database.
    if ($method === 'GET' && session_status() === PHP_SESSION_ACTIVE &&
        in_array($action, ['modelos_3d', 'modelo_3d_contexto', 'modelo_3d_arquivo', 'geometria_cache', 'espacial_configuracao'], true)) {
        session_write_close();
    }
    $conn = conectarBanco();
    $allowedWorks = mp_require_obra($conn, $obra);
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }
    $result = [];
    switch ($action) {
        case 'enquadramento_salvar':
            require_once __DIR__.'/../helpers/enquadramento_3d_revisao.php';
            $payload = json_decode($input['dados'] ?? '', true, 64, JSON_THROW_ON_ERROR);
            if (!is_array($payload)) {
                throw new InvalidArgumentException('Composição inválida.');
            }
            if (($payload['operacao'] ?? '') !== 'excluir') {
                enq_validate_name($payload['nome'] ?? null);
            }
            $result['id'] = enq_write($conn, $obra, $author, mp_can_edit($_SESSION), $payload, enq_prepare_capture($_FILES['captura'] ?? null));
            break;
        case 'enquadramento_enviar':
            require_once __DIR__.'/../helpers/enquadramento_3d_revisao.php';
            $result = enq_submit($conn, $obra, $author, $input);
            break;
        case 'enquadramento_enviar_misto':
            require_once __DIR__.'/../helpers/enquadramento_3d_revisao.php';
            $payload = json_decode($input['dados'] ?? '', true, 64, JSON_THROW_ON_ERROR);
            if (!is_array($payload)) {
                throw new InvalidArgumentException('Seleção inválida.');
            }
            $result = enq_submit($conn, $obra, $author, $payload, enq_toon_uploads($_FILES['toons'] ?? null));
            break;
        case 'enquadramento_toon':
            require_once __DIR__.'/../helpers/enquadramento_3d_revisao.php';
            enq_toon_stream($conn, $obra, (int)($input['id'] ?? 0));
            // no break
        case 'enquadramento_revisao':
            require_once __DIR__.'/../helpers/enquadramento_3d_revisao.php';
            $result = enq_review_detail($conn, $obra, (int)($input['imagem_id'] ?? 0));
            break;
        case 'enquadramento_exportar':
            require_once __DIR__.'/../helpers/enquadramento_3d_revisao.php';
            enq_download_official($conn, $obra, (int)($input['imagem_id'] ?? 0));
            // no break
        case 'enquadramento_arquivo':
            require_once __DIR__.'/../helpers/enquadramento_3d_captura.php';
            enq_stream($conn, $obra, $input);
            // no break
        case 'enquadramentos_listar':
            require_once __DIR__.'/../helpers/enquadramento_3d_helper.php';
            $result = enq_list($conn, $obra, (int)$input['modelo_id']);
            $result['autor_id'] = $author;
            $result['admin'] = mp_can_edit($_SESSION);
            $result['fila_aprovador'] = flow_angulo_pode_decidir($_SESSION, 0, false)
                || flow_angulo_pode_decidir($_SESSION, 0, true);
            break;
        case 'enquadramento_gravar':
            require_once __DIR__.'/../helpers/enquadramento_3d_helper.php';
            $result['id'] = enq_write($conn, $obra, $author, mp_can_edit($_SESSION), $input);
            break;
        case 'imagens_contexto_operacional':
            require_once __DIR__ . '/../helpers/imagem_contexto_operacional_helper.php';
            $rawIds = $input['imagem_ids'] ?? '';
            if (!is_string($rawIds) || !preg_match('/^[1-9][0-9]*(,[1-9][0-9]*)*$/D', $rawIds)) {
                throw new InvalidArgumentException('Informe os IDs das imagens.');
            }
            $ids = array_values(array_unique(array_map('intval', explode(',', $rawIds))));
            if (count($ids) > 100) {
                throw new InvalidArgumentException('Consulte até 100 imagens por vez.');
            }
            $marks = implode(',', array_fill(0, count($ids), '?'));
            $found = mp_rows($conn, "SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE obra_id=? AND idimagens_cliente_obra IN ($marks)", 'i' . str_repeat('i', count($ids)), array_merge([$obra], $ids));
            if (count($found) !== count($ids)) {
                throw new RuntimeException('Uma ou mais imagens não pertencem à obra informada.', 403);
            }
            $result['contextos'] = array_values(flow_imagens_contextos_operacionais_lote($conn, $ids));
            break;
        case 'espacial_configuracao':
            $result['configuracao'] = mpe_get($conn, $obra);
            break;
        case 'geometria_cache':
            require_once __DIR__ . '/../helpers/mapa_geo_cache_helper.php';
            if (!flow_geo_cache_enabled()) {
                http_response_code(204);
                exit;
            }
            $model = mp3d_model($conn, $obra, (int) ($input['modelo_id'] ?? 0), resolveFile: false);
            $config = mpe_get($conn, $obra);
            $conn->close();
            $conn = null;
            try {
                // A missing local GLB must not trigger a remote transfer in this request.
                $candidate = dirname(__DIR__) . '/' . $model['arquivo'];
                if (!is_file($candidate)) {
                    http_response_code(204);
                    exit;
                }
                $path = mp3d_file($model['arquivo']);
                if ((string) filemtime($path) !== ($input['v'] ?? null)) {
                    http_response_code(204);
                    exit;
                }
                $job = flow_geo_cache_inputs($config, $path);
                if (!$job) {
                    header('X-Flow-Geometry-State: inputs-missing');
                }
                $known = $input['known'] ?? null;
                $known = is_string($known) && preg_match('/^[a-f0-9]{64}$/D', $known) ? $known : null;
                $cached = $job ? flow_geo_cache_resolve($job, known: $known) : null;
                if ($cached && ($input['warm'] ?? '') !== '1') {
                    if (!isset($cached['bytes'])) {
                        header('X-Flow-Geometry-State: known');
                        echo json_encode($cached, JSON_THROW_ON_ERROR);
                        exit;
                    }
                    header('Content-Type: application/octet-stream');
                    header('Content-Length: ' . strlen($cached['bytes']));
                    header('X-Flow-Geometry-SHA256: ' . $cached['sha256']);
                    header('X-Flow-Geometry-Serialization-Ms: ' . number_format($cached['serialization_ms'], 3, '.', ''));
                    echo $cached['bytes'];
                    exit;
                }
            } catch (Throwable $error) {
                error_log('[Flow Geo Cache] ' . get_class($error));
            }
            http_response_code(204);
            exit;
        case 'dem_tile':
            require_once __DIR__ . '/../helpers/mapa_dem_helper.php';
            $demConfig = mpe_get($conn, $obra);
            $conn->close();
            $conn = null;
            foreach (['x', 'y'] as $axis) {
                if (!is_string($input[$axis] ?? null) || !preg_match('/^[0-9]{1,4}$/D', $input[$axis])) {
                    throw new InvalidArgumentException('Tile inválido.');
                }
            }
            $tile = flow_dem_tile($demConfig, (int)$input['x'], (int)$input['y']);
            header('Content-Type: image/webp');
            header('Cache-Control: private, max-age=86400');
            echo $tile;
            exit;
        case 'osm_contexto':
            require_once __DIR__ . '/../helpers/mapa_osm_helper.php';
            flow_osm_begin();
            flow_osm_log('api', ['stage' => 'api', 'result' => 'started']);
            $osmConfig = mpe_get($conn, $obra);
            $conn->close();
            $conn = null;
            $cacheOnly = ($input['cache_only'] ?? '') === '1';
            if (!$cacheOnly) {
                @set_time_limit(120);
            }
            $result['contexto_osm'] = flow_osm_context($osmConfig, cacheOnly: $cacheOnly);
            flow_osm_log('api', ['stage' => 'api', 'result' => 'success']);
            break;
        case 'espacial_salvar':
            $result['configuracao'] = mpe_save($conn, $obra, $input, $author);
            break;
        case 'modelos_3d':
            $result['csrf'] = $_SESSION['mapa_pavimento_csrf'];
            $result['can_edit'] = mp_can_edit($_SESSION);
            $result['upload_max_bytes'] = mp3d_upload_limit();
            $result['obras'] = array_map(fn ($o) => ['id' => (int)$o['idobra'], 'nome' => $o['nomenclatura'] . ' — ' . $o['nome_obra']], $allowedWorks);
            $result['modelos'] = mp_rows($conn, 'SELECT id,nome,arquivo FROM mapa_modelos_3d WHERE obra_id=? ORDER BY nome,id', 'i', [$obra]);
            foreach ($result['modelos'] as &$model) {
                $model['id'] = (int)$model['id'];
            }
            unset($model);
            break;
        case 'modelo_3d_contexto':
            $model = mp3d_model($conn, $obra, (int)($input['modelo_id'] ?? 0), resolveFile: false);
            $version = mp_row($conn, 'SELECT id,numero,arquivo FROM mapa_modelo_3d_versoes WHERE modelo_id=? AND arquivo=?', 'is', [$model['id'],$model['arquivo']]);
            if (!empty($input['versao_id'])) {
                $version = mp_row($conn, 'SELECT id,numero,arquivo FROM mapa_modelo_3d_versoes WHERE modelo_id=? AND id=?', 'ii', [$model['id'],(int)$input['versao_id']]);
                if (!$version) {
                    throw new RuntimeException('Versão indisponível neste modelo.', 404);
                }
            }
            $result['modelo'] = $model;
            $result['modelo']['versao_id'] = (int)($version['id'] ?? 0);
            $result['modelo']['numero'] = (int)($version['numero'] ?? 0);
            $historical = $version && $version['arquivo'] !== $model['arquivo'];
            $result['modelo']['src'] = '../api.php?' . http_build_query(['action' => 'modelo_3d_arquivo', 'obra_id' => $obra, 'modelo_id' => $model['id'], 'versao_id' => $version['id'] ?? null,'v' => filemtime(mp3d_file($version['arquivo'] ?? $model['arquivo'])), 'historico' => $historical ? 1 : null]);
            $result['subtipos'] = mp3d_subtypes($conn, $obra);
            $result['vinculos'] = mp3d_links($conn, $model['id']);
            break;
        case 'modelo_3d_upload':
            $result = mp3d_upload($conn, $obra, $author, $input, $_FILES['glb'] ?? null);
            break;
        case 'modelo_3d_versoes':
            $model = mp3d_model($conn, $obra, (int)($input['modelo_id'] ?? 0));
            $result['arquivo_atual'] = $model['arquivo'];
            $result['versoes'] = mp3d_versions($conn, $model);
            break;
        case 'modelo_3d_ativar_versao':
            mp3d_activate_version($conn, $obra, $input);
            break;
        case 'modelo_3d_arquivo':
            $model = mp3d_model($conn, $obra, (int)($input['modelo_id'] ?? 0), resolveFile: false);
            if (!empty($input['versao_id'])) {
                $v = mp_row($conn, 'SELECT arquivo FROM mapa_modelo_3d_versoes WHERE modelo_id=? AND id=?', 'ii', [$model['id'],(int)$input['versao_id']]);
                if (!$v) {
                    throw new RuntimeException('Versão indisponível neste modelo.', 404);
                }
                $model['arquivo'] = $v['arquivo'];
            }
            $conn->close();
            $conn = null;
            mp3d_stream($model, improov_env('FLOW_GEO_CACHE_ENABLED', '0') === '1' &&
                improov_env('FLOW_GEO_GLB_CACHE_ENABLED', '1') === '1');
            // no break
        case 'modelo_3d_vincular':
            $modelId = (int)($input['modelo_id'] ?? 0);
            mp3d_save_link($conn, $obra, $modelId, (string)($input['object_name'] ?? ''), $subtype, (int)($input['versao'] ?? 0), $author);
            $result['vinculos'] = mp3d_links($conn, $modelId);
            break;
        case 'contexto':
            $groups = flow_subtipos($conn, $obra);
            $used = array_map('intval', array_column(mp_rows($conn, 'SELECT subtipo_id FROM referencias_arquitetonicas WHERE obra_id=? AND subtipo_id IS NOT NULL', 'i', [$obra]), 'subtipo_id'));
            foreach ($groups['demais'] as $index => $item) {
                if (in_array($item['id'], $used, true)) {
                    $groups['obra'][] = $item;
                    unset($groups['demais'][$index]);
                }
            }
            $groups['demais'] = array_values($groups['demais']);
            $result['subtipos'] = $groups;
            $result['documentos'] = mp_rows($conn, 'SELECT d.id,d.nome_original,d.total_paginas,d.tamanho_bytes,COUNT(DISTINCT r.pagina) AS paginas_utilizadas FROM mapa_documentos d LEFT JOIN referencias_arquitetonicas r ON r.documento_id=d.id WHERE d.obra_id=? GROUP BY d.id ORDER BY d.id DESC', 'i', [$obra]);
            $result['legados'] = mp_rows($conn, "SELECT r.id,JSON_UNQUOTE(JSON_EXTRACT(r.legado_json,'$.pavimento.nome')) AS nome FROM referencias_arquitetonicas r WHERE r.obra_id=? AND r.subtipo_id IS NULL ORDER BY r.id", 'i', [$obra]);
            $result['migracoes'] = mp_rows($conn, "SELECT id,subtipo_id,JSON_UNQUOTE(JSON_EXTRACT(legado_json,'$.pavimento.id')) AS pavimento_id FROM referencias_arquitetonicas WHERE obra_id=? AND legado_json IS NOT NULL", 'i', [$obra]);
            break;
        case 'subtipo_salvar':
            $result['subtipo'] = flow_subtipo_save($conn, $input['nome'] ?? null);
            break;
        case 'mapa':
            $conn->begin_transaction(MYSQLI_TRANS_START_READ_ONLY | MYSQLI_TRANS_START_WITH_CONSISTENT_SNAPSHOT);
            if (!empty($input['legado_id'])) {
                $reference = mp_row($conn, 'SELECT r.*,d.nome_original,d.total_paginas FROM referencias_arquitetonicas r LEFT JOIN mapa_documentos d ON d.id=r.documento_id WHERE r.id=? AND r.obra_id=? AND r.subtipo_id IS NULL', 'ii', [(int)$input['legado_id'], $obra]);
                if (!$reference) {
                    throw new RuntimeException('Configuração antiga não encontrada.', 404);
                }
            } else {
                $result['subtipo'] = mp_subtype($conn, $subtype);
                $reference = mp_row($conn, 'SELECT r.*,d.nome_original,d.total_paginas FROM referencias_arquitetonicas r LEFT JOIN mapa_documentos d ON d.id=r.documento_id WHERE r.obra_id=? AND r.subtipo_id=?', 'ii', [$obra, $subtype]);
            }
            $result['referencia'] = $reference ? mp_reference_config($reference) : null;
            $refId = (int)($reference['id'] ?? 0);
            $environments = mp_rows($conn, 'SELECT a.id,a.nome,a.versao_edicao,d.geometria_json FROM ambientes a JOIN ambiente_demarcacoes d ON d.ambiente_id=a.id AND d.referencia_id=a.referencia_id WHERE a.referencia_id=? ORDER BY a.nome', 'i', [$refId]);
            $links = mp_rows($conn, 'SELECT ai.ambiente_id,ai.imagem_id FROM ambiente_imagens ai JOIN ambientes a ON a.id=ai.ambiente_id WHERE a.referencia_id=?', 'i', [$refId]);
            $byEnvironment = [];
            foreach ($links as $link) {
                $byEnvironment[(int)$link['ambiente_id']][] = (int)$link['imagem_id'];
            }
            foreach ($environments as &$environment) {
                $environment['id'] = (int)$environment['id'];
                $environment['versao_edicao'] = (int)$environment['versao_edicao'];
                $geometry = json_decode($environment['geometria_json'], true, 64, JSON_THROW_ON_ERROR);
                $crop = $result['referencia']['area_util'];
                $environment['geometria'] = mp_geometry_rebase($geometry, $crop, $crop);
                $environment['imagem_ids'] = $byEnvironment[$environment['id']] ?? [];
                unset($environment['geometria_json']);
            }
            unset($environment);
            $result['ambientes'] = $environments;
            $conn->commit();
            break;
        case 'imagens':
            $refId = (int)($input['referencia_id'] ?? 0);
            if ($refId) {
                $ref = mp_row($conn, 'SELECT id,subtipo_id FROM referencias_arquitetonicas WHERE id=? AND obra_id=?', 'ii', [$refId, $obra]);
                if (!$ref || (int)$ref['subtipo_id'] !== $subtype) {
                    throw new RuntimeException('Mapa não encontrado neste contexto.', 404);
                }
            }
            $result['imagens'] = mp_map_images($conn, $obra);
            $result['preservadas'] = [];
            break;
        case 'documento_pdf':
            $doc = mp_row($conn, 'SELECT caminho FROM mapa_documentos WHERE id=? AND obra_id=?', 'ii', [(int)($input['documento_id'] ?? 0), $obra]);
            if (!$doc) {
                throw new RuntimeException('Documento não encontrado nesta obra.', 404);
            }
            $conn->close();
            $conn = null;
            mp_pdf_stream($doc['caminho']);
            // no break
        case 'paginas':
            $doc = mp_row($conn, 'SELECT id,total_paginas FROM mapa_documentos WHERE id=? AND obra_id=?', 'ii', [(int)($input['documento_id'] ?? 0), $obra]);
            if (!$doc) {
                throw new RuntimeException('Documento não encontrado nesta obra.', 404);
            }
            $result['documento'] = $doc;
            $result['usos'] = mp_rows($conn, "SELECT r.pagina,r.subtipo_id,COALESCE(s.nome,JSON_UNQUOTE(JSON_EXTRACT(r.legado_json,'$.pavimento.nome'))) AS nome FROM referencias_arquitetonicas r LEFT JOIN subtipo_imagem s ON s.id=r.subtipo_id WHERE r.documento_id=? ORDER BY r.pagina,r.id", 'i', [$doc['id']]);
            break;
        case 'documento_upload':
            $file = $_FILES['pdf'] ?? null;
            if (!$file || $file['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
                throw new InvalidArgumentException('Não foi possível receber o PDF.');
            }
            if ($file['size'] <= 0 || $file['size'] > 30 * 1024 * 1024) {
                throw new InvalidArgumentException('Envie um PDF de até 30 MB.');
            }
            $meta = mp_pdf_metadata($file['tmp_name']);
            $hash = hash_file('sha256', $file['tmp_name']);
            $original = mb_substr(basename(str_replace('\\', '/', (string)$file['name'])), 0, 255);
            $conn->begin_transaction();
            $destination = null;
            try {
                mp_row($conn, 'SELECT idobra FROM obra WHERE idobra=? FOR UPDATE', 'i', [$obra]);
                $existing = mp_row($conn, 'SELECT id,nome_original FROM mapa_documentos WHERE obra_id=? AND sha256=?', 'is', [$obra, $hash]);
                if ($existing) {
                    $result['id'] = (int)$existing['id'];
                    $result['duplicado'] = true;
                    $result['nome_original'] = $existing['nome_original'];
                } else {
                    $directory = mp_pdf_storage_directory() . '/' . $obra;
                    if (!is_dir($directory) && !mkdir($directory, 0755, true)) {
                        throw new RuntimeException('Não foi possível preparar o armazenamento.');
                    }
                    $filename = bin2hex(random_bytes(20)) . '.pdf';
                    $destination = $directory . '/' . $filename;
                    if (!move_uploaded_file($file['tmp_name'], $destination)) {
                        throw new RuntimeException('Não foi possível salvar o PDF.');
                    }
                    mp_query($conn, 'INSERT INTO mapa_documentos (obra_id,caminho,nome_original,tamanho_bytes,total_paginas,sha256,criado_por) VALUES (?,?,?,?,?,?,?)', 'issiisi', [$obra, 'uploads/referencias_arquitetonicas/' . $obra . '/' . $filename, $original, $file['size'], $meta['pages'], $hash, $author])->close();
                    $result['id'] = (int)$conn->insert_id;
                    $result['duplicado'] = false;
                }
                $conn->commit();
            } catch (Throwable $e) {
                $conn->rollback();
                if ($destination && is_file($destination)) {
                    unlink($destination);
                }
                throw $e;
            }
            break;
        case 'pagina_vincular':
            mp_subtype($conn, $subtype);
            $docId = (int)($input['documento_id'] ?? 0);
            $page = (int)($input['pagina'] ?? 0);
            $conn->begin_transaction();
            try {
                mp_row($conn, 'SELECT idobra FROM obra WHERE idobra=? FOR UPDATE', 'i', [$obra]);
                $doc = mp_row($conn, 'SELECT id,total_paginas FROM mapa_documentos WHERE id=? AND obra_id=?', 'ii', [$docId, $obra]);
                if (!$doc) {
                    throw new RuntimeException('Documento não encontrado nesta obra.', 404);
                }
                if ($page < 1 || $page > (int)$doc['total_paginas']) {
                    throw new InvalidArgumentException('Página inválida.');
                }
                $current = mp_row($conn, 'SELECT * FROM referencias_arquitetonicas WHERE obra_id=? AND subtipo_id=? FOR UPDATE', 'ii', [$obra, $subtype]);
                if ((int)($current['versao_config'] ?? 0) !== (int)($input['versao_config'] ?? 0)) {
                    throw new RuntimeException('O mapa foi alterado. Atualize a página.', 409);
                }
                $same = $current && (int)$current['documento_id'] === $docId && (int)$current['pagina'] === $page;
                if (!$same) {
                    if ($current && mp_row($conn, 'SELECT id FROM ambientes WHERE referencia_id=? LIMIT 1', 'i', [$current['id']])) {
                        throw new RuntimeException('Este mapa possui ambientes. Exclua as demarcações antes de trocar o documento ou a página.', 409);
                    }
                    if (mp_row($conn, 'SELECT id FROM referencias_arquitetonicas WHERE documento_id=? AND pagina=? AND (subtipo_id IS NULL OR subtipo_id<>?) LIMIT 1', 'iii', [$docId, $page, $subtype]) && ($input['confirmar_reuso'] ?? false) !== true) {
                        throw new RuntimeException('Esta página já está em uso. Confirme o compartilhamento.', 409);
                    }
                    if ($current) {
                        mp_query($conn, 'UPDATE referencias_arquitetonicas SET documento_id=?,pagina=?,area_util_json=NULL,layers_json=NULL,has_layers=NULL,versao_config=versao_config+1 WHERE id=?', 'iii', [$docId, $page, $current['id']])->close();
                    } else {
                        mp_query($conn, 'INSERT INTO referencias_arquitetonicas (obra_id,subtipo_id,documento_id,pagina,criado_por) VALUES (?,?,?,?,?)', 'iiiii', [$obra, $subtype, $docId, $page, $author])->close();
                    }
                }
                $conn->commit();
            } catch (Throwable $e) {
                $conn->rollback();
                throw $e;
            }
            break;
        case 'legado_associar':
            mp_subtype($conn, $subtype);
            $conn->begin_transaction();
            try {
                mp_row($conn, 'SELECT idobra FROM obra WHERE idobra=? FOR UPDATE', 'i', [$obra]);
                $legacy = mp_row($conn, 'SELECT id,versao_config FROM referencias_arquitetonicas WHERE id=? AND obra_id=? AND subtipo_id IS NULL FOR UPDATE', 'ii', [(int)($input['referencia_id'] ?? 0), $obra]);
                if (!$legacy) {
                    throw new RuntimeException('Configuração antiga não encontrada.', 404);
                }
                if (mp_row($conn, 'SELECT id FROM referencias_arquitetonicas WHERE obra_id=? AND subtipo_id=?', 'ii', [$obra, $subtype])) {
                    throw new RuntimeException('Este subtipo já possui um mapa. Escolha outro subtipo para preservar ambas as configurações.', 409);
                }
                mp_query($conn, 'UPDATE referencias_arquitetonicas SET subtipo_id=?,versao_config=versao_config+1 WHERE id=?', 'ii', [$subtype, $legacy['id']])->close();
                $conn->commit();
            } catch (Throwable $e) {
                $conn->rollback();
                throw $e;
            }
            break;
        case 'referencia_configurar':
            mp_save_reference_config($conn, $obra, $input);
            break;
        case 'ambiente_salvar':
            $result['id'] = mp_save_environment($conn, $obra, $input, $author);
            break;
        case 'ambiente_excluir':
            $conn->begin_transaction();
            try {
                $ref = mp_map_context($conn, (int)($input['referencia_id'] ?? 0), $obra, $subtype, true);
                $env = mp_row($conn, 'SELECT versao_edicao FROM ambientes WHERE id=? AND referencia_id=? FOR UPDATE', 'ii', [(int)($input['id'] ?? 0), $ref['id']]);
                if (!$env) {
                    throw new RuntimeException('Ambiente não encontrado.', 404);
                }
                if ((int)$env['versao_edicao'] !== (int)($input['versao_edicao'] ?? 0)) {
                    throw new RuntimeException('Este ambiente foi alterado. Atualize a página.', 409);
                }
                mp_query($conn, 'DELETE FROM ambientes WHERE id=? AND referencia_id=?', 'ii', [(int)$input['id'], $ref['id']])->close();
                $conn->commit();
            } catch (Throwable $e) {
                $conn->rollback();
                throw $e;
            }
            break;
        default:
            throw new RuntimeException('Operação não encontrada. Atualize a página.', 404);
    }
    echo json_encode(['sucesso' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (Throwable $e) {
    if ($e instanceof InvalidArgumentException || $e instanceof JsonException) {
        $status = 422;
        $message = $e instanceof JsonException ? 'Dados JSON inválidos.' : $e->getMessage();
    } elseif ($e instanceof mysqli_sql_exception) {
        $status = $e->getCode() === 1062 ? 409 : 503;
        $photoAction = str_starts_with((string)($action ?? ''), 'enquadramento');
        $message = $status === 409
            ? ($photoAction ? 'Este enquadramento entrou em conflito com outro registro.' : 'Já existe uma configuração neste contexto.')
            : ($photoAction ? 'A fotografia está temporariamente indisponível.' : 'O mapa está temporariamente indisponível.');
        error_log('MapaPavimento: ' . $e->getMessage());
    } else {
        $status = in_array($e->getCode(), [401, 403, 404, 405, 409, 413, 502, 503], true) ? $e->getCode() : 500;
        $message = $status === 500 ? 'Não foi possível concluir a operação. Tente novamente.' : $e->getMessage();
        if ($status === 500) {
            error_log('MapaPavimento: ' . $e->getMessage());
        }
    }
    http_response_code($status);
    if (($action ?? '') === 'osm_contexto' && function_exists('flow_osm_log')) {
        flow_osm_log('api', ['stage' => 'api', 'result' => 'failure', 'status' => $status, 'reason' => $e instanceof FlowOsmLocalException ? $e->reason : ($e instanceof FlowOsmUpstreamException ? $e->reason : 'request_failed')]);
    }
    echo json_encode(['sucesso' => false, 'erro' => $message], JSON_UNESCAPED_UNICODE);
} finally {
    if ($conn instanceof mysqli) {
        $conn->close();
    }
}

function mp_map_images(mysqli $conn, int $obra): array
{
    $links = mp_rows($conn, "SELECT ai.imagem_id,a.id,a.nome,r.subtipo_id,s.nome AS pavimento
        FROM ambiente_imagens ai JOIN ambientes a ON a.id=ai.ambiente_id
        JOIN referencias_arquitetonicas r ON r.id=a.referencia_id
        JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=ai.imagem_id
        LEFT JOIN subtipo_imagem s ON s.id=r.subtipo_id
        WHERE r.obra_id=? AND i.obra_id=? ORDER BY s.nome,a.nome,a.id", 'ii', [$obra, $obra]);
    $byImage = [];
    foreach ($links as $link) {
        $byImage[(int)$link['imagem_id']][] = [
            'id' => (int)$link['id'],
            'nome' => $link['nome'],
            'pavimento' => $link['pavimento']
        ];
    }
    $images = mp_rows($conn, "SELECT i.idimagens_cliente_obra AS id,i.imagem_nome,
        (SELECT hi.imagem FROM historico_aprovacoes_imagens hi JOIN funcao_imagem fi ON fi.idfuncao_imagem=hi.funcao_imagem_id WHERE fi.imagem_id=i.idimagens_cliente_obra AND hi.imagem IS NOT NULL AND hi.imagem<>'' ORDER BY hi.data_envio DESC,hi.id DESC LIMIT 1) AS preview
        FROM imagens_cliente_obra i WHERE i.obra_id=? ORDER BY i.imagem_nome,i.idimagens_cliente_obra", 'i', [$obra]);
    foreach ($images as &$image) {
        $image['id'] = (int)$image['id'];
        $path = trim((string)$image['preview']);
        $image['preview_url'] = null;
        if (preg_match('~^https?://~i', $path) && filter_var($path, FILTER_VALIDATE_URL)) {
            $image['preview_url'] = $path;
        } elseif ($path !== '' && !str_contains($path, '..') && preg_match('~^(?:/?(?:flow/)?ImproovWeb/)?(?:uploads|review)/~i', $path)) {
            $image['preview_url'] = improov_app_base_path() . '/thumb.php?path=' . rawurlencode(ltrim(preg_replace('~^/?(?:flow/)?ImproovWeb/~i', '', $path), '/')) . '&w=450&q=85';
        }
        $image['ambientes'] = $byImage[$image['id']] ?? [];
        unset($image['preview']);
    }
    unset($image);
    return $images;
}
