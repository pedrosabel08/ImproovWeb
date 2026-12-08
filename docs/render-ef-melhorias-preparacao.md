# Preparação automática EF — confiabilidade, operação e cobertura

Implementação de 08/12/2026. Referência: [auditoria técnica e operacional](render-ef-auditoria-tecnica-operacional.md). Mantidos descoberta automática, worker existente, autorização humana e integração atual com o Deadline.

**Situação de implantação:** código implementado e testes seguros concluídos. A migration foi aplicada somente em schemas descartáveis de uma instância MariaDB temporária, em `127.0.0.1:33317`. Nenhuma migration, configuração, reinicialização ou alteração de preparações foi executada no banco/serviço operacional. Nenhum Job real foi submetido. Os registros operacionais antigos só serão reconciliados pelo worker atualizado depois da implantação autorizada.

## Diagnóstico da entrega #402 — ABF_MAT

Consultas `SELECT` em transação `READ ONLY`, com rollback, em 08/12/2026. Ferramenta reproduzível: [diagnose_ef_preparation.php](../Render/tests/diagnose_ef_preparation.php), restrita a CLI. A classificação em leitura foi repetida com acesso físico aos arquivos do NAS, sem gravar solicitações, snapshots ou preparações.

| Evidência | Resultado |
|---|---|
| Imagem / item | 2834 / 3523, imagem 11 da entrega 402 |
| Origem aprovada | Render 357943, R00, tentativa 4688, aprovação legada única |
| Job da origem | `6ae0f45219786b6e771f5d6a` |
| Captura da origem | ERRO, cinco tentativas, exportação original indisponível ou incompleta |
| EF associado | Render **358606**, etapa EF, aprovado em 08/12/2026 às 09:30:13 |
| Tentativa EF | **4945**, vinculada em 07/12/2026 às 14:41:44; encerrada por `APROVADA_NO_FLOW` |
| Job EF | `6b16ef430c352f93d10ca328` |
| Snapshot EF | **223**, CAPTURADO, digest íntegro, 5.000 × 2.940 |
| Solicitações EF automáticas/manuais pela API | Nenhuma para esta imagem |
| Procedimento identificado | Envio tradicional registrado em render/tentativa, sem solicitação da automação EF |
| Arquivo vigente | `arquivo_log` 6538, `11.ABF_MAT-Vista-IMG-FIN-R00.max`, registrado em 28/10/2026 |
| Validação física em leitura | **26 arquivos**, saída principal e elementos, conferidos a **5.000 × 2.940** |

A preparação 17 ainda continha o impedimento da tentativa 4688; preparações anteriores 9, 11, 12 e 16 estavam invalidadas. A criação/aprovação do EF mudou o contexto e gerou novas análises, mas o classificador antigo exigia primeiro o snapshot da origem R00. O retorno antecipado impedia reconhecer o EF tradicional já aprovado. O cache também não observava a recuperação de snapshot/captura.

A correção reconhece o EF tradicional **antes** de exigir o snapshot da origem menor. Exige identidade de imagem/saída, revisão do MAX, correspondência com o último upload final, cronologia posterior à aprovação vigente, estado efetivo e snapshot íntegro do EF. Para resultado concluído, confere fisicamente as saídas. Não encerra por qualquer render histórico em alta. Na leitura corrigida, esta imagem resultou em `RESOLUCAO_ATENDIDA`.

O MAX usado no envio tradicional tem tamanho/hash diferentes do upload original. Isso não autoriza reutilizá-lo para uma nova submissão automática: a reconciliação reconhece um EF já aprovado e suas saídas; as provas históricas de integridade do MAX continuam obrigatórias para preparar um novo Job.

Busca adicional por preparações impedidas com render de etapa EF encontrou somente a preparação 17 neste recorte consultado. Isso não é uma afirmação sobre toda a história de renders ou sobre registros futuros.

## Diagnóstico da entrega #405 — imagens 12, 14 e 18

