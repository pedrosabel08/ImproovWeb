<?php

require_once __DIR__.'/../config/session_bootstrap.php';
require_once __DIR__.'/../conexao.php';
require_once __DIR__.'/render_manual_high_helpers.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
try {
    if (empty($_SESSION['logado'])) {
        http_response_code(401);
        throw new RuntimeException('Sessão expirada. Entre novamente.');
    }
    $session = $_SESSION;
    $post = ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST';
    if ($post && (empty($session['render_ef_csrf']) || !hash_equals($session['render_ef_csrf'], (string)($_POST['csrf'] ?? '')))) {
        http_response_code(403);
        throw new RuntimeException('Atualize a página antes de solicitar o render.');
    }
    session_write_close();
    $ready = render_manual_high_ready($conn);
    if (!$ready) {
        if ($post) {
            throw new RuntimeException('A migration de render manual em alta está pendente.');
        }
        echo json_encode(['status' => 'sucesso','schema_ready' => false,'items' => []]);
        exit;
    }
    if ($post) {
        $ids = json_decode((string)($_POST['image_ids'] ?? '[]'), true, 32, JSON_THROW_ON_ERROR);
        if (!is_array($ids) || !$ids || count($ids) > 50) {
            throw new RuntimeException('Selecione entre 1 e 50 imagens.');
        }
        $results = [];
        foreach (array_unique(array_map('intval', $ids)) as $id) {
            try {
                $results[] = render_manual_high_enqueue($conn, $session, $id) + ['ok' => true];
            } catch (Throwable $error) {
                $results[] = ['imagem_id' => $id,'ok' => false,'message' => $error->getMessage()];
            }
        }
        echo json_encode(['status' => 'sucesso','results' => $results], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }
    $search = '%'.mb_substr(trim((string)($_GET['search'] ?? '')), 0, 100).'%';
    $imageId = (int)($_GET['image_id'] ?? 0);
    $rows = render_ef_rows($conn, "SELECT i.idimagens_cliente_obra imagem_id,i.imagem_nome,i.obra_id,i.status_id,
        s.nome_status etapa_atual,o.nomenclatura,o.nome_obra,0 responsavel_id FROM imagens_cliente_obra i
        JOIN status_imagem s ON s.idstatus=i.status_id JOIN obra o ON o.idobra=i.obra_id
        WHERE o.status_obra=0 AND LOWER(TRIM(COALESCE(i.tipo_imagem,'')))<>'planta humanizada'
        AND (?=0 OR i.idimagens_cliente_obra=?) AND (i.imagem_nome LIKE ? OR o.nomenclatura LIKE ? OR o.nome_obra LIKE ?)
        ORDER BY o.nomenclatura,i.imagem_nome LIMIT 100", 'iisss', [$imageId,$imageId,$search,$search,$search]);
    $items = [];
    foreach ($rows as $image) {
        // Same authorization as the existing high-resolution action, per image.
        $candidate = render_manual_high_candidate($conn, $image);
        if ($candidate['render_origem_id']) {
            $image['responsavel_id'] = (int)(render_ef_rows($conn, 'SELECT responsavel_id FROM render_alta WHERE idrender_alta=?', 'i', [$candidate['render_origem_id']])[0]['responsavel_id'] ?? 0);
        }
        if (render_ef_authorized($conn, $session, $image)) {
            $items[] = $candidate;
        }
    }
    echo json_encode(['status' => 'sucesso','schema_ready' => true,'items' => $items,'limited' => count($rows) === 100], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
} catch (Throwable $error) {
    if (http_response_code() < 400) http_response_code(400);
    echo json_encode(['status' => 'erro','message' => $error->getMessage()], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
}
