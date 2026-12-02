-- Aplicação controlada, depois das migrations NAS, snapshots e approved_attempt.
-- Não ativa a automação nem altera renders, tentativas ou solicitações existentes.
ALTER TABLE render_ef_solicitacoes
 ADD preparacao_origem VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
 ADD responsavel_ef_id INT NULL,
 ADD selecao_automatica_json LONGTEXT NULL,
 ADD entrega_id INT NULL,
 ADD entrega_item_id INT NULL,
 ADD contexto_sha256 CHAR(64) NULL;

-- Necessária para impedimentos SEM render aprovado/tentativa/solicitação.
-- Não representa renderização. Dispensas nunca são inseridas aqui.
CREATE TABLE render_ef_preparacoes (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 imagem_id INT NOT NULL,
 entrega_id INT NOT NULL,
 entrega_item_id INT NOT NULL,
 contexto_sha256 CHAR(64) NOT NULL,
 solicitacao_id BIGINT UNSIGNED NULL,
 estado VARCHAR(30) NOT NULL,
 mensagem TEXT NOT NULL,
 evidencia_json LONGTEXT NULL,
 auditoria_json LONGTEXT NULL,
 reprocessar TINYINT NOT NULL DEFAULT 0,
 criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uniq_ef_contexto (imagem_id,contexto_sha256),
 KEY idx_ef_preparacao_fila (estado,entrega_id),
 CONSTRAINT fk_ef_preparacao_request FOREIGN KEY (solicitacao_id) REFERENCES render_ef_solicitacoes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
