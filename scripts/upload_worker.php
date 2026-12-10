<?php
require_once __DIR__ . '/../helpers/render_finalidade_helper.php';
// Isolated tests load the actual transfer/finalization functions without starting a worker.
if (PHP_SAPI === 'cli' && defined('FLOW_UPLOAD_WORKER_LIBRARY')) return;

// CLI worker: processa arquivos em uploads/staging e os envia via SFTP ao NAS.
// Uso: php scripts/upload_worker.php

require __DIR__ . '/../vendor/autoload.php';
require __DIR__ . '/../conexao.php';
require_once __DIR__ . '/../config/secure_env.php';
require_once __DIR__ . '/../FlowReview/pdf_approval_helpers.php';
require_once __DIR__ . '/../helpers/render_ef_complementos_helper.php';

use phpseclib3\Net\SFTP;
use phpseclib3\Exception\UnableToConnectException;
use Predis\Client as PredisClient;

$baseDir = __DIR__ . '/../uploads/staging';
$processedDir = __DIR__ . '/../uploads/sent';
$failedDir = __DIR__ . '/../uploads/failed';
$approvalDir = __DIR__ . '/../uploads/aprovacao_pdf';
$pdfPreviewDir = __DIR__ . '/../uploads/pdf_thumbs';

if (!is_dir($processedDir)) {
    mkdir($processedDir, 0777, true);
}
if (!is_dir($failedDir)) {
    mkdir($failedDir, 0777, true);
}
if (!is_dir($approvalDir)) {
    mkdir($approvalDir, 0777, true);
}
if (!is_dir($pdfPreviewDir)) {
    mkdir($pdfPreviewDir, 0777, true);
}
pdf_approval_ensure_schema($conn);

// Config SFTP
try {
    $sftpCfg = improov_sftp_config();
} catch (RuntimeException $e) {
    worker_log('Configuração SFTP ausente no ambiente.', 'ERROR');
    exit(1);
}
$ftp_user = $sftpCfg['user'];
$ftp_pass = $sftpCfg['pass'];
$ftp_host = $sftpCfg['host'];
$ftp_port = $sftpCfg['port'];

// Slack webhook URL: set in environment `SLACK_WEBHOOK_URL`
// Example: setx SLACK_WEBHOOK_URL "https://hooks.slack.com/services/..../..../.."

function worker_log(string $message, string $level = 'INFO'): void
{
    $ts = date('Y-m-d H:i:s');
    $line = "[{$ts}] [{$level}] {$message}";
    echo $line . "\n\n";
    error_log('[upload_worker] ' . $line);
}

function resolve_pdf_renderer_worker(): ?string
{
    $configured = trim((string)improov_env('PDFTOPPM_PATH', ''));
    $candidates = [];
    $configuredIsWindowsBinary = DIRECTORY_SEPARATOR !== '\\'
        && (preg_match('/\.exe$/i', $configured) || strpos($configured, '\\') !== false);
    if ($configured !== '' && !$configuredIsWindowsBinary) {
        $candidates[] = $configured;
    }

    // The portable development install lives in the repository. Production can
    // point PDFTOPPM_PATH to a system installation instead. Never consider
    // the Windows .exe bundle when the worker is running on Linux.
    if (DIRECTORY_SEPARATOR === '\\') {
        $bundled = glob(__DIR__ . '/../tools/poppler/*/Library/bin/pdftoppm.exe') ?: [];
        foreach ($bundled as $candidate) {
            $candidates[] = $candidate;
        }
    }

    $candidates[] = 'pdftoppm';
    foreach ($candidates as $candidate) {
        if ($candidate === 'pdftoppm') {
            if (!function_exists('exec')) {
                error_log('[upload_worker] PDF preview: exec() está desabilitado no PHP CLI.');
                return null;
            }
            $whereOutput = [];
            $whereCode = 1;
            $lookupCommand = DIRECTORY_SEPARATOR === '\\'
                ? 'where.exe pdftoppm 2>NUL'
                : 'command -v pdftoppm 2>/dev/null';
            @exec($lookupCommand, $whereOutput, $whereCode);
            if ($whereCode === 0 && !empty($whereOutput[0])) {
                return trim((string)$whereOutput[0]);
            }
            continue;
        }
        if (is_file($candidate)) {
            return $candidate;
        }
    }

    return null;
}

function generate_pdf_preview_worker(string $pdfPath, array &$meta, string $jobId, string $previewDir): ?string
{
    if (!is_file($pdfPath) || !is_readable($pdfPath)) {
        error_log('[upload_worker] PDF preview: arquivo de origem indisponível: ' . $pdfPath);
        return null;
    }
    if (!function_exists('exec')) {
        error_log('[upload_worker] PDF preview: exec() está desabilitado no PHP CLI.');
        return null;
    }

    $safeJobId = preg_replace('/[^A-Za-z0-9_.-]/', '_', $jobId);
    $previewName = 'pdf_' . ($safeJobId !== '' ? $safeJobId : sha1($pdfPath)) . '.jpg';
    $previewPath = rtrim($previewDir, '/\\') . DIRECTORY_SEPARATOR . $previewName;
    $previewRelativePath = 'uploads/pdf_thumbs/' . $previewName;

    if (!is_file($previewPath) || (int)@filesize($previewPath) < 100) {
        $renderer = resolve_pdf_renderer_worker();
        if ($renderer === null) {
            error_log('[upload_worker] PDF preview: pdftoppm não encontrado; defina PDFTOPPM_PATH.');
            return null;
        }
        if (!is_dir($previewDir) && !@mkdir($previewDir, 0777, true) && !is_dir($previewDir)) {
            error_log('[upload_worker] PDF preview: não foi possível criar o diretório ' . $previewDir);
            return null;
        }

        $prefixPath = substr($previewPath, 0, -4);
        $command = escapeshellarg($renderer)
            . ' -f 1 -l 1 -singlefile -jpeg -r 144 -scale-to 1200 '
            . escapeshellarg($pdfPath) . ' ' . escapeshellarg($prefixPath) . ' 2>&1';
        error_log('[upload_worker] PDF preview: renderizando com ' . $renderer . ' para ' . $previewPath);
        $output = [];
        $exitCode = 1;
        @exec($command, $output, $exitCode);
        if ($exitCode !== 0 || !is_file($previewPath) || (int)@filesize($previewPath) < 100) {
            error_log('[upload_worker] PDF preview: falha ao renderizar ' . $pdfPath . ' (' . implode(' ', $output) . ')');
            @unlink($previewPath);
            return null;
        }
        error_log('[upload_worker] PDF preview: arquivo criado, bytes=' . (int)@filesize($previewPath));
    }

    $meta['pdf_preview_path'] = $previewRelativePath;
    $meta['pdf_preview_generated_at'] = date('c');
    return $previewRelativePath;
}

function append_failed_log(string $failedDir, string $processingMeta, string $message): void
{
    $ts = date('c');
    $line = "[{$ts}] {$message}\n\n";
    @file_put_contents($failedDir . '/' . basename($processingMeta) . '.err', $line, FILE_APPEND);
}


function enviarArquivoSFTP($host, $usuario, $senha, $arquivoLocal, $arquivoRemoto, $porta = 2222, callable $onProgress = null)
{
    if (!file_exists($arquivoLocal)) {
        return [false, "Arquivo local não encontrado: $arquivoLocal"];
    }

    try {
        $sftp = new SFTP($host, $porta);
        if (!$sftp->login($usuario, $senha)) {
            return [false, "Falha na autenticação SFTP."];
        }

        $diretorio = dirname($arquivoRemoto);
        if (!$sftp->is_dir($diretorio)) {
            return [false, "Diretório remoto não existe: $diretorio"];
        }

        // Use SOURCE_CALLBACK so we read the file in our own loop and can report real progress.
        // phpseclib3 does not expose fopen/fwrite/fclose on the SFTP object, so streaming that
        // way never works. SOURCE_CALLBACK is the reliable way to get per-chunk callbacks.
        $totalSize = (int) filesize($arquivoLocal);
        $localHandle = @fopen($arquivoLocal, 'rb');
        if (!$localHandle) {
            return [false, 'Erro ao abrir arquivo local para leitura.'];
        }

        $sent = 0;
        if ($onProgress && $totalSize > 0) {
            try {
                $onProgress(0, $totalSize);
            } catch (Exception $e) {
            }
        }

        $result = $sftp->put(
            $arquivoRemoto,
            function ($chunkLen) use ($localHandle, $totalSize, $onProgress, &$sent) {
                $data = fread($localHandle, max(1, $chunkLen));
                if ($data === false || strlen($data) === 0) {
                    return null;
                } // EOF
                $sent += strlen($data);
                if ($onProgress && $totalSize > 0) {
                    try {
                        $onProgress($sent, $totalSize);
                    } catch (Exception $e) {
                    }
                }
                return $data;
            },
            SFTP::SOURCE_CALLBACK
        );

        fclose($localHandle);

        if ($result) {
            // Verify remote file size to catch silent partial transfers
            $remoteStat = @$sftp->stat($arquivoRemoto);
            $remoteSize = is_array($remoteStat) ? (int)($remoteStat['size'] ?? -1) : -1;
            if ($totalSize > 0 && $remoteSize !== $totalSize) {
                return [false, "Upload incompleto: local={$totalSize} bytes, remoto={$remoteSize} bytes"];
            }
            if ($onProgress) {
                try {
                    $onProgress($totalSize, $totalSize);
                } catch (Exception $e) {
                }
            }
            return [true, 'OK'];
        }
        return [false, 'Erro ao enviar o arquivo via SFTP.'];
    } catch (UnableToConnectException $e) {
        return [false, 'Erro ao conectar SFTP: ' . $e->getMessage()];
    } catch (Exception $e) {
        return [false, 'Exceção: ' . $e->getMessage()];
    }
}

// Helpers para sanitização e criação de diretórios remotos
function removerTodosAcentos_worker($str)
{
    return preg_replace(
        ['/[áàãâä]/ui', '/[éèêë]/ui', '/[íìîï]/ui', '/[óòõôö]/ui', '/[úùûü]/ui', '/[ç]/ui'],
        ['a', 'e', 'i', 'o', 'u', 'c'],
        $str
    );
}

function sanitizeFilename_worker($str)
{
    $str = removerTodosAcentos_worker($str);
    // normalize common problematic symbols (degree, ordinal indicators)
    $str = str_replace(['°', 'º', 'ª'], 'o', $str);

    // try transliteration to ASCII to avoid non-ASCII characters that may
    // cause SMB/Windows to create short (8.3) names when viewed via Z:\\.
    $trans = @iconv('UTF-8', 'ASCII//TRANSLIT', $str);
    if ($trans !== false) {
        $str = $trans;
    }

    // remove characters invalid for filenames and keep a small safe set
    $str = preg_replace('/[\/\\:\*\?"<>\|]/', '', $str);
    // remove other non-printable/control chars
    $str = preg_replace('/[\x00-\x1F\x7F]/u', '', $str);
    // allow letters, numbers, dot, dash, underscore and spaces (we'll normalize spaces)
    $str = preg_replace('/[^\w\s\.\-]/u', '', $str);
    // collapse whitespace to single underscore
    $str = preg_replace('/\s+/', '_', $str);
    // trim leading/trailing dots/underscores/dashes/spaces
    $str = trim($str, " ._-\t\n\r\0\x0B");
    // limit length to avoid issues on some filesystems/clients
    if (strlen($str) > 120) {
        $str = substr($str, 0, 120);
    }
    if ($str === '') {
        $str = 'unnamed';
    }
    return $str;
}

function sanitizeFolderSegment_worker($str)
{
    $str = removerTodosAcentos_worker($str);
    $str = str_replace(['°', 'º', 'ª'], 'o', $str);
    $trans = @iconv('UTF-8', 'ASCII//TRANSLIT', $str);
    if ($trans !== false) {
        $str = $trans;
    }
    $str = preg_replace('/[\/\\:\*\?"<>\|]/', '', $str);
    $str = preg_replace('/[\x00-\x1F\x7F]/u', '', $str);
    $str = preg_replace('/\s+/', ' ', $str);
    $str = trim($str, " .-_\t\n\r\0\x0B");
    if (strlen($str) > 160) {
        $str = substr($str, 0, 160);
    }
    if ($str === '') {
        $str = 'unnamed';
    }
    return $str;
}

