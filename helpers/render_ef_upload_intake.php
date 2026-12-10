<?php

require_once __DIR__ . '/../config/secure_env.php';
require_once __DIR__ . '/render_ef_complementos_helper.php';

function flow_ef_upload_signature_valid(array $headers, array $payload, string $secret, int $now): bool
{
    $id = (string)($headers['id'] ?? '');
    $stamp = (string)($headers['time'] ?? '');
    if (strlen($secret) < 32 || !ctype_digit($id) || !ctype_digit($stamp) || abs($now - (int)$stamp) > 900) {
        return false;
    }
    $expected = hash_hmac('sha256', $id.'.'.$stamp.'.'.($payload['fingerprint']['sha256'] ?? ''), $secret);
    return hash_equals($expected, (string)($headers['signature'] ?? ''));
}

/** Intake only. NAS writes and final database updates remain in upload_worker.php. */
function flow_ef_receive_upload(mysqli $conn, array $headers, array $file, string $staging, string $secret, ?callable $move = null): array
{
    if (strlen($secret) < 32) {
        throw new RuntimeException('Autenticação do upload EF não configurada.', 503);
    }
    $id = filter_var($headers['id'] ?? '', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if (!$id) {
        throw new RuntimeException('Solicitação EF inválida.');
    }
    $row = flow_ef_sql($conn, 'SELECT c.*,s.render_ef_id,s.novo_job_id FROM render_ef_complementos c JOIN render_ef_solicitacoes s ON s.id=c.solicitacao_id WHERE c.solicitacao_id=?', [$id])->get_result()->fetch_assoc();
    $request = flow_ef_sql($conn, 'SELECT * FROM render_ef_solicitacoes WHERE id=?', [$id])->get_result()->fetch_assoc();
    if ($request && !flow_ef_productive_request($request)) {
        throw new RuntimeException('Render manual em alta não utiliza cópia de MAX para a etapa EF.', 403);
    }
    $p = $row ? json_decode($row['payload_json'], true, 512, JSON_THROW_ON_ERROR) : [];
    if (!$row || !flow_ef_upload_signature_valid($headers, $p, $secret, time()) || !$row['render_ef_id'] || !$row['novo_job_id'] || $row['novo_job_id'] !== $p['job_id'] || (int)$row['render_ef_id'] !== (int)$p['render_id']) {
        throw new RuntimeException('Autenticação ou vínculo do upload EF inválido.', 401);
    }
    $lock = 'flow_ef_complemento_'.$id;
    if (!(int)flow_ef_sql($conn, 'SELECT GET_LOCK(?,0)', [$lock])->get_result()->fetch_row()[0]) {
        throw new RuntimeException('Recebimento EF ocupado; tente novamente.');
    }
    try {
        $row = flow_ef_sql($conn, 'SELECT * FROM render_ef_complementos WHERE solicitacao_id=?', [$id])->get_result()->fetch_assoc();
        if ($row['arquivo_status'] === 'CONCLUIDO') {
            return ['status' => 'sucesso','solicitacao_id' => $id,'already_stored' => true];
        }
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_file($file['tmp_name'] ?? '')) {
            throw new RuntimeException('MAX não recebido integralmente pela VPS.');
        }
        $tmp = $file['tmp_name'];
        flow_ef_match(['size' => filesize($tmp), 'sha256' => hash_file('sha256', $tmp)], $p['fingerprint']);
        if (!is_dir($staging) && !mkdir($staging, 0770, true)) {
            throw new RuntimeException('Staging indisponível.');
        }
        $dest = rtrim($staging, '/\\').'/ef-'.$id.'.max';
        if (is_link($dest)) {
            throw new RuntimeException('Staging EF redirecionado.');
        }
        if (is_file($dest)) {
            flow_ef_match(['size' => filesize($dest), 'sha256' => hash_file('sha256', $dest)], $p['fingerprint']);
        } else {
            $move = $move ?? 'move_uploaded_file';
            if (!$move($tmp, $dest)) {
                throw new RuntimeException('Não foi possível armazenar MAX no staging.');
            }
            chmod($dest, 0660);
        }
        // Durable staging receipt permits recovery even if writing the queue envelope is interrupted.
        flow_ef_sql($conn, 'UPDATE render_ef_complementos SET staged_path=?,arquivo_erro=NULL,tentar_em=NOW() WHERE solicitacao_id=?', [$dest,$id]);
        $meta = ['id' => 'ef-'.$id,'ef_request_id' => $id,'staged_path' => $dest,'original_name' => 'scene.max','uploaded_at' => date('c')];
        $json = rtrim($staging, '/\\').'/ef-'.$id.'.json';
        $processing = glob($json.'.processing*') ?: [];
        if (!is_file($json) && !$processing) {
            $part = $json.'.'.bin2hex(random_bytes(8)).'.part';
            if (file_put_contents($part, json_encode($meta, JSON_THROW_ON_ERROR), LOCK_EX) === false || !rename($part, $json)) {
                throw new RuntimeException('Não foi possível registrar a fila de upload existente.');
            }
            chmod($json, 0660);
        }
        return ['status' => 'sucesso','solicitacao_id' => $id,'queued' => true];
    } finally {
        flow_ef_sql($conn, 'SELECT RELEASE_LOCK(?)', [$lock]);
    }
}

function flow_ef_upload_http(): void
{
    header('Content-Type: application/json; charset=utf-8');
    try {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
            throw new RuntimeException('Método inválido.', 405);
        }
        require __DIR__.'/../conexao.php';
        $secret = improov_env('FLOW_EF_UPLOAD_SECRET', '');
        $result = flow_ef_receive_upload($conn, ['id' => $_SERVER['HTTP_X_FLOW_EF_REQUEST'] ?? '', 'time' => $_SERVER['HTTP_X_FLOW_EF_TIME'] ?? '', 'signature' => $_SERVER['HTTP_X_FLOW_EF_SIGNATURE'] ?? ''], $_FILES['arquivo_final'] ?? [], __DIR__.'/../uploads/staging', $secret);
        echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    } catch (Throwable $e) {
        error_log('[upload_enqueue EF] '.$e->getMessage());
        http_response_code(in_array((int)$e->getCode(), [401,405,503], true) ? (int)$e->getCode() : 400);
        echo json_encode(['status' => 'erro','message' => 'Recebimento automático EF recusado. Verifique a configuração, o vínculo e o arquivo nos logs do servidor.']);
    }
    exit;
}
