<?php

// Pequeno endpoint para enfileirar uploads para processamento em background.
// Ele salva o arquivo enviado em `uploads/staging` e grava um arquivo .json com metadados.

// Captura qualquer output/warning solto antes de enviar o JSON
ob_start();
ini_set('display_errors', '0');
require_once __DIR__ . '/FlowReview/ws_notify.php';
require_once __DIR__ . '/FlowReview/pdf_approval_helpers.php';
require_once __DIR__ . '/config/secure_env.php';
if (isset($_SERVER['HTTP_X_FLOW_EF_REQUEST'])) {
    require_once __DIR__ . '/helpers/render_ef_upload_intake.php';
    flow_ef_upload_http();
}
require_once __DIR__ . '/helpers/janela_operacional_helper.php';
$_enqueue_errors = [];
$results = []; // inicializa cedo para o shutdown handler
set_error_handler(function ($errno, $errstr, $errfile, $errline) {
    global $_enqueue_errors;
    $_enqueue_errors[] = "[$errno] $errstr em " . basename($errfile) . ":$errline";
    return true;
});
// Captura erros fatais (E_ERROR, etc.) que matam o script antes do json_encode
register_shutdown_function(function () {
    global $_enqueue_errors;
    $error = error_get_last();
    if ($error && in_array($error['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
        $stray = ob_get_clean();
        header('Content-Type: application/json');
        echo json_encode([['status' => 'erro_fatal', '_debug' => [
            'fatal'       => $error['message'] . ' em ' . basename($error['file']) . ':' . $error['line'],
            'stray_output' => $stray,
            'php_errors'  => $_enqueue_errors,
        ]]]);
    }
});

header('Content-Type: application/json');
require_once __DIR__ . '/config/secure_env.php';

// CORS: permite origens confiáveis (inclui localhost para testes locais)
// Allowed origins list for stricter control
$allowedOrigins = [
    'https://improov.com.br',
    'https://improov.com.br/',
    'http://localhost',
    'http://127.0.0.1',
    'http://localhost:3000',
    'http://127.0.0.1:5500'
];
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
// Prefer echoing the exact Origin header when it's from our domain family (improov)
// This allows variations like https://improov (local dev host) while keeping control.
if (!empty($origin)) {
    $host = parse_url($origin, PHP_URL_HOST) ?: '';
    if (in_array($origin, $allowedOrigins, true) || stripos($host, 'improov') !== false) {
        header("Access-Control-Allow-Origin: $origin");
    } else {
        // fallback to primary origin
        header("Access-Control-Allow-Origin: https://improov.com.br");
    }
} else {
    header("Access-Control-Allow-Origin: https://improov.com.br");
}
// Indicate that response varies by Origin for caching proxies
header('Vary: Origin');
header("Access-Control-Allow-Methods: POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With");
header('Access-Control-Allow-Credentials: true');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// Verifica arquivo
if (!isset($_FILES['arquivo_final']) || empty($_FILES['arquivo_final']['name'])) {
    echo json_encode(['error' => 'Nenhum arquivo enviado']);
    exit;
}

$stagingDir = __DIR__ . '/uploads/staging';
if (!is_dir($stagingDir)) {
    mkdir($stagingDir, 0777, true);
}
// Garantir permissões amplas para que o serviço (systemd) consiga mover/excluir
@chmod($stagingDir, 0777);

// --- helpers: avoid race with worker claiming meta file ---
// If the worker already claimed `id.json` (renamed to `id.json.processing.*`),
// a later file_put_contents on the old path would recreate `id.json` and leave
// a dangling job that will fail with "Arquivo staged não encontrado".
function _resolve_current_meta_path(string $metaFile): string
{
    if (is_file($metaFile)) return $metaFile;
    $candidates = glob($metaFile . '.processing*') ?: [];
    if (empty($candidates)) return $metaFile;

    // pick the most recently modified processing file
    usort($candidates, function ($a, $b) {
        return (@filemtime($b) ?: 0) <=> (@filemtime($a) ?: 0);
    });
    return $candidates[0];
}

function _write_meta_safely(string $metaFile, array $meta): void
{
    $target = _resolve_current_meta_path($metaFile);
    @file_put_contents($target, json_encode($meta, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    // Ensure worker can rename/remove
    @chmod($target, 0666);
}

// Helpers necessários para montar nome_final como no uploadFinal.php
if (!function_exists('removerTodosAcentos')) {
    function removerTodosAcentos($str)
    {
        return preg_replace(
            ['/[áàãâä]/ui', '/[éèêë]/ui', '/[íìîï]/ui', '/[óòõôö]/ui', '/[úùûü]/ui', '/[ç]/ui'],
            ['a', 'e', 'i', 'o', 'u', 'c'],
            $str
        );
    }
}

if (!function_exists('sanitizeFilename_enqueue')) {
    function sanitizeFilename_enqueue($str)
    {
        $str = removerTodosAcentos($str);
        $str = str_replace(['°', 'º', 'ª'], 'o', $str);
        $trans = @iconv('UTF-8', 'ASCII//TRANSLIT', $str);
        if ($trans !== false) $str = $trans;
        $str = preg_replace('/[\/\\:\*\?"<>\|]/', '', $str);
        $str = preg_replace('/[\x00-\x1F\x7F]/u', '', $str);
        $str = preg_replace('/[^\w\s\.\-]/u', '', $str);
        $str = preg_replace('/\s+/', '_', $str);
        $str = trim($str, " ._-\t\n\r\0\x0B");
        if (strlen($str) > 120) $str = substr($str, 0, 120);
        if ($str === '') $str = 'unnamed';
        return $str;
    }
}

if (!function_exists('fix_mojibake_enqueue')) {
    function fix_mojibake_enqueue($s)
    {
        if (!is_string($s) || $s === '') return $s;
        // Detect double-encoding: UTF-8 bytes treated as Latin-1, re-sent as UTF-8.
        // Decode UTF-8 -> Latin-1 bytes; if result is still valid UTF-8, it was double-encoded.
        $decoded = mb_convert_encoding($s, 'ISO-8859-1', 'UTF-8');
        if ($decoded !== false && $decoded !== $s && mb_check_encoding($decoded, 'UTF-8')) {
            return $decoded;
        }
        // Fallback: convert raw Latin-1 to UTF-8 when string is not valid UTF-8
        if (!mb_check_encoding($s, 'UTF-8')) {
            $try = @iconv('ISO-8859-1', 'UTF-8//TRANSLIT', $s);
            if ($try !== false) return $try;
        }
        return $s;
    }
}

if (!function_exists('normalizeRevisaoUploadEnqueue')) {
    function normalizeRevisaoUploadEnqueue($value): ?string
    {
        if (is_array($value)) {
            $value = reset($value);
        }
        $v = strtoupper(trim((string)$value));
        if ($v === '' || $v === 'NULL' || $v === 'UNDEFINED' || $v === 'NAN') {
            return null;
        }
        // Accept any short alphanumeric revision/status code (e.g. R00, R01, EF, EP, EA)
        if (!preg_match('/^[A-Z][A-Z0-9]{1,3}$/', $v)) {
            return null;
        }
        return $v;
    }
}

if (!function_exists('normalizeTaskTypeUploadEnqueue')) {
    function normalizeTaskTypeUploadEnqueue($value): string
    {
        $raw = mb_strtolower(trim((string)$value), 'UTF-8');
        return $raw === 'animacao' ? 'animacao' : 'imagem';
    }
}

if (!function_exists('normalizeAnimationTypeUploadEnqueue')) {
    function normalizeAnimationTypeUploadEnqueue($value): ?string
    {
        $raw = mb_strtolower(trim((string)$value), 'UTF-8');
        if ($raw === '') {
            return null;
        }
        if (!in_array($raw, ['horizontal', 'vertical', 'reels'], true)) {
            return null;
        }
        return $raw;
    }
}

if (!function_exists('formatAnimationTypeUploadEnqueue')) {
    function formatAnimationTypeUploadEnqueue($value): string
    {
        $normalized = normalizeAnimationTypeUploadEnqueue($value);
        if ($normalized === null) {
            return '';
        }
        return ucfirst($normalized);
    }
}

if (!function_exists('sanitizeFolderSegmentUploadEnqueue')) {
    function sanitizeFolderSegmentUploadEnqueue($str)
    {
        $str = removerTodosAcentos((string)$str);
        $str = str_replace(['°', 'º', 'ª'], 'o', $str);
        $trans = @iconv('UTF-8', 'ASCII//TRANSLIT', $str);
        if ($trans !== false) {
            $str = $trans;
        }
        $str = preg_replace('/[\/\\:\*\?"<>\|]/', '', $str);
        $str = preg_replace('/[\x00-\x1F\x7F]/u', '', $str);
        $str = preg_replace('/\s+/', ' ', $str);
        return trim($str, " .-_\t\n\r\0\x0B");
    }
}

if (!function_exists('buildAnimationFolderNameUploadEnqueue')) {
    function buildAnimationFolderNameUploadEnqueue($nomeImagem, $tipoAnimacao): string
    {
        $nome = sanitizeFolderSegmentUploadEnqueue($nomeImagem);
        $tipo = formatAnimationTypeUploadEnqueue($tipoAnimacao);
        if ($nome === '') {
            $nome = 'Animacao';
        }
        if ($tipo === '') {
            return $nome;
        }
        return $nome . ' - ' . $tipo;
    }
}

if (!function_exists('resolveLogFileTypeUploadEnqueue')) {
    function resolveLogFileTypeUploadEnqueue($extension, string $taskType): string
    {
        $ext = strtoupper(trim((string)$extension, '. '));
        if ($ext === '') {
            return 'ARQUIVO';
        }
        if ($taskType === 'animacao') {
            return $ext;
        }
        return $ext === 'PDF' ? 'PDF' : 'IMG';
    }
}

if (!function_exists('resolveRevisaoFromDbUploadEnqueue')) {
    function resolveRevisaoFromDbUploadEnqueue(array $dataIdFuncoes): string
    {
        if (empty($dataIdFuncoes)) {
            return 'R00';
        }

        if (!isset($GLOBALS['conn'])) {
            @require_once __DIR__ . '/conexao.php';
        }
        if (!isset($GLOBALS['conn'])) {
            return 'R00';
        }

        $connLocal = $GLOBALS['conn'];
        $stmt = $connLocal->prepare("select si.nome_status as status_nome from status_imagem si join imagens_cliente_obra i on i.status_id = si.idstatus join funcao_imagem fi on fi.imagem_id = i.idimagens_cliente_obra where fi.idfuncao_imagem = ? LIMIT 1");
        if (!$stmt) {
            return 'R00';
        }

        foreach ($dataIdFuncoes as $fid) {
            $fidInt = (int)$fid;
            $stmt->bind_param('i', $fidInt);
            if (@$stmt->execute()) {
                $res = $stmt->get_result();
                $row = $res ? $res->fetch_assoc() : null;
                $rev = normalizeRevisaoUploadEnqueue($row['status_nome'] ?? null);
                if ($rev !== null) {
                    $stmt->close();
                    return $rev;
                }
            }
        }

        $stmt->close();
        return 'R00';
    }
}

$arquivos = $_FILES['arquivo_final'];
$total = is_array($arquivos['name']) ? count($arquivos['name']) : 1;
$results = [];
$_sftpTasks = []; // coletados aqui, executados após enviar a resposta HTTP

for ($i = 0; $i < $total; $i++) {
    $originalName = is_array($arquivos['name']) ? $arquivos['name'][$i] : $arquivos['name'];
    $tmpName = is_array($arquivos['tmp_name']) ? $arquivos['tmp_name'][$i] : $arquivos['tmp_name'];
    $error = is_array($arquivos['error']) ? $arquivos['error'][$i] : $arquivos['error'];

    if ($error !== UPLOAD_ERR_OK) {
        $results[] = ['arquivo' => $originalName, 'status' => 'erro_upload', 'code' => $error];
        continue;
    }

    $ext = pathinfo($originalName, PATHINFO_EXTENSION);
    // allow client-provided id so the browser can subscribe to progress before upload completes
    if (isset($_POST['client_id']) && preg_match('/^[A-Za-z0-9_\-\.]+$/', $_POST['client_id'])) {
        $id = $_POST['client_id'];
    } else {
        $id = uniqid('upl_', true);
    }
    $destFile = "$stagingDir/{$id}.{$ext}";

    if (!move_uploaded_file($tmpName, $destFile)) {
        $results[] = ['arquivo' => $originalName, 'status' => 'erro_move'];
        continue;
    }
    // Ajusta permissões do arquivo para evitar problemas de remoção pelo serviço
    @chmod($destFile, 0666);

    // coleta metadados do POST
    $tipo_tarefa = normalizeTaskTypeUploadEnqueue($_POST['tipo_tarefa'] ?? null);
    $funcao_animacao_id = isset($_POST['funcao_animacao_id']) ? (int)$_POST['funcao_animacao_id'] : 0;
    $animacao_id = isset($_POST['animacao_id']) ? (int)$_POST['animacao_id'] : 0;
    $tipo_animacao = normalizeAnimationTypeUploadEnqueue($_POST['tipo_animacao'] ?? null);
    $nome_imagem_original = trim((string)($_POST['nome_imagem_original'] ?? ($_POST['nome_imagem'] ?? '')));
    $caminho_base_upload = trim((string)($_POST['caminho_base_upload'] ?? ''));
    $meta = [];
    $meta['original_name'] = $originalName;
    $meta['staged_path'] = $destFile;
    $meta['id'] = $id;
    $meta['uploaded_at'] = date('c');
    $meta['post'] = $_POST;
    $meta['pdf_approval_deferred'] = pdf_approval_is_deferred_pdf($_POST['nome_funcao'] ?? '', $ext);
    $meta['tipo_tarefa'] = $tipo_tarefa;
    $meta['funcao_animacao_id'] = $tipo_tarefa === 'animacao' && $funcao_animacao_id > 0 ? $funcao_animacao_id : null;
    $meta['animacao_id'] = $tipo_tarefa === 'animacao' && $animacao_id > 0 ? $animacao_id : null;
    $meta['tipo_animacao'] = $tipo_tarefa === 'animacao' ? $tipo_animacao : null;
    $meta['nome_imagem_original'] = $nome_imagem_original;
    $meta['caminho_base_upload'] = $tipo_tarefa === 'animacao'
        ? ($caminho_base_upload !== '' ? $caminho_base_upload : '04.Finalizacao/Anima')
        : null;
    $meta['nome_pasta_animacao'] = $tipo_tarefa === 'animacao'
        ? buildAnimationFolderNameUploadEnqueue($nome_imagem_original, $tipo_animacao)
        : null;
    // dataIdFuncoes pode estar serializado como JSON ou string
    if (isset($_POST['dataIdFuncoes'])) {
        $raw = $_POST['dataIdFuncoes'];
        $decoded = json_decode($raw, true);
        $meta['dataIdFuncoes'] = is_array($decoded) ? $decoded : [$raw];
    } else {
        $meta['dataIdFuncoes'] = [];
    }

    $metaFile = "$stagingDir/{$id}.json";
    _write_meta_safely($metaFile, $meta);

    // Insert initial log row into arquivo_log with status 'enfileirado' (use existing table schema)
    try {
        require_once __DIR__ . '/conexao.php';
        pdf_approval_ensure_schema($conn);
        $colaborador_id = isset($_POST['idcolaborador']) ? (int)$_POST['idcolaborador'] : null;
        $tipo = resolveLogFileTypeUploadEnqueue($ext, $tipo_tarefa);
        $status = 'enfileirado';
        $tamanho = is_array($arquivos['size']) ? ($arquivos['size'][$i] ?? 0) : $arquivos['size'];

        // If dataIdFuncoes provided, insert one row per funcao_imagem_id; else insert with NULL funcao_imagem_id
        $dataIdFuncoes = [];
        if (isset($_POST['dataIdFuncoes'])) {
            $rawF = $_POST['dataIdFuncoes'];
            $decF = json_decode($rawF, true);
            if (is_array($decF)) $dataIdFuncoes = $decF;
            else if (!empty($rawF)) $dataIdFuncoes = [$rawF];
        }

        $logIds = [];
        if ($tipo_tarefa === 'animacao') {
            $stmt = $conn->prepare("INSERT INTO arquivo_log (funcao_imagem_id, tipo_tarefa, funcao_animacao_id, caminho, nome_arquivo, tamanho, tipo, colaborador_id, status) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)");
            if ($stmt) {
                $stmt->bind_param('sissisis', $tipo_tarefa, $funcao_animacao_id, $destFile, $originalName, $tamanho, $tipo, $colaborador_id, $status);
                $stmt->execute();
                $logIds[] = $stmt->insert_id;
                $stmt->close();
            }
        } elseif (!empty($dataIdFuncoes)) {
            $stmt = $conn->prepare("INSERT INTO arquivo_log (funcao_imagem_id, tipo_tarefa, funcao_animacao_id, caminho, nome_arquivo, tamanho, tipo, colaborador_id, status) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)");
            if ($stmt) {
                foreach ($dataIdFuncoes as $fid) {
                    $fidInt = (int)$fid;
                    $stmt->bind_param('isssisis', $fidInt, $tipo_tarefa, $destFile, $originalName, $tamanho, $tipo, $colaborador_id, $status);
                    $stmt->execute();
                    $logIds[] = $stmt->insert_id;
                }
                $stmt->close();
            }
        } else {
            $stmt = $conn->prepare("INSERT INTO arquivo_log (funcao_imagem_id, tipo_tarefa, funcao_animacao_id, caminho, nome_arquivo, tamanho, tipo, colaborador_id, status) VALUES (NULL, ?, NULL, ?, ?, ?, ?, ?, ?)");
            if ($stmt) {
                $stmt->bind_param('sssisis', $tipo_tarefa, $destFile, $originalName, $tamanho, $tipo, $colaborador_id, $status);
                $stmt->execute();
                $logIds[] = $stmt->insert_id;
                $stmt->close();
            }
        }

        if (!empty($logIds)) {
            $meta['log_ids'] = $logIds;
            _write_meta_safely($metaFile, $meta);
        }
    } catch (\Throwable $e) {
        $_enqueue_errors[] = 'DB-log: ' . $e->getMessage();
        // ignore DB failures at enqueue to avoid blocking; worker will try again
    }

    // Replicar regras de uploadFinal.php: se for PDF, registrar em funcao_imagem_pdf; e
    // se a função for Caderno/Filtro de assets, colocar status 'Em aprovação' nas funções.
    try {
        require_once __DIR__ . '/conexao.php';
        // Coletar campos do POST para montar nome_final
        $nome_funcao = $_POST['nome_funcao'] ?? '';
        $numeroImagem = $_POST['numeroImagem'] ?? '';
        $nomenclatura = $_POST['nomenclatura'] ?? '';
        $primeiraPalavra = $_POST['primeiraPalavra'] ?? '';
        $nome_imagem = $_POST['nome_imagem'] ?? '';

        // fix mojibake from client browsers that post Latin1 bytes
        $nome_funcao = fix_mojibake_enqueue($nome_funcao);
        $nome_imagem = fix_mojibake_enqueue($nome_imagem);
        $nomenclatura = fix_mojibake_enqueue($nomenclatura);
        $primeiraPalavra = fix_mojibake_enqueue($primeiraPalavra);
        $extLower = strtolower($ext);

        // dataIdFuncoes pode estar enviado como JSON ou string única
        $dataIdFuncoes = [];
        if (isset($_POST['dataIdFuncoes'])) {
            $raw = $_POST['dataIdFuncoes'];
            $dec = json_decode($raw, true);
            if (is_array($dec)) $dataIdFuncoes = $dec;
            else if (!empty($raw)) $dataIdFuncoes = [$raw];
        }

        // 1) Se PDF: inserir em funcao_imagem_pdf (usando o mesmo nome_final calculado pelo servidor)
        if ($tipo_tarefa !== 'animacao' && $extLower === 'pdf' && !empty($dataIdFuncoes)) {
            $tipoCalc = 'PDF';
            $semAcento = removerTodosAcentos($nome_funcao);
            $processo = strtoupper(mb_substr($semAcento, 0, 3, 'UTF-8'));
            // Normalizar componentes para remover acentos e outros símbolos no nome do arquivo
            $nomenclatura_clean = sanitizeFilename_enqueue($nomenclatura);
            $primeiraPalavra_clean = sanitizeFilename_enqueue($primeiraPalavra);
            $nome_imagem_clean = sanitizeFilename_enqueue($nome_imagem);
            $nome_base = "{$numeroImagem}.{$nomenclatura_clean}-{$primeiraPalavra_clean}-{$tipoCalc}-{$processo}";
            $revisao = resolveRevisaoFromDbUploadEnqueue($dataIdFuncoes);
            // Pós-Produção usa o nome_imagem_revisao.pdf; as demais usam nome_base_revisao.ext.
            $funcao_normalizada = mb_strtolower($nome_funcao, 'UTF-8');
            if ($funcao_normalizada === 'pós-produção' || $funcao_normalizada === 'pos-producao') {
                $nome_final_pdf = "{$nome_imagem_clean}_{$revisao}.{$extLower}";
            } else {
                $nome_final_pdf = "{$nome_base}-{$revisao}.{$extLower}";
            }

            foreach ($dataIdFuncoes as $fid) {
                $fidInt = (int)$fid;
                $stmt = $conn->prepare("INSERT INTO funcao_imagem_pdf (funcao_imagem_id, nome_pdf) VALUES (?, ?) ON DUPLICATE KEY UPDATE nome_pdf = VALUES(nome_pdf)");
                if ($stmt) {
                    $stmt->bind_param('is', $fidInt, $nome_final_pdf);
                    @$stmt->execute();
                    $stmt->close();
                }
            }
        }

        // 2) Se função for Caderno/Filtro de assets: colocar em aprovação
        if ($tipo_tarefa !== 'animacao' && !empty($dataIdFuncoes) && pdf_approval_is_deferred_function($nome_funcao)) {
            foreach ($dataIdFuncoes as $fidIndex => $fid) {
                $fidInt = (int)$fid;
                $pdfEmAprovacao = $extLower === 'pdf';
                $stmt = $conn->prepare(
                    $pdfEmAprovacao
                        ? "UPDATE funcao_imagem SET status = 'Em aprovação', requires_file_upload = 0, file_uploaded_at = NOW() WHERE idfuncao_imagem = ?"
                        : "UPDATE funcao_imagem SET status = 'Em aprovação', requires_file_upload = 1, file_uploaded_at = NULL WHERE idfuncao_imagem = ?"
                );
                if ($stmt) {
                    $stmt->bind_param('i', $fidInt);
                    if (@$stmt->execute()) {
                        flow_janela_sincronizar_envio_aprovacao(
                            $conn,
                            $fidInt,
                            isset($colaborador_id) ? (int) $colaborador_id : null,
                            isset($_SESSION['idusuario']) ? (int) $_SESSION['idusuario'] : null
                        );
                        $arquivoLogId = isset($logIds[$fidIndex]) ? (int)$logIds[$fidIndex] : null;
                        $historicoPdfId = null;
                        if ($extLower === 'pdf' && $arquivoLogId > 0) {
                            $historicoPdfId = pdf_approval_link_history(
                                $conn,
                                $fidInt,
                                $arquivoLogId,
                                isset($colaborador_id) ? (int)$colaborador_id : null
                            );
                            pdf_approval_link_status_log($conn, $fidInt, $arquivoLogId);
                        }
                        notifyFlowReviewUpdate($conn, 'media.created', [
                            'funcao_imagem_id' => $fidInt,
                            'arquivo_log_id' => $arquivoLogId,
                            'historico_aprovacao_id' => $historicoPdfId,
                            'versao' => $revisao ?? null,
                            'media_count' => 1,
                            'actor_id' => $colaborador_id ?? null,
                            'upload_id' => $id,
                        ]);
                    }
                    $stmt->close();
                }
            }
        }
    } catch (\Throwable $e) {
        $_enqueue_errors[] = 'DB-rules: ' . $e->getMessage();
        // não bloquear enqueue por erro de DB aqui
    }

    // Publish initial status to Redis (if Predis available)
    try {
        if (file_exists(__DIR__ . '/vendor/autoload.php')) {
            require_once __DIR__ . '/vendor/autoload.php';
        }
        if (class_exists('\Predis\Client')) {
            $redis = new \Predis\Client();
            $ch = "upload_progress:{$id}";
            $payload = json_encode(['id' => $id, 'status' => 'queued', 'progress' => 0, 'message' => 'Enfileirado no servidor']);
            $redis->publish($ch, $payload);
            // also set a key so WS can read latest state
            $redis->setex("upload_status:{$id}", 3600, $payload);
        }
    } catch (\Throwable $e) {
        $_enqueue_errors[] = 'Redis: ' . $e->getMessage();
        // ignore Redis failures here - enqueue still works
    }

    // ── SFTP ao VPS: coletado agora, executado em background após resposta HTTP ──
    // (bloco de transferência movido para fora do loop para não bloquear a resposta)
    if (DIRECTORY_SEPARATOR === '\\') {
        $_sftpTasks[] = [
            'destFile' => $destFile,
            'metaFile' => $metaFile,
            'meta'     => $meta,
            'id'       => $id,
        ];
    }

    $results[] = ['arquivo' => $originalName, 'status' => 'enfileirado', 'id' => $id, 'meta' => $metaFile];
}

// ── Envia a resposta HTTP imediatamente (browser não espera o SFTP) ─────────────
$_stray = trim(ob_get_clean());
restore_error_handler();

if (!empty($_enqueue_errors) || !empty($_stray)) {
    $debugInfo = [];
    if (!empty($_enqueue_errors)) $debugInfo['php_errors'] = $_enqueue_errors;
    if (!empty($_stray))         $debugInfo['stray_output'] = $_stray;
    foreach ($results as &$_r) {
        $_r['_debug'] = $debugInfo;
    }
    unset($_r);
    if (empty($results)) {
        $results[] = ['status' => 'erro_interno', '_debug' => $debugInfo];
    }
}

$_responseJson = json_encode($results);
header('Content-Length: ' . strlen($_responseJson));
header('Connection: close');
echo $_responseJson;
@ob_end_flush();
@flush();

// ── Background: SFTP ao VPS + spawn do worker (browser já recebeu a resposta) ───
@ignore_user_abort(true);
@set_time_limit(300);

if (!empty($_sftpTasks)) {
    try {
        if (!class_exists('\phpseclib3\Net\SFTP') && file_exists(__DIR__ . '/vendor/autoload.php')) {
            require_once __DIR__ . '/vendor/autoload.php';
        }
        $vpsCfg  = improov_sftp_config('IMPROOV_VPS_SFTP');
        $vpsBase = rtrim((string)improov_env('IMPROOV_VPS_SFTP_REMOTE_PATH'), '/');
        if ($vpsBase === '') throw new RuntimeException('IMPROOV_VPS_SFTP_REMOTE_PATH não definido');
        $vpsStaging = $vpsBase . '/uploads/staging';

        $vsftp = new \phpseclib3\Net\SFTP($vpsCfg['host'], $vpsCfg['port']);
        if (!$vsftp->login($vpsCfg['user'], $vpsCfg['pass'])) {
            throw new RuntimeException('SFTP VPS: falha no login');
        }
        if (!$vsftp->is_dir($vpsStaging)) {
            $vsftp->mkdir($vpsStaging, -1, true);
        }

        foreach ($_sftpTasks as $_task) {
            try {
                $remoteFile = $vpsStaging . '/' . basename($_task['destFile']);
                if (!$vsftp->put($remoteFile, $_task['destFile'], \phpseclib3\Net\SFTP::SOURCE_LOCAL_FILE)) {
                    throw new RuntimeException('Falha ao enviar: ' . basename($_task['destFile']));
                }
                $_task['meta']['staged_path'] = $remoteFile;
                _write_meta_safely($_task['metaFile'], $_task['meta']);

                $remoteMeta = $vpsStaging . '/' . basename($_task['metaFile']);
                $vsftp->put($remoteMeta, json_encode($_task['meta'], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));

                @unlink($_task['destFile']);
                @unlink($_task['metaFile']);
            } catch (\Throwable $e) {
                error_log('[upload_enqueue] SFTP task falhou: ' . $e->getMessage());
                // arquivos locais preservados como fallback para o worker local
            }
        }
    } catch (\Throwable $e) {
        error_log('[upload_enqueue] SFTP VPS init falhou: ' . $e->getMessage());
    }
}

// Inicia o worker local em background (Windows/XAMPP).
// O worker processa qualquer .json que sobrou localmente (fallback ou sem VPS).
$_workerScript = __DIR__ . '/scripts/upload_worker.php';
if (is_file($_workerScript) && DIRECTORY_SEPARATOR === '\\') {
    $_activeJobs = glob($stagingDir . '/*.json.processing*') ?: [];
    if (empty($_activeJobs)) {
        $phpBin = PHP_BINARY ?: 'php';
        $cmd = 'start /B "" ' . escapeshellarg($phpBin) . ' ' . escapeshellarg($_workerScript);
        pclose(popen($cmd, 'r'));
    }
}
