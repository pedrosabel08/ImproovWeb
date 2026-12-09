CREATE TABLE IF NOT EXISTS liberacao_excepcional_dependencia (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tarefa_id INT NOT NULL,
    predecessora_id INT NOT NULL,
    ajuste_historico_id INT NOT NULL,
    requisito_codigo VARCHAR(100) NOT NULL,
    motivo TEXT NOT NULL,
    liberado_por INT NOT NULL,
    liberado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revogado_por INT NULL,
    revogado_em DATETIME NULL,
    motivo_revogacao TEXT NULL,
    ativo TINYINT NULL DEFAULT 1,
    UNIQUE KEY uq_liberacao_ativa (tarefa_id, predecessora_id, ajuste_historico_id, ativo),
    KEY idx_liberacao_tarefa (tarefa_id, predecessora_id, ajuste_historico_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
