<?php

require_once __DIR__ . '/config/session_bootstrap.php';
// session_start();
include 'conexao.php';

$response = ["success" => false, "message" => "Erro ao atualizar informações."];

// DEBUG: write a start entry so we know the script was hit
$logDir = __DIR__ . '/logs';
$logFile = $logDir . '/updateInfos.log';
if (!is_dir($logDir)) {
    @mkdir($logDir, 0755, true);
}

// Enable error logging to the same log file for easier diagnosis (no display to users)
ini_set('display_errors', '0');
ini_set('log_errors', '1');
ini_set('error_log', $logFile);
error_reporting(E_ALL);

// DEBUG: write a start entry so we know the script was hit
if (!is_dir($logDir)) {
    @mkdir($logDir, 0755, true);
}
$startEntry = date('Y-m-d H:i:s') . ' | START | user: ' . (isset($_SESSION['idusuario']) ? $_SESSION['idusuario'] : 'n/a') . ' | colaborador: ' . (isset($_SESSION['idcolaborador']) ? $_SESSION['idcolaborador'] : 'n/a') . PHP_EOL;
file_put_contents($logFile, $startEntry, FILE_APPEND | LOCK_EX);

function respond_and_exit($conn, &$response, $message, $sql_error = null)
{
    $response['success'] = false;
    $response['message'] = $message;

    // Write to log file
    $logDir = __DIR__ . '/logs';
    $logFile = $logDir . '/updateInfos.log';
    $userId = isset($_SESSION['idusuario']) ? $_SESSION['idusuario'] : 'n/a';
    $colabId = isset($_SESSION['idcolaborador']) ? $_SESSION['idcolaborador'] : 'n/a';

    $logEntry = date('Y-m-d H:i:s') . ' | ' . $message;
    if ($sql_error) {
        $logEntry .= ' | SQL: ' . $sql_error;
    }
    $logEntry .= ' | user: ' . $userId . ' | colaborador: ' . $colabId . PHP_EOL;
    // Attempt to write; suppress warnings but still proceed to return JSON
    @file_put_contents($logFile, $logEntry, FILE_APPEND | LOCK_EX);

    if ($conn) {
        @$conn->rollback();
        $conn->close();
    }
    header('Content-Type: application/json');
    echo json_encode($response);
    exit;
}

