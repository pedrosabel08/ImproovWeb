<?php
require_once __DIR__ . '/config/session_bootstrap.php';
include 'conexao.php';
require_once __DIR__ . '/Render/deadline_flow.php';
require_once __DIR__ . '/helpers/render_finalidade_helper.php';
// session_start();
header('Content-Type: application/json');

if (!isset($_SESSION['idcolaborador'])) {
    echo json_encode(['status' => 'erro', 'message' => 'Sessão expirada. Faça login novamente.']);
    exit;
}

$responsavel_id = $_SESSION['idcolaborador'];
$data = json_decode(file_get_contents("php://input"), true);
$response = [];

if (!$data || !isset($data['imagem_id']) || !isset($data['status_id'])) {
    echo json_encode(['status' => 'erro', 'message' => 'Dados incompletos ou inválidos.']);
    exit;
}

$imagem_id = $data['imagem_id'];
$status_id = $data['status_id'];
$notificar = isset($data['notificar']) && $data['notificar'] == "1";
$finalizador_id = isset($data['finalizador']) ? intval($data['finalizador']) : null;
$data_id_funcao = isset($data['data_id_funcao']) ? intval($data['data_id_funcao']) : null;

function clear_requires_render_send_for_render(mysqli $conn, int $imagem_id, int $status_id): void
{
    $columnCheck = $conn->query("SHOW COLUMNS FROM funcao_imagem LIKE 'requires_render_send'");
    if (!($columnCheck instanceof mysqli_result)) {
        return;
    }

    $hasColumn = $columnCheck->num_rows > 0;
    $columnCheck->free();
    if (!$hasColumn) {
        return;
    }

    $stmt = $conn->prepare(
        "UPDATE funcao_imagem fi
            SET fi.requires_render_send = 0
          WHERE fi.imagem_id = ?
            AND fi.requires_render_send = 1
            AND EXISTS (
                SELECT 1
                 FROM render_alta ra
                 WHERE ra.imagem_id = fi.imagem_id
                   AND ra.status_id = ?
                   AND " . flow_render_productive_sql($conn, 'ra') . "
                   AND COALESCE(ra.status, '') <> 'Arquivado'
                 LIMIT 1
            )"
    );
    if (!$stmt) {
        error_log('[addRender] falha ao preparar limpeza de requires_render_send: ' . ($conn->error ?? 'sem detalhe'));
        return;
    }

    $stmt->bind_param('ii', $imagem_id, $status_id);
    if (!$stmt->execute()) {
        error_log('[addRender] falha ao limpar requires_render_send: ' . ($stmt->error ?? 'sem detalhe'));
    }
    $stmt->close();
}

// Se notificar for verdadeiro, apenas envia a notificação e encerra
if ($notificar && $finalizador_id) {
    // Busca o nome da imagem
    $stmt_nome = $conn->prepare("SELECT imagem_nome FROM imagens_cliente_obra WHERE idimagens_cliente_obra = ?");
    if (!$stmt_nome) {
        echo json_encode(['status' => 'erro', 'message' => 'Erro ao preparar consulta de imagem: ' . $conn->error]);
        exit;
    }
    $stmt_nome->bind_param("i", $imagem_id);
    $stmt_nome->execute();
    $stmt_nome->bind_result($imagem_nome);
    $stmt_nome->fetch();
    $stmt_nome->close();

    // Busca o nome do status
    $stmt_status = $conn->prepare("SELECT nome_status FROM status_imagem WHERE idstatus = ?");
    if (!$stmt_status) {
        echo json_encode(['status' => 'erro', 'message' => 'Erro ao preparar consulta de status: ' . $conn->error]);
        exit;
    }
    $stmt_status->bind_param("i", $status_id);
    $stmt_status->execute();
    $stmt_status->bind_result($nome_status);
    $stmt_status->fetch();
    $stmt_status->close();

    $mensagem = "Imagem {$imagem_nome} pode ser feito o render {$nome_status}";

    $conn->begin_transaction();
    try {
        // Corrigido: não envia data, deixa o banco preencher
        $stmt_notif = $conn->prepare("insert into notificacoes_gerais (colaborador_id, mensagem, lida, funcao_imagem_id) VALUES (?, ?, 0, ?)");
        if (!$stmt_notif) {
            throw new RuntimeException('Erro no prepare: ' . $conn->error);
        }
        $stmt_notif->bind_param("isi", $finalizador_id, $mensagem, $data_id_funcao);
        $stmt_notif->execute();
        $stmt_notif->close();

        // Cria um render novo ou reativa o registro lógico arquivado.
        $stmt_existing = $conn->prepare(
            "SELECT idrender_alta, status FROM render_alta WHERE imagem_id = ? AND status_id = ? AND " . flow_render_productive_sql($conn) . " LIMIT 1"
        );
        $stmt_existing->bind_param('ii', $imagem_id, $status_id);
        $stmt_existing->execute();
        $existingRender = $stmt_existing->get_result()->fetch_assoc();
        $stmt_existing->close();
        if ($existingRender) {
            if ((string) $existingRender['status'] !== 'Arquivado') {
                throw new RuntimeException('Render com esta combinação de imagem e status já existe.');
            }
            $idRenderAdicionado = (int) $existingRender['idrender_alta'];
            deadline_flow_reactivate_archived_locked(
                $conn,
                $idRenderAdicionado,
                (int) $finalizador_id
            );
        } else {
            $stmt_render = $conn->prepare("INSERT INTO render_alta (status, imagem_id, responsavel_id, status_id) VALUES ('Não iniciado',?, ?, ?)");
            $stmt_render->bind_param("iii", $imagem_id, $finalizador_id, $status_id);
            $stmt_render->execute();
            $idRenderAdicionado = $conn->insert_id;
            $stmt_render->close();
            deadline_flow_ensure_initial_attempt($conn, (int) $idRenderAdicionado);
        }
        clear_requires_render_send_for_render($conn, (int) $imagem_id, (int) $status_id);
        $conn->commit();

        $response = [
            'status' => 'sucesso',
            'notificado' => true,
            'mensagem_notificacao' => $mensagem,
            'idrender' => $idRenderAdicionado
        ];
    } catch (Throwable $e) {
        $conn->rollback();
        $response = ['status' => 'erro', 'message' => 'Erro ao criar o render: ' . $e->getMessage()];
    }

    echo json_encode($response);
    exit;
}
// Se não for apenas notificação, continua com o fluxo normal:
$conn->begin_transaction();

