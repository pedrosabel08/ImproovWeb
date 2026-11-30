# Prédio 3D — Regras de negócio

**Versão:** 1.0 — 25/11/2026

O [relatório de implementação](08-relatorio-implementacao-final.md#14-matriz-dos-critérios-de-aceitação) registra as evidências e pendências das oito regras. O lote misto faz parte da implementação. A verificação prática em 3ds Max foi dispensada pelo usuário para esta entrega, com o contrato JSON mantido.

## 1. Princípios e autorização

A aprovação é exclusivamente interna, por imagem contratada, com uma única proposta oficialmente escolhida por imagem, inclusive entre versões GLB. Propostas não escolhidas não são propostas reprovadas individualmente. A autorização deve ser aplicada no servidor a cada operação, inclusive requisições diretas; esconder botões não constitui segurança.

| Ação | Finalizador atribuído | Outro colaborador com acesso à obra | Aprovador autorizado |
|---|---|---|---|
| Consultar imagens, propostas e histórico | Sim | Sim, somente leitura | Sim, no escopo autorizado |
| Criar/editar/excluir rascunhos vinculados | Sim, conforme estado | Não | Pode criar proposta própria no contexto de revisão; não sobrescreve original submetido |
| Vincular/reaproveitar câmera para imagem | Sim, conforme estado | Não, salvo imagem atribuída a ele | Conforme competência explicitamente autorizada |
| Enviar propostas para revisão | Sim, conforme estado | Não | Pode sugerir proposta própria no fluxo de revisão, sem segundo envio ativo |
| Comentar e responder | Conforme permissão existente do Review | Conforme permissão existente do Review, sem escrita de enquadramentos | Conforme permissão existente do Review |
| Solicitar ajustes/escolher/escolher com ajustes | Não por mera atribuição de tarefa | Não | Sim |
| Trocar escolha/reabrir ciclo | Não por mera atribuição de tarefa | Não | Sim, quando especificamente autorizado |
| Exportar câmera oficial | Sim, conforme acesso | Consulta não implica autorização de exportação | Sim, conforme acesso autorizado |

A atribuição da função Finalização, não a autoria isolada, determina acesso operacional aos rascunhos vinculados. Aprovadores podem acumular outros papéis. Identificar no código as permissões existentes e sua equivalência; não presumir que administrador do Mapa/3D é automaticamente aprovador. As permissões de comentários e exportação para perfis de consulta, a elegibilidade por etapa e exceções administrativas devem ser explicitadas no plano técnico, sem ampliar direitos implicitamente.

## 2. Ciclo operacional

| Estado da imagem (contexto de ângulos) | Operações permitidas | Transição |
|---|---|---|
| Não enviada | Criar, editar, duplicar, excluir rascunhos e selecionar propostas | Enviar → Em aprovação, permanece P00 |
| Em aprovação | Consultar envio imutável; finalizador cria/edita/exclui rascunhos não enviados; aprovador revisa e pode criar proposta própria | Solicitar ajustes → Em ajustes/P00; escolher ou escolher com ajustes → Escolhida/R00 |
| Em ajustes | Preparar novo envio, reaproveitando ou criando propostas | Enviar → Em aprovação/P00 |
| Escolhida (inclui escolha com ajustes) | Consultar histórico, exportar câmera vigente; operações especiais autorizadas | Troca direta mantém R00; reabertura autorizada retorna P00 |

Esses são estados de apresentação do fluxo de ângulos, não necessariamente novos valores em tabelas existentes. Utilizar a operação operacional e os estados reais do Flow. Solicitar ajustes não aprova a imagem; escolhido com ajustes aprova a imagem e registra observações para R00. O significado do status de função deve respeitar as regras existentes. Não criar uma segunda aprovação independente no Prédio 3D.

## 3. Regras aprovadas (01 a 08)

### RN01 — Arquivar e bloquear após escolha (opção C)

A escolha encerra o ciclo de enquadramento. A proposta vigente fica disponível para uso na produção; demais propostas submetidas e rascunhos restantes são arquivados, preservando dados, capturas, autoria, comentários e envios. Criação, edição, exclusão operacional e novos envios ficam bloqueados. Histórico permanece consultável. Alterações posteriores apenas pela RN04. Arquivamento não é exclusão física nem reprovação individual.

### RN02 — Rascunhos durante aprovação (opção B)

Enquanto existir envio ativo, finalizador pode criar, editar e excluir somente rascunhos. Propostas enviadas são imutáveis. Não pode enviar novo conjunto até decisão; existe um único envio ativo por imagem. Aprovador pode criar proposta própria derivada, preservando origem e autoria, sem iniciar outro ciclo concorrente. Se houver ajustes, rascunhos podem integrar próximo envio; se houver escolha, aplicar RN01.

### RN03 — Ajustes e reenvios híbridos (opção C)

Solicitar ajustes registra motivo/observações e mantém P00. O envio anterior torna-se histórico imutável. Finalizador pode duplicar/ajustar propostas anteriores, aproveitar rascunhos existentes e criar novas propostas, selecionando o conjunto que compõe o próximo envio numerado. Não modificar capturas enviadas nem transferir coordenadas de marcações automaticamente para nova perspectiva. Registrar origem de derivação.

### RN04 — Troca direta ou reabertura (opção C)

Responsável autorizado pode substituir a escolha vigente por outra proposta existente no histórico, sem retorno a P00, ou reabrir enquadramentos para novo ciclo em P00. Ambas exigem justificativa, histórico e notificação ao finalizador via Flow Connect. Preservar escolhas anteriores, garantir uma única vigente, sinalizar impacto no planejamento sem recalcular prazos automaticamente.

A reabertura deve tornar possível a criação de novas propostas sem alterar a submissão anterior. Recomenda-se retirar a condição de escolha vigente ao reabrir e conservar a escolha anterior como histórico; a semântica precisa ser confirmada no plano técnico. Para substituição, validar quais propostas históricas são elegíveis (incluindo rascunhos arquivados e versões GLB diferentes). Não permitir substituição silenciosa em etapas posteriores a R00: efeitos sobre renderizações, entregas, funções e etapas posteriores devem ser analisados antes de habilitar essas ações.

### RN05 — Migração controlada entre versões GLB (opção C)

Publicar nova versão não altera câmeras ou capturas históricas, não muda status nem invalida escolha existente. Cada proposta mantém vínculo ao GLB original. Para imagem elegível, reaproveitar câmera em nova versão exige conferência visual e gravação de nova proposta, com referência de origem. Em aprovação, envio original permanece intacto; rascunhos podem ser preparados conforme RN02. Em ajustes, nova proposta pode integrar próximo envio. Escolhidas permanecem bloqueadas, exceto RN04. Validar alinhamento, escala e pivô; caso modelo histórico esteja indisponível, permitir consulta da captura e sinalizar impedimento de restauração, sem usar outra versão silenciosamente.

### RN06 — Transferência automática de acesso (opção B)

Alterar atribuição de Finalização transfere automaticamente permissões operacionais ao novo responsável, respeitando estado da imagem. Autor original e histórico de modificações permanecem. Responsável anterior passa a consulta, salvo outra autorização explícita. Envio ativo e escolha vigente não são reiniciados; eventuais ajustes passam ao novo finalizador. Validar atribuição atual a cada escrita, inclusive se a tela anterior ainda estiver aberta.

### RN07 — Biblioteca compartilhada com edição restrita (opção C)

Enquadramentos sem vínculo são compartilhados com colaboradores que têm acesso à obra. Somente autor ou responsável autorizado edita/exclui original. Reaproveitamento cria cópia vinculada à imagem autorizada, preservando referência e autoria de origem; original permanece. Não permitir vínculo a imagem de outro finalizador por mera permissão de consulta. Não enviar proposta sem vínculo. Aplicar RN01/RN02/RN05 conforme estado e versão da imagem de destino.

### RN08 — Exportação manual ao 3ds Max (opção A)

Exportar a câmera oficialmente escolhida para arquivo compatível com o script de importação existente, reportado como funcional pelo usuário. Disponibilizar ação no Flow e Prédio 3D para perfis autorizados, sem plugin direto. Preservar contrato do arquivo e demais elementos da cena; verificar regressão da importação. Identificar escolha vigente ao exportar e evitar exportar proposta arquivada como câmera oficial. A troca posterior deve deixar claro qual escolha é atual; não presumir atualização automática de câmera já importada. Propostas tradicionais sem dados 3D continuam válidas para o fluxo tradicional, mas não oferecem exportação de câmera inexistente.

## 4. Regras transversais

- Salvar não envia: grava rascunho e gera captura automaticamente. Se a captura falhar, indicar falha e permitir recuperação; impedir submissão de proposta 3D sem prévia válida. Não exigir geração manual pelo usuário.
- Envio é por imagem e conjunto de propostas selecionadas, com identidade e numeração de ciclo; não confundir número de envio com revisão de câmera/GLB. Não criar duplicatas por clique duplo ou retry.
- Toda decisão operacional deve ser validada quanto à obra, imagem, tarefa, proposta, envio ativo, estado e permissão do ator. Selecionar miniatura/candidato não altera produção.
- Escolha única garantida no backend, inclusive concorrência entre Flow Review e Prédio 3D. Não permitir que duas propostas se tornem vigentes por diferença de versão GLB.
- Registrar ator, data, origem, decisão, justificativas, comentários e mudanças relevantes. Capturas submetidas e histórico não devem ser sobrescritos por ajustes.
- Operações e integrações devem evitar estados inconsistentes, duplicação de notificações e sucesso enganoso após falha de mídia/publicação. O Codex deve definir transação, idempotência e recuperação, considerando efeitos pós-commit existentes.

## 5. Pontos técnicos a validar sem reabrir as decisões funcionais

- Identidade comum de proposta e escolha, migração/compatibilidade dos registros existentes e unicidade global no banco ativo.
- Registro da proposta do aprovador e sua sugestão/escolha dentro do ciclo corrente; sem criar segundo envio ativo.
- Semântica de reabertura, elegibilidade de proposta histórica e efeito de troca em tarefas já avançadas.
- Contrato real do script Max, suporte a perspectiva e configuração solar; distância no visualizador em cada modo.
- Política de retenção/limpeza de mídia órfã sem apagar histórico; autorização de acesso às capturas e exportações.
- Comportamento de propostas tradicionais e 3D no mesmo envio: coexistência no fluxo é obrigatória; mistura no mesmo lote ainda não foi validada.

## Complementação operacional aprovada

Durante R00, troca e reabertura são permitidas com Finalização não iniciada ou em andamento. Renderização em fila ou andamento, pós-produção em andamento, primeira entrega ao cliente efetivada aplicável e R01 ou etapa posterior impedem ambas. Situações de render ou pós concluídos e arquivos publicados requerem análise de impacto e validação. Não há cancelamento automático de trabalho nem recálculo automático de prazos. Reabrir P00 é competência exclusiva de Gestão e Direção de Produção, com justificativa, autorização no backend, preservação do histórico, notificação ao finalizador e sinalização no planejamento. Aprovar não concede essa competência.
