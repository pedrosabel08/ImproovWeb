-- Durable outbox consumed by the existing upload worker. No historical backfill.
CREATE TABLE render_ef_complementos (
    solicitacao_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    payload_json LONGTEXT NOT NULL,
    atribuicao_status VARCHAR(20) NOT NULL DEFAULT 'PENDENTE',
    arquivo_status VARCHAR(20) NOT NULL DEFAULT 'PENDENTE',
    atribuicao_erro TEXT NULL,
    arquivo_erro TEXT NULL,
    funcao_imagem_id INT NULL,
    arquivo_log_id INT NULL,
    destino TEXT NULL,
    staged_path TEXT NULL,
    pendencia_registrada_em DATETIME NULL,
    envio_tentar_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    tentativas INT NOT NULL DEFAULT 0,
    tentar_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY fila (tentar_em)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;