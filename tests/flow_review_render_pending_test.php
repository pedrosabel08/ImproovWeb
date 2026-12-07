<?php
/** Execute the existing Render writer against a database double; no real database or network. */
namespace FlowReviewRenderPendingTest;
require_once __DIR__ . '/../helpers/flow_review_pending_helper.php';

// Isolate one existing handler without executing ajax.php's session/router side effects.
$source = file_get_contents(__DIR__ . '/../Render/ajax.php');
$start = strpos($source, 'function render_mark_finalizacao_file_pending(');
if ($start === false || !preg_match('/\r?\n}\r?\n/', $source, $end, PREG_OFFSET_CAPTURE, $start)) {
    throw new \RuntimeException('Render handler not found');
}
$body = substr($source, $start, $end[0][1] + strlen($end[0][0]) - $start);
eval('namespace FlowReviewRenderPendingTest; ' . $body);

// Deadline updates and window closure have their own suites. Here the writer takes its
// existing unchanged-deadline branch, so its actual UPDATE applies Finalizado.
function funcao_imagem_prazo_atualizar($conn, $id, $date, $context): array { return ['alterado' => false]; }
function flow_janela_schema_disponivel($conn): bool { return false; }

class Result {
    public function __construct(private ?array $row) {}
    public function fetch_assoc(): ?array { return $this->row; }
}
class Statement {
    private array $args = [];
    private ?array $row = null;
    public function __construct(private Database $db, private string $sql) {}
    public function bind_param($types, &...$args): void { $this->args = $args; }
    public function execute(): bool {
        if (str_starts_with($this->sql, 'UPDATE funcao_imagem')) {
            $id = $this->args[0];
            $this->db->tasks[$id]['status'] = 'Finalizado';
            $this->db->tasks[$id]['requires_file_upload'] = 1;
            $this->db->tasks[$id]['file_uploaded_at'] = null;
        } elseif (str_contains($this->sql, 'SELECT prazo, status')) {
            $this->row = $this->db->tasks[$this->args[0]] ?? null;
        } else {
            foreach ($this->db->tasks as $task) {
                if ($task['imagem_id'] === $this->args[0] && $task['funcao_id'] === ($this->args[1] ?? 4)) {
                    $this->row = $task;
                    break;
                }
            }
        }
        return true;
    }
    public function get_result(): Result { return new Result($this->row); }
    public function close(): void {}
}
class Database {
    public array $tasks = [];
    public function prepare(string $sql): Statement { return new Statement($this, $sql); }
}
function category(array $task): ?string {
    $context = \flow_imagem_contexto_operacional_montar(['id' => 7], [$task], [], [], []);
    return \flow_review_pending_classify([7 => $context], [])[$task['idfuncao_imagem']];
}
foreach ([4, 6] as $function) {
    $db = new Database();
    $db->tasks[10] = ['idfuncao_imagem' => 10, 'imagem_id' => 7, 'funcao_id' => $function,
        'status' => 'Aprovado com ajustes', 'responsavel_id' => 8, 'prazo' => date('Y-m-d')];
    if (category($db->tasks[10]) !== 'adjustment') throw new \RuntimeException('Missing pending adjustment');
    $id = render_mark_finalizacao_file_pending($db, 7, 8);
    if ($id !== 10 || $db->tasks[10]['status'] !== 'Finalizado' || category($db->tasks[10]) !== null) {
        throw new \RuntimeException('Existing render approval transition must remove pending task');
    }
}
echo "OK: escritor existente do Render finaliza funções 4/6 e remove pendências.\n";
