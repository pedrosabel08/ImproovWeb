-- Retirada lógica de participantes inelegíveis em competências abertas.
-- O roster histórico permanece armazenado; eventos PARTICIPANTE_RETIRADO
-- determinam o conjunto usado pela revisão, conclusão e quitação.
DELIMITER $$
DROP TRIGGER IF EXISTS pc_snapshot$$
CREATE TRIGGER pc_snapshot BEFORE UPDATE ON pagamento_competencia FOR EACH ROW
BEGIN
 IF NEW.competencia<>OLD.competencia OR NEW.criado_em<>OLD.criado_em OR NEW.criado_por<>OLD.criado_por OR NEW.previsto_em<>OLD.previsto_em THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Identidade da competência é imutável';
 END IF;
 IF OLD.estado='CONCLUIDO' AND (NEW.estado<>OLD.estado OR NOT(NEW.total_fechado_centavos<=>OLD.total_fechado_centavos) OR NOT(NEW.concluido_em<=>OLD.concluido_em) OR NOT(NEW.concluido_por<=>OLD.concluido_por)) THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Fechamento concluído é imutável';
 END IF;
 IF NEW.estado='CONCLUIDO' AND OLD.estado<>'CONCLUIDO' THEN
  IF NOT EXISTS(
   SELECT 1 FROM pagamento_competencia_colaborador m
   WHERE m.competencia_id=OLD.id
    AND NOT EXISTS(SELECT 1 FROM pagamento_competencia_evento e WHERE e.competencia_id=m.competencia_id AND e.fechamento_id=m.fechamento_id AND e.tipo='PARTICIPANTE_RETIRADO')
  ) OR EXISTS(
   SELECT 1 FROM pagamento_competencia_colaborador m
   WHERE m.competencia_id=OLD.id
    AND NOT EXISTS(SELECT 1 FROM pagamento_competencia_evento e WHERE e.competencia_id=m.competencia_id AND e.fechamento_id=m.fechamento_id AND e.tipo='PARTICIPANTE_RETIRADO')
    AND (m.revisao_id IS NULL OR m.revisado_em IS NULL OR m.total_centavos IS NULL)
  ) THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Há colaboradores pendentes de revisão';
  END IF;
  IF NEW.total_fechado_centavos<>(
   SELECT COALESCE(SUM(m.total_centavos),0) FROM pagamento_competencia_colaborador m
   WHERE m.competencia_id=OLD.id
    AND NOT EXISTS(SELECT 1 FROM pagamento_competencia_evento e WHERE e.competencia_id=m.competencia_id AND e.fechamento_id=m.fechamento_id AND e.tipo='PARTICIPANTE_RETIRADO')
  ) THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Total fechado divergente';
  END IF;
 END IF;
 IF NEW.quitado_em IS NOT NULL AND (NEW.estado<>'CONCLUIDO' OR EXISTS(
  SELECT 1 FROM pagamento_competencia_colaborador m
  WHERE m.competencia_id=OLD.id AND m.pago_em IS NULL
   AND NOT EXISTS(SELECT 1 FROM pagamento_competencia_evento e WHERE e.competencia_id=m.competencia_id AND e.fechamento_id=m.fechamento_id AND e.tipo='PARTICIPANTE_RETIRADO')
 )) THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Há colaboradores pendentes de pagamento';
 END IF;
 IF OLD.quitado_em IS NOT NULL AND NOT(NEW.quitado_em<=>OLD.quitado_em) THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Quitação não pode ser removida';
 END IF;
END$$
DELIMITER ;