| Imagem | ID | Origem aprovada / revisão | Tentativa aprovada | Job | Snapshot | Captura |
|---|---:|---|---:|---|---|---|
| 12. Podcast | 3144 | 357458 / R00 | 4507, execução 1 | `6aad5c24226146425c98c432` | Ausente | ERRO, 5 tentativas |
| 14. SPA | 3146 | 357344 / R00 | **4458**, execução **2** | `6aa9e5f77b6ea3475b3710e2` | Ausente | ERRO, 5 tentativas |
| 18. Living | 3150 | 357423 / R00 | 4491, execução 1 | `6aa95780bd6d290727673e55` | Ausente | ERRO, 5 tentativas |

A tentativa 4457 da SPA foi reprovada. Não foi usada como origem. As três tentativas vigentes são identificáveis sem ambiguidade pelo histórico de aprovação, embora os registros legados não tenham ponteiro persistente preenchido.

As filas de captura registram `Exportação original indisponível ou incompleta; nenhuma inspeção será executada.` Não há solicitações EF para essas três imagens. Preparações 13, 14 e 15 contêm o impedimento antigo e a origem correta.

Além das consultas `GetJob`/`GetDeletedJob`, foi executado o [exportador SDK somente leitura](../Render/deadline_snapshot_export.py) para cada Job, gerando arquivos exclusivamente em diretórios temporários. Nos três casos, a exportação falhou com `Job original não disponível no Deadline, inclusive excluídos.` e produziu **zero** arquivos de configuração. Não foram restaurados Jobs nem criadas capturas operacionais.

**Conclusão individual:** são falhas de captura com configurações atualmente indisponíveis, não capturas pendentes e não ambiguidade de aprovação. A nova ação permite uma tentativa explícita de recuperação, sem prometer sucesso. Recuperação segura depende de a configuração original voltar a estar acessível no Deadline. Sem essa evidência, o gestor pode descartar a preparação e seguir o procedimento tradicional. Não há base para reconstruir automaticamente câmera, frame, renderer ou resolução por aproximação.

## Investigação adicional da #405 — imagens 2 e 4

As oito imagens foram conferidas individualmente. A ausência de registro **não foi utilizada como prova de alta resolução**.

| Evidência | Imagem 2 — Fotomontagem aérea | Imagem 4 — Embasamento |
|---|---|---|
| Imagem / item | 3134 / 3540 | 3136 / 3544 |
| Tipo no cadastro | Fachada; nome identifica fotomontagem | Fachada |
| Origem aprovada vigente | Render **358197**, R01 | Render **358222**, R01 |
| Tentativa aprovada | **4786**, execução 1 | **4798**, execução 2 |
| Job | `6af363ec827ba780328774b8` | `6af4c51d1d561f2a41cdc7fd` |
| Snapshot | **91**, CAPTURADO, íntegro | **103**, CAPTURADO, íntegro |
| Configuração original | **5.000 × 1.666** | **5.000 × 2.942** |
| Evidência física atual | **28 arquivos** conferidos nessa resolução | **28 arquivos** conferidos nessa resolução |
| Resultado do classificador corrigido em leitura | `RESOLUCAO_ATENDIDA` | `RESOLUCAO_ATENDIDA` |
| Solicitação ou render de etapa EF | Nenhum encontrado | Nenhum encontrado |
| Preparação persistida antes da implantação | Nenhuma | Nenhuma |

**Evidência de execução real pelo worker:** `Render/logs/deadline_worker.log`, linhas observadas 1534 e 1536, registra:

```text
2026-12-08T09:15:25 imagem_id=3134 decision=RESOLUCAO_ATENDIDA
render_origem_id=358197 tentativa_id=4786 files_checked=28 required_resolution=[5000,1666]

2026-12-08T09:15:28 imagem_id=3136 decision=RESOLUCAO_ATENDIDA
render_origem_id=358222 tentativa_id=4798 files_checked=28 required_resolution=[5000,2942]
```

Os logs estão no ambiente operacional e não são versionados. O relatório conserva os campos pertinentes; nenhum segredo de configuração é copiado.