function normalize_task_type_worker($value): string
{
    $raw = mb_strtolower(trim((string)$value), 'UTF-8');
    return $raw === 'animacao' ? 'animacao' : 'imagem';
}

function normalize_animation_type_worker($value): ?string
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

function format_animation_type_worker($value): string
{
    $normalized = normalize_animation_type_worker($value);
    if ($normalized === null) {
        return '';
    }
    return ucfirst($normalized);
}

function resolve_log_file_type_worker(string $extension, string $taskType = 'imagem'): string
{
    $ext = strtoupper(trim($extension, '. '));
    if ($ext === '') {
        return 'ARQUIVO';
    }
    if ($taskType === 'animacao') {
        return $ext;
    }
    return $ext === 'PDF' ? 'PDF' : 'IMG';
}

function build_animation_folder_name_worker(string $nomeImagem, ?string $tipoAnimacao): string
{
    $nomeBase = sanitizeFolderSegment_worker($nomeImagem);
    $tipoLabel = format_animation_type_worker($tipoAnimacao);
    if ($tipoLabel === '') {
        return $nomeBase;
    }
    return $nomeBase;
}

function build_animation_file_name_worker(string $numeroImagem, string $nomenclatura, ?string $tipoAnimacao, string $extension, string $nomeFuncao): string
{
    $numero = trim($numeroImagem) !== '' ? trim($numeroImagem) : '0';
    $nomenclaturaSafe = sanitizeFilename_worker($nomenclatura);
    $tipoAnimLabel = sanitizeFilename_worker(format_animation_type_worker($tipoAnimacao) ?: 'Animacao');
    $tipoArquivoLabel = sanitizeFilename_worker(strtoupper(trim($extension, '. ')) ?: 'ARQUIVO');
    $nomeFuncaoSafe = sanitizeFilename_worker($nomeFuncao);
    $ext = strtolower(trim($extension, '. '));
    return "{$numero}.{$nomenclaturaSafe}-{$tipoAnimLabel}-{$tipoArquivoLabel}-{$nomeFuncaoSafe}.{$ext}";
}

function ensure_remote_dir_recursive(SFTP $sftp, string $dir): bool
{
    $dir = rtrim($dir, '/');
    if ($sftp->is_dir($dir)) {
        return true;
    }
    $parts = explode('/', ltrim($dir, '/'));
    $path = '';
    foreach ($parts as $p) {
        if ($p === '') {
            continue;
        }
        $path .= '/' . $p;
        if (!$sftp->is_dir($path)) {
            if (!$sftp->mkdir($path)) {
                return false;
            }
        }
    }
    return $sftp->is_dir($dir);
}

// Resolve hostname up front and provide a safe connector that won't fatal on DNS
function resolve_hostname_safe(string $host): ?string
{
    // If host is already a valid IP, use it directly.
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        return $host;
    }
    $ip = @gethostbyname($host);
    if (!$ip || $ip === $host) {
        error_log("[upload_worker] DNS resolution failed for host: {$host}");
        return null;
    }
    return $ip;
}

function sftp_connect_safe(string $host, int $port, string $user, string $pass, ?string &$error = null): ?SFTP
{
    $error = null;
    $ip = resolve_hostname_safe($host);
    if ($ip === null) {
        $error = 'Falha ao resolver host SFTP';
        return null;
    }
    try {
        $sftp = new SFTP($ip, $port);
        if (!$sftp->login($user, $pass)) {
            error_log('[upload_worker] SFTP login failed');
            $error = 'Falha no login SFTP';
            return null;
        }
        return $sftp;
    } catch (UnableToConnectException $e) {
        error_log('[upload_worker] SFTP connect error: ' . $e->getMessage());
        $error = 'Falha de conexão SFTP: ' . $e->getMessage();
        return null;
    } catch (Exception $e) {
        error_log('[upload_worker] SFTP generic error: ' . $e->getMessage());
        $error = 'Erro SFTP: ' . $e->getMessage();
        return null;
    }
}

function normalize_nomenclatura_worker(string $value): string
{
    $value = trim($value);
    // remove control chars and non-breaking spaces that may come from form copy/paste
    $value = str_replace("\xC2\xA0", ' ', $value);
    $value = preg_replace('/[\x00-\x1F\x7F]/u', '', $value);
    return trim($value);
}

function normalize_revisao_worker($value): ?string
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

// Corrige double-encoding: string UTF-8 cujos bytes foram interpretados como Latin-1
// e depois reenviados como UTF-8 (ex: "FinalizaÃ§Ã£o" -> "Finalização").
function fix_mojibake_worker($s)
{
    if (!is_string($s) || $s === '') {
        return $s;
    }
    // Strategy: decode UTF-8 -> Latin-1 bytes; if the result is itself valid UTF-8
    // (and not pure ASCII, which would be a no-op anyway), the original was double-encoded.
    $decoded = mb_convert_encoding($s, 'ISO-8859-1', 'UTF-8');
    if ($decoded !== false && $decoded !== $s && mb_check_encoding($decoded, 'UTF-8')) {
        return $decoded;
    }
    // Fallback: try to convert raw Latin-1 bytes to UTF-8 when string is not valid UTF-8
    if (!mb_check_encoding($s, 'UTF-8')) {
        $try = @iconv('ISO-8859-1', 'UTF-8//TRANSLIT', $s);
        if ($try !== false) {
            return $try;
        }
    }
    return $s;
}

function resolve_revisao_from_db_worker(array $dataIdFuncoes): ?string
{
    global $conn;
    if (empty($dataIdFuncoes)) {
        return null;
    }

    if (function_exists('ensure_db_connection_local')) {
        ensure_db_connection_local();
    }
    if (!isset($conn)) {
        return null;
    }

    $stmt = $conn->prepare("select si.nome_status as status_nome from status_imagem si join imagens_cliente_obra i on i.status_id = si.idstatus join funcao_imagem fi on fi.imagem_id = i.idimagens_cliente_obra where fi.idfuncao_imagem = ? LIMIT 1");
    if (!$stmt) {
        return null;
    }

    foreach ($dataIdFuncoes as $fid) {
        $fidInt = (int)$fid;
        $stmt->bind_param('i', $fidInt);
        if (@$stmt->execute()) {
            $res = $stmt->get_result();
            $row = $res ? $res->fetch_assoc() : null;
            $dbRevisao = normalize_revisao_worker($row['status_nome'] ?? null);
            if ($dbRevisao !== null) {
                $stmt->close();
                return $dbRevisao;
            }
        }
    }

    $stmt->close();
    return null;
}

function resolve_revisao_worker(array $dataIdFuncoes): string
{
    $fromDb = resolve_revisao_from_db_worker($dataIdFuncoes);
    if ($fromDb !== null) {
        return $fromDb;
    }
    return 'R00';
}

// Converte caminho do NAS Linux para caminho acessível no Windows (Z:\)
function to_windows_access_path(string $path): string
{
    // troca prefixo /mnt/clientes por Z:\
    $out = preg_replace('#^/mnt/clientes#i', 'Z:', $path);
    // normaliza barras para backslashes
    $out = str_replace('/', '\\', $out);
    // remove possíveis duplicidades de backslash
    $out = preg_replace('/\\{2,}/', '\\', $out);
    return $out;
}

// Função auxiliar: mapear função -> pasta (mesma lógica simplificada de uploadFinal.php)
function mapFuncaoParaPasta($nome_funcao)
{
    $mapa = [
        'Caderno' => '02.Projetos',
        'Filtro de assets' => '02.Projetos',
        'modelagem' => '03.Models',
        'composição' => '03.Models',
        'finalização' => '03.Models',
        'escolha de ângulos' => '03.Models',
        'pré-finalização' => '03.Models',
        'alteração' => '03.Models',
        'Pós-Produção' => '04.Finalizacao',
        'Planta Humanizada' => '03.Models',
    ];

    foreach ($mapa as $k => $v) {
        if (mb_strtolower($k, 'UTF-8') === mb_strtolower($nome_funcao, 'UTF-8')) {
            return $v;
        }
    }
    return '';
}

/** Mapeia o nome da função para a subpasta usada em 03.Models. */
function mapSubpastaFuncaoWorker(?string $nome_funcao): string
{
    $funcao = mb_strtolower(trim(fix_mojibake_worker((string) $nome_funcao)), 'UTF-8');
    $mapa = [
        'modelagem' => 'MT',
        'composição' => 'Comp',
        'composicao' => 'Comp',
        'finalização' => 'Final',
        'finalizacao' => 'Final',
        'pré-finalização' => 'Final',
        'pre-finalizacao' => 'Final',
        'escolha de ângulos' => 'Final',
        'alteração' => 'Final',
        'alteracao' => 'Final',
        'planta humanizada' => 'PH',
    ];
    return $mapa[$funcao] ?? 'OUTROS';
}

/**
 * dataIdFuncoes e a referencia canonica da tarefa no worker. O campo pode
 * chegar como array, valor unico ou JSON serializado dentro de post.
 *
 * @return array<int, int>
 */
function normalizar_data_id_funcoes_worker($valor): array
{
    if (is_string($valor)) {
        $decodificado = json_decode($valor, true);
        $valor = is_array($decodificado) ? $decodificado : [$valor];
    }
    if (!is_array($valor)) {
        $valor = [$valor];
    }

    $ids = [];
    foreach ($valor as $id) {
        $id = (int) $id;
        if ($id > 0) {
            $ids[$id] = $id;
        }
    }
    return array_values($ids);
}

/**
 * Mapeia somente os IDs de funcao persistidos em funcao_imagem. O nome vindo
 * do POST permanece apenas como fallback de compatibilidade para jobs antigos.
 */
function contexto_por_funcao_id_worker(int $funcaoId, ?string $tipoImagem = null): ?array
{
    $mapa = [
        1 => ['codigo' => 'CADERNO', 'nome' => 'Caderno', 'pasta' => '02.Projetos', 'subpasta' => null, 'processo' => 'CAD'],
        2 => ['codigo' => 'MODELAGEM', 'nome' => 'Modelagem', 'pasta' => '03.Models', 'subpasta' => 'MT', 'processo' => 'MOD'],
        3 => ['codigo' => 'COMPOSICAO', 'nome' => 'Composição', 'pasta' => '03.Models', 'subpasta' => 'Comp', 'processo' => 'COM'],
        4 => ['codigo' => 'FINALIZACAO', 'nome' => 'Finalização', 'pasta' => '03.Models', 'subpasta' => 'Final', 'processo' => 'FIN'],
        5 => ['codigo' => 'POS_PRODUCAO', 'nome' => 'Pós-Produção', 'pasta' => '04.Finalizacao', 'subpasta' => null, 'processo' => 'POS'],
        6 => ['codigo' => 'ALTERACAO', 'nome' => 'Alteração', 'pasta' => '03.Models', 'subpasta' => 'Final', 'processo' => 'ALT'],
        7 => ['codigo' => 'PLANTA', 'nome' => 'Planta Humanizada', 'pasta' => '03.Models', 'subpasta' => 'PH', 'processo' => 'PLA'],
        8 => ['codigo' => 'FILTRO_ASSETS', 'nome' => 'Filtro de assets', 'pasta' => '02.Projetos', 'subpasta' => null, 'processo' => 'FIL'],
        9 => ['codigo' => 'PRE_FINALIZACAO', 'nome' => 'Pré-Finalização', 'pasta' => '03.Models', 'subpasta' => 'Final', 'processo' => 'PRE'],
    ];

    $tipoImagem = mb_strtolower(trim((string) $tipoImagem), 'UTF-8');
    if (str_contains($tipoImagem, 'planta')) {
        // A imagem planta altera a pasta-base; função e processo continuam
        // sendo os da tarefa vinculada (por exemplo, Finalização => Final/FIN).
        $contexto = $mapa[$funcaoId] ?? null;
        return [
            'codigo' => 'PLANTA',
            'nome' => $contexto['nome'] ?? 'Planta Humanizada',
            'pasta' => '03.Models',
            'subpasta' => $contexto['subpasta']
                ?? mapSubpastaFuncaoWorker($contexto['nome'] ?? 'Planta Humanizada'),
            'processo' => $contexto['processo'] ?? 'PLA',
        ];
    }

    return $mapa[$funcaoId] ?? null;
}