try {
    // Verifica se imagem existe
    $stmt_check_exists = $conn->prepare("SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE idimagens_cliente_obra = ?");
    $stmt_check_exists->bind_param("i", $imagem_id);
    $stmt_check_exists->execute();
    $stmt_check_exists->store_result();

    if ($stmt_check_exists->num_rows === 0) {
        $stmt_check_exists->close();
        $conn->rollback();
        echo json_encode(['status' => 'erro', 'message' => 'ID não encontrado na tabela imagens_cliente_obra.']);
        exit;
    }
    $stmt_check_exists->close();

    // Verifica duplicidade ou permite reativar um registro arquivado.
    $stmt_check_render = $conn->prepare("SELECT idrender_alta, status FROM render_alta WHERE imagem_id = ? AND status_id = ? AND " . flow_render_productive_sql($conn) . " LIMIT 1");
    $stmt_check_render->bind_param("ii", $imagem_id, $status_id);
    $stmt_check_render->execute();
    $existingRender = $stmt_check_render->get_result()->fetch_assoc();
    $stmt_check_render->close();

    if ($existingRender) {
        if ((string) $existingRender['status'] !== 'Arquivado') {
            $conn->rollback();
            echo json_encode(['status' => 'erro', 'message' => 'Render com esta combinação de imagem e status já existe.']);
            exit;
        }
        $idRenderAdicionado = (int) $existingRender['idrender_alta'];
        deadline_flow_reactivate_archived_locked(
            $conn,
            $idRenderAdicionado,
            (int) $responsavel_id
        );
    } else {
        // Insere em render_alta
        $stmt1 = $conn->prepare("INSERT INTO render_alta (imagem_id, responsavel_id, status_id) VALUES (?, ?, ?)");
        $stmt1->bind_param("iii", $imagem_id, $responsavel_id, $status_id);
        $stmt1->execute();
        $idRenderAdicionado = $conn->insert_id;
        $stmt1->close();
        deadline_flow_ensure_initial_attempt($conn, (int) $idRenderAdicionado);
    }

    clear_requires_render_send_for_render($conn, (int) $imagem_id, (int) $status_id);

    $response['idrender'] = $idRenderAdicionado;

    // Verifica e atualiza status da imagem
    $stmt_check_status = $conn->prepare("SELECT substatus_id FROM imagens_cliente_obra WHERE idimagens_cliente_obra = ?");
    $stmt_check_status->bind_param("i", $imagem_id);
    $stmt_check_status->execute();
    $stmt_check_status->bind_result($current_status);
    $stmt_check_status->fetch();
    $stmt_check_status->close();

    if ($current_status != 5) {
        $stmt2 = $conn->prepare("UPDATE imagens_cliente_obra SET substatus_id = 5 WHERE idimagens_cliente_obra = ?");
        $stmt2->bind_param("i", $imagem_id);
        $stmt2->execute();
        $stmt2->close();

        $stmt_update_funcao = $conn->prepare("UPDATE funcao_imagem SET status = 'Não iniciado' WHERE imagem_id = ? AND funcao_id = 5");
        $stmt_update_funcao->bind_param("i", $imagem_id);
        $stmt_update_funcao->execute();
        $stmt_update_funcao->close();
    }

    $conn->commit();

    // Busca o finalizador responsável pela imagem (funcao_id 6 primeiro, depois 4)
    $finalizador_resp = null;
    $stmt_fz = $conn->prepare(
        "SELECT colaborador_id FROM funcao_imagem WHERE imagem_id = ? AND funcao_id IN (6, 4) ORDER BY FIELD(funcao_id, 6, 4) LIMIT 1"
    );
    if ($stmt_fz) {
        $stmt_fz->bind_param("i", $imagem_id);
        $stmt_fz->execute();
        $stmt_fz->bind_result($finalizador_resp);
        $stmt_fz->fetch();
        $stmt_fz->close();
    }

    $response['status'] = 'sucesso';
    $response['message'] = 'Render criado e status atualizado com sucesso.';
    $response['notificado'] = false;
    $response['finalizador'] = $finalizador_resp;
} catch (Throwable $e) {
    $conn->rollback();
    $response = ['status' => 'erro', 'message' => 'Erro ao executar as consultas: ' . $e->getMessage()];
}

$conn->close();
echo json_encode($response);
