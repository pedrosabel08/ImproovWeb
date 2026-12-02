-- PROPOSTA PARA REVISAO. Nao aplicada automaticamente ou pelo codigo PHP.
-- Backup/restauracao verificados, worker parado e janela autorizada antes de aplicar.
-- Nenhum backfill: legados ficam NULL ate regularizacao auditada.
ALTER TABLE render_tentativas
ADD UNIQUE KEY uniq_tentativa_render_imagem (id, render_id, imagem_id);

ALTER TABLE render_alta
ADD tentativa_aprovada_id BIGINT UNSIGNED NULL,
ADD KEY idx_render_aprovacao (
    tentativa_aprovada_id,
    idrender_alta,
    imagem_id
),
ADD CONSTRAINT fk_render_tentativa_aprovada FOREIGN KEY (
    tentativa_aprovada_id,
    idrender_alta,
    imagem_id
) REFERENCES render_tentativas (id, render_id, imagem_id) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Rollback estrutural requer exportar os ponteiros novos antes de remover coluna.
-- Nunca apagar tentativas ou snapshots.