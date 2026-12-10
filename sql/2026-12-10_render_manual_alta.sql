-- Aplicação controlada com worker parado, após migrations EF/lifecycle existentes.
-- Não executar diretamente em produção. Não ativa flags nem cria jobs.
-- MANUAL continua identificando o fluxo EF legado; MANUAL_ALTA é técnico e explícito.
-- A FK de imagem pode depender do índice legado. Criar primeiro um índice
-- substituto com a mesma coluna inicial, em operação DDL separada.
ALTER TABLE render_alta
 ADD KEY idx_render_alta_imagem_fk (imagem_id, status_id);

ALTER TABLE render_alta
 ADD finalidade VARCHAR(20) NOT NULL DEFAULT 'PRODUCAO',
 ADD imagem_produtiva_id INT GENERATED ALWAYS AS
     (CASE WHEN finalidade='PRODUCAO' THEN imagem_id ELSE NULL END) STORED,
 DROP INDEX idx_imagem_status,
 ADD UNIQUE KEY idx_imagem_status (imagem_produtiva_id,status_id);

ALTER TABLE render_ef_solicitacoes
 ADD etapa_solicitada_id INT NULL,
 ADD etapa_solicitada_nome VARCHAR(100) NULL;

ALTER TABLE render_ef_preparacoes
 MODIFY entrega_id INT NULL,
 MODIFY entrega_item_id INT NULL,
 ADD preparacao_origem VARCHAR(16) NOT NULL DEFAULT 'AUTOMATICA',
 ADD criado_por INT NULL,
 ADD etapa_solicitada_id INT NULL,
 ADD etapa_solicitada_nome VARCHAR(100) NULL,
 ADD KEY idx_preparacao_manual (preparacao_origem,reprocessar,estado,id);

-- Registros anteriores preservam origem, vínculos, contexto e auditoria existentes.