**Causa comprovada:** no código anterior de `AutomaticEF.analyze`, `if dispensed and not history: return` encerrava a primeira dispensa antes do INSERT. Por isso, as imagens foram elegíveis, analisadas e dispensadas, mas não ganharam registro consultável. O painel consultava apenas a tabela de preparações e excluía dispensas. Não há evidência de impedimento perdido para esses dois casos: os logs e a repetição física apontam resolução atendida. Não há necessidade de criar um novo EF apenas para ter um registro de etapa EF.

**Paginação e limite:** a descoberta anterior excluía Plantas Humanizadas, restando cinco itens da #405; as duas imagens aparecem nos logs de classificação. Portanto, neste caso, não ficaram retidas pelo limite de cinco, pelo cursor ou pelo cache. A falha foi a ausência de persistência da decisão terminal. Foram adicionados testes de limite menor que o tamanho da entrega para prevenir outra forma de perda de cobertura.

**Outros itens/entregas:** a consulta de ausência de preparações no recorte de ativação (`created_at >= 02/12/2026 16:00:00`, obra ativa, EF sem arquivo/HOLD/cancelamento) retornou as imagens 2 e 4, as três plantas da #405 e a planta imagem 3154/item 3556 da entrega **407**. As plantas eram excluídas do processamento antigo. Não foram encontrados outros itens elegíveis sem registro nesse recorte e nessa consulta. Entregas históricas fora do recorte podem não ter sido analisadas pela automação; a consulta secundária informa ausência de registro sem inventar uma classificação.

## Correções do ciclo de vida e reconciliação

- A classificação terminal é persistida desde a primeira análise, inclusive dispensa, render equivalente e não aplicabilidade. As plantas passam pelo cursor limitado e recebem `NAO_APLICAVEL`, sem gerar solicitação de render.
- O contexto técnico inclui a entrega e o item exatos. A decisão de descarte usa uma versão de negócio separada, baseada na aprovação vigente. Deduplicação de submissão continua por imagem na estrutura existente.
- Dependências observadas incluem snapshots/digests, estado e tentativas de captura, estados efetivos das tentativas/solicitações, imagem e disponibilidade do colaborador Flow. O hash técnico conserva a identidade dos renders e do último upload final.
- Impedimentos têm reavaliação física seletiva em 15 minutos, mesmo sem mudança no banco. Dependências alteradas ou pedido explícito antecipam a análise. Contextos inalterados não relêem o NAS em todos os ciclos.
- Entrega/item removido, cancelamento, arquivo ou HOLD invalidam o vínculo exato e limpam o pedido de reprocessamento. Operações reservadas/em submissão ou incertas são preservadas para reconciliação; não são canceladas à força.
- Revisão/contexto alterado revoga autorização anterior somente antes da intenção durável de submissão. Um `PROCESSANDO` não perde a reserva por uma ação do painel.
- Envios automáticos confirmados são reconhecidos pela origem aprovada, entrega/item e MAX vigentes. A criação do próprio EF pode mudar o hash técnico; isso não faz a preparação reaparecer.
- Múltiplas entregas podem ter registros próprios da classificação. Uma solicitação já ativa é indicada como preparação compartilhada; não há segunda reserva nem cancelamento do trabalho da outra entrega.
- Classificações novas/alteradas, reanálises explícitas, invalidações e conclusão de envio geram eventos em `auditoria_json`. Repetições sem mudança não acumulam eventos de análise sem necessidade. Os snapshots e suas filas são compartilhados: descartar uma preparação não apaga/cancela capturas úteis a outras operações.