/**
 * Resolve o contexto do upload consultando funcao_imagem pelos IDs recebidos.
 * A primeira funcao valida no array e a dona do arquivo; isso preserva a
 * ordem do request em envios em lote e elimina dependencia de nome_funcao.
 */
function resolver_contexto_funcao_worker(array $dataIdFuncoes, string $nomeLegado = ''): array
{
    global $conn;

    $ids = normalizar_data_id_funcoes_worker($dataIdFuncoes);
    $fallback = [
        'origem' => 'legado',
        'data_id_funcoes' => $ids,
        'funcao_id' => null,
        'funcao_ids' => [],
        'codigo' => null,
        'nome' => fix_mojibake_worker($nomeLegado),
        'pasta' => mapFuncaoParaPasta(fix_mojibake_worker($nomeLegado)),
        'subpasta' => null,
        'processo' => null,
    ];
    if (!$ids) {
        return $fallback;
    }

    if (function_exists('ensure_db_connection_local')) {
        ensure_db_connection_local();
    }
    if (!isset($conn) || !($conn instanceof mysqli)) {
        error_log('[upload_worker] contexto de funcao: conexao indisponivel; usando fallback legado.');
        return $fallback;
    }

    $stmt = $conn->prepare(
        'SELECT fi.idfuncao_imagem, fi.funcao_id, ico.tipo_imagem
           FROM funcao_imagem fi
      LEFT JOIN imagens_cliente_obra ico ON ico.idimagens_cliente_obra = fi.imagem_id
          WHERE fi.idfuncao_imagem = ?
          LIMIT 1'
    );
    if (!$stmt) {
        error_log('[upload_worker] contexto de funcao: falha ao preparar consulta: ' . ($conn->error ?? 'sem detalhe'));
        return $fallback;
    }

    $funcoesEncontradas = [];
    foreach ($ids as $funcaoImagemId) {
        $stmt->bind_param('i', $funcaoImagemId);
        if (!$stmt->execute()) {
            continue;
        }
        $row = $stmt->get_result()->fetch_assoc();
        if (!$row) {
            continue;
        }
        $funcaoId = (int) $row['funcao_id'];
        $funcoesEncontradas[$funcaoImagemId] = $funcaoId;
        $contexto = contexto_por_funcao_id_worker($funcaoId, $row['tipo_imagem'] ?? null);
        if ($contexto !== null) {
            $stmt->close();
            return array_merge($contexto, [
                'origem' => 'funcao_imagem',
                'data_id_funcoes' => $ids,
                'funcao_id' => $funcaoId,
                'funcao_ids' => array_values($funcoesEncontradas),
            ]);
        }
    }
    $stmt->close();

    $fallback['funcao_ids'] = array_values($funcoesEncontradas);
    if ($funcoesEncontradas) {
        $fallback['funcao_id'] = reset($funcoesEncontradas);
        error_log('[upload_worker] contexto de funcao: funcao_id sem mapeamento (' . implode(',', $fallback['funcao_ids']) . '); usando fallback legado.');
    } else {
        error_log('[upload_worker] contexto de funcao: dataIdFuncoes sem correspondencia em funcao_imagem (' . implode(',', $ids) . '); usando fallback legado.');
    }
    return $fallback;
}

// --- New: daemon mode, atomic claim, retries, signal handling ---

$opts = getopt('', ['daemon', 'sleep:']);
$daemon = isset($opts['daemon']);
$sleepWhenIdle = isset($opts['sleep']) ? (int)$opts['sleep'] : 3;

$shutdown = false;
// pcntl extension may be missing on some PHP CLI builds (shared hosting).
// Guard calls to pcntl functions to avoid fatal errors.
if (function_exists('pcntl_async_signals')) {
    pcntl_async_signals(true);
}
if (function_exists('pcntl_signal') && defined('SIGTERM') && defined('SIGINT')) {
    pcntl_signal(SIGTERM, function () use (&$shutdown) {
        $shutdown = true;
    });
    pcntl_signal(SIGINT, function () use (&$shutdown) {
        $shutdown = true;
    });
} else {
    // pcntl not available: worker will not respond to SIGTERM gracefully.
    worker_log('pcntl extension not available; graceful shutdown disabled.', 'WARN');
}

// helper to claim a job by renaming the meta file atomically
function claimJob(string $metaFile)
{
    $pid = getmypid() ?: uniqid();
    $processing = $metaFile . '.processing.' . $pid;
    if (@rename($metaFile, $processing)) {
        error_log("[upload_worker] claimed {$metaFile} -> {$processing} by pid={$pid}");
        return $processing;
    }
    return false;
}

// helper to write meta back
function writeMeta(string $path, array $meta)
{
    @file_put_contents($path, json_encode($meta, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
}

// Move a file out of staging to destination dir. Attempts rename, then copy+unlink fallback.
function moveFromStaging(string $src, string $destDir): bool
{
    if (!file_exists($src)) {
        return false;
    }
    if (!is_dir($destDir)) {
        if (!@mkdir($destDir, 0777, true)) {
            error_log("[upload_worker] failed to create dest dir: {$destDir}");
            return false;
        }
    }
    $dest = rtrim($destDir, '/\\') . DIRECTORY_SEPARATOR . basename($src);
    // Try atomic rename first
    if (@rename($src, $dest)) {
        return true;
    }
    // Fallback: copy then unlink
    if (@copy($src, $dest)) {
        if (@unlink($src)) {
            return true;
        }
        // copy succeeded but unlink failed — leave copy and report
        error_log("[upload_worker] copied but failed to unlink source: {$src}");
        return false;
    }
    error_log("[upload_worker] failed to move file from {$src} to {$dest}");
    return false;
}

function publishProgress($redis, string $id, int $progress, string $status = 'running', string $message = '')
{
    // log attempt for observability (will go to journal when run under systemd)
    error_log("[upload_worker] publishProgress called id={$id} progress={$progress} status={$status} message={$message}");
    if (!$redis || !$id) {
        error_log("[upload_worker] publishProgress: Predis client missing or invalid id");
        return;
    }
    $payload = json_encode(['id' => $id, 'status' => $status, 'progress' => $progress, 'message' => $message]);
    try {
        $redis->publish("upload_progress:{$id}", $payload);
        $redis->setex("upload_status:{$id}", 3600, $payload);
        error_log("[upload_worker] publishProgress: published id={$id} progress={$progress}");
    } catch (Exception $e) {
        error_log("[upload_worker] publishProgress: Redis publish failed: " . $e->getMessage());
    }
}

// --- DB and Slack helpers ---
function load_dotenv_if_present()
{
    $envPath = __DIR__ . '/.env';
    if (!is_file($envPath)) {
        return;
    }
    $lines = @file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!$lines) {
        return;
    }
    foreach ($lines as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#') {
            continue;
        }
        if (preg_match('/^([A-Z0-9_]+)\s*=\s*(.*)$/', $line, $m)) {
            $key = $m[1];
            $val = $m[2];
            if ((str_starts_with($val, '"') && str_ends_with($val, '"')) || (str_starts_with($val, "'") && str_ends_with($val, "'"))) {
                $val = substr($val, 1, -1);
            }
            if (getenv($key) === false) {
                putenv("{$key}={$val}");
            }
        }
    }
}
function ensure_db_connection_local()
{
    global $conn;
    if (!isset($conn)) {
        @include __DIR__ . '/../conexao.php';
        return;
    }
    try {
        if (method_exists($conn, 'ping')) {
            if (!$conn->ping()) {
                @$conn->close();
                @include __DIR__ . '/../conexao.php';
            }
        }
    } catch (Exception $e) {
        try {
            @$conn->close();
        } catch (Exception $_) {
        }
        @include __DIR__ . '/../conexao.php';
    }
}

function create_arquivo_log_table_if_missing()
{
    // No-op in production: tabela já existe com schema real.
}

function create_log_entries_if_missing(string $metaPath, array &$meta, string $remote_path = null, $nome_final = null, $tamanho = null, $tipo = null)
{
    global $conn;
    if (!isset($conn)) {
        return;
    }
    if (!empty($meta['log_ids'])) {
        return;
    }

    // Ensure connection is still alive before inserts
    if (function_exists('ensure_db_connection_local')) {
        ensure_db_connection_local();
    }

    $createIds = [];
    $dataIdFuncoes = $meta['dataIdFuncoes'] ?? [];
    $colaborador_id = $meta['post']['idcolaborador'] ?? null;
    $taskType = normalize_task_type_worker($meta['tipo_tarefa'] ?? ($meta['post']['tipo_tarefa'] ?? null));
    $funcaoAnimacaoId = (int)($meta['funcao_animacao_id'] ?? ($meta['post']['funcao_animacao_id'] ?? 0));

    // allow caller to set initial status; default to enfileirado
    $status = $meta['log_status'] ?? 'enfileirado';

    if ($taskType === 'animacao') {
        if ($funcaoAnimacaoId > 0) {
            $q = $conn->prepare("INSERT INTO arquivo_log (funcao_imagem_id, tipo_tarefa, funcao_animacao_id, caminho, nome_arquivo, tamanho, tipo, colaborador_id, status) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)");
            if ($q) {
                $colaborador_id_int = $colaborador_id !== null ? (int) $colaborador_id : null;
                $q->bind_param('sissisis', $taskType, $funcaoAnimacaoId, $remote_path, $nome_final, $tamanho, $tipo, $colaborador_id_int, $status);
                $q->execute();
                $createIds[] = $q->insert_id;
                $q->close();
            } else {
                error_log('[upload_worker] DB: failed to prepare INSERT (funcao_animacao_id): ' . ($conn->error ?? ''));
            }
        } else {
            $q = $conn->prepare("INSERT INTO arquivo_log (funcao_imagem_id, tipo_tarefa, funcao_animacao_id, caminho, nome_arquivo, tamanho, tipo, colaborador_id, status) VALUES (NULL, ?, NULL, ?, ?, ?, ?, ?, ?)");
            if ($q) {
                $colaborador_id_int = $colaborador_id !== null ? (int) $colaborador_id : null;
                $q->bind_param('sssisis', $taskType, $remote_path, $nome_final, $tamanho, $tipo, $colaborador_id_int, $status);
                $q->execute();
                $createIds[] = $q->insert_id;
                $q->close();
            } else {
                error_log('[upload_worker] DB: failed to prepare INSERT (animacao sem referencia): ' . ($conn->error ?? ''));
            }
        }
    } elseif (empty($dataIdFuncoes)) {
        // insert a single row with funcao_imagem_id = NULL
        $q = $conn->prepare("INSERT INTO arquivo_log (funcao_imagem_id, tipo_tarefa, funcao_animacao_id, caminho, nome_arquivo, tamanho, tipo, colaborador_id, status) VALUES (NULL, ?, NULL, ?, ?, ?, ?, ?, ?)");
        if ($q) {
            $colaborador_id_int = $colaborador_id !== null ? (int) $colaborador_id : null;
            $q->bind_param('sssisis', $taskType, $remote_path, $nome_final, $tamanho, $tipo, $colaborador_id_int, $status);
            $q->execute();
            $createIds[] = $q->insert_id;
            $q->close();
        } else {
            error_log('[upload_worker] DB: failed to prepare INSERT (NULL funcao_imagem_id): ' . ($conn->error ?? ''));
        }
    } else {
        $stmt = $conn->prepare("INSERT INTO arquivo_log (funcao_imagem_id, tipo_tarefa, funcao_animacao_id, caminho, nome_arquivo, tamanho, tipo, colaborador_id, status) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)");
        if ($stmt) {
            foreach ($dataIdFuncoes as $fid) {
                $fid_int = (int) $fid;
                $colaborador_id_int = $colaborador_id !== null ? (int) $colaborador_id : null;
                $stmt->bind_param('isssisis', $fid_int, $taskType, $remote_path, $nome_final, $tamanho, $tipo, $colaborador_id_int, $status);
                $stmt->execute();
                $createIds[] = $stmt->insert_id;
            }
            $stmt->close();
        } else {
            error_log('[upload_worker] DB: failed to prepare INSERT (with funcao_imagem_id): ' . ($conn->error ?? ''));
        }
    }

    if (!empty($createIds)) {
        $meta['log_ids'] = $createIds;
        if ($metaPath !== '') writeMeta($metaPath, $meta);
    }
}

