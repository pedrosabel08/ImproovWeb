<?php

/** Integration against the explicitly created localhost fixture, never production. */
if (PHP_SAPI !== 'cli' || !in_array('--isolated-fixture', $argv, true)) exit(2);
require_once __DIR__ . '/../helpers/flow_review_pending_helper.php';
class EvidenceConnection extends mysqli
{
    public int $reads = 0;
    public function prepare(string $query): mysqli_stmt|false
    {
        $this->reads++;
        return parent::prepare($query);
    }
    public function query(string $query, int $result_mode = MYSQLI_STORE_RESULT): mysqli_result|bool
    {
        $this->reads++;
        return parent::query($query, $result_mode);
    }
}
$conn = new EvidenceConnection('127.0.0.1', 'root', '', 'flow_review_fixture', 13317);
$conn->set_charset('utf8mb4');
$conn->query('SET SESSION TRANSACTION READ ONLY');
$baseline = __DIR__ . '/../tmp/flow-review-optimization/baseline/helpers/';
function load_legacy(string $path, string $name, array $renames = []): void
{
    $source = file_get_contents($path);
    $start = strpos($source, 'function ' . $name . '(');
    if ($start === false || !preg_match('/\r?\n}\r?\n/', $source, $end, PREG_OFFSET_CAPTURE, $start)) throw new RuntimeException('Legacy function not found');
    $body = substr($source, $start, $end[0][1] + strlen($end[0][0]) - $start);
    $body = str_replace(array_keys($renames), array_values($renames), $body);
    eval(str_replace('function ' . $name . '(', 'function legacy_' . $name . '(', $body));
}
foreach (['motor_requisitos_finalizacao_da_imagem', 'motor_requisitos_entrega_registrada_na_etapa', 'motor_requisitos_modelagem_base_fachada'] as $fn) load_legacy($baseline . 'motor_requisitos_helper.php', $fn);
foreach (['motor_requisitos_checklist_projeto', 'motor_requisitos_itens_projeto'] as $fn) load_legacy($baseline . 'motor_requisitos_helper.php', $fn);
load_legacy($baseline . 'pendencias_operacionais_helper.php', 'pendencias_operacionais_fotografico_plano_estado');
load_legacy($baseline . 'pendencias_operacionais_helper.php', 'pendencias_operacionais_fotografico_requirement_estado', ['pendencias_operacionais_fotografico_plano_estado(' => 'legacy_pendencias_operacionais_fotografico_plano_estado(']);
motor_requisitos_iniciar_snapshot($conn);
$ids = array_column($conn->query('SELECT idfuncao_imagem FROM funcao_imagem')->fetch_all(MYSQLI_ASSOC), 'idfuncao_imagem');
motor_requisitos_preparar_lote($conn, $ids);
$key = spl_object_id($conn);
$template = current(array_filter($GLOBALS['MOTOR_REQUISITOS_CACHE'][$key]['contexts']));
$missing = array_replace($template, ['imagem_id' => 1999999, 'imagem_principal_id' => null, 'obra_id' => 1999999, 'funcao_id' => 5]);
motor_requisitos_preparar_evidencias_lote($conn, [$missing, array_replace($missing, ['funcao_id' => 6])]);
$cache = $GLOBALS['MOTOR_REQUISITOS_CACHE'][$key];
$checks = 0;
function same($actual, $expected, string $label): void
{
    if ($actual !== $expected) throw new RuntimeException('Evidence divergence: ' . $label . "\n" . json_encode([$actual, $expected], JSON_UNESCAPED_UNICODE));
}
foreach ($cache['evidencias']['finalizacoes'] as $image => $row) {
    same(motor_requisitos_finalizacao_da_imagem($conn, (int)$image), legacy_motor_requisitos_finalizacao_da_imagem($conn, (int)$image), 'finalization ' . $image);
    $checks++;
}
foreach ($cache['evidencias']['fachadas'] as $obra => $row) {
    same(motor_requisitos_modelagem_base_fachada($conn, (int)$obra), legacy_motor_requisitos_modelagem_base_fachada($conn, (int)$obra), 'facade ' . $obra);
    $checks++;
}
foreach ($cache['evidencias']['entregas'] as $tuple => $row) {
    [$obra, $image, $status] = array_map('intval', explode(':', $tuple));
    same(motor_requisitos_entrega_registrada_na_etapa($conn, $obra, $image, $status), legacy_motor_requisitos_entrega_registrada_na_etapa($conn, $obra, $image, $status), 'delivery ' . $tuple);
    $checks++;
}
foreach ($cache['evidencias']['renders'] as $tuple => $row) {
    [$image, $status] = array_map('intval', explode(':', $tuple));
    $stmt = $conn->prepare('SELECT r.idrender_alta,r.status,r.responsavel_id,c.nome_colaborador FROM render_alta r LEFT JOIN colaborador c ON c.idcolaborador=r.responsavel_id WHERE r.imagem_id=? AND r.status_id=? AND r.excluido_em IS NULL ORDER BY r.idrender_alta DESC LIMIT 1');
    $stmt->bind_param('ii', $image, $status);
    $stmt->execute();
    same($row, $stmt->get_result()->fetch_assoc() ?: null, 'render ' . $tuple);
    $stmt->close();
    $checks++;
}
foreach ($cache['fotografico_links'] as $obra => $row) {
    same(pendencias_operacionais_fotografico_requirement_estado($conn, (int)$obra), legacy_pendencias_operacionais_fotografico_requirement_estado($conn, (int)$obra), 'photographic ' . $obra);
    $checks++;
}
foreach ($cache['checklists'] as $obra => $row) {
    unset($GLOBALS['MOTOR_REQUISITOS_CACHE'][$key]['checklists'][$obra]);
    same($row ?: null, legacy_motor_requisitos_checklist_projeto($conn, (int)$obra), 'checklist ' . $obra);
    $checks++;
}
foreach ($cache['checklist_items'] ?? [] as $id => $items) {
    unset($GLOBALS['MOTOR_REQUISITOS_CACHE'][$key]['checklist_items'][$id]);
    same($items, legacy_motor_requisitos_itens_projeto($conn, (int)$id), 'checklist items ' . $id);
    $checks++;
}
same(array_key_exists('1999999:' . (int)$missing['imagem_status_id'], $GLOBALS['MOTOR_REQUISITOS_CACHE'][$key]['evidencias']['renders']), true, 'negative evidence retained');
motor_requisitos_preparar_lote($conn, [1999998]);
$before = $conn->reads;
motor_requisitos_avaliar_funcao_imagem($conn, 1999998);
motor_requisitos_finalizacao_da_imagem($conn, 1999999);
motor_requisitos_entrega_registrada_na_etapa($conn, 1999999, 1999999, (int)$missing['imagem_status_id']);
same($conn->reads, $before, 'known absent task/evidence must not query again');
$history = flow_review_historicos_lote($conn, [990001], 'animacao')[990001];
same($history['sla_inicio'], '2026-12-07 09:00:00', 'chronological SLA');
same($history['data'], '2026-12-07 08:00:00', 'last event by ID');
same($history['status_novo'], 'Aguardando Direção', 'last status by ID');
echo "OK: $checks scalar/batch evidence comparisons, including absent records and P00 fallback.\n";
