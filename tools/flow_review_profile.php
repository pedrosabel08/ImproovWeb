<?php

/** CLI-only, read-only diagnostic. Never serves the original HTTP endpoint. */
if (PHP_SAPI !== 'cli' && !(PHP_SAPI === 'cli-server' && defined('FR_PROFILE_HTTP'))) {
    http_response_code(404);
    exit;
}
$root = dirname(__DIR__);
$out = $argv[1] ?? sys_get_temp_dir() . '/flow-review-profile';
@mkdir($out, 0700, true);
$mode = $argv[2] ?? 'probe';
// Match the project's .env parser, without relying on Windows is_readable().
foreach (file($root . '/.env', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
    $line = trim($line);
    if ($line === '' || $line[0] === '#' || !str_contains($line, '=')) continue;
    [$key, $value] = explode('=', $line, 2);
    $key = trim($key);
    $value = trim($value);
    if (strlen($value) > 1 && (($value[0] === '"' && substr($value, -1) === '"') || ($value[0] === "'" && substr($value, -1) === "'"))) $value = substr($value, 1, -1);
    if (str_starts_with($key, 'DB_') && getenv($key) === false) putenv($key . '=' . $value);
}
require_once $root . '/config/database.php';
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$GLOBALS['FR_TRACE'] = [];
$GLOBALS['FR_HELPERS'] = [];
function fr_safe_sql(string $sql): bool
{
    return (bool) preg_match('/^\s*(SELECT|SHOW|EXPLAIN)\b/i', $sql)
        && !preg_match('/\b(INTO\s+(OUTFILE|DUMPFILE)|FOR\s+UPDATE|LOCK\s+IN\s+SHARE|GET_LOCK|RELEASE_LOCK|SLEEP|BENCHMARK|LOAD_FILE)\b|;\s*\S/i', $sql);
}
function fr_profile_clock(string $text): string
{
    $clock = getenv('FR_PROFILE_TIME');
    if (!$clock) return $text;
    return str_ireplace('NOW()', "'" . $clock . "'", $text);
}
function fr_profile_source_clock(string $text): string
{
    $clock = getenv('FR_PROFILE_TIME');
    if (!$clock) return $text;
    $text = str_replace(["'now'", '"now"'], var_export($clock, true), $text);
    return preg_replace('/\btime\(\)/', (string)strtotime($clock), $text);
}
function fr_record(string $sql, array $params, float $ms, bool $blocked = false, ?string $error = null, float $prepareMs = 0): void
{
    $stack = [];
    foreach (debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS, 18) as $frame) {
        $f = $frame['function'] ?? '';
        if (preg_match('/^(flow_|motor_|fr_approval|pdf_approval|pendencias_)/', $f)) $stack[] = $f;
    }
    $GLOBALS['FR_TRACE'][] = ['sql' => $sql, 'params' => $params, 'ms' => $ms, 'prepare_ms' => $prepareMs, 'blocked' => $blocked, 'error' => $error, 'stack' => $stack];
}
class FrProfileStatement extends mysqli_stmt
{
    private array $bound = [];
    public function __construct(mysqli $c, private string $sqlText, private float $preparedMs = 0)
    {
        parent::__construct($c, $sqlText);
    }
    public function bind_param(string $types, mixed &...$vars): bool
    {
        $this->bound = &$vars;
        return parent::bind_param($types, ...$vars);
    }
    public function execute(?array $params = null): bool
    {
        $t = hrtime(true);
        $err = null;
        try {
            return parent::execute($params);
        } catch (Throwable $e) {
            $err = $e->getMessage();
            throw $e;
        } finally {
            fr_record($this->sqlText, $params ?? array_values($this->bound), (hrtime(true) - $t) / 1e6, false, $err);
        }
    }
}
class FrProfileConnection extends mysqli
{
    public function prepare(string $query): mysqli_stmt|false
    {
        $query = fr_profile_clock($query);
        if (!fr_safe_sql($query)) {
            fr_record($query, [], 0, true);
            return false;
        }
        $t = hrtime(true);
        try {
            return new FrProfileStatement($this, $query);
        } finally {
            fr_record($query, [], 0, false, null, (hrtime(true) - $t) / 1e6);
        }
    }
    public function query(string $query, int $result_mode = MYSQLI_STORE_RESULT): mysqli_result|bool
    {
        $query = fr_profile_clock($query);
        if (!fr_safe_sql($query)) {
            fr_record($query, [], 0, true);
            return false;
        }
        $t = hrtime(true);
        $err = null;
        try {
            return parent::query($query, $result_mode);
        } catch (Throwable $e) {
            $err = $e->getMessage();
            throw $e;
        } finally {
            fr_record($query, [], (hrtime(true) - $t) / 1e6, false, $err);
        }
    }
    public function readOnly(): void
    {
        parent::query('SET SESSION TRANSACTION READ ONLY');
    }
    public function multi_query(string $query): bool
    {
        throw new RuntimeException('multi_query disabled');
    }
    public function real_query(string $query): bool
    {
        throw new RuntimeException('real_query disabled');
    }
}
function fr_time_source(string $src, array $targets): string
{
    $tokens = token_get_all($src);
    $result = '';
    $pending = null;
    $armed = null;
    $depth = 0;
    $wrapDepth = null;
    foreach ($tokens as $token) {
        $s = is_array($token) ? $token[1] : $token;
        if (is_array($token) && $token[0] === T_FUNCTION) $pending = true;
        elseif ($pending && is_array($token) && $token[0] === T_STRING) {
            $armed = in_array($s, $targets, true) ? $s : null;
            $pending = null;
        }
        if ($s === '{' || (is_array($token) && in_array($token[0], [T_CURLY_OPEN, T_DOLLAR_OPEN_CURLY_BRACES], true))) {
            $depth++;
            $result .= $s;
            if ($armed !== null) {
                $name = var_export($armed, true);
                $result .= "\n\$__frStart = hrtime(true); try {\n";
                $wrapDepth = $depth;
                $armed = null;
                $GLOBALS['FR_WRAPPED'][] = $name;
            }
            continue;
        }
        if ($s === '}') {
            if ($wrapDepth === $depth) {
                $name = array_pop($GLOBALS['FR_WRAPPED']);
                $result .= "\n} finally { \$GLOBALS['FR_HELPERS'][$name][] = (hrtime(true)-\$__frStart)/1e6; }\n";
                $wrapDepth = null;
            }
            $depth--;
        }
        $result .= $s;
    }
    return $result;
}
if ($mode === 'self-test') {
    foreach (['UPDATE x SET y=1', 'ALTER TABLE x ADD y INT', 'CREATE TABLE x(id INT)', 'DELETE FROM x', 'INSERT INTO x VALUES(1)', 'CALL x()', 'SELECT 1; UPDATE x SET y=1', 'SELECT * INTO OUTFILE \'x\' FROM y', 'SELECT GET_LOCK(\'x\',1)', 'SELECT * FROM x FOR UPDATE'] as $sql) {
        if (fr_safe_sql($sql)) throw new RuntimeException('Unsafe SQL accepted');
    }
    foreach (['SELECT 1', 'SHOW INDEX FROM x', 'EXPLAIN SELECT * FROM x', 'SELECT * FROM x WHERE id IN (?,?)'] as $sql) {
        if (!fr_safe_sql($sql)) throw new RuntimeException('Read SQL rejected');
    }
    echo "SQL guard: 10 write/side-effect forms denied, 4 read forms allowed.\n";
    exit;
}
$cfg = improov_db_config();
if (getenv('FR_PROFILE_ISOLATED') === '1') $cfg = ['host' => '127.0.0.1', 'port' => 13317, 'user' => 'root', 'password' => '', 'database' => 'flow_review_fixture'];
$connectStart = hrtime(true);
$conn = new FrProfileConnection($cfg['host'], $cfg['user'], $cfg['password'], $cfg['database'], $cfg['port']);
$conn->set_charset('utf8mb4');
$conn->readOnly();
$connectMs = (hrtime(true) - $connectStart) / 1e6;
if ($mode === 'export-migration-schema') {
    $create = $conn->query('SHOW CREATE TABLE comentarios_imagem')->fetch_assoc()['Create Table'];
    $f = gzopen($out . '/comments-schema.sql.gz', 'wb');
    gzwrite($f, str_replace(["\r", "\n"], ['', ' '], $create) . ";\n");
    gzclose($f);
    echo "Exported comments schema only, no comment data.\n";
    exit;
}
if ($mode === 'export-fixture') {
    $reference = json_decode(file_get_contents($root . '/tmp/flow-review-diagnostic/explain-broad-2.json'), true);
    $tables = array_keys(array_filter($reference['indexes'], fn($v) => is_array($v) && !isset($v['error'])));
    $tables[] = 'entregas_p00_versoes';
    $tables[] = 'comentarios_imagem';
    $tables = array_unique($tables);
    $conn->begin_transaction(MYSQLI_TRANS_START_READ_ONLY | MYSQLI_TRANS_START_WITH_CONSISTENT_SNAPSHOT);
    $file = gzopen($out . '/fixture.sql.gz', 'wb6');
    $counts = [];
    foreach ($tables as $table) {
        try {
            $create = $conn->query('SHOW CREATE TABLE `' . $table . '`')->fetch_assoc()['Create Table'];
        } catch (Throwable $e) {
            continue;
        }
        gzwrite($file, str_replace(["\r", "\n"], ['', ' '], $create) . ";\n");
        if ($table === 'comentarios_imagem') {
            $counts[$table] = 0;
            continue;
        }
        $projection = $table === 'usuario' ? 'idusuario,idcolaborador,nome_slack' : '*';
        $rows = $conn->query('SELECT ' . $projection . ' FROM `' . $table . '`');
        $count = 0;
        while ($row = $rows->fetch_assoc()) {
            $columns = implode(',', array_map(fn($k) => '`' . $k . '`', array_keys($row)));
            $values = implode(',', array_map(fn($v) => $v === null ? 'NULL' : "'" . $conn->real_escape_string((string)$v) . "'", array_values($row)));
            gzwrite($file, 'INSERT INTO `' . $table . '` (' . $columns . ') VALUES (' . $values . ");\n");
            $count++;
        }
        $counts[$table] = $count;
    }
    gzclose($file);
    $conn->rollback();
    file_put_contents($out . '/fixture-counts.json', json_encode($counts, JSON_PRETTY_PRINT));
    echo json_encode(['tables' => count($counts), 'rows' => array_sum($counts), 'counts' => $counts]);
    exit;
}
if ($mode === 'metadata') {
    $sql = "SELECT COUNT(*) AS candidates FROM historico_aprovacoes_imagens hi INNER JOIN funcao_animacao fa ON fa.id=hi.funcao_imagem_id WHERE hi.funcao_animacao_id IS NULL AND hi.funcao_imagem_id IS NOT NULL AND (hi.nome_arquivo LIKE '%-ANI-%' OR hi.imagem LIKE '%-ANI-%' OR hi.caminho_imagem LIKE '%-ANI-%')";
    $data = ['maintenance_candidates' => $conn->query($sql)->fetch_assoc(), 'maintenance_predicate_ms' => end($GLOBALS['FR_TRACE'])['ms']];
    try {
        $data['statement_consumers'] = $conn->query("SELECT NAME, ENABLED FROM performance_schema.setup_consumers WHERE NAME LIKE 'events_statements%'")->fetch_all(MYSQLI_ASSOC);
    } catch (Throwable $e) {
        $data['statement_consumers_error'] = $e->getCode();
    }
    file_put_contents($out . '/metadata.json', json_encode($data, JSON_PRETTY_PRINT));
    echo json_encode($data, JSON_PRETTY_PRINT);
    exit;
}
if ($mode === 'probe') {
    // Select actual user/collaborator mappings and estimate authorized workload; no names exported.
    $sql = "SELECT u.idusuario, u.idcolaborador, COUNT(DISTINCT CASE WHEN o.status_obra=0 AND i.substatus_id<>7 THEN f.idfuncao_imagem END) AS associated_tasks FROM usuario u LEFT JOIN funcao_imagem f ON f.colaborador_id=u.idcolaborador LEFT JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=f.imagem_id LEFT JOIN obra o ON o.idobra=i.obra_id GROUP BY u.idusuario,u.idcolaborador ORDER BY associated_tasks DESC";
    $rows = $conn->query($sql)->fetch_all(MYSQLI_ASSOC);
    file_put_contents($out . '/users.json', json_encode($rows, JSON_PRETTY_PRINT));
    echo json_encode(['connected' => true, 'version' => $conn->server_info, 'connect_ms' => $connectMs, 'users' => $rows], JSON_PRETTY_PRINT);
    exit;
}
if ($mode === 'run') {
    $sourceRoot = getenv('FR_PROFILE_SOURCE') ?: $root;
    $uid = (int) ($argv[3] ?? 1);
    $cid = (int) ($argv[4] ?? 0);
    $label = $argv[5] ?? (string)$uid;
    $shadow = $out . '/source';
    @mkdir($shadow . '/helpers', 0700, true);
    @mkdir($shadow . '/FlowReview', 0700, true);
    @mkdir($shadow . '/Entregas', 0700, true);
    copy($sourceRoot . '/Entregas/prazo_entrega_helper.php', $shadow . '/Entregas/prazo_entrega_helper.php');
    $targets = ['flow_review_prioridade_enriquecer', 'flow_review_pending_enrich', 'flow_imagens_contextos_operacionais_lote', 'motor_requisitos_preparar_lote', 'motor_requisitos_avaliar_funcao_imagem', 'fr_approval_media_ensure_schema', 'pdf_approval_ensure_schema', 'flow_janela_ultimos_ciclos_lote'];
    foreach (glob($sourceRoot . '/helpers/*.php') as $path) file_put_contents($shadow . '/helpers/' . basename($path), fr_time_source(fr_profile_source_clock(file_get_contents($path)), $targets));
    foreach (['approval_media_schema.php', 'pdf_approval_helpers.php'] as $file) file_put_contents($shadow . '/FlowReview/' . $file, fr_time_source(file_get_contents($sourceRoot . '/FlowReview/' . $file), $targets));
    $src = fr_profile_source_clock(file_get_contents($sourceRoot . '/FlowReview/atualizar.php'));
    $src = preg_replace('~^.*(?:session_bootstrap\.php|/conexao\.php).*\R~m', '', $src);
    $src = str_replace('// ==== SLA DATA ====', '$__frSlaStart=hrtime(true); // ==== SLA DATA ====', $src);
    $src = str_replace('// ==== END SLA DATA ====', '$GLOBALS["FR_HELPERS"]["sla_block"][]=(hrtime(true)-$__frSlaStart)/1e6; // ==== END SLA DATA ====', $src);
    file_put_contents($shadow . '/FlowReview/atualizar.php', $src);
    $_SESSION = ['logado' => true, 'idusuario' => $uid, 'idcolaborador' => $cid];
    $GLOBALS['FR_TRACE'] = [];
    $__frRunStartedAt = hrtime(true);
    ob_start();
    $caught = null;
    try {
        require $shadow . '/FlowReview/atualizar.php';
    } catch (Throwable $e) {
        $caught = get_class($e) . ': ' . $e->getMessage();
    }
    $json = ob_get_clean();
    $elapsed = (hrtime(true) - $__frRunStartedAt) / 1e6;
    $payload = json_decode($json, true);
    $timings = isset($flowReviewFinishedAt) ? ['base' => ($flowReviewPriorityStartedAt - $flowReviewStartedAt) / 1e6, 'priority' => ($flowReviewPendingStartedAt - $flowReviewPriorityStartedAt) / 1e6, 'pending' => ($flowReviewFinishedAt - $flowReviewPendingStartedAt) / 1e6, 'total' => ($flowReviewFinishedAt - $flowReviewStartedAt) / 1e6] : null;
    $trace = $GLOBALS['FR_TRACE'];
    $executions = array_filter($trace, fn($q) => !$q['blocked'] && $q['prepare_ms'] == 0);
    $report = ['label' => $label, 'uid' => $uid, 'cid' => $cid, 'connect_ms' => $connectMs, 'wall_ms' => $elapsed, 'server_timing_ms' => $timings, 'helpers_ms' => $GLOBALS['FR_HELPERS'], 'sql_count' => count($executions), 'sql_execute_ms' => array_sum(array_column($executions, 'ms')), 'sql_prepare_ms' => array_sum(array_column($trace, 'prepare_ms')), 'blocked_writes' => count(array_filter($trace, fn($q) => $q['blocked'])), 'tasks' => isset($payload['tarefas']) ? count($payload['tarefas']) : null, 'json_bytes' => strlen($json), 'json_gzip_bytes' => strlen(gzencode($json)), 'task_types' => isset($payload['tarefas']) ? array_count_values(array_column($payload['tarefas'], 'tipo_tarefa')) : null, 'error' => $caught ?? ($payload['mensagem'] ?? null), 'peak_memory_bytes' => memory_get_peak_usage(true), 'trace' => $trace];
    file_put_contents($out . '/' . $label . '.json', json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    if (getenv('FR_PROFILE_SAVE_PAYLOAD') === '1') file_put_contents($out . '/' . $label . '.payload.json', $json);
    unset($report['trace']);
    foreach ($report['helpers_ms'] as &$values) $values = ['calls' => count($values), 'total_ms' => array_sum($values), 'max_ms' => max($values)];
    unset($values);
    if (defined('FR_PROFILE_HTTP')) {
        header('Content-Type: application/json; charset=utf-8');
        echo $json;
    } else echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit($report['error'] ? 1 : 0);
}
if ($mode === 'explain') {
    $input = json_decode(file_get_contents($argv[3]), true);
    $plans = [];
    $indexes = [];
    foreach ($input['trace'] as $q) {
        if ($q['blocked'] || $q['prepare_ms'] > 0 || !preg_match('/^\s*SELECT\b/i', $q['sql'])) continue;
        $key = sha1($q['sql']);
        if (isset($plans[$key])) continue;
        try {
            $stmt = $conn->prepare('EXPLAIN ' . $q['sql']);
            $stmt->execute($q['params']);
            $rows = $stmt->get_result()->fetch_all(MYSQLI_ASSOC);
            $plans[$key] = ['sql' => $q['sql'], 'execution_ms' => $q['ms'], 'plan' => $rows];
        } catch (Throwable $e) {
            $plans[$key] = ['sql' => $q['sql'], 'error' => $e->getMessage()];
        }
        preg_match_all('/\b(?:FROM|JOIN)\s+`?([a-z_][a-z0-9_]*)`?/i', $q['sql'], $tables);
        foreach (array_unique($tables[1]) as $table) {
            if (isset($indexes[$table]) || strcasecmp($table, 'information_schema') === 0) continue;
            try {
                $indexes[$table] = $conn->query('SHOW INDEX FROM `' . $table . '`')->fetch_all(MYSQLI_ASSOC);
            } catch (Throwable $e) {
                $indexes[$table] = ['error' => $e->getMessage()];
            }
        }
    }
    $path = $out . '/explain-' . basename($argv[3]);
    file_put_contents($path, json_encode(['plans' => $plans, 'indexes' => $indexes], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    echo json_encode(['plans' => count($plans), 'tables' => count($indexes), 'path' => $path]);
    exit;
}
throw new RuntimeException('Unknown diagnostic mode');