| Estado registrado | Fila principal | Consulta secundária |
|---|---|---|
| Sem registro (`NAO_ANALISADA` na resposta) | Não cria pendência fictícia no banco | Sem análise registrada; análise parcial |
| `NAO_APLICAVEL` | Não | Não aplicável, com evidência da regra |
| `EM_PREPARACAO` / `AGUARDANDO_MAX` | Sim | Estado atual e evidência |
| PRONTO derivado da solicitação | Sim | Apta para autorização |
| `IMPEDIMENTO` | Sim, enquanto relevante | Causa, orientação e detalhes |
| Autorizada / submissão incerta | Sim até envio confirmado | Aguardando submissão / reconciliação |
| `DISPENSADO` | Não | Dispensada por resolução atendida |
| `RENDER_EXISTENTE` | Não | Render equivalente existente |
| `ENVIADO` ou solicitação CONCLUIDO vinculada | Não | Render submetido; execução na Gestão de Renders |
| `DESCARTADO` | Não | Histórico e restauração quando elegível |
| `INVALIDADO` / `CANCELADO` | Não | Histórico preservado; ausência de classificação vigente é sinalizada |

## Descarte e restauração

`POST action=discard|restore|reprocess|recover` reutiliza `render_ef_preparations.php`, sessão, CSRF e o escopo de autorização existente por imagem/obra. Gestores e responsáveis autorizados mantêm seu escopo; regularização de tentativa continua restrita a gestor com evidência.

Descarte bloqueia a imagem por **entrega + item + versão aprovada**, mantém mensagem/evidência do impedimento, usuário e data, e cancela apenas solicitação anterior à autorização e sem reserva ativa, Job ou intenção de submissão. Flags de reprocessamento e próxima reavaliação são limpas na mesma transação. A imagem continua na entrega e nenhum arquivo/Job é excluído.

A recuperação técnica de snapshot/arquivo não desfaz o descarte. Outra revisão aprovada ou outro item/entrega legítimo pode ser analisado. Descarte, autorização e persistência pelo worker usam o lock da imagem e releitura dos registros; submissão já autorizada, `PROCESSANDO`, Job conhecido ou intenção incerta impedem o descarte simples. A interface orienta acompanhamento/reconciliação.

Restauração exige vínculo ainda elegível, registra ator/data e agenda reanálise. Não reabre plano nem reutiliza autorização. Se já houver resolução atendida ou operação equivalente, a reanálise encerra a preparação sem novo Job. Reprocessamento conserva configurações e confirmação de arquivo somente quando ainda pertencem ao mesmo contexto/origem e ao arquivo vigente; o plano é reconstruído. Pedidos repetidos não criam solicitações concorrentes.

Operações em lote são executadas como requisições individuais validadas pelo servidor, após seleção explícita e confirmação. A interface informa sucesso/falha por imagem e mantém a seleção das falhas. A operação pode ter resultado parcial, sem esconder falhas ou reverter sucessos de outras imagens.

## Segurança da autorização e submissão

[select_approved_render](../Render/deadline_ef_identity.py) é compartilhado pela classificação e pela revalidação Python. Proveniência de solicitação só desambigua quando está ligada à tentativa efetivamente aprovada. Candidatos PHP seguem a revisão aprovada do Flow, sem escolher a revisão pelo nome do último upload.

[validate_current_source](../Render/deadline_ef_lifecycle.py) relê a revisão/aprovação vigente, tentativa, último MAX, vínculo de entrega/item, contexto autorizado e encerramento da preparação. Executa na revalidação NAS e novamente, sob lock, imediatamente antes de gravar `SUBMETENDO`. Mudança impede a intenção e exige nova conferência. O consumidor existente revoga autorização após falha de preflight sem submissão.

Continuam em uso: snapshot imutável e digest, prova histórica da cena para novas submissões, fingerprints, cópia isolada, dimensões físicas, fotomontagens, reserva única, UUID, intenção durável, criação suspensa, vinculação transacional, reconciliação do mesmo Job, monitoramento, complementos, upload e aprovação técnica. Os testes de envio usam simulação de Deadline/NAS; nenhum gate foi desabilitado operacionalmente.

## Mensagens e ações contextuais