if (!isset($_SESSION['idcolaborador']) || !isset($_SESSION['idusuario'])) {
    http_response_code(401);
    respond_and_exit($conn, $response, 'Erro: usuário não autenticado.');
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST' || (!is_string($_POST['csrf_token'] ?? null) || !hash_equals($_SESSION['profile_csrf'] ?? '', $_POST['csrf_token'])) || empty($_SESSION['profile_csrf'])) {
    http_response_code(403);
    respond_and_exit($conn, $response, 'Solicitação inválida. Atualize a página e tente novamente.');
}
if (!empty($_FILES['thumb']['name'])) {
    $f = $_FILES['thumb'];
    $allowed = ['image/jpeg','image/png','image/webp','image/gif'];
    if ($f['error'] !== UPLOAD_ERR_OK || $f['size'] > 5 * 1024 * 1024 || !in_array((new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']), $allowed, true)) {
        http_response_code(422);
        respond_and_exit($conn, $response, 'Escolha uma imagem JPG, PNG, WEBP ou GIF de até 5 MB.');
    }
}
if (isset($_SESSION['idusuario'])) {
    $usuario_id = $_SESSION['idusuario'];
    $colaborador_id = $_SESSION['idcolaborador'];

    $conn->begin_transaction();
    // Receber e validar os dados do formulário
    $nome = $_POST['nome'] ?? '';
    $email = $_POST['email'] ?? '';
    $telefone = $_POST['telefone'] ?? '';
    $cpf = $_POST['cpf'] ?? '';
    $cep = $_POST['cep'] ?? '';
    $bairro = $_POST['bairro'] ?? '';
    $uf = $_POST['uf'] ?? '';
    $localidade = $_POST['localidade'] ?? '';
    $rua = $_POST['rua'] ?? '';
    $numero = $_POST['numero'] ?? 0;
    $complemento = $_POST['complemento'] ?? '';
    $cnpj = $_POST['cnpj'] ?? '';
    $nome_empresarial = $_POST['nome_empresarial'] ?? '';
    $nome_fantasia = $_POST['nome_fantasia'] ?? '';
    $cep_cnpj = $_POST['cep_cnpj'] ?? '';
    $bairro_cnpj = $_POST['bairro_cnpj'] ?? '';
    $rua_cnpj = $_POST['rua_cnpj'] ?? '';
    $numero_cnpj = $_POST['numero_cnpj'] ?? 0;
    $complemento_cnpj = $_POST['complemento_cnpj'] ?? '';
    $uf_cnpj = $_POST['uf_cnpj'] ?? '';
    $localidade_cnpj = $_POST['localidade_cnpj'] ?? '';
    $data_nascimento = $_POST['data'] ?? null;
    $estado_civil = $_POST['estado_civil'] ?? null;
    $filhos = $_POST['filho'] ?? null;
    $horario_disponivel = $_POST['horario_disponivel'] ?? '';
    $modalidade         = $_POST['modalidade'] ?? '';
    $tamanho_camisa     = $_POST['tamanho_camisa'] ?? '';
    $tamanho_calcado    = $_POST['tamanho_calcado'] ?? '';
    $observacoes        = $_POST['observacoes'] ?? '';

    if (trim($nome) === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || trim($telefone) === '' || trim($cpf) === '' || trim($cep) === '' || trim($bairro) === '' || trim($rua) === '' || trim((string)$numero) === '' || empty($data_nascimento)) {
        http_response_code(422);
        respond_and_exit($conn, $response, 'Verifique os campos obrigatórios e o e-mail informado.');
    }

    // Atualizando o usuário (tabela usuario) com UPDATE para evitar erros com colunas NOT NULL não fornecidas
    $queryUsuario = "UPDATE usuario SET nome_usuario = ?, email = ? WHERE idusuario = ?";

    // bind_param: 3 strings e 1 inteiro (sssi)
    $stmtUsuario = $conn->prepare($queryUsuario);
    if ($stmtUsuario === false) {
        respond_and_exit($conn, $response, 'Erro ao preparar query Usuario', $conn->error);
    }
    if ($stmtUsuario->bind_param("ssi", $nome, $email, $usuario_id) === false) {
        respond_and_exit($conn, $response, 'Erro ao bind_param Usuario', $stmtUsuario->error);
    }
    if ($stmtUsuario->execute() === false) {
        respond_and_exit($conn, $response, 'Erro ao executar query Usuario', $stmtUsuario->error);
    }
    // Log success for usuario update
    @file_put_contents($logFile, date('Y-m-d H:i:s') . ' | Usuario updated OK | user: ' . $usuario_id . PHP_EOL, FILE_APPEND | LOCK_EX);
    $stmtUsuario->close();

    // Atualizando informações do usuário (tabela informacoes_usuario)
    $queryInformacoes = "INSERT INTO informacoes_usuario (usuario_id, telefone, data_nascimento, estado_civil, filhos, cnpj, nome_empresarial, nome_fantasia, cpf)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            telefone = VALUES(telefone),
            data_nascimento = VALUES(data_nascimento),
            estado_civil = VALUES(estado_civil),
            filhos = VALUES(filhos),
            cnpj = VALUES(cnpj),
            nome_empresarial = VALUES(nome_empresarial),
            nome_fantasia = VALUES(nome_fantasia),
            cpf = VALUES(cpf);
    ";

    // Aqui bind_param deve ter 6 elementos: "ssssss" (5 strings e 1 inteiro)
    $stmtInformacoes = $conn->prepare($queryInformacoes);
    if ($stmtInformacoes === false) {
        respond_and_exit($conn, $response, 'Erro ao preparar query Informacoes', $conn->error);
    }
    if ($stmtInformacoes->bind_param("issssssss", $usuario_id, $telefone, $data_nascimento, $estado_civil, $filhos, $cnpj, $nome_empresarial, $nome_fantasia, $cpf) === false) {
        respond_and_exit($conn, $response, 'Erro ao bind_param Informacoes', $stmtInformacoes->error);
    }
    if ($stmtInformacoes->execute() === false) {
        respond_and_exit($conn, $response, 'Erro ao executar query Informacoes', $stmtInformacoes->error);
    }
    // Log success for informacoes update
    @file_put_contents($logFile, date('Y-m-d H:i:s') . ' | Informacoes updated OK | user: ' . $usuario_id . PHP_EOL, FILE_APPEND | LOCK_EX);
    $stmtInformacoes->close();

    // Handle uploaded thumbnail (campo 'thumb')
    if (!empty($_FILES['thumb']) && isset($_FILES['thumb']['error']) && $_FILES['thumb']['error'] === UPLOAD_ERR_OK) {
        $file = $_FILES['thumb'];
        $maxSize = 5 * 1024 * 1024; // 5MB
        if ($file['size'] > $maxSize) {
            // ignore file but log
            @file_put_contents($logFile, date('Y-m-d H:i:s') . " | Thumb too large: {$file['size']}\n", FILE_APPEND | LOCK_EX);
        } else {
            if (class_exists('finfo')) {
                $finfo = new finfo(FILEINFO_MIME_TYPE);
                $mime = $finfo->file($file['tmp_name']);
            } else {
                $mime = mime_content_type($file['tmp_name']) ?: '';
                @file_put_contents($logFile, date('Y-m-d H:i:s') . " | finfo class not available, used mime_content_type: $mime\n", FILE_APPEND | LOCK_EX);
            }
            $allowed = [
                'image/jpeg' => 'jpg',
                'image/png'  => 'png',
                'image/webp' => 'webp',
                'image/gif'  => 'gif'
            ];
            if (!isset($allowed[$mime])) {
                @file_put_contents($logFile, date('Y-m-d H:i:s') . " | Thumb invalid mime: $mime\n", FILE_APPEND | LOCK_EX);
            } else {
                $ext = $allowed[$mime];
                $uploadDir = __DIR__ . '/uploads/colaboradores';
                if (!is_dir($uploadDir)) {
                    @mkdir($uploadDir, 0755, true);
                }
                $safeBase = preg_replace('/[^A-Za-z0-9_-]/', '', pathinfo($file['name'], PATHINFO_FILENAME));
                $randomSuffix = '';
                if (function_exists('random_bytes')) {
                    $randomSuffix = bin2hex(random_bytes(4));
                } else {
                    $randomSuffix = substr(md5(uniqid((string)mt_rand(), true)), 0, 8);
                    @file_put_contents($logFile, date('Y-m-d H:i:s') . " | random_bytes not available, used md5 fallback\n", FILE_APPEND | LOCK_EX);
                }
                $filename = $usuario_id . '_' . time() . '_' . $randomSuffix . '.' . $ext;
                $dest = $uploadDir . '/' . $filename;
                if (@move_uploaded_file($file['tmp_name'], $dest)) {
                    $thumbPath = 'uploads/colaboradores/' . $filename;
                    // attempt to update DB; if column missing, try to add it
                    $updateThumbSql = "UPDATE informacoes_usuario SET thumb = ? WHERE usuario_id = ?";
                    $stmtThumb = $conn->prepare($updateThumbSql);
                    if ($stmtThumb === false) {
                        respond_and_exit($conn, $response, 'Não foi possível salvar a foto.');
                    }
                    if ($stmtThumb !== false) {
                        if ($stmtThumb->bind_param('si', $thumbPath, $usuario_id) !== false) {
                            if ($stmtThumb->execute() === false) {
                                respond_and_exit($conn, $response, 'Não foi possível salvar a foto.');
                            } else {
                                // set session so header/avatar updates immediately
                                if (session_status() !== PHP_SESSION_ACTIVE) {
                                    session_start();
                                }
                                $_SESSION['foto_colaborador'] = $thumbPath;
                                $response['thumb'] = $thumbPath;
                                @file_put_contents($logFile, date('Y-m-d H:i:s') . ' | Thumb updated OK | path: ' . $thumbPath . PHP_EOL, FILE_APPEND | LOCK_EX);
                            }
                        }
                        $stmtThumb->close();
                    }
                } else {
                    respond_and_exit($conn, $response, 'Não foi possível salvar a foto.');
                }
            }
        }
    }

    // Atualizando o endereço (tabela endereco)
    $queryEndereco = "INSERT INTO endereco (usuario_id, rua, numero, bairro, complemento, cep, uf, localidade)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            rua = VALUES(rua),
            numero = VALUES(numero),
            bairro = VALUES(bairro),
            complemento = VALUES(complemento),
            cep = VALUES(cep),
            uf = VALUES(uf),
            localidade = VALUES(localidade);
    ";

    // Aqui bind_param deve ter 6 elementos: "issssss" (6 strings)
    $stmtEndereco = $conn->prepare($queryEndereco);
    if ($stmtEndereco === false) {
        respond_and_exit($conn, $response, 'Erro ao preparar query Endereco', $conn->error);
    }
    if ($stmtEndereco->bind_param("isssssss", $usuario_id, $rua, $numero, $bairro, $complemento, $cep, $uf, $localidade) === false) {
        respond_and_exit($conn, $response, 'Erro ao bind_param Endereco', $stmtEndereco->error);
    }
    if ($stmtEndereco->execute() === false) {
        respond_and_exit($conn, $response, 'Erro ao executar query Endereco', $stmtEndereco->error);
    }
    @file_put_contents($logFile, date('Y-m-d H:i:s') . ' | Endereco updated OK | user: ' . $usuario_id . PHP_EOL, FILE_APPEND | LOCK_EX);
    $stmtEndereco->close();

    // Atualizando o endereço do CNPJ (tabela endereco_cnpj)

    // If no CNPJ-related data was provided, skip this block to avoid inserting empty strings into integer columns
    $cnpjFields = [
        $cnpj,
        $rua_cnpj,
        $numero_cnpj,
        $bairro_cnpj,
        $complemento_cnpj,
        $cep_cnpj,
        $uf_cnpj,
        $localidade_cnpj,
        $nome_empresarial,
        $nome_fantasia
    ];
    $hasCnpjData = false;
    foreach ($cnpjFields as $f) {
        if (is_string($f) && trim($f) !== '') {
            $hasCnpjData = true;
            break;
        }
        if (is_numeric($f) && $f !== 0) {
            $hasCnpjData = true;
            break;
        }
    }

    if ($hasCnpjData) {
        // Ensure numero_cnpj is numeric (avoid empty string which triggers MySQL strict-mode errors)
        if (!is_numeric($numero_cnpj) || trim((string)$numero_cnpj) === '') {
            $numero_cnpj = 0;
        } else {
            $numero_cnpj = (int)$numero_cnpj;
        }

        $queryEnderecoCnpj = "INSERT INTO endereco_cnpj (usuario_id, rua_cnpj, numero_cnpj, bairro_cnpj, complemento_cnpj, cep_cnpj, uf_cnpj, localidade_cnpj)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                rua_cnpj = VALUES(rua_cnpj),
                numero_cnpj = VALUES(numero_cnpj),
                bairro_cnpj = VALUES(bairro_cnpj),
                complemento_cnpj = VALUES(complemento_cnpj),
                cep_cnpj = VALUES(cep_cnpj),
                uf_cnpj = VALUES(uf_cnpj),
                localidade_cnpj = VALUES(localidade_cnpj);
        ";

        $stmtEnderecoCnpj = $conn->prepare($queryEnderecoCnpj);
        if ($stmtEnderecoCnpj === false) {
            respond_and_exit($conn, $response, 'Erro ao preparar query EnderecoCnpj', $conn->error);
        }
        if ($stmtEnderecoCnpj->bind_param("isssssss", $usuario_id, $rua_cnpj, $numero_cnpj, $bairro_cnpj, $complemento_cnpj, $cep_cnpj, $uf_cnpj, $localidade_cnpj) === false) {
            respond_and_exit($conn, $response, 'Erro ao bind_param EnderecoCnpj', $stmtEnderecoCnpj->error);
        }
        if ($stmtEnderecoCnpj->execute() === false) {
            respond_and_exit($conn, $response, 'Erro ao executar query EnderecoCnpj', $stmtEnderecoCnpj->error);
        }
        @file_put_contents($logFile, date('Y-m-d H:i:s') . ' | EnderecoCnpj updated OK | user: ' . $usuario_id . PHP_EOL, FILE_APPEND | LOCK_EX);
        $stmtEnderecoCnpj->close();
    } else {
        @file_put_contents($logFile, date('Y-m-d H:i:s') . ' | Skipping EnderecoCnpj: no CNPJ data provided\n', FILE_APPEND | LOCK_EX);
    }

    $sql = "INSERT INTO perfil_colaborador (
        colaborador_id, 
        horario_disponivel, 
        modalidade, 
        tamanho_camisa, 
        tamanho_calcado, 
        observacoes
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE 
        horario_disponivel = VALUES(horario_disponivel),
        modalidade = VALUES(modalidade),
        tamanho_camisa = VALUES(tamanho_camisa),
        tamanho_calcado = VALUES(tamanho_calcado),
        observacoes = VALUES(observacoes)";

    $stmt = $conn->prepare($sql);
    if ($stmt === false) {
        respond_and_exit($conn, $response, 'Erro ao preparar query PerfilColaborador', $conn->error);
    }
    if ($stmt->bind_param(
        "isssss",
        $colaborador_id,
        $horario_disponivel,
        $modalidade,
        $tamanho_camisa,
        $tamanho_calcado,
        $observacoes
    ) === false) {
        respond_and_exit($conn, $response, 'Erro ao bind_param PerfilColaborador', $stmt->error);
    }
    if ($stmt->execute() === false) {
        respond_and_exit($conn, $response, 'Erro ao executar query PerfilColaborador', $stmt->error);
    }
    @file_put_contents($logFile, date('Y-m-d H:i:s') . ' | PerfilColaborador updated OK | colab: ' . $colaborador_id . PHP_EOL, FILE_APPEND | LOCK_EX);
    $stmt->close();

    $conn->commit();
    $response["success"] = true;
    $response["message"] = "Informações atualizadas com sucesso!";
} else {

    $response["message"] = "Usuário não autenticado.";
}

$conn->close();

// Retorna a resposta como JSON
@file_put_contents($logFile, date('Y-m-d H:i:s') . ' | Final response: ' . json_encode($response) . PHP_EOL, FILE_APPEND | LOCK_EX);
header('Content-Type: application/json');
echo json_encode($response);
