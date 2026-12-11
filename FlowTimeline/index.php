<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/session_bootstrap.php';
require_once __DIR__ . '/backend/bootstrap.php';

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
$login = improov_app_base_path() . '/index.html';
if (($_SESSION['logado'] ?? false) !== true || (int)($_SESSION['idusuario'] ?? 0) <= 0) {
    header('Location: ' . $login, true, 302);
    exit;
}
session_write_close();

try {
    require_once __DIR__ . '/../conexaoMain.php';
    $db = \FlowTimeline\ReadDatabase::connect();
    $db->snapshot(static fn() => \FlowTimeline\requireManagement($db));
    $html = file_get_contents(__DIR__ . '/index.html');
    if ($html === false) throw new RuntimeException();
    echo str_replace('data-mode="demo"', 'data-mode="api"', $html);
} catch (Throwable $error) {
    $denied = $error instanceof \FlowTimeline\HttpError && $error->getCode() === 403;
    http_response_code($denied ? 403 : 503);
    $message = $denied ? 'Seu perfil não tem acesso à Timeline.' : 'Não foi possível abrir a Timeline. Tente novamente.';
    $target = $denied ? $login : 'index.php' . (isset($_GET['obra_id']) && is_string($_GET['obra_id']) && ctype_digit($_GET['obra_id'])
        ? '?obra_id=' . $_GET['obra_id'] : '');
    echo '<!doctype html><html lang="pt-BR" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<title>Flow Timeline</title><link rel="stylesheet" href="frontend/timeline.css"></head><body><main class="empty">'
        . '<h1>Flow Timeline</h1><p>' . $message . '</p><a href="' . htmlspecialchars($target, ENT_QUOTES, 'UTF-8') . '">'
        . ($denied ? 'Voltar ao Flow' : 'Tentar novamente') . '</a></main></body></html>';
}