function update_log_entries_status(array $logIds = null, string $status = '', $caminho = null, $nome_arquivo = null, $tamanho = null, $tipo = null)
{
    global $conn;
    if (!isset($conn) || empty($logIds)) {
        return;
    }

    // Ensure connection is still alive before updates
    if (function_exists('ensure_db_connection_local')) {
        ensure_db_connection_local();
    }

    // Bind tamanho as string so NULL truly stays NULL (and COALESCE keeps old value).
    $sql = "UPDATE arquivo_log SET status = ?, caminho = COALESCE(?, caminho), nome_arquivo = COALESCE(?, nome_arquivo), tamanho = COALESCE(?, tamanho), tipo = COALESCE(?, tipo) WHERE id = ?";
    $stmt = $conn->prepare($sql);
    if (!$stmt) {
        error_log('[upload_worker] DB: failed to prepare UPDATE arquivo_log: ' . ($conn->error ?? ''));
        return;
    }
    $tamanhoParam = ($tamanho === null) ? null : (string) $tamanho;
    foreach ($logIds as $id) {
        $idInt = (int) $id;
        $stmt->bind_param('sssssi', $status, $caminho, $nome_arquivo, $tamanhoParam, $tipo, $idInt);
        try {
            $stmt->execute();
        } catch (Exception $e) {
            error_log('[upload_worker] DB: UPDATE arquivo_log execute failed id=' . $idInt . ' err=' . $e->getMessage());
        }
    }
    $stmt->close();
}

function upload_deferred_pdf_to_vps(string $localFile, array $meta, string $jobId, string $nomeFinal, string $nasPath): ?array
{
    try {
        $vpsCfg = improov_sftp_config('IMPROOV_VPS_SFTP');
        $vpsBase = rtrim((string)improov_env('IMPROOV_VPS_SFTP_REMOTE_PATH'), '/');
        if ($vpsBase === '') {
            throw new RuntimeException('IMPROOV_VPS_SFTP_REMOTE_PATH não definido');
        }

        $safeJob = preg_replace('/[^A-Za-z0-9_.-]/', '_', $jobId);
        $remoteDir = $vpsBase . '/uploads/aprovacao_pdf/' . $safeJob;
        $remoteFile = $remoteDir . '/' . basename($nomeFinal);
        $remoteMeta = $remoteDir . '/' . $safeJob . '.json';
        $sftp = new SFTP($vpsCfg['host'], (int)$vpsCfg['port']);
        if (!$sftp->login($vpsCfg['user'], $vpsCfg['pass'])) {
            throw new RuntimeException('Falha de login no VPS para PDF pendente');
        }
        if (!ensure_remote_dir_recursive($sftp, $remoteDir)) {
            throw new RuntimeException('Não foi possível criar o diretório persistente no VPS');
        }
        if (!$sftp->put($remoteFile, $localFile, SFTP::SOURCE_LOCAL_FILE)) {
            throw new RuntimeException('Falha ao copiar PDF pendente para o VPS');
        }

        $meta['staged_path'] = $remoteFile;
        $meta['pending_vps_path'] = $remoteFile;
        $meta['remote_path'] = $nasPath;
        $meta['nome_final'] = $nomeFinal;
        $meta['pdf_approval_state'] = 'aguardando_aprovacao';
        if (!$sftp->put($remoteMeta, json_encode($meta, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT))) {
            throw new RuntimeException('PDF copiado, mas os metadados não foram persistidos no VPS');
        }
        return ['file' => $remoteFile, 'data' => $meta];
    } catch (Throwable $e) {
        error_log('[upload_worker] PDF pendente VPS: ' . $e->getMessage());
        return null;
    }
}

function persist_deferred_pdf_pending(string $processingMeta, string $staged, array &$meta, string $jobId, string $nomeFinal, string $nasPath, string $tipo, string $approvalDir): bool
{
    global $conn;
    $logIds = array_map('intval', $meta['log_ids'] ?? []);

    if (DIRECTORY_SEPARATOR === '\\') {
        $remote = upload_deferred_pdf_to_vps($staged, $meta, $jobId, $nomeFinal, $nasPath);
        if (!$remote) {
            pdf_approval_update_log_rows($conn, $logIds, 'falha_vps', $staged, null, $nasPath, $nomeFinal, $tipo);
            return false;
        }
        $meta = $remote['data'];
        pdf_approval_update_log_rows($conn, $logIds, 'aguardando_aprovacao', $remote['file'], $remote['file'], $nasPath, $nomeFinal, $tipo);
        @unlink($staged);
        @unlink($processingMeta);
        return true;
    }

    $safeJob = preg_replace('/[^A-Za-z0-9_.-]/', '_', $jobId);
    $pendingDir = rtrim($approvalDir, '/\\') . DIRECTORY_SEPARATOR . $safeJob;
    if (!is_dir($pendingDir) && !@mkdir($pendingDir, 0777, true) && !is_dir($pendingDir)) {
        return false;
    }
    $pendingFile = $pendingDir . DIRECTORY_SEPARATOR . basename($nomeFinal);
    $pendingMeta = $pendingDir . DIRECTORY_SEPARATOR . $safeJob . '.json';
    $vpsBase = rtrim((string)improov_env('IMPROOV_VPS_SFTP_REMOTE_PATH'), '/');
    $pendingRemoteFile = $vpsBase !== '' ? $vpsBase . '/uploads/aprovacao_pdf/' . $safeJob . '/' . basename($nomeFinal) : $pendingFile;
    if (!@rename($staged, $pendingFile)) {
        return false;
    }

    $meta['staged_path'] = $pendingFile;
    $meta['pending_vps_path'] = $pendingRemoteFile;
    $meta['remote_path'] = $nasPath;
    $meta['nome_final'] = $nomeFinal;
    $meta['pdf_approval_state'] = 'aguardando_aprovacao';
    writeMeta($pendingMeta, $meta);
    if ($processingMeta !== $pendingMeta) {
        @unlink($processingMeta);
    }
    pdf_approval_update_log_rows($conn, $logIds, 'aguardando_aprovacao', $pendingRemoteFile, $pendingRemoteFile, $nasPath, $nomeFinal, $tipo);
    return true;
}

function process_approved_pdf_publications(): int
{
    global $conn, $ftp_host, $ftp_port, $ftp_user, $ftp_pass;
    if (!isset($conn) || !pdf_approval_ensure_schema($conn)) {
        return 0;
    }
    $rows = [];
    $res = $conn->query("SELECT al.id, al.funcao_imagem_id, al.caminho, al.caminho_vps, al.caminho_nas, al.nome_arquivo, al.colaborador_id FROM arquivo_log al JOIN funcao_imagem fi ON fi.idfuncao_imagem = al.funcao_imagem_id WHERE UPPER(al.tipo) = 'PDF' AND al.status IN ('publicacao_enfileirada', 'falha_publicacao') AND fi.status IN ('Aprovado', 'Aprovado com ajustes') ORDER BY al.id ASC LIMIT 20");
    if ($res) {
        while ($row = $res->fetch_assoc()) {
            $rows[] = $row;
        }
        $res->free();
    }

    $processed = 0;
    foreach ($rows as $row) {
        $logId = (int)$row['id'];
        $claim = $conn->prepare("UPDATE arquivo_log SET status = 'publicando_nas' WHERE id = ? AND status IN ('publicacao_enfileirada', 'falha_publicacao')");
        if (!$claim) {
            continue;
        }
        $claim->bind_param('i', $logId);
        $claim->execute();
        $claimed = $claim->affected_rows === 1;
        $claim->close();
        if (!$claimed) {
            continue;
        }

        $source = (string)($row['caminho_vps'] ?: $row['caminho']);
        $target = (string)($row['caminho_nas'] ?? '');
        $tempFile = null;
        try {
            if ($target === '') {
                throw new RuntimeException('caminho_nas não foi definido para o PDF');
            }
            if (!is_file($source)) {
                $vpsCfg = improov_sftp_config('IMPROOV_VPS_SFTP');
                $tempFile = tempnam(sys_get_temp_dir(), 'pdf_approval_');
                $vps = new SFTP($vpsCfg['host'], (int)$vpsCfg['port']);
                if (!$tempFile || !$vps->login($vpsCfg['user'], $vpsCfg['pass']) || !$vps->get($source, $tempFile)) {
                    throw new RuntimeException('não foi possível baixar o PDF pendente do VPS');
                }
            }
            $sftpError = null;
            $sftp = sftp_connect_safe($ftp_host, $ftp_port, $ftp_user, $ftp_pass, $sftpError);
            if (!$sftp) {
                throw new RuntimeException($sftpError ?: 'não foi possível conectar ao NAS');
            }
            if (!ensure_remote_dir_recursive($sftp, dirname($target))) {
                throw new RuntimeException('não foi possível preparar o diretório do NAS');
            }
            [$ok, $message] = enviarArquivoSFTP($ftp_host, $ftp_user, $ftp_pass, $tempFile ?: $source, $target, $ftp_port);
            if (!$ok) {
                throw new RuntimeException($message);
            }
            pdf_approval_update_log_rows($conn, [$logId], 'publicado', to_windows_access_path($target), (string)($row['caminho_vps'] ?: $source), $target, (string)$row['nome_arquivo'], 'PDF', date('Y-m-d H:i:s'));
            mark_funcao_upload_quitado(['tipo_tarefa' => 'imagem', 'dataIdFuncoes' => [(int)$row['funcao_imagem_id']], 'post' => ['idcolaborador' => (int)$row['colaborador_id']]]);
            $processed++;
        } catch (Throwable $e) {
            error_log("[upload_worker] publicação PDF id={$logId} falhou: " . $e->getMessage());
            pdf_approval_update_log_rows($conn, [$logId], 'falha_publicacao', $source, (string)($row['caminho_vps'] ?: $source), $target, (string)$row['nome_arquivo'], 'PDF');
        } finally {
            if ($tempFile && is_file($tempFile)) {
                @unlink($tempFile);
            }
        }
    }
    return $processed;
}