| Código/evidência | Título apresentado | Ação disponível |
|---|---|---|
| `SNAPSHOT_INDISPONIVEL` sem captura | Configurações do render indisponíveis | Tentar recuperar configurações |
| `CAPTURA_PENDENTE` | Captura das configurações pendente | Aguardar; sem retry duplicado |
| `CAPTURA_ERRO` | Falha ao recuperar as configurações | Tentar recuperar configurações |
| `SNAPSHOT_INSUFICIENTE` | Configurações do render incompletas | Detalhes; corrigir e reprocessar |
| `SNAPSHOT_AMBIGUO` | Mais de uma configuração de origem | Revisão técnica |
| Origem/tentativa não localizada | Render aprovado não identificado | Conferir aprovação |
| `AMBIGUIDADE_VERSAO_APROVADA` | Mais de um render de origem encontrado | Conferir origem na Gestão |
| `AMBIGUIDADE_TENTATIVAS_APROVADAS` | Mais de uma tentativa aprovada | Selecionar render de origem, com evidência |
| `APROVACAO_INCONSISTENTE` | Aprovação precisa de revisão | Conferir aprovação |
| `MAX_NAO_LOCALIZADO` | Arquivo 3ds Max não localizado | Consultar armazenamento; reprocessar |
| `MAX_INACESSIVEL` | Arquivo 3ds Max indisponível | Corrigir acesso; reprocessar |
| `MAX_DIVERGENTE` / `MAX_ALTERADO_APOS_APROVACAO` | Arquivo diferente da versão aprovada | Conferir arquivo/revisão |
| `ARQUIVOS_RENDER_INVALIDOS` | Arquivos de render incompletos | Conferir saídas; reprocessar |
| Outra inconsistência comprovada | Preparação precisa de conferência/atenção | Detalhes; resolução adequada à causa |

Os códigos originais permanecem na evidência. O código exibido pode distinguir a captura atual do impedimento legado genérico. Motivo original, render, tentativa, Job, revisão, snapshot, captura, última análise e histórico aparecem somente quando disponíveis, em detalhes expansíveis. Reprocessamento tem mensagem separada e não substitui visualmente o impedimento original. Não se afirma “resolução insuficiente” quando a evidência apenas demonstra arquivos ausentes/inválidos.

## Interface e cobertura por entrega

Fila compacta, agrupada por obra/entrega, quatro indicadores operacionais, busca por imagem/obra/entrega, filtros e ações alinhadas. Detalhes técnicos permanecem recolhidos. Thinking Orbs global, Canvas transparente e recursos de tema/reduced-motion existentes são reutilizados.

Heartbeat recente e flag habilitada são apresentados como **worker online / automação habilitada** quando o processo antigo não fornece saúde do ciclo. O worker atualizado publica saúde real: aguardando ciclo, em análise, operacional, erro, atualização pendente ou sem escopo. Flag isolada não produz indicação de automação operacional.

Em **Exibir → Resultados por entrega**, a API parte de `entregas_itens` com LEFT JOIN das preparações. Assim, falta de registro não elimina a imagem da consulta. O resumo informa total, resultados registrados, distribuição e **análise parcial/completa**. Plantas sem registro são reconhecidas pela regra, mas não elevam o contador de resultados persistidos. Imagens com análise histórica apenas em logs aparecem como **Sem análise registrada**, evitando afirmar falsamente que nunca foram analisadas ou que já atendem à resolução.

Essa consulta tem paginação por chave de entrega, 20 entregas por página. Todas as páginas já abertas são atualizadas juntas; filtros, grupos, detalhes e seleção são preservados conforme aplicável. A consulta respeita permissões por imagem; um grupo com itens ocultos ao usuário não é declarado completo. Entregas sem itens visíveis não formam grupos vazios.

Antes da implantação, a #405 apresenta corretamente **3/8 resultados persistidos**, com dois itens sem registro e três não aplicáveis aguardando persistência. Após os ciclos do worker atualizado, o resultado esperado, já confirmado em leitura, é **8/8**: três impedimentos, duas dispensas por resolução e três não aplicáveis. Isso não cria renders EF desnecessários.

## Banco proposto

[2026-12-08_render_ef_preparation_lifecycle.sql](../sql/2026-12-08_render_ef_preparation_lifecycle.sql), sobre `render_ef_preparacoes`:

| Alteração | Justificativa |
|---|---|
| `versao_sha256` nullable | Decisão humana vinculada à aprovação, independente de recuperação técnica |
| `dependencias_sha256` nullable | Invalidação seletiva do cache |
| `reavaliar_em` nullable | Retry físico limitado para impedimentos transitórios |
| Índice `(entrega_id,entrega_item_id,id)` | Consulta do último resultado por item na cobertura |

Sem nova tabela, enum, serviço, dependência de frontend ou alteração destrutiva. Evidência e autoria usam `evidencia_json`/`auditoria_json` existentes. Registros antigos são compatíveis; campos nulos provocam a primeira reavaliação. O novo hash técnico separa itens/entregas, podendo invalidar planos anteriores sem intenção de submissão; a nova autorização será exigida quando aplicável.

## Arquivos modificados

- Descoberta/dataset/regras: `Render/classify_ef.py`, `deadline_ef_automatic.py`, `deadline_ef_classifier.py`, `deadline_ef_identity.py`, novo `deadline_ef_lifecycle.py`.
- Segurança/heartbeat: `Render/deadline_nas_submission.py`, `deadline_render_ef.py`, `deadline_worker.py`.
- API/políticas: `Render/render_ef_preparations.php`, `render_ef_automatic_helpers.php`, `render_ef_helpers.php`; novos `render_ef_preparation_actions.php`, `render_ef_preparation_messages.php`, `render_ef_preparation_coverage.php`.
- Interface: `Render/preparation-panel.php`, `render-preparation.js`, `center.css`.
- Testes: `Render/tests/test_ef_auto_database.py`, `test_snapshots.py`, `ef_api.php`; novos `test_ef_lifecycle.py`, `diagnose_ef_preparation.php`, `build_preparation_preview.php`.
- Migration, este relatório e imagens em `docs/evidencias/render-ef-preparacao/`.

## Testes executados

Suíte completa `python -m unittest discover -s Render/tests -p 'test_*.py' -q`: **255 testes descobertos; 230 executados com sucesso; 25 ignorados** por opt-ins específicos de aprovação transacional, diagnóstico, recuperação e 3ds Max Batch. As integrações EF, incluindo **32 testes do worker/API/ciclo de vida**, utilizaram schema `flow_ef_test_*` exclusivo e removido ao final na instância temporária. Não foram direcionadas ao banco configurado operacional.

Lint: dez arquivos PHP sem erro, `node --check Render/render-preparation.js`, `git diff --check`. Diagnósticos reais somente leitura e navegador interno autenticado em `https://improov/ImproovWeb/`, navegando por Produção → Flow Render → Preparação EF. A segunda origem oficial, `http://localhost:8066/ImproovWeb/`, também respondeu; conferência sem cookies retornou login institucional sem corpo privado, API 401 JSON e assets favicon/OG 200 `image/png`.

No DOM autenticado: um title, um favicon e um `og:title`; `og:url` canônico institucional `https://improov/ImproovWeb/Render/`, sem parâmetros, e Twitter Card `summary_large_image`. Ao final, a instância MariaDB temporária foi encerrada após validar sua porta/datadir; dados temporários e a página sintética gerada foram removidos. O gerador CLI e as evidências permanecem para reprodução.

