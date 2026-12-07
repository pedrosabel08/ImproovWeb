<?php
if (PHP_SAPI !== 'cli' || !in_array('--isolated-fixture', $argv, true)) exit(2);
require_once __DIR__ . '/../FlowReview/approval_media_schema.php';
require_once __DIR__ . '/../FlowReview/pdf_approval_helpers.php';
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$conn = new mysqli('127.0.0.1', 'root', '', 'flow_review_fixture', 13317);
$conn->set_charset('utf8mb4');
function schema_signature(mysqli $conn): string
{
    $schemas = [];
    foreach (['funcao_imagem', 'historico_aprovacoes', 'historico_aprovacoes_imagens', 'comentarios_imagem', 'arquivo_log', 'log_alteracoes'] as $table) $schemas[] = $conn->query('SHOW CREATE TABLE `' . $table . '`')->fetch_assoc()['Create Table'];
    return hash('sha256', serialize($schemas));
}
fr_approval_media_ensure_schema($conn);
if (!pdf_approval_ensure_schema($conn)) throw new RuntimeException('First migration failed');
$first = schema_signature($conn);
fr_approval_media_ensure_schema($conn);
// A new connection also exercises the PDF helper's per-connection idempotency.
$conn = new mysqli('127.0.0.1', 'root', '', 'flow_review_fixture', 13317);
$conn->set_charset('utf8mb4');
if (!pdf_approval_ensure_schema($conn) || schema_signature($conn) !== $first) throw new RuntimeException('Migration not idempotent');
echo "OK: media/PDF migration idempotent on isolated fixture, including a new connection.\n";