function mark_funcao_upload_quitado(array $meta): void
{
    global $conn, $redis;

    if (normalize_task_type_worker($meta['tipo_tarefa'] ?? ($meta['post']['tipo_tarefa'] ?? null)) === 'animacao') {
        return;
    }

    ensure_db_connection_local();

    if (!isset($conn)) {
        error_log('[upload_worker] mark_funcao_upload_quitado: $conn not set, skipping.');
        return;
    }

    $dataIdFuncoes = $meta['dataIdFuncoes'] ?? [];
    if (!is_array($dataIdFuncoes) || empty($dataIdFuncoes)) {
        $raw = $meta['post']['dataIdFuncoes'] ?? null;
        error_log('[upload_worker] mark_funcao_upload_quitado: dataIdFuncoes vazio no topo do meta, tentando post.dataIdFuncoes: ' . json_encode($raw));
        if (is_string($raw) && $raw !== '') {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) {
                $dataIdFuncoes = $decoded;
            } else {
                $dataIdFuncoes = [$raw];
            }
        }
    }

    if (!is_array($dataIdFuncoes) || empty($dataIdFuncoes)) {
        error_log('[upload_worker] mark_funcao_upload_quitado: dataIdFuncoes vazio após fallback, não é possível atualizar funcao_imagem.');
        return;
    }

    error_log('[upload_worker] mark_funcao_upload_quitado: atualizando funcao_imagem para ids: ' . implode(',', $dataIdFuncoes));

    $upd = $conn->prepare("UPDATE funcao_imagem SET requires_file_upload = 0, file_uploaded_at = NOW() WHERE idfuncao_imagem = ?");
    if (!$upd) {
        error_log('[upload_worker] mark_funcao_upload_quitado: falha ao preparar UPDATE requires_file_upload: ' . ($conn->error ?? 'sem detalhe'));
        return;
    }

    $hasRequiresRenderSendColumn = false;
    $renderSendColumnCheck = $conn->query("SHOW COLUMNS FROM funcao_imagem LIKE 'requires_render_send'");
    if ($renderSendColumnCheck instanceof mysqli_result) {
        $hasRequiresRenderSendColumn = $renderSendColumnCheck->num_rows > 0;
        $renderSendColumnCheck->free();
    }
    if (!$hasRequiresRenderSendColumn) {
        @$conn->query("ALTER TABLE funcao_imagem ADD COLUMN requires_render_send TINYINT(1) NOT NULL DEFAULT 0 AFTER requires_file_upload");
        $retryColumnCheck = $conn->query("SHOW COLUMNS FROM funcao_imagem LIKE 'requires_render_send'");
        if ($retryColumnCheck instanceof mysqli_result) {
            $hasRequiresRenderSendColumn = $retryColumnCheck->num_rows > 0;
            $retryColumnCheck->free();
        }
    }
    $explicitRenderSendSql = $hasRequiresRenderSendColumn
        ? "COALESCE(fi.requires_render_send, 0) = 1 OR "
        : "";

    $chkRenderSend = $conn->prepare(
        "SELECT CASE
            WHEN (
                 (
                   {$explicitRenderSendSql}(
                    (
                        (fi.funcao_id = 4 AND ico.status_id = 2)
                        OR (
                            fi.funcao_id = 6
                            AND (
                                ico.tipo_imagem IS NULL
                                OR LOWER(ico.tipo_imagem) NOT LIKE '%humanizada%'
                            )
                            AND NOT EXISTS (
                                SELECT 1
                                FROM historico_aprovacoes had
                                WHERE had.funcao_imagem_id = fi.idfuncao_imagem
                                  AND had.status_novo IN ('Aprovado', 'Aprovado com ajustes')
                                  AND had.responsavel IN (21, 2, 9, 31)
                                  AND had.observacoes REGEXP '\"direcao_alteracao_destino\"[[:space:]]*:'
                                  AND NOT EXISTS (
                                      SELECT 1
                                      FROM historico_aprovacoes had2
                                      WHERE had2.funcao_imagem_id = had.funcao_imagem_id
                                        AND had2.id > had.id
                                  )
                            )
                        )
                    )
             AND fi.status IN ('Aprovado', 'Aprovado com ajustes')
             AND EXISTS (
                 SELECT 1
                   FROM historico_aprovacoes ha
                  WHERE ha.funcao_imagem_id = fi.idfuncao_imagem
                    AND ha.status_novo IN ('Aprovado', 'Aprovado com ajustes')
                    AND ha.responsavel IN (21, 2, 9, 31)
                    AND NOT EXISTS (
                        SELECT 1
                          FROM historico_aprovacoes ha2
                         WHERE ha2.funcao_imagem_id = ha.funcao_imagem_id
                           AND ha2.id > ha.id
                    )
                  LIMIT 1
             )
                   )
                 )
                 AND NOT (
                     fi.funcao_id = 4
                     AND (
                         NULLIF(TRIM(ico.tipo_imagem), '') IS NULL
                         OR LOWER(ico.tipo_imagem) LIKE '%humanizada%'
                     )
                 )
                 AND NOT EXISTS (
                 SELECT 1
                   FROM render_alta ra
                 WHERE ra.imagem_id = ico.idimagens_cliente_obra
                   AND ra.status_id = ico.status_id AND " . flow_render_productive_sql($conn, 'ra') . "
                   AND COALESCE(ra.status, '') <> 'Arquivado'
                  LIMIT 1
                 )
            )
            THEN 1
            ELSE 0
         END AS requires_render_send
           FROM funcao_imagem fi
           JOIN imagens_cliente_obra ico ON ico.idimagens_cliente_obra = fi.imagem_id
          WHERE fi.idfuncao_imagem = ?
          LIMIT 1"
    );
    if (!$chkRenderSend) {
        error_log('[upload_worker] mark_funcao_upload_quitado: falha ao preparar SELECT requires_render_send: ' . ($conn->error ?? 'sem detalhe'));
    }

    $updFinal = $conn->prepare("UPDATE funcao_imagem SET status = 'Finalizado' WHERE idfuncao_imagem = ? AND status = 'Aprovado'");
    if (!$updFinal) {
        error_log('[upload_worker] mark_funcao_upload_quitado: falha ao preparar UPDATE status Finalizado: ' . ($conn->error ?? 'sem detalhe'));
    }

    foreach ($dataIdFuncoes as $fid) {
        $fidInt = (int) $fid;
        if ($fidInt <= 0) {
            error_log("[upload_worker] mark_funcao_upload_quitado: fid inválido ignorado: {$fid}");
            continue;
        }

        $upd->bind_param('i', $fidInt);
        if (!$upd->execute()) {
            error_log("[upload_worker] mark_funcao_upload_quitado: erro ao executar UPDATE requires_file_upload para id={$fidInt}: " . ($upd->error ?? 'sem detalhe'));
        } else {
            error_log("[upload_worker] mark_funcao_upload_quitado: requires_file_upload=0 aplicado para id={$fidInt}, affected_rows={$upd->affected_rows}");
        }

        $renderConfirmed = false;
        if ($hasRequiresRenderSendColumn) {
            $clearRenderSend = $conn->prepare(
                "UPDATE funcao_imagem fi
                    JOIN imagens_cliente_obra ico ON ico.idimagens_cliente_obra = fi.imagem_id
                   SET fi.requires_render_send = 0
                 WHERE fi.idfuncao_imagem = ?
                   AND EXISTS (
                       SELECT 1
                         FROM render_alta ra
                        WHERE ra.imagem_id = ico.idimagens_cliente_obra
                          AND ra.status_id = ico.status_id AND " . flow_render_productive_sql($conn, 'ra') . "
                          AND COALESCE(ra.status, '') <> 'Arquivado'
                        LIMIT 1
                   )"
            );
            if (!$clearRenderSend) {
                error_log('[upload_worker] mark_funcao_upload_quitado: falha ao preparar limpeza de requires_render_send: ' . ($conn->error ?? 'sem detalhe'));
            } else {
                $clearRenderSend->bind_param('i', $fidInt);
                if (!$clearRenderSend->execute()) {
                    error_log("[upload_worker] mark_funcao_upload_quitado: erro ao limpar requires_render_send para id={$fidInt}: " . ($clearRenderSend->error ?? 'sem detalhe'));
                } else {
                    $renderConfirmed = $clearRenderSend->affected_rows > 0;
                }
                $clearRenderSend->close();
            }
        }
        if ($renderConfirmed) {
            error_log("[upload_worker] mark_funcao_upload_quitado: render confirmado; requires_render_send=0 aplicado para id={$fidInt}");
        }

        $requiresRenderSend = false;
        if ($chkRenderSend) {
            $chkRenderSend->bind_param('i', $fidInt);
            if (!$chkRenderSend->execute()) {
                error_log("[upload_worker] mark_funcao_upload_quitado: erro ao consultar requires_render_send para id={$fidInt}: " . ($chkRenderSend->error ?? 'sem detalhe'));
            } else {
                $resRenderSend = $chkRenderSend->get_result();
                $rowRenderSend = $resRenderSend ? $resRenderSend->fetch_assoc() : null;
                $requiresRenderSend = (int)($rowRenderSend['requires_render_send'] ?? 0) === 1;
                if ($resRenderSend) {
                    $resRenderSend->free();
                }
            }
        }

        if ($requiresRenderSend) {
            error_log("[upload_worker] mark_funcao_upload_quitado: mantendo status Aprovado para id={$fidInt}; requer envio de render.");
        } elseif ($updFinal) {
            $updFinal->bind_param('i', $fidInt);
            if (!$updFinal->execute()) {
                error_log("[upload_worker] mark_funcao_upload_quitado: erro ao executar UPDATE status Finalizado para id={$fidInt}: " . ($updFinal->error ?? 'sem detalhe'));
            } else {
                error_log("[upload_worker] mark_funcao_upload_quitado: status Finalizado aplicado para id={$fidInt}, affected_rows={$updFinal->affected_rows}");
            }
        }
    }

    $upd->close();
    if ($chkRenderSend) {
        $chkRenderSend->close();
    }
    if ($updFinal) {
        $updFinal->close();
    }
    try {
        if ($redis) {
            $redis->publish('funcao_atualizada:updated', json_encode(['source' => 'upload_worker']));
        }
    } catch (Exception $e) { /* ignore */
    }
}

// Remove any duplicate meta json recreated after claim (race in enqueue)
function cleanup_duplicate_meta_files(string $baseDir, string $jobId, string $processingMeta): void
{
    $original = rtrim($baseDir, '/\\') . DIRECTORY_SEPARATOR . $jobId . '.json';
    if (is_file($original) && realpath($original) !== realpath($processingMeta)) {
        @unlink($original);
        error_log('[upload_worker] removed duplicate meta file: ' . $original);
    }
}

