<?php

function render_ef_rows(mysqli $conn, string $sql, string $types = '', array $values = []): array
{
    $stmt = $conn->prepare($sql);
    if ($types !== '') {
        $stmt->bind_param($types, ...$values);
    }
    $stmt->execute();
    $rows = $stmt->get_result()->fetch_all(MYSQLI_ASSOC);
    $stmt->close();
    return $rows;
}

function render_ef_exec(mysqli $conn, string $sql, string $types, array $values): void
{
    $stmt = $conn->prepare($sql);
    $stmt->bind_param($types, ...$values);
    $stmt->execute();
    $stmt->close();
}

function render_ef_manager(array $session, array $roles = []): bool
{
    if (in_array((int)($session['nivel_acesso'] ?? 0), [1, 5], true)) {
        return true;
    }
    $roles[] = (string)($session['cargo_colaborador'] ?? '');
    foreach ($roles as $role) {
        foreach (['gestor', 'diretor', 'gerente'] as $term) {
            if (mb_stripos($role, $term, 0, 'UTF-8') !== false) {
                return true;
            }
        }
    }
    return false;
}

function render_ef_authorized(mysqli $conn, array $session, array $source): bool
{
    $actor = (int)($session['idcolaborador'] ?? 0);
    if (empty($session['logado']) || $actor < 1) {
        return false;
    }
    $roles = array_column(render_ef_rows($conn, 'SELECT c.nome FROM usuario_cargo uc JOIN cargo c ON c.id=uc.cargo_id WHERE uc.usuario_id=?', 'i', [(int)($session['idusuario'] ?? 0)]), 'nome');
    if (render_ef_manager($session, $roles)) {
        return true;
    }
    if ($actor === (int)$source['responsavel_id']) {
        return true;
    }
    return (bool)render_ef_rows($conn, 'SELECT fi.idfuncao_imagem FROM funcao_imagem fi JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=fi.imagem_id WHERE fi.imagem_id=? AND i.obra_id=? AND fi.colaborador_id=? AND fi.funcao_id IN (4,6) LIMIT 1', 'iii', [(int)$source['imagem_id'], (int)$source['obra_id'], $actor]);
}

function render_ef_files(mysqli $conn, int $image): array
{
    return render_ef_rows($conn, "SELECT al.id,al.nome_arquivo,al.caminho,al.status,al.criado_em,al.tamanho,al.colaborador_id,al.tipo,fi.funcao_id,f.nome_funcao
        FROM arquivo_log al JOIN funcao_imagem fi ON fi.idfuncao_imagem=al.funcao_imagem_id
        LEFT JOIN funcao f ON f.idfuncao=fi.funcao_id
        WHERE fi.imagem_id=? AND LOWER(al.nome_arquivo) LIKE '%.max'
        AND al.status IN ('concluido','atualizado','finalizado','historico')
        ORDER BY al.criado_em DESC,al.id DESC", 'i', [$image]);
}

function render_ef_latest_max(array $files): ?array
{
    // render_ef_files is already ordered by created time and ID, as the manual list.
    foreach ($files as $file) {
        if (in_array((int)$file['funcao_id'], [4,6,9], true) && $file['tipo'] === 'IMG'
            && in_array($file['status'], ['concluido','atualizado','finalizado'], true) && !empty($file['caminho'])) {
            return $file;
        }
    }
    return null;
}

function render_ef_revision(?array $file): ?string
{
    preg_match_all('/(?:^|[^A-Z0-9])(R\d{2,}|P\d{2,})(?=$|[^A-Z0-9])/', strtoupper($file['nome_arquivo'] ?? ''), $matches);
    return $matches[1] ? end($matches[1]) : null;
}

function render_ef_approval_candidates(mysqli $conn, int $image, ?array $latest, bool $history = false): array
{
    $purposeReady = (bool)render_ef_rows($conn, "SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='render_alta' AND COLUMN_NAME='finalidade'");
    $productive = $purposeReady ? " AND r.finalidade='PRODUCAO'" : '';
    $rows = render_ef_rows($conn, "SELECT rt.id,rt.render_id,rt.numero_tentativa,rt.deadline_job_id,rt.status,rt.vinculado_em,rt.encerrado_em,
        r.tentativa_aprovada_id,r.deadline_job_id current_job,s.id snapshot_id,s.normalizado_json,st.nome_status stage_name
        FROM render_tentativas rt JOIN render_alta r ON r.idrender_alta=rt.render_id AND r.imagem_id=rt.imagem_id
        LEFT JOIN status_imagem st ON st.idstatus=r.status_id
        LEFT JOIN render_job_snapshots s ON s.tentativa_id=rt.id AND s.imagem_id=rt.imagem_id AND s.deadline_job_id=rt.deadline_job_id
        WHERE rt.imagem_id=? AND r.status='Aprovado' AND r.excluido_em IS NULL AND rt.deadline_job_id IS NOT NULL
        AND (rt.status='APROVADA' OR rt.motivo_encerramento='APROVADA_NO_FLOW') $productive ORDER BY rt.id", 'i', [$image]);
    // Same business revision rule as approved_version_renders (never the upload name).
    $stages = array_column(render_ef_rows($conn, "SELECT st.nome_status FROM render_alta r JOIN status_imagem st ON st.idstatus=r.status_id WHERE r.imagem_id=? AND r.status='Aprovado' AND r.excluido_em IS NULL $productive", 'i', [$image]), 'nome_status');
    $versioned = array_values(array_filter($stages, static fn ($s) => preg_match('/^[RP]\d{2,}$/D', strtoupper($s ?? ''))));
    usort($versioned, static fn ($a, $b) => [str_starts_with(strtoupper($b), 'R'),(int)substr($b, 1)] <=> [str_starts_with(strtoupper($a), 'R'),(int)substr($a, 1)]);
    $revision = $versioned[0] ?? null;
    return array_values(array_filter($rows, static function ($row) use ($history, $revision) {
        return $history || ((!$revision || strtoupper($row['stage_name'] ?? '') === $revision)
            && (!empty($row['tentativa_aprovada_id']) ? (int)$row['tentativa_aprovada_id'] === (int)$row['id']
                : (empty($row['current_job']) || $row['current_job'] === $row['deadline_job_id'])));
    }));
}

function render_ef_audit(mysqli $conn, int $requestId, int $actor): void
{
    render_ef_exec($conn, "INSERT INTO render_ef_eventos (solicitacao_id,etapa,status,mensagem,colaborador_id,origem) SELECT id,etapa,status,mensagem,?,'USUARIO' FROM render_ef_solicitacoes WHERE id=?", 'ii', [$actor,$requestId]);
}

function render_ef_public_request(?array $request): ?array
{
    if (!$request) {
        return null;
    }
    $plan = json_decode((string)$request['plano_json'], true) ?: [];
    $request['plan_hash'] = hash('sha256', (string)$request['plano_json']);
    $request['plan'] = array_intersect_key($plan, array_flip(['origin','source_revision','etapa_solicitada_nome','scene','snapshot_id','approved_attempt_id','snapshot_sha256','file_confirmation','old_width','old_height','width','height','camera','renderer','max_version','frames','destination','job_name','outputs','rounding','generic','parameter_sources','blockers']));
    unset($request['plano_json'], $request['configuracao_json'], $request['worker_id']);
    return $request;
}
