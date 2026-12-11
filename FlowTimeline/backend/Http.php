<?php
declare(strict_types=1);

namespace FlowTimeline;

final class HttpError extends \RuntimeException {}

function id(string $key, bool $required = true): ?int
{
    $raw = $_GET[$key] ?? null;
    if ($raw === null && !$required) return null;
    if (!is_string($raw) || !preg_match('/^[1-9][0-9]{0,9}$/D', $raw) || (int)$raw > 4294967295) {
        throw new HttpError('Parâmetro inválido: ' . $key, 400);
    }
    return (int)$raw;
}

function param(string $key, int $maxLength = 160): ?string
{
    $value = $_GET[$key] ?? null;
    if ($value !== null && (!is_string($value) || strlen($value) > $maxLength || !preg_match('//u', $value))) {
        throw new HttpError('Parâmetro inválido: ' . $key, 400);
    }
    return $value;
}

function page(array $items): array
{
    $limit = limit();
    $cursor = param('cursor', 256);
    if ($cursor !== null) {
        $key = array_search($cursor, array_map(static fn($row) => (string)$row['id'], $items), true);
        if ($key === false) throw new HttpError('Cursor inválido para esta consulta.', 400);
        $items = array_slice($items, $key + 1);
    }
    $more = count($items) > $limit;
    $items = array_slice($items, 0, $limit);
    return collection($items, 'unknown', !$more) + ['page' => [
        'limit' => $limit, 'next_cursor' => $more ? (string)$items[count($items) - 1]['id'] : null,
    ]];
}

function requireManagement(ReadDatabase $db): void
{
    if (!\improov_usuario_eh_gestor_sidebar($db->connection())) {
        throw new HttpError('Acesso não autorizado.', 403);
    }
}

function serve(string $endpoint): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    ini_set('display_errors', '0');
    $level = ob_get_level();
    ob_start();
    try {
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
            header('Allow: GET');
            throw new HttpError('Método não permitido.', 405);
        }
        $_SERVER['HTTP_ACCEPT'] = 'application/json';
        unset($_SERVER['HTTP_X_FLOW_AUTH_REQUIRED']);
        require_once __DIR__ . '/../../config/session_bootstrap.php';
        if (($_SESSION['logado'] ?? false) !== true || (int)($_SESSION['idusuario'] ?? 0) <= 0) {
            throw new HttpError('Sessão ausente.', 401);
        }
        session_write_close();
        require_once __DIR__ . '/../../conexaoMain.php';
        $obra = $endpoint === 'obras' ? null : id('obra_id');
        filters($endpoint);
        $db = ReadDatabase::connect();
        $payload = $db->snapshot(function () use ($db, $obra, $endpoint) {
            requireManagement($db);
            if ($obra !== null && !\improov_usuario_pode_acessar_obra($db->connection(), $obra)) {
                throw new HttpError('Recurso indisponível neste contexto.', 404);
            }
            return (new Timeline(new Repository($db)))->read($endpoint, $obra);
        });
        $body = json_encode($payload, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE | JSON_UNESCAPED_UNICODE);
        ob_end_clean();
        echo $body;
    } catch (\Throwable $error) {
        while (ob_get_level() > $level) ob_end_clean();
        $status = $error instanceof HttpError ? $error->getCode() : 500;
        if (!$error instanceof HttpError) error_log('[FlowTimeline] Falha de consulta ' . get_class($error) . ' (' . $error->getCode() . ').');
        http_response_code($status);
        echo json_encode(['schema_version' => '1.0', 'error' => [
            'status' => $status, 'message' => $error instanceof HttpError ? $error->getMessage() : 'Falha interna ao consultar a Timeline.',
        ]], JSON_UNESCAPED_UNICODE);
    }
}