function send_slack_notification_for_colaborador($colaborador_id, array $meta, $remote_path = null, $nome_final = null, $ok = true)
{
    global $conn;
    // Load .env and use Slack API with token and optional default channel
    load_dotenv_if_present();
    $token = getenv('SLACK_TOKEN') ?: null;
    $defaultChannel = getenv('SLACK_CHANNEL') ?: null;
    $apiUrl = getenv('SLACK_API_URL') ?: 'https://slack.com/api/chat.postMessage';
    if (!$token) {
        error_log('[upload_worker] Slack token missing: set SLACK_TOKEN');
        return false;
    }
    if (!isset($conn) || !$colaborador_id) {
        return false;
    }
    // Correção: usar colunas reais da tabela `usuario`
    $stmt = $conn->prepare('SELECT nome_slack, nome_usuario FROM usuario WHERE idcolaborador = ? LIMIT 1');
    if (!$stmt) {
        error_log('[upload_worker] Slack: failed to prepare usuario query');
        return false;
    }
    $stmt->bind_param('i', $colaborador_id);
    $stmt->execute();
    $res = $stmt->get_result();
    $row = $res ? $res->fetch_assoc() : null;
    $stmt->close();
    if (!$row) {
        error_log("[upload_worker] Slack: no usuario found for idcolaborador={$colaborador_id}");
        return false;
    }
    $nome_slack = $row['nome_slack'] ?? null;
    $nome = $row['nome_usuario'] ?? null;
    if (!$nome_slack) {
        error_log("[upload_worker] Slack: usuario {$nome} missing nome_slack, skipping");
        return false;
    }

    // Determine channel and mention formatting
    $mention = $nome_slack;
    $looksLikeUserId = preg_match('/^[UW][A-Z0-9]+$/', $nome_slack) === 1;
    if ($looksLikeUserId) {
        $mention = "<@{$nome_slack}>";
    }

    $original = $meta['original_name'] ?? ($meta['post']['arquivo_final'] ?? 'arquivo');
    $statusText = $ok ? 'enviado com sucesso' : 'falhou ao enviar';
    $text = "Olá {$mention}, o arquivo *{$original}* foi {$statusText}. Destino: `{$remote_path}`";
    require_once __DIR__ . '/../FlowConnect/bootstrap.php';
    $flowConnectLogs = [];
    $flowConnectEventId = flow_connect_publish_legacy_immediate($conn, 'upload_worker', 'arquivo.upload.worker_status', 'upload_job', (string) ($meta['job_id'] ?? sha1($original . '|' . $remote_path)), $text, (int) $colaborador_id, null, 'upload_worker:' . sha1(json_encode([$meta['job_id'] ?? null, $original, $remote_path, $ok])) . ':v1', $flowConnectLogs);
    if (flow_connect_legacy_should_bypass('upload_worker', $flowConnectEventId)) {
        return true;
    }


    // We must DM the user (no channels). Resolve user ID if nome_slack isn't already an ID.
    $userId = null;
    if ($looksLikeUserId) {
        $userId = $nome_slack;
    } else {
        // Try to resolve via users.list (match display name or real name)
        $listUrl = 'https://slack.com/api/users.list';
        $ch = null;
        $res = null;
        if (function_exists('curl_init')) {
            $ch = curl_init($listUrl);
            curl_setopt($ch, CURLOPT_HTTPHEADER, ['Authorization: Bearer ' . $token]);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
            curl_setopt($ch, CURLOPT_TIMEOUT, 8);
            $res = curl_exec($ch);
            $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            if ($res === false || ($httpCode && $httpCode >= 400)) {
                error_log('[upload_worker] Slack users.list failed to resolve user');
                curl_close($ch);
                $res = null;
            } else {
                curl_close($ch);
            }
        } else {
            $ctx = stream_context_create(['http' => [
                'method' => 'GET',
                'header' => "Authorization: Bearer {$token}\r\n",
                'timeout' => 8
            ]]);
            $res = @file_get_contents($listUrl, false, $ctx);
        }
        if ($res) {
            $data = json_decode($res, true);
            if ($data && !empty($data['ok']) && !empty($data['members']) && is_array($data['members'])) {
                foreach ($data['members'] as $m) {
                    $real = ($m['profile']['real_name'] ?? '') ?: '';
                    $display = ($m['profile']['display_name'] ?? '') ?: '';
                    if (mb_strtolower($real) === mb_strtolower($nome_slack) || mb_strtolower($display) === mb_strtolower($nome_slack)) {
                        $userId = $m['id'] ?? null;
                        break;
                    }
                }
            } else {
                error_log('[upload_worker] Slack users.list returned not ok');
            }
        }
        if (!$userId) {
            error_log('[upload_worker] Slack: could not resolve user ID from nome_slack');
            return false;
        }
    }
    $payload = ['channel' => $userId, 'text' => $text];
    $json = json_encode($payload);
    if (function_exists('curl_init')) {
        $ch = curl_init($apiUrl);
        curl_setopt($ch, CURLOPT_POST, 1);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $json);
        curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json', 'Authorization: Bearer ' . $token]);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
        curl_setopt($ch, CURLOPT_TIMEOUT, 8);
        $res = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($res === false || ($httpCode && $httpCode >= 400)) {
            $err = curl_error($ch);
            error_log("[upload_worker] Slack API failed: http={$httpCode} err={$err}");
            curl_close($ch);
            return false;
        }
        $resp = json_decode($res, true);
        if (!$resp || empty($resp['ok'])) {
            error_log('[upload_worker] Slack API response not ok: ' . $res);
            curl_close($ch);
            return false;
        }
        curl_close($ch);
        error_log('[upload_worker] Slack send OK via API');
        return true;
    } else {
        $ctx = stream_context_create(['http' => [
            'method' => 'POST',
            'header' => "Content-Type: application/json\r\nAuthorization: Bearer {$token}\r\n",
            'content' => $json,
            'timeout' => 8
        ]]);
        $res = @file_get_contents($apiUrl, false, $ctx);
        if ($res === false) {
            error_log('[upload_worker] Slack API send failed via file_get_contents');
            return false;
        }
        $resp = json_decode($res, true);
        if (!$resp || empty($resp['ok'])) {
            error_log('[upload_worker] Slack API response not ok: ' . $res);
            return false;
        }
        error_log('[upload_worker] Slack send OK via API (stream)');
        return true;
    }
}