| Cenário solicitado | Evidência de validação |
|---|---|
| 1. Entrega / preparação automática | Ciclo real no banco isolado, reinício e idempotência |
| 2. Apta para autorização | Preparação NAS/PRONTO e autorização auditada com IO externo simulado |
| 3. Alta já atendida | Classificador, arquivos locais e NAS real em leitura |
| 4–5. Tradicional / impedimento obsoleto | Testes de EF concluído/em andamento e #402 em leitura física |
| 6–9. Snapshot ausente, recuperado, erro e ambiguidade | Códigos distintos; recuperação posterior sem flag manual; retry idempotente; aprovação ambígua |
| 10–11. Descarte individual/lote | Transação real no schema isolado; confirmação e lote com falha parcial em UI sintética |
| 12–14. Reinício, múltiplos ciclos e snapshot após descarte | Worker novo e três ciclos sem recriar; snapshot alto recuperado mantém descarte |
| 15. Restauração | Reanálise sem plano/autorização antiga; alta recuperada não cria solicitação extra |
| 16–17. Outra revisão/entrega | Novo contexto elegível com descarte anterior preservado |
| 18. Descarte × autorização | Duas chamadas concorrentes; exatamente uma vence |
| 19. Submissão incerta | Discard/retry recusados em autorizado, PROCESSANDO e ATENCAO com intenção |
| 20. Revisão após autorização | Nova revisão bloqueia origem vigente; MAX substituído impede gravar intenção durável |
| 21. Alta histórica de outra revisão | Não dispensa; também não dispensa EF anterior à aprovação ou upload posterior ao envio |
| 22. Item removido | Invalidação e limpeza da flag na mesma transação |
| 23. Autorização em lote | Duas imagens na UI sintética; resultado individual; API real de confirmação coberta no schema isolado |
| 24. Reprocessamento | Duas solicitações repetidas geram uma intenção de reanálise; configuração vigente preservada |
| 25. Contadores/estados | Busca RAY_BRH reduziu contador 4 → 3; lote e estados vazios/offline/erro/restauração em UI sintética |
| 26. Responsividade | Desktop 1920×1080, notebook 1366×768, iPad 1024×768 e 768×1024, mobile 390×844; sem overflow do painel |
| Cobertura adicional de oito itens | Quatro ciclos limitados a duas imagens; 5 dispensas + 3 não aplicáveis persistidas; reinício não reclassifica sem mudança |
| Cobertura/paginação | Inclusão de novo item volta a parcial; 22 entregas em duas páginas sem perda/duplicação |
| Múltiplas entregas | Duas classificações e uma reserva; preparação compartilhada não cancela a origem |

Na validação visual, uma regra antiga ocultava filtros mobile; foi corrigida por escopo no painel EF. Foi corrigido também o fundo light para manter legibilidade do cabeçalho. A UI foi testada em dark e light, com detalhes, filtros e confirmações. A fixture sintética é gerada por CLI e substitui todas as requisições por dados em memória: não autentica operadores fictícios nem envia ações ao backend real.

## Evidências visuais

As capturas reais anteriores à implantação mantêm o aviso de migration pendente. Elas não pretendem mostrar preparações operacionais já reconciliadas pelo serviço antigo. As ações mutáveis foram capturadas com **dados sintéticos** claramente identificados.

- [Desktop real](evidencias/render-ef-preparacao/desktop-final.jpg), [detalhes técnicos](evidencias/render-ef-preparacao/desktop-detalhes.jpg), [notebook](evidencias/render-ef-preparacao/notebook.jpg).
- [iPad landscape](evidencias/render-ef-preparacao/ipad-landscape.jpg), [iPad portrait](evidencias/render-ef-preparacao/ipad-portrait.jpg), [mobile real](evidencias/render-ef-preparacao/mobile.jpg).
- [Cobertura real antes da implantação](evidencias/render-ef-preparacao/cobertura-real-antes-implantacao.jpg).
- [Cobertura no mobile](evidencias/render-ef-preparacao/cobertura-mobile.jpg), [cobertura completa sintética](evidencias/render-ef-preparacao/cobertura-completa-sintetica.jpg), [cobertura parcial sintética](evidencias/render-ef-preparacao/cobertura-parcial-sintetica.jpg).
- [Confirmação de descarte sintética](evidencias/render-ef-preparacao/confirmacao-descarte-sintetico.jpg), [resultado parcial do lote](evidencias/render-ef-preparacao/lote-parcial-sintetico.jpg), [autorização de duas imagens](evidencias/render-ef-preparacao/autorizacao-lote-sintetico.jpg), [reprocessamento coletivo](evidencias/render-ef-preparacao/reprocessamento-lote-sintetico.jpg), [tema light sintético](evidencias/render-ef-preparacao/light-sintetico.jpg).

## Riscos e homologação integrada pendente

