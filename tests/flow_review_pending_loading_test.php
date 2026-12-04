<?php
/** Exercise the production loaders with instrumented read-only database/helper doubles. */
namespace FlowReviewLoadingTest;
require_once __DIR__ . '/../helpers/flow_review_pending_helper.php';

function load_production_function(string $path, string $name): void {
    $source = file_get_contents(__DIR__ . '/../' . $path);
    $start = strpos($source, 'function ' . $name . '(');
    if ($start === false || !preg_match('/\r?\n}\r?\n/', $source, $end, PREG_OFFSET_CAPTURE, $start)) {
        throw new \RuntimeException("Function not found: $name");
    }
    eval('namespace FlowReviewLoadingTest; ' . substr($source, $start, $end[0][1] + strlen($end[0][0]) - $start));
}
load_production_function('helpers/imagem_contexto_operacional_helper.php', 'flow_imagens_contextos_operacionais_lote');
load_production_function('helpers/flow_review_pending_helper.php', 'flow_review_pending_enrich');

class Result {
    private int $offset = 0;
    public function __construct(private array $rows) {}
    public function fetch_all(int $mode): array { return $this->rows; }
    public function fetch_assoc(): ?array { return $this->rows[$this->offset++] ?? null; }
}
class Statement {
    public function __construct(private mysqli $db, private string $sql) {}
    public function bind_param($types, &...$args): void {}
    public function execute(): void {}
    public function get_result(): Result {
        return new Result(str_contains($this->sql, 'FROM funcao_imagem fi') ? $this->db->tasks : $this->db->images);
    }
    public function close(): void {}
}
class mysqli {
    public array $trace = [];
    public array $queries = [];
    public array $logs = [];
    public array $requirements = [];
    public array $cycles = [];
    public array $reviews = [];
    public array $history = [];
    public array $tasks = [];
    public array $images = [['id' => 7, 'obra_id' => 1, 'status_id' => 2]];
    public function prepare(string $sql): Statement { $this->queries[] = $sql; return new Statement($this, $sql); }
    public function query(string $sql): Result {
        $this->queries[] = $sql;
        if (str_contains($sql, 'SELECT DISTINCT')) return new Result([['id' => 7]]);
        if (str_contains($sql, 'FROM historico_aprovacoes')) return new Result($this->reviews);
        if (str_contains($sql, 'FROM historico_imagens')) return new Result($this->history);
        throw new \RuntimeException('Unexpected query: ' . $sql);
    }
}
function flow_execucao_carregar_logs(mysqli $db, array $tasks): array { $db->trace[] = 'logs'; return $db->logs; }
function flow_tarefa_contextos_planejamento_lote(mysqli $db, array $tasks): array { $db->trace[] = 'planning'; return []; }
function motor_requisitos_preparar_lote(mysqli $db, array $ids): void { if ($ids) $db->trace[] = 'prepare'; }
function motor_requisitos_avaliar_funcao_imagem(mysqli $db, int $id): array {
    $db->trace[] = 'requirements:' . $id;
    return $db->requirements[$id] ?? ['elegivel' => true, 'requisitos_avaliados' => []];
}
function flow_janela_ultimos_ciclos_lote(mysqli $db, array $ids): array { $db->trace[] = 'cycles'; return $db->cycles; }
function flow_imagem_fluxo_fontes_lote(mysqli $db, array $images): array { $db->trace[] = 'flow'; return []; }
function check(bool $value, string $message): void { if (!$value) throw new \RuntimeException($message); }
function task(int $id, int $function, string $status): array {
    return ['idfuncao_imagem' => $id, 'imagem_id' => 7, 'funcao_id' => $function,
        'status' => $status, 'responsavel_id' => 8, 'responsavel_nome' => 'Responsável'];
}
function log_event(string $time, string $from, string $to): array {
    return ['data' => '2026-12-01 ' . $time, 'status_anterior' => $from, 'status_novo' => $to];
}
function expected_categories(mysqli $db): array {
    $full = flow_imagens_contextos_operacionais_lote($db, [7]);
    check(isset($full[7]['fluxo']) && !isset($full[7]['logs_operacionais']), 'Default context contract must stay unchanged');
    return \flow_review_pending_classify($full, $db->logs, \flow_review_pending_round_starts($db->history));
}
function clear_trace(mysqli $db): void { $db->trace = []; $db->queries = []; }
function no_presentation_work(mysqli $db): void {
    check(!in_array('planning', $db->trace, true), 'Review must not load production planning');
    check(!in_array('flow', $db->trace, true), 'Review must not load presentation flow sources');
    check(count(array_filter($db->trace, static fn ($item) => $item === 'logs')) === 1, 'Task history must be loaded exactly once');
}

