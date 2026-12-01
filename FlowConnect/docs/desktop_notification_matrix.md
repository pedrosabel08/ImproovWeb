> **Registro histórico:** a iniciativa foi descontinuada. Consulte [desktop_reversao.md](desktop_reversao.md) para o estado atual.

# Matriz Flow Connect — 2026-12-01.v1

Política aprovada. O corte efetivo de Slack exige ativação explícita, evento na lista de equivalência comprovada, destinatários no piloto e dispositivos válidos. As linhas sem produtor permanecem condicionadas.

| Evento | Slack | Desktop | Toast | Destinatário Desktop | Produtor |
|---|---|---|---|---|---|
| `arquivo.upload.publicado` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `arquivo.upload.refeito` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `arquivo.upload.status` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `arquivo.upload.worker_status` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `arquivo.upload_pendente.resumo` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `briefing.briefing.approved` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `briefing.briefing.client_resubmitted` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `briefing.briefing.client_submitted` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `briefing.briefing.complement_requested` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `briefing.briefing.link_issued` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `briefing.pendencia.cancelada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `briefing.pendencia.criada` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `briefing.pendencia.resolvida` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `cobranca_cliente.pendencia.cancelada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `cobranca_cliente.pendencia.criada` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `cobranca_cliente.pendencia.resolvida` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `contratos.documento.status_atualizado` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `deadline.incidente.aberto` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `deadline.incidente.aberto_critico` | Sim | Sim | Atenção | technical_admins | Catálogo existente; sujeito ao modo do produtor |
| `deadline.incidente.atualizado` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `deadline.incidente.atualizado_critico` | Sim | Sim | Atenção | technical_admins | Catálogo existente; sujeito ao modo do produtor |
| `deadline.incidente.resolvido` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `deadline.incidente.resolvido_critico` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `flow_block.aprovacao_dependencia.solicitada` | Não | Sim | Central/nenhum | approval_dependency_recipients | Catálogo existente; sujeito ao modo do produtor |
| `flow_block.bloqueio.cancelado` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `flow_block.bloqueio.registrado` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `flow_block.bloqueio.resolvido` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `flow_review.pendencia.cancelada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `flow_review.pendencia.criada` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `flow_review.pendencia.resolvida` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `fotografico.pendencia.cancelada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `fotografico.pendencia.criada` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `fotografico.pendencia.resolvida` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `fotografico.plano.notificacao` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `fotografico.registro.criado` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `imagem.pendencia.cancelada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `imagem.pendencia.criada` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `imagem.pendencia.resolvida` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `links.pendencia.cancelada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `links.pendencia.criada` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `links.pendencia.resolvida` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `notificacao.interna.visualizada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `operacional.pendencia.sla_marco_atingido` | Não | Sim | Atenção | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `pagamento.competencia.fechamento` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `pagamento.competencia.pagamento` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `pending.summary.ready` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `pos.imagem.finalizada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `pre_alteracao.pendencia.cancelada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `pre_alteracao.pendencia.criada` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `pre_alteracao.pendencia.resolvida` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `pre_alteracao.planejamento_liberado` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `projeto.pendencia.cancelada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `projeto.pendencia.criada` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `projeto.pendencia.resolvida` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `render.farm.incidente` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `render.job.transicao` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `render.pendencia.cancelada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `render.pendencia.criada` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `render.pendencia.resolvida` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `resposta_diaria.questionario.respondido` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.angulo.ajuste_solicitado` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.angulo.enviado` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.angulo.escolhido` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.angulo.escolhido_com_ajustes` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.angulo.p00_reaberto` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.angulo.trocado` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.aprovacao.sla_excedido` | Não | Sim | Atenção | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.direcao.validacao_solicitada` | Não | Sim | Central/nenhum | direction_group | Catálogo existente; sujeito ao modo do produtor |
| `review.mencao.criada` | Não | Sim | Atenção | mentioned_user | Catálogo existente; sujeito ao modo do produtor |
| `review.sftp.envio_falhou` | Sim | Sim | Atenção | technical_admins | Catálogo existente; sujeito ao modo do produtor |
| `review.tarefa.ajuste_solicitado` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.tarefa.aprovada` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.tarefa.aprovada_com_ajustes` | Não | Sim | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.tarefa.enviada_direcao` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `review.tarefa.reprovada` | Não | Não | Central/nenhum | responsible_only | Condicionado |
| `sire.importacao_referencias.falhou` | Não | Sim | Atenção | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `sire.importacao_referencias.resumo` | Sim | Não | Central/nenhum | responsible_only | Catálogo existente; sujeito ao modo do produtor |
| `arquivo.upload.worker_status` com `terminal_failure=true` | Não | Sim | Imediato | responsável pelo upload | Produtor estruturado implementado no worker |
| `render.farm.incidente` com `severity=CRITICAL` | Sim | Sim | Imediato | administradores técnicos | Condicionado à severidade estruturada do produtor |
| `sire.importacao_referencias.falhou` com `severity=CRITICAL` | Sim | Sim | Imediato | administradores técnicos | Condicionado à severidade estruturada do produtor |

Incidentes Render/SIRE legados sem severidade estruturada permanecem sujeitos à classificação explícita. Resolução de incidente é informativa. Aprovação de dependência usa apenas aprovadores. Marcos de SLA são derivados da Central vigente, não de resumos antigos. Falhas transitórias de upload não geram toast de intervenção; sucessos permanecem no Slack. Eventos comuns de ação entram na Central e só geram toast imediato quando uma atribuição é explicitamente urgente. As responsabilidades completas são projetadas das fontes de domínio, inclusive sem evento ou toast.