1. A #402 continuará exibindo o registro antigo até o worker atualizado consumir seu contexto. As duas dispensas e as plantas da #405 ainda não estão gravadas no banco operacional; a consulta secundária explicita essa lacuna. Não foi feito backfill manual para simular implantação.
2. As configurações das três origens antigas da #405 continuam indisponíveis. Retry depende da recuperação efetiva da origem; o sistema não cria evidência ausente.
3. Reconciliação tradicional é conservadora. Renomeação de cena, falta de datas ou prova insuficiente mantém revisão humana. Não se usa uma saída histórica arbitrária como equivalência.
4. `ENVIADO` significa submissão confirmada/vinculada. Falhas posteriores de farm, saídas, upload e aprovação técnica continuam na Gestão de Renders e em suas trilhas existentes; não autorizam um Job novo pela preparação.
5. O recorte de ativação do worker foi preservado. A consulta de cobertura também permite observar entregas antigas sem registro; isso não dispara uma varredura histórica automaticamente.
6. Políticas de tolerância das dimensões entre monitoramento e dispensa, identificadas na auditoria, não foram refatoradas globalmente. Esta mudança conserva a verificação física estrita usada na classificação.
7. Falta validar, após implantação autorizada, consumo dos oito registros reais, heartbeat da nova versão e atuação do operador com descarte/restauração reais. A submissão real continua fora da autorização desta tarefa. Os 25 testes opt-in não executados permanecem explicitados acima.

Revisão crítica: removida a necessidade de uma tabela/serviço de histórico adicional; distinção entre versão de negócio e dependências técnicas; uma seleção de origem compartilhada em Python; regras de permissão/CSRF e componentes existentes reutilizados. Mantidas separadas classificação, decisão humana, submissão e acompanhamento. Paginação e cache evitam varredura física indiscriminada. Não foi feita refatoração geral do módulo.

## Implantação e reinicialização

Executar somente com autorização operacional específica:

1. Fazer backup do código e das tabelas de preparações/solicitações/eventos. Inspecionar operações PROCESSANDO e intenções incertas; preservar correlação/UUID e suas reservas.
2. Programar a atualização do **worker existente**, sem criar outro consumidor operacional. A parada/reinicialização requer autorização: o serviço também atende monitoramento, snapshots, farm e outras filas.
3. Aplicar a migration nova no banco de destino, após as migrations existentes de NAS, snapshots e preparação automática. Ela não altera flags, imagens, entregas ou Jobs.
4. Publicar o conjunto de arquivos PHP/JS/CSS/Python e reiniciar o worker com as configurações existentes. Não habilitar gates de submissão ou captura que estavam desabilitados.
5. Aguardar uma rodada completa do cursor. Conferir #402 fora da fila com evidência do EF tradicional; #405 em 8/8 registros, 3 impedimentos, 2 dispensas e 3 não aplicáveis. Conferir a planta da #407. Nenhum novo Job deve surgir dessas dispensas.
6. Conferir indicador baseado em heartbeat/saúde, permissões, ações individuais/coletivas e histórico. Autorizar separadamente qualquer homologação com Job real.

Se o Python atualizado for iniciado sem a migration, a descoberta automática registra atualização pendente e pausa sua descoberta com segurança; não tenta executar DDL. A interface mantém consulta e informa a pendência de implantação. Solicitações já existentes seguem os gates do consumidor e a revalidação de segurança.

## Rollback

Preferir rollback visual isolado mantendo políticas de descarte, API e worker atualizados. Conservar as três colunas e os dados/auditorias: são aditivos e não precisam ser removidos para reverter apresentação.

Para rollback integral, obter autorização, interromper controladamente a descoberta/worker e tratar operações incertas pelo mesmo UUID antes de voltar o código. **Não reiniciar o worker antigo com descoberta automática ativa sem compatibilidade para DESCARTADO:** ele desconhece o novo ciclo e pode recriar contextos bloqueados por decisão humana. Manter descoberta suspensa até preservar/reconciliar essas decisões em um plano de rollback compatível. Não apagar registros, soltar reservas incertas, cancelar Jobs ou reaplicar solicitações como forma de rollback.