// Ordinary pending statuses need states/cycles, but no dependency graph evaluation.
$db = new mysqli();
$db->tasks = [task(1, 2, 'Em aprovação'), task(2, 3, 'Ajuste'), task(3, 4, 'Aprovado com ajustes'),
    task(4, 5, 'Aprovado com ajustes'), task(5, 6, 'Aprovado com ajustes'), task(6, 7, 'Aprovado com ajustes'), task(7, 1, 'Aguardando Direção')];
$expected = expected_categories($db);
check(count(array_filter($db->trace, static fn ($item) => str_starts_with($item, 'requirements:'))) === 7, 'Full context must still evaluate every task');
clear_trace($db);
$response = $db->tasks;
flow_review_pending_enrich($db, $response);
no_presentation_work($db);
check($db->trace === ['logs', 'cycles'], 'Terminal/status-only path must skip all requirement evaluations');
check(!array_filter($db->queries, static fn ($sql) => str_contains($sql, 'SELECT DISTINCT')), 'Status-only path must not expand related images');
foreach ($response as $row) check($row['flow_review_pending_category'] === $expected[$row['idfuncao_imagem']], 'Fast path changed eligibility');
echo "OK: caminho comum mantém categorias; planejamento/fluxo 1→0; avaliações 7→0; histórico carregado uma vez.\n";

// Intermediate adjustments still require the official graph; evaluations already done
// by priority are reused only inside this snapshot, never across requests.
$db = new mysqli();
$db->tasks = [task(20, 2, 'Aprovado com ajustes'), task(30, 3, 'Aprovado com ajustes'), task(40, 4, 'Em aprovação')];
$db->logs = [20 => [log_event('08:00:00', 'Em aprovação', 'Aprovado com ajustes')],
    30 => [log_event('09:00:00', 'Não iniciado', 'Em andamento'), log_event('10:00:00', 'Em aprovação', 'Aprovado com ajustes')],
    40 => [log_event('11:00:00', 'Não iniciado', 'Em andamento'), log_event('12:00:00', 'Em andamento', 'Em aprovação')]];
foreach ([30 => 20, 40 => 30] as $id => $parent) {
    $db->requirements[$id] = ['elegivel' => true, 'requisitos_avaliados' => [[
        'obrigatorio' => true, 'tipo' => 'PRODUCAO', 'codigo' => 'FUNCAO_ANTERIOR_CONCLUIDA', 'origem_tarefa' => ['id' => $parent],
    ]]];
}
$expected = expected_categories($db);
clear_trace($db);
$response = $db->tasks;
flow_review_pending_enrich($db, $response, [40 => $db->requirements[40]]);
no_presentation_work($db);
check(in_array('requirements:30', $db->trace, true) && !in_array('requirements:40', $db->trace, true), 'Reuse must avoid repeated evaluation without skipping new candidates');
check((bool) array_filter($db->queries, static fn ($sql) => str_contains($sql, 'SELECT DISTINCT')), 'Intermediate path must retain related-image discovery');
check(!(bool) array_filter($db->queries, static fn ($sql) => str_contains($sql, 'WHERE latest.funcao_imagem_id = h.funcao_imagem_id')), 'Latest review must use a grouped lookup, not one subquery per historical row');
foreach ($response as $row) check($row['flow_review_pending_category'] === $expected[$row['idfuncao_imagem']], 'Graph path changed eligibility');
echo "OK: ajustes intermediários preservam dependências e reutilizam avaliações do snapshot.\n";

// Explicit same-status resubmission still overrides stale round evidence.
$db->history = [['imagem_id' => 7, 'status_id' => 3, 'status_nome' => 'R01', 'data_movimento' => '2026-12-02 08:00:00']];
$db->reviews = [['funcao_imagem_id' => 40, 'status_anterior' => 'Em aprovação', 'status_novo' => 'Em aprovação', 'data' => '2026-12-02 09:00:00']];
$response = $db->tasks;
flow_review_pending_enrich($db, $response);
check($response[2]['flow_review_pending_category'] === 'approval', 'Grouped latest review lost current-round resubmission');

// Animation IDs must not trigger image-context work or collide with image task IDs.
$db = new mysqli();
$response = [['idfuncao_imagem' => 20, 'tipo_tarefa' => 'animacao', 'status' => 'Em aprovação']];
flow_review_pending_enrich($db, $response);
check(!$db->queries && !$db->trace && $response[0]['flow_review_pending_category'] === 'approval', 'Animation-only response must not read image contexts');
echo "OK: reenvio na rodada atual e isolamento de animações preservados.\n";
