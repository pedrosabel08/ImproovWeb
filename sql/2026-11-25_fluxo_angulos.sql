-- Aplicar após imagem_enquadramentos_3d. Nenhuma escolha legada é inferida.
CREATE TABLE IF NOT EXISTS flow_angulo_escolha (
    imagem_id INT NOT NULL PRIMARY KEY,
    historico_id INT NULL,
    geracao INT UNSIGNED NOT NULL DEFAULT 1,
    FOREIGN KEY (imagem_id) REFERENCES imagens_cliente_obra (idimagens_cliente_obra) ON DELETE CASCADE,
    FOREIGN KEY (historico_id) REFERENCES historico_aprovacoes_imagens (id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE IF NOT EXISTS flow_angulo_envio (
    imagem_id INT NOT NULL,
    indice_envio INT NOT NULL,
    chave CHAR(36) NULL,
    assinatura CHAR(64) NULL,
    autor_id INT NOT NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    encerrado_em DATETIME NULL,
    imagem_ativa INT GENERATED ALWAYS AS (
        IF(
            encerrado_em IS NULL,
            imagem_id,
            NULL
        )
    ) VIRTUAL,
    PRIMARY KEY (imagem_id, indice_envio),
    UNIQUE KEY uq_angulo_envio_ativo (imagem_ativa),
    UNIQUE KEY uq_angulo_envio_repeticao (imagem_id, chave),
    FOREIGN KEY (imagem_id) REFERENCES imagens_cliente_obra (idimagens_cliente_obra) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE IF NOT EXISTS flow_angulo_decisao (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    imagem_id INT NOT NULL,
    indice_envio INT NULL,
    anterior_id INT NULL,
    historico_id INT NULL,
    ator_id INT NOT NULL,
    acao VARCHAR(32) NOT NULL,
    observacao TEXT NOT NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    geracao INT UNSIGNED NULL,
    publicado_nas TINYINT NOT NULL DEFAULT 0,
    publicado_vps TINYINT NOT NULL DEFAULT 0,
    tentativas INT UNSIGNED NOT NULL DEFAULT 0,
    tentar_em DATETIME NULL,
    evento_pendente JSON NULL,
    evento_tentar_em DATETIME NULL,
    UNIQUE KEY uq_angulo_decisao_envio (imagem_id, indice_envio),
    UNIQUE KEY uq_angulo_decisao_geracao (imagem_id, geracao),
    KEY idx_angulo_publicacao (tentar_em),
    KEY idx_angulo_evento (evento_tentar_em),
    FOREIGN KEY (imagem_id) REFERENCES imagens_cliente_obra (idimagens_cliente_obra) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

SET
    @flow_angulo_ddl = CONCAT_WS(
        ', ',
        IF(
            EXISTS (
                SELECT 1
                FROM information_schema.columns
                WHERE
                    table_schema = DATABASE()
                    AND table_name = 'imagem_enquadramentos_3d'
                    AND column_name = 'historico_id'
            ),
            NULL,
            'ADD COLUMN historico_id INT NULL'
        ),
        IF(
            EXISTS (
                SELECT 1
                FROM information_schema.columns
                WHERE
                    table_schema = DATABASE()
                    AND table_name = 'imagem_enquadramentos_3d'
                    AND column_name = 'chave_gravacao'
            ),
            NULL,
            'ADD COLUMN chave_gravacao CHAR(36) NULL'
        ),
        IF(
            EXISTS (
                SELECT 1
                FROM information_schema.columns
                WHERE
                    table_schema = DATABASE()
                    AND table_name = 'imagem_enquadramentos_3d'
                    AND column_name = 'assinatura_gravacao'
            ),
            NULL,
            'ADD COLUMN assinatura_gravacao CHAR(64) NULL'
        ),
        IF(
            EXISTS (
                SELECT 1
                FROM information_schema.columns
                WHERE
                    table_schema = DATABASE()
                    AND table_name = 'imagem_enquadramentos_3d'
                    AND column_name = 'arquivado_em'
            ),
            NULL,
            'ADD COLUMN arquivado_em DATETIME NULL'
        ),
        IF(
            EXISTS (
                SELECT 1
                FROM information_schema.columns
                WHERE
                    table_schema = DATABASE()
                    AND table_name = 'imagem_enquadramentos_3d'
                    AND column_name = 'excluido_em'
            ),
            NULL,
            'ADD COLUMN excluido_em DATETIME NULL'
        ),
        IF(
            EXISTS (
                SELECT 1
                FROM information_schema.statistics
                WHERE
                    table_schema = DATABASE()
                    AND table_name = 'imagem_enquadramentos_3d'
                    AND index_name = 'uq_enq_historico'
            ),
            NULL,
            'ADD UNIQUE KEY uq_enq_historico (historico_id)'
        )
    );

SET
    @flow_angulo_stmt = IF(
        @flow_angulo_ddl = '',
        'SELECT 1',
        CONCAT(
            'ALTER TABLE imagem_enquadramentos_3d ',
            @flow_angulo_ddl
        )
    );

PREPARE flow_angulo_migration FROM @flow_angulo_stmt;

EXECUTE flow_angulo_migration;

DEALLOCATE PREPARE flow_angulo_migration;