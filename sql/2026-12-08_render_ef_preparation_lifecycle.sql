-- Aplicação controlada. Sem ativar flags, reiniciar serviços ou alterar Jobs.
-- A decisão humana e sua autoria ficam no registro e auditoria existentes.
-- A versão de negócio separa descarte de mudanças técnicas transitórias.
ALTER TABLE render_ef_preparacoes
 ADD versao_sha256 CHAR(64) NULL,
 ADD dependencias_sha256 CHAR(64) NULL,
 ADD reavaliar_em DATETIME NULL,
 ADD KEY idx_ef_preparacao_item (entrega_id,entrega_item_id,id);
