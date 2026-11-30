-- Registros antigos não possuem horário recuperável.
ALTER TABLE acompanhamento_email
MODIFY COLUMN `data` DATETIME NULL DEFAULT NULL,
ADD COLUMN data_horario_conhecido TINYINT(1) NOT NULL DEFAULT 0;

ALTER TABLE acompanhamento_email
ALTER COLUMN data_horario_conhecido
SET DEFAULT 1;