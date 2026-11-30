<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../helpers/flow_angulo_publicacao.php';
require_once __DIR__ . '/../bootstrap.php';

$conn = improov_db_connect();
$jobs = mp_rows($conn, 'SELECT id, imagem_id FROM flow_angulo_decisao WHERE tentar_em<=NOW() ORDER BY tentar_em,id LIMIT 25');
foreach ($jobs as $job) {
    try {
        $result = flow_angulo_publicar_job($conn, (int)$job['imagem_id'], (int)$job['id']);
        fwrite(STDOUT, 'Publicação ' . $job['id'] . ' ' . $result . PHP_EOL);
    } catch (Throwable $error) {
        fwrite(STDERR, 'Falha no processamento da publicação ' . $job['id'] . PHP_EOL);
    }
}

if (flow_connect_review_mode('angle') === 'off') {
    exit;
}
$events = mp_rows($conn, 'SELECT id FROM flow_angulo_decisao WHERE evento_tentar_em<=NOW() ORDER BY evento_tentar_em,id LIMIT 25');
foreach ($events as $event) {
    $id = (int)$event['id'];
    $conn->begin_transaction();
    try {
        $row = mp_row($conn, 'SELECT evento_pendente FROM flow_angulo_decisao WHERE id=? AND evento_tentar_em<=NOW() FOR UPDATE', 'i', [$id]);
        if ($row) {
            $payload = json_decode($row['evento_pendente'], true, 64, JSON_THROW_ON_ERROR);
            $notes = [];
            if (flow_connect_publish_if_enabled($conn, 'angle', $payload, $notes)) {
                mp_query($conn, 'UPDATE flow_angulo_decisao SET evento_pendente=NULL,evento_tentar_em=NULL WHERE id=?', 'i', [$id])->close();
            } else {
                mp_query($conn, 'UPDATE flow_angulo_decisao SET evento_tentar_em=DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE id=?', 'i', [$id])->close();
            }
        }
        $conn->commit();
    } catch (Throwable $error) {
        $conn->rollback();
        fwrite(STDERR, 'Falha no evento da decisão '.$id.PHP_EOL);
    }
}