// Process loop (single run or daemon loop)
do {
    try { process_ef_complements(); }
    catch (Throwable $e) { worker_log('Complementos EF: ' . $e->getMessage(), 'ERROR'); }
    // Publicações aprovadas usam o mesmo worker para copiar VPS -> NAS.
    process_approved_pdf_publications();

    // Considere jobs pendentes e jobs já "claimed" (.json.processing and variants)
    $metaFiles = array_merge(
        glob($baseDir . '/*.json') ?: [],
        glob($baseDir . '/*.json.processing*') ?: []
    );
    if (!$metaFiles) {
        if ($daemon && !$shutdown) {
            sleep($sleepWhenIdle);
            continue;
        }
        worker_log('Nenhum item na fila.');
        break;
    }

    foreach ($metaFiles as $metaFile) {
        if ($shutdown) {
            break 2;
        }

        // Se já está em modo processing (qualquer sufixo), use diretamente; senão tente claim.
        if (strpos($metaFile, '.json.processing') !== false) {
            $processingMeta = $metaFile;
            // If the processing file belongs to another PID and is stale, try to take it over.
            if (preg_match('/\.json\.processing\.(\d+)$/', $metaFile, $m)) {
                $ownerPid = $m[1];
                $age = time() - @filemtime($metaFile);
                $staleSeconds = 3600; // 1 hour
                if ($age > $staleSeconds) {
                    $newProc = preg_replace('/\.json\.processing\.(\d+)$/', '.json.processing.' . (getmypid() ?: uniqid()), $metaFile);
                    if (@rename($metaFile, $newProc)) {
                        $processingMeta = $newProc;
                        error_log("[upload_worker] took over stale processing file {$metaFile} -> {$newProc} (age={$age}s)");
                    } else {
                        error_log("[upload_worker] failed to takeover stale processing file {$metaFile}");
                    }
                }
            }
            worker_log("Retomando job em processing: {$processingMeta}");
        } else {
            worker_log("Tentando claim: {$metaFile}");
            $processingMeta = claimJob($metaFile);
            if (!$processingMeta) {
                worker_log("Falha ao claim (outro worker talvez esteja processando): {$metaFile}", 'WARN');
                continue;
            }
        }

        worker_log("Processando {$processingMeta}");
        $meta = json_decode(file_get_contents($processingMeta), true);
        if (!$meta) {
            worker_log("Erro ao ler metadados: {$processingMeta}", 'ERROR');
            rename($processingMeta, $failedDir . '/' . basename($processingMeta));
            continue;
        }

        if (isset($meta['ef_request_id'])) {
            // The same queue/claim/recovery envelope; immutable context comes from DB only.
            process_ef_complements();
            $receipt = flow_ef_sql($conn, 'SELECT arquivo_status FROM render_ef_complementos WHERE solicitacao_id=?', [(int)$meta['ef_request_id']])->get_result()->fetch_assoc();
            if ($receipt && $receipt['arquivo_status'] === 'CONCLUIDO') @rename($processingMeta, $processedDir.'/'.basename($processingMeta));
            continue;
        }

        // try to connect to Redis for progress publishing
        $redis = null;
        try {
            if (class_exists('\Predis\Client')) {
                $redis = new PredisClient();
            }
        } catch (Exception $e) {
            $redis = null;
        }

        $staged = $meta['staged_path'] ?? null;
        if (!$staged || !file_exists($staged)) {
            // If we already uploaded previously and persisted result, we can still update DB.
            $persistedOk = !empty($meta['uploaded_remote']) && !empty($meta['windows_path']) && !empty($meta['nome_final']) && !empty($meta['tipo']);
            if ($persistedOk) {
                worker_log('Arquivo staged não encontrado, mas upload já foi concluído anteriormente. Tentando apenas atualizar DB.', 'WARN');

                $jobId = $meta['id'] ?? pathinfo($processingMeta, PATHINFO_FILENAME);
                cleanup_duplicate_meta_files($baseDir, $jobId, $processingMeta);

                ensure_db_connection_local();
                create_arquivo_log_table_if_missing();

                // Ensure log rows exist and finalize
                $meta['log_status'] = 'concluido';
                try {
                    create_log_entries_if_missing($processingMeta, $meta, $meta['windows_path'], $meta['nome_final'], $meta['tamanho_final'] ?? null, $meta['tipo']);
                } catch (Exception $_) {
                }
                if (!empty($meta['log_ids'])) {
                    update_log_entries_status($meta['log_ids'], 'concluido', $meta['windows_path'], $meta['nome_final'], $meta['tamanho_final'] ?? null, $meta['tipo']);
                    mark_funcao_upload_quitado($meta);
                    $meta['db_updated'] = true;
                    writeMeta($processingMeta, $meta);
                    // cleanup meta
                    @unlink($processingMeta);
                    cleanup_duplicate_meta_files($baseDir, $jobId, $processingMeta);
                    publishProgress($redis, $jobId, 100, 'done', 'Finalizado e removido localmente');
                    worker_log('DB atualizado e job finalizado (sem staged).');
                } else {
                    error_log('[upload_worker] could not finalize: missing log_ids even after insert; keeping meta for retry');
                }
                continue;
            }

            worker_log("Arquivo staged não encontrado: {$staged}", 'ERROR');
            rename($processingMeta, $failedDir . '/' . basename($processingMeta));
            publishProgress($redis, $meta['id'] ?? pathinfo($processingMeta, PATHINFO_FILENAME), 0, 'failed', 'Arquivo temporário não encontrado');
            continue;
        }

        // ensure attempts count
        $meta['attempts'] = isset($meta['attempts']) ? (int)$meta['attempts'] : 0;

        $taskType = normalize_task_type_worker($meta['tipo_tarefa'] ?? ($meta['post']['tipo_tarefa'] ?? null));

        // determine file type early for logging even on failures
        $ext = pathinfo($staged, PATHINFO_EXTENSION);
        $tipo = resolve_log_file_type_worker($ext, $taskType);

        $jobId = $meta['id'] ?? pathinfo($processingMeta, PATHINFO_FILENAME);
        cleanup_duplicate_meta_files($baseDir, $jobId, $processingMeta);
        publishProgress($redis, $jobId, 0, 'claimed', 'Job claimed by worker');
        // Ensure DB rows exist and update status to 'processando'
        ensure_db_connection_local();
        create_arquivo_log_table_if_missing();
        $meta['log_status'] = 'processando';
        $tamanhoStaged = @filesize($staged) ?: null;
        $nomeInicial = $meta['original_name'] ?? basename($staged);
        try {
            create_log_entries_if_missing($processingMeta, $meta, $staged, $nomeInicial, $tamanhoStaged, $tipo);
        } catch (Exception $_) {
        }
        if (!empty($meta['log_ids'])) {
            update_log_entries_status($meta['log_ids'], 'processando', null, null, null, null);
        } else {
            error_log('[upload_worker] warning: missing log_ids; DB updates will be skipped until fixed');
        }

        // extract post fields
        $nomenclatura = normalize_nomenclatura_worker((string)($meta['post']['nomenclatura'] ?? ''));
        $nome_funcao = $meta['post']['nome_funcao'] ?? '';
        $dataIdFuncoes = normalizar_data_id_funcoes_worker(
            $meta['dataIdFuncoes'] ?? ($meta['post']['dataIdFuncoes'] ?? [])
        );
        $numeroImagem = $meta['post']['numeroImagem'] ?? '';
        $primeiraPalavra = $meta['post']['primeiraPalavra'] ?? '';
        $nome_imagem = $meta['post']['nome_imagem'] ?? '';
        $nome_imagem_original = $meta['nome_imagem_original'] ?? ($meta['post']['nome_imagem_original'] ?? $nome_imagem);
        $tipo_animacao = $meta['tipo_animacao'] ?? ($meta['post']['tipo_animacao'] ?? null);
        $caminho_base_upload = trim((string)($meta['caminho_base_upload'] ?? ($meta['post']['caminho_base_upload'] ?? '04.Finalizacao/Anima')));

        // Fix common mojibake in incoming POST fields (client may have wrong encoding)
        $nome_funcao = fix_mojibake_worker($nome_funcao);
        $nome_imagem = fix_mojibake_worker($nome_imagem);
        $nome_imagem_original = fix_mojibake_worker($nome_imagem_original);
        $primeiraPalavra = fix_mojibake_worker($primeiraPalavra);
        $contextoFuncao = resolver_contexto_funcao_worker($dataIdFuncoes, $nome_funcao);
        $nome_funcao_efetivo = $contextoFuncao['nome'] ?: $nome_funcao;
        error_log(
            '[upload_worker] contexto da funcao: origem=' . $contextoFuncao['origem']
                . ' dataIdFuncoes=' . implode(',', $dataIdFuncoes)
                . ' funcao_id=' . ($contextoFuncao['funcao_id'] ?? 'n/a')
                . ' codigo=' . ($contextoFuncao['codigo'] ?? 'n/a')
                . " | nome legado={$nome_funcao}"
        );
        // Normalizar componentes do nome do arquivo removendo acentos
        $nomenclatura_clean = removerTodosAcentos_worker($nomenclatura);
        $primeiraPalavra_clean = removerTodosAcentos_worker($primeiraPalavra);
        $nome_imagem_clean = removerTodosAcentos_worker($nome_imagem);

        if ($taskType !== 'animacao') {
            $pasta_funcao = $contextoFuncao['pasta'];
            if (!$pasta_funcao) {
                worker_log(
                    'Função sem pasta mapeada: dataIdFuncoes=' . implode(',', $dataIdFuncoes)
                        . " | nome legado={$nome_funcao}",
                    'ERROR'
                );
                rename($staged, $failedDir . '/' . basename($staged));
                rename($processingMeta, $failedDir . '/' . basename($processingMeta));
                continue;
            }
        }

        $clientes_base = ['/mnt/clientes/2024', '/mnt/clientes/2025', '/mnt/clientes/2026'];
        $upload_ok = '';
        $sftpConnError = '';
        $attemptedDestinos = [];
        // Connect once and reuse across all base-year directories to avoid
        // opening 3 separate TCP connections and to distinguish a network error
        // (Error 101 ENETUNREACHABLE — transient, should retry) from a directory
        // simply not existing (permanent, should fail).
        $sftpDiscover = sftp_connect_safe($ftp_host, $ftp_port, $ftp_user, $ftp_pass, $sftpConnError);
        if ($sftpDiscover) {
            if ($taskType === 'animacao') {
                $baseSubpath = trim($caminho_base_upload !== '' ? $caminho_base_upload : '04.Finalizacao/Anima', '/');
                $baseParent = trim(dirname($baseSubpath), '/.');
                $animaFolder = trim(basename($baseSubpath), '/.');
                foreach ($clientes_base as $base) {
                    $destino_base = $base . '/' . $nomenclatura . '/' . $baseParent;
                    $attemptedDestinos[] = $destino_base . '/' . $animaFolder;
                    if (@$sftpDiscover->is_dir($destino_base)) {
                        $upload_ok = rtrim($destino_base, '/') . '/' . $animaFolder;
                        break;
                    }
                }
            } else {
                foreach ($clientes_base as $base) {
                    $destino_base = $base . '/' . $nomenclatura . '/' . $pasta_funcao;
                    $attemptedDestinos[] = $destino_base;
                    if (@$sftpDiscover->is_dir($destino_base)) {
                        $upload_ok = $destino_base;
                        break;
                    }
                }
            }
        }

        if (!$upload_ok) {
            // SFTP connection failed (e.g. Error 101 ENETUNREACHABLE): this is a
            // transient network issue, NOT a permanent "directory not found" error.
            // Keep the job in-place and retry with exponential backoff.
            if (!$sftpDiscover && $sftpConnError) {
                $meta['attempts']++;
                $maxNetworkRetries = 10;
                if ($meta['attempts'] < $maxNetworkRetries) {
                    $delaySec = min(120, 10 * $meta['attempts']); // 10s, 20s … up to 120s
                    worker_log("SFTP inacessível (tentativa {$meta['attempts']}/{$maxNetworkRetries}): {$sftpConnError}. Aguardando {$delaySec}s.", 'WARN');
                    error_log("[upload_worker] network retry: job {$jobId} attempt {$meta['attempts']}, delay {$delaySec}s");
                    writeMeta($processingMeta, $meta);
                    publishProgress($redis, $jobId, 0, 'retry', "SFTP inacessível (tentativa {$meta['attempts']}): {$sftpConnError}");
                    if (!empty($meta['log_ids'])) {
                        update_log_entries_status($meta['log_ids'], 'aguardando_rede', null, null, null, null);
                    }
                    sleep($delaySec);
                    continue; // leave processing meta in place; picked up next cycle
                }
                // exhausted network retries — fall through to permanent failure below
            }

            $notFoundMsg = "Destino não encontrado para nomenclatura: $nomenclatura";
            if ($sftpConnError) {
                $notFoundMsg .= " (erro de conexão: {$sftpConnError})";
            }
            worker_log($notFoundMsg, 'ERROR');
            error_log('[upload_worker] destinos testados: ' . implode(' | ', $attemptedDestinos));
            append_failed_log($failedDir, $processingMeta, $notFoundMsg . ' | destinos testados: ' . implode(' | ', $attemptedDestinos));
            rename($staged, $failedDir . '/' . basename($staged));
            rename($processingMeta, $failedDir . '/' . basename($processingMeta));
            // Update DB and publish failure
            ensure_db_connection_local();
            create_arquivo_log_table_if_missing();
            $tamanhoFail = file_exists($staged) ? @filesize($staged) : null;
            try {
                create_log_entries_if_missing($processingMeta, $meta, null, null, $tamanhoFail, $tipo);
            } catch (Exception $_) {
            }
            if (!empty($meta['log_ids'])) {
                update_log_entries_status($meta['log_ids'], 'falha', null, null, null, null);
            }
            publishProgress($redis, $jobId, 0, 'failed', 'Destino remoto não encontrado');
            // Slack failure notification
            $colab = $meta['post']['idcolaborador'] ?? null;
            if ($colab) {
                try {
                    send_slack_notification_for_colaborador($colab, $meta, null, null, false);
                } catch (Exception $_) {
                }
            }
            continue;
        }

        $remote_dir = $upload_ok;
        if ($taskType === 'animacao') {
            $remote_dir = $remote_dir . '/' . build_animation_folder_name_worker($nome_imagem_original, $tipo_animacao);
            $nome_final = build_animation_file_name_worker($numeroImagem, $nomenclatura, $tipo_animacao, $ext, $nome_funcao);
        } else {
            $semAcento = removerTodosAcentos_worker($nome_funcao_efetivo);
            $processo = $contextoFuncao['processo']
                ?: strtoupper(mb_substr($semAcento, 0, 3, 'UTF-8'));
            $nome_base = "{$numeroImagem}.{$nomenclatura_clean}-{$primeiraPalavra_clean}-{$tipo}-{$processo}";
            $revisao = resolve_revisao_worker($dataIdFuncoes);
            $nome_final = flow_upload_image_filename($numeroImagem, $nomenclatura_clean, $primeiraPalavra_clean, $tipo, $processo, $revisao, $ext);

            // Regras de pasta determinadas pelo funcao_id de funcao_imagem.
            // O nome legado e usado apenas para jobs antigos sem referencia.
            $codigoFuncao = $contextoFuncao['codigo'];
            $funcao_normalizada = mb_strtolower($nome_funcao, 'UTF-8');
            if ($codigoFuncao === 'PLANTA' || ($codigoFuncao === null && $funcao_normalizada === 'planta humanizada')) {
                // Mantém o apelido de pasta correspondente à função do upload.
                $nomeFuncaoSubpasta = $nome_funcao !== '' ? $nome_funcao : ($contextoFuncao['nome'] ?? '');
                $subpasta_funcao = $contextoFuncao['subpasta']
                    ?? mapSubpastaFuncaoWorker($nomeFuncaoSubpasta);
                $nomeImagemSanitizado = sanitizeFilename_worker($nome_imagem);
                $nome_final = "{$nome_base}-{$revisao}.{$ext}";
                $remote_dir = $remote_dir . "/{$nomeImagemSanitizado}/{$subpasta_funcao}";
            } elseif ($pasta_funcao === '03.Models') {
                $nomeImagemSanitizado = sanitizeFilename_worker($nome_imagem);
                if ($codigoFuncao === 'ALTERACAO' || ($codigoFuncao === null && ($funcao_normalizada === 'alteração' || $funcao_normalizada === 'alteracao'))) {
                    $remote_dir = $remote_dir . "/{$nomeImagemSanitizado}/Final/{$revisao}";
                } else {
                    $mapaSubLegado = [
                        'modelagem' => 'MT',
                        'composição' => 'Comp',
                        'composicao' => 'Comp',
                        'finalização' => 'Final',
                        'finalizacao' => 'Final',
                        'escolha de ângulos' => 'Final',
                        'pré-finalização' => 'Final',
                        'pre-finalizacao' => 'Final',
                    ];
                    $subpasta_funcao = $contextoFuncao['subpasta'] ?? ($mapaSubLegado[$funcao_normalizada] ?? 'OUTROS');
                    $remote_dir = $remote_dir . "/{$nomeImagemSanitizado}/{$subpasta_funcao}";
                }
            } elseif ($codigoFuncao === 'POS_PRODUCAO' || ($codigoFuncao === null && ($funcao_normalizada === 'pós-produção' || $funcao_normalizada === 'pos-producao' || $funcao_normalizada === 'pos-produção'))) {
                // Pós-Produção: nome_final = nome_imagem_revisao.ext em pasta revisao
                $nome_final = "{$nome_imagem_clean}_{$revisao}.{$ext}";
                $remote_dir = $remote_dir . "/{$revisao}";
            }
        }

        // Garantir diretórios remotos existentes
        // Sanitize each remote dir component to avoid characters that cause
        // Windows/SMB to present 8.3 shortnames (e.g. names with degree symbol).
        $parts = explode('/', trim($remote_dir, '/'));
        foreach ($parts as &$p) {
            $p = $taskType === 'animacao'
                ? sanitizeFolderSegment_worker($p)
                : sanitizeFilename_worker($p);
        }
        $remote_dir = '/' . implode('/', $parts);

        $connErrPrep = null;
        $sftpPrep = sftp_connect_safe($ftp_host, $ftp_port, $ftp_user, $ftp_pass, $connErrPrep);
        if (!$sftpPrep) {
            $lastMsg = $connErrPrep ?: 'Falha ao conectar SFTP para preparar diretórios.';
            // Distinguish network errors (transient) from auth failures (permanent)
            $isPrepNetErr = (bool) preg_match('/Error 10[019]|Network is unreachable|Cannot connect|Connection refused|connection timed out/i', $lastMsg);
            if ($isPrepNetErr) {
                $meta['network_retry_count'] = ($meta['network_retry_count'] ?? 0) + 1;
                $maxNetworkCycles = 50;
                if ($meta['network_retry_count'] <= $maxNetworkCycles) {
                    $meta['attempts'] = 0;
                    $meta['network_queued_at'] = date('c');
                    writeMeta($processingMeta, $meta);
                    worker_log("SFTP inacessível ao preparar dirs (ciclo {$meta['network_retry_count']}/{$maxNetworkCycles}): {$lastMsg}", 'WARN');
                    publishProgress($redis, $jobId, 0, 'queued', "Aguardando rede: {$lastMsg}");
                    if (!empty($meta['log_ids'])) {
                        update_log_entries_status($meta['log_ids'], 'aguardando_rede', null, null, null, null);
                    }
                    sleep(30);
                    continue;
                }
            }
            worker_log($lastMsg, 'ERROR');
            append_failed_log($failedDir, $processingMeta, $lastMsg);
            rename($staged, $failedDir . '/' . basename($staged));
            rename($processingMeta, $failedDir . '/' . basename($processingMeta));
            publishProgress($redis, $jobId, 0, 'failed', $lastMsg);
            ensure_db_connection_local();
            if (!empty($meta['log_ids'])) {
                update_log_entries_status($meta['log_ids'], 'falha', null, null, null, null);
            }
            $colab = $meta['post']['idcolaborador'] ?? null;
            if ($colab) {
                try {
                    send_slack_notification_for_colaborador($colab, $meta, null, null, false);
                } catch (Exception $_) {
                }
            }
            continue;
        }
        if (!ensure_remote_dir_recursive($sftpPrep, $remote_dir)) {
            $lastMsg = 'Não foi possível criar/verificar diretórios remotos: ' . $remote_dir;
            worker_log($lastMsg, 'ERROR');
            append_failed_log($failedDir, $processingMeta, $lastMsg);
            rename($staged, $failedDir . '/' . basename($staged));
            rename($processingMeta, $failedDir . '/' . basename($processingMeta));
            publishProgress($redis, $jobId, 0, 'failed', $lastMsg);
            ensure_db_connection_local();
            if (!empty($meta['log_ids'])) {
                update_log_entries_status($meta['log_ids'], 'falha', null, null, null, null);
            }
            // Slack failure notification
            $colab = $meta['post']['idcolaborador'] ?? null;
            if ($colab) {
                try {
                    send_slack_notification_for_colaborador($colab, $meta, null, null, false);
                } catch (Exception $_) {
                }
            }
            continue;
        }
        $remote_path = $remote_dir . '/' . $nome_final;
        $windows_path = to_windows_access_path($remote_path);

        // Persist computed destinations early (helps recovery if process is interrupted)
        $meta['remote_path'] = $remote_path;
        $meta['windows_path'] = $windows_path;
        $meta['nome_final'] = $nome_final;
        $meta['tipo'] = $tipo;
        writeMeta($processingMeta, $meta);

        $isDeferredPdf = !empty($meta['pdf_approval_deferred']) && strtoupper($tipo) === 'PDF';
        $isDeferredByFuncaoId = in_array(
            $contextoFuncao['codigo'] ?? null,
            ['CADERNO', 'FILTRO_ASSETS'],
            true
        );
        $isPdfPreviewRequired = strtoupper($tipo) === 'PDF'
            && (
                $isDeferredPdf
                || $isDeferredByFuncaoId
                || (($contextoFuncao['codigo'] ?? null) === null && pdf_approval_is_deferred_function($nome_funcao))
            );
        if ($isPdfPreviewRequired) {
            $previewPath = generate_pdf_preview_worker($staged, $meta, (string)$jobId, $pdfPreviewDir);
            if ($previewPath !== null) {
                $previewUpdated = pdf_approval_update_preview_path($conn, array_map('intval', $meta['log_ids'] ?? []), $previewPath);
                writeMeta($processingMeta, $meta);
                worker_log("Preview da primeira página do PDF gerado em {$previewPath}.");
                if (!$previewUpdated) {
                    worker_log('Preview gerado, mas não foi possível atualizar preview_path no arquivo_log.', 'ERROR');
                }
            } else {
                worker_log("Não foi possível gerar o preview do PDF {$jobId}; o arquivo continuará disponível para aprovação.", 'WARN');
            }
        }

        // PDFs de Caderno/Filtro ficam no VPS até a aprovação. O caminho do
        // NAS é preparado e persistido, mas o arquivo não é enviado nesta etapa.
        if ($isDeferredPdf) {

            $pendingOk = persist_deferred_pdf_pending(
                $processingMeta,
                $staged,
                $meta,
                $jobId,
                $nome_final,
                $remote_path,
                $tipo,
                $approvalDir
            );
            if ($pendingOk) {
                worker_log("PDF {$jobId} mantido no VPS aguardando aprovação.", 'SUCCESS');
                publishProgress($redis, $jobId, 100, 'awaiting_approval', 'PDF armazenado no VPS aguardando aprovação');
            } else {
                worker_log("PDF {$jobId} não foi persistido no VPS; mantendo job para retry.", 'WARN');
                publishProgress($redis, $jobId, 0, 'retry', 'Falha ao persistir PDF no VPS');
            }
            continue;
        }

        // retry loop with exponential backoff between attempts
        $maxAttempts = 5;
        $ok = false;
        $lastMsg = '';
        $isNetworkError = false;
        while ($meta['attempts'] < $maxAttempts && !$ok && !$shutdown) {
            $meta['attempts']++;
            writeMeta($processingMeta, $meta);

            publishProgress($redis, $jobId, 10, 'connecting', 'Conectando ao SFTP');
            // attempt upload with progress callback
            list($ok, $msg) = enviarArquivoSFTP($ftp_host, $ftp_user, $ftp_pass, $staged, $remote_path, $ftp_port, function ($sent, $total) use ($redis, $jobId) {
                $pct = (int) round(($sent / max(1, $total)) * 100);
                // publish at 25% increments to avoid Redis spam; always publish 0% and 100%
                static $lastPct = -1;
                if ($lastPct < 0 || $pct >= $lastPct + 25 || $pct >= 100) {
                    publishProgress($redis, $jobId, $pct, 'uploading', "Fase 2: Transferindo... {$pct}%");
                    $lastPct = $pct;
                }
            });

            // Detect transient network errors (ENETUNREACHABLE=101, ECONNREFUSED=111, etc.)
            $isNetworkError = (bool) preg_match('/Error 10[019]|Network is unreachable|Cannot connect|Connection refused|connection timed out/i', $msg);

            if (!$ok) {
                publishProgress($redis, $jobId, min(95, 10 + $meta['attempts'] * 15), 'retry', $msg);
                // Sleep between retries so we don't hammer a temporarily unreachable host.
                // Network errors get a longer delay; other errors get a shorter one.
                if ($meta['attempts'] < $maxAttempts && !$shutdown) {
                    $delaySec = $isNetworkError
                        ? min(120, 20 * $meta['attempts'])  // 20s, 40s, 60s, 80s
                        : min(30, 5  * $meta['attempts']);  //  5s, 10s, 15s, 20s
                    worker_log("Tentativa {$meta['attempts']}/{$maxAttempts} falhou: {$msg}. Aguardando {$delaySec}s.", 'WARN');
                    sleep($delaySec);
                }
            }
            $lastMsg = $msg;
            if ($ok) {
                break;
            }
        }

        // after retry loop: finalize
        // Network errors are transient — keep job in queue instead of moving to failed.
        if (!$ok && $isNetworkError) {
            $meta['network_retry_count'] = ($meta['network_retry_count'] ?? 0) + 1;
            $maxNetworkCycles = 50; // guard against permanent network down
            if ($meta['network_retry_count'] <= $maxNetworkCycles) {
                // Reset upload attempts so the next daemon cycle gets a fresh shot.
                $meta['attempts'] = 0;
                $meta['network_queued_at'] = date('c');
                writeMeta($processingMeta, $meta);
                worker_log("Rede inacessível (ciclo de rede {$meta['network_retry_count']}/{$maxNetworkCycles}); job mantido na fila: {$lastMsg}", 'WARN');
                error_log("[upload_worker] network cycle {$meta['network_retry_count']}: keeping job {$jobId} in queue");
                publishProgress($redis, $jobId, 0, 'queued', "Aguardando rede (ciclo {$meta['network_retry_count']}): {$lastMsg}");
                if (!empty($meta['log_ids'])) {
                    update_log_entries_status($meta['log_ids'], 'aguardando_rede', null, null, null, null);
                }
                sleep(30); // brief pause before processing next job in this cycle
                continue;  // leave .processing file in place; daemon will retry
            }
            // exhausted network cycles — fall through to permanent failure
            worker_log("Rede inacessível por {$maxNetworkCycles} ciclos consecutivos; marcando como falha permanente.", 'ERROR');
        }

        if ($ok) {
            $enviadoEm = date('Y-m-d H:i:s');
            worker_log("Enviado com sucesso em {$enviadoEm}: {$remote_path}", 'SUCCESS');
            // calcular tamanho final antes de remover o arquivo local
            $tamanho_final = @filesize($staged) ?: null;

            // Persist success result before DB update / cleanup
            $meta['uploaded_remote'] = true;
            $meta['upload_success_at'] = date('c');
            $meta['tamanho_final'] = $tamanho_final;
            $meta['db_updated'] = false;
            writeMeta($processingMeta, $meta);

            // final DB update and Slack notify (status: concluido) BEFORE cleanup
            ensure_db_connection_local();
            if (empty($meta['log_ids'])) {
                // If enqueue failed to insert, create now.
                $meta['log_status'] = 'concluido';
                try {
                    create_log_entries_if_missing($processingMeta, $meta, $windows_path, $nome_final, $tamanho_final ?: null, $tipo);
                } catch (Exception $_) {
                }
            }
            if (!empty($meta['log_ids'])) {
                // salva caminho acessível no Windows (Z:\) no banco
                update_log_entries_status($meta['log_ids'], 'concluido', $windows_path, $nome_final, $tamanho_final ?: null, $tipo);
                mark_funcao_upload_quitado($meta);
                $meta['db_updated'] = true;
                writeMeta($processingMeta, $meta);
            } else {
                error_log('[upload_worker] ERROR: upload ok but could not determine log_ids; keeping meta for manual recovery');
                // do not cleanup; allow retry
                continue;
            }

            // remover o arquivo staged para evitar acumulo no VPS; se falhar, mover para `sent` como fallback
            if (file_exists($staged)) {
                if (!@unlink($staged)) {
                    @rename($staged, $processedDir . '/' . basename($staged));
                    error_log("[upload_worker] warning: failed to unlink staged, moved to sent as fallback: {$staged}");
                }
            }

            // remover o arquivo de metadados processing; se falhar, mover para `sent` como fallback
            if (file_exists($processingMeta)) {
                if (!@unlink($processingMeta)) {
                    @rename($processingMeta, $processedDir . '/' . basename($processingMeta));
                    error_log("[upload_worker] warning: failed to unlink processing meta, moved to sent as fallback: {$processingMeta}");
                }
            }

            // Remove any duplicate original meta left behind by old race conditions
            cleanup_duplicate_meta_files($baseDir, $jobId, $processingMeta);

            publishProgress($redis, $jobId, 100, 'done', 'Finalizado e removido localmente');
            // send slack to collaborator if present
            $colab = $meta['post']['idcolaborador'] ?? null;
            if ($colab) {
                try {
                    send_slack_notification_for_colaborador($colab, $meta, $windows_path, null, true);
                } catch (Exception $_) {
                }
            }
        } else {
            $detalheErro = "Falha ao enviar (todas tentativas ou erro irreversível): {$lastMsg}";
            if (!empty($remote_path)) {
                $detalheErro .= " | destino remoto: {$remote_path}";
            }
            if (!empty($meta['attempts'])) {
                $detalheErro .= " | tentativas: {$meta['attempts']}";
            }
            worker_log($detalheErro, 'ERROR');
            append_failed_log($failedDir, $processingMeta, $detalheErro);
            rename($staged, $failedDir . '/' . basename($staged));
            rename($processingMeta, $failedDir . '/' . basename($processingMeta));
            publishProgress($redis, $jobId, 0, 'failed', $lastMsg);
            ensure_db_connection_local();
            if (!empty($meta['log_ids'])) {
                update_log_entries_status($meta['log_ids'], 'falha', null, null, null, null);
            }
            // send slack failure notice
            $colab = $meta['post']['idcolaborador'] ?? null;
            if ($colab) {
                try {
                    send_slack_notification_for_colaborador($colab, $meta, $remote_path, null, false);
                } catch (Exception $_) {
                }
            }
        }
    }

    if (!$daemon) {
        break;
    }
    if (!$shutdown) {
        sleep($sleepWhenIdle);
    }
} while (!$shutdown);

worker_log('Worker finalizado.');
