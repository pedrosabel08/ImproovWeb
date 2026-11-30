<?php
require_once __DIR__ . '/config/session_bootstrap.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
function password_reply(int $status, bool $success, string $message): void {
    http_response_code($status); echo json_encode(['success' => $success, 'message' => $message], JSON_UNESCAPED_UNICODE); exit;
}
if (empty($_SESSION['idusuario']) || empty($_SESSION['idcolaborador'])) password_reply(401, false, 'Sessão expirada.');
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || empty($_SESSION['profile_csrf']) || (!is_string($_POST['csrf_token'] ?? null) || !hash_equals($_SESSION['profile_csrf'], $_POST['csrf_token']))) password_reply(403, false, 'Solicitação inválida. Atualize a página.');
$current = $_POST['senha_atual'] ?? '';
$new = $_POST['nova_senha'] ?? '';
$confirmation = $_POST['confirmacao'] ?? '';
if (!is_string($current) || !is_string($new) || !is_string($confirmation) || trim($current) === '' || trim($new) === '' || $new !== $confirmation || strlen($new) > 128) password_reply(422, false, 'Preencha os campos e confirme a nova senha.');
// O login legado aplica esta mesma normalização antes da comparação SQL.
$current = htmlspecialchars(trim($current));
$new = htmlspecialchars(trim($new));
require __DIR__ . '/conexao.php';
$stmt = $conn->prepare('UPDATE usuario SET senha = ? WHERE idusuario = ? AND BINARY senha = BINARY ? AND ativo = 1');
$stmt->bind_param('sis', $new, $_SESSION['idusuario'], $current);
$stmt->execute();
if ($stmt->affected_rows !== 1) {
    // A mesma senha não deve ser tratada como alteração concluída.
    password_reply(422, false, 'Senha atual incorreta ou nova senha igual à atual.');
}
$stmt->close(); $conn->close();
password_reply(200, true, 'Senha alterada com sucesso.');
