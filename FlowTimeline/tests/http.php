<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli' || !str_contains(str_replace('\\', '/', session_save_path()), '/flowtimeline-test-sessions-')) {
    throw new RuntimeException('Este teste exige um diretório descartável de sessões e execução CLI.');
}

function testSession(int $level, bool $expired = false): string
{
    session_id(session_create_id());
    session_start();
    $_SESSION = ['logado' => true, 'idusuario' => 10001, 'nivel_acesso' => $level,
        'login_ts' => time() - ($expired ? 20000 : 0), 'last_activity_ts' => time()];
    $id = session_id();
    session_write_close();
    return $id;
}

function callModule(string $route, int $expected, ?string $session = null, string $method = 'GET'): string
{
    $headers = "Accept: application/json\r\n";
    if ($session !== null) $headers .= 'Cookie: ' . session_name() . "=$session\r\n";
    $context = stream_context_create(['http' => ['method' => $method, 'header' => $headers,
        'ignore_errors' => true, 'follow_location' => 0, 'timeout' => 8]]);
    $payload = file_get_contents('http://127.0.0.1:8877/ImproovWeb/FlowTimeline/' . $route, false, $context);
    $response = implode("\n", $http_response_header ?? []);
    if (!preg_match('~^HTTP/\S+ ' . $expected . '\b~', $response) || stripos($response, 'Cache-Control: no-store') === false) {
        throw new RuntimeException('Status ou cache inesperado em ' . $route . ': ' . ($http_response_header[0] ?? 'sem resposta'));
    }
    return $payload ?: '';
}

function callApi(string $route, int $expected, ?string $session = null, string $method = 'GET'): array
{
    $decoded = json_decode(callModule('api/' . $route, $expected, $session, $method), true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($decoded)) throw new RuntimeException('Resposta inválida.');
    return $decoded;
}

$manager = testSession(1);
$denied = testSession(2);
$expired = testSession(1, true);
try {
    callApi('obras.php', 405, null, 'POST');
    callApi('obras.php', 401);
    callApi('obras.php', 401, $expired);
    callApi('obras.php', 403, $denied);
    callApi('overview.php?obra_id=116', 403, $denied);
    callApi('overview.php?obra_id[]=116', 400, $manager);
    callApi('overview.php?obra_id=116%20OR%201', 400, $manager);
    callApi('overview.php?obra_id=999999', 404, $manager);
    callApi('entrega.php?obra_id=116&entrega_id=397', 404, $manager);
    callApi('imagem.php?obra_id=116&imagem_id=3292', 404, $manager);
    callApi('participantes.php?obra_id=116&colaborador_id=9999', 404, $manager);
    callApi('overview.php?obra_id=116', 200, $manager);
    callApi('obras.php', 200, $manager);
    $historic = callApi('imagem.php?obra_id=116&imagem_id=3151', 200, $manager);
    if ($historic['data']['image']['membership'] !== 'historical_only') throw new RuntimeException('Imagem histórica ausente.');
    callModule('index.php?obra_id=116', 302);
    callModule('index.php?obra_id=116', 403, $denied);
    $page = callModule('index.php?obra_id=116', 200, $manager);
    if (!str_contains($page, 'data-mode="api"')) throw new RuntimeException('A entrada autenticada deve servir o modo API.');
} finally {
    foreach ([$manager, $denied, $expired] as $id) {
        session_id($id);
        session_start();
        session_destroy();
    }
}
echo "17 verificações HTTP de autenticação, autorização e escopo passaram.\n";
