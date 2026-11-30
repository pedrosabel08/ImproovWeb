# Prédio 3D — Relatório E0

Registro histórico da investigação. As evidências posteriores de MariaDB, navegador e contrato do Flow Import v0.2 estão no [relatório 08](08-relatorio-implementacao-final.md).

**25/11/2026 · E0 complementada, com medições e validações ainda pendentes.** Este relatório distingue evidência de código, informação fornecida e recomendações. Referência: [plano técnico](04-plano-tecnico.md).

## 1. Investigações realizadas

Foram examinados o plano, a configuração de conexão, buscas por leitores e escritores das tabelas de histórico e ângulos, pontos de decisão, troca, publicação, planejamento, fotografia e exportação. A árvore já continha alterações locais anteriores, consideradas como código presente, sem pressupor que estejam implantadas. Não houve escrita em banco, notificações ou alterações de produto.

A tentativa direta de conexão com o helper `config/database.php` parou antes de abrir conexão, pois o processo PHP não recebeu `DB_HOST`. Portanto, esquema ativo, índices, triggers, dados e permissões efetivas de banco não foram observados. A busca no repositório por arquivos `.ms`, `.mcr` e `.mse` não encontrou o script Max. O resultado não comprova inexistência fora da árvore.

## 2. Evidências técnicas

### Fluxo interno e dados

- **Fato em código.** `FlowReview/atualizar_angulo.php:811–1046` valida associação de histórico e função, exige P00 e Finalização, registra flags, função, histórico e transição. A verificação de contexto e inserção inicial de associação antecedem a transação. O lock identificado é da função. A unicidade por imagem em disputa concorrente não está demonstrada.
- **Fato em código.** Ajustes mantêm P00 e função Ajuste. Escolha simples e escolha com ajustes avançam para R00, respectivamente com função Não iniciado e Aprovado com ajustes. Ciência, resolução de bloqueios e evento Flow Connect são acionados no fluxo. A publicação subsequente é externa ao commit da decisão.
- **Fato em código.** `FlowReview/trocar_angulo.php:611–829` valida contexto, possui lista específica de usuários e exceções, aceita o colaborador atribuído, usa transação e faz publicação NAS durante a operação. O SFTP e o banco não compartilham atomicidade.
- **Fato em DDL de arquivo, não do banco ativo.** O backup de 24/11 define `angulos_imagens` com unicidade em histórico/imagem e vínculo a entrega. A migration 3D define unicidade de preferência e aprovação incluindo versão GLB. Nenhuma das duas evidências prova a restrição instalada no banco ativo.
- **Fato em código.** `FlowReview/approval_media_schema.php` contém DDL e atualização de dados em tempo de execução. `uploadArquivos.php:862–872` também contém DDL e atualização do vínculo de entrega. Evitar invocar esses caminhos em inspeções de banco.

### Inventário de referências

A busca textual por `angulos_imagens` e `historico_aprovacoes_imagens` identificou os seguintes grupos. Uma referência textual não demonstra que cada caminho esteja ativo ou autorizado para decisão.

| Papel observado                       | Arquivos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Escrita de decisão e associação       | `FlowReview/atualizar_angulo.php`, `trocar_angulo.php`, `liberar_angulo.php`, `substituir_angulo.php`, `revisarTarefa.php`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Escrita de mídia, vínculo ou exclusão | `FlowReview/upload.php`, `excluir_imagem.php`, `approval_media_schema.php`, `uploadArquivos.php`, `Render/ajax.php`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Leitura e apresentação interna        | `FlowReview/atualizar.php`, `historico.php`, `historico2.php`, `sftp_upload.php`, `buscar_mencoes.php`, `marcar_mencoes_visto.php`, `salvar_comentario.php`, `responder_comentario.php`, `verificar_comentarios_pendentes.php`, `ws_notify.php`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Revisão externa                       | `FlowReviewExt/atualizar.php`, `get_angulos_imagem.php`, `salvar_decisao.php`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Outros consumidores identificados     | `MapaPavimento/api.php`, `FlowConnect/application/PendingSummary/Providers/FlowReviewPendingProvider.php`, `PlanejamentoProducao/thumbnail.php`, `PreAlteracao/planejamento_helpers.php`, `PaginaPrincipal/getFuncoesPorColaborador.php`, `PaginaPrincipal/Overview/getResumo.php`, `PaginaPrincipal/Overview/getFeedbacks.php`, `Quadro/get_quadro.php`, `Quadro/get_detalhes.php`, `Dashboard/infosObra.php`, `Alteracao/getConferenciaAlteracao.php`, `Custos/thumbnail.php`, `Obras/historico_data.php`, `SIRE/importar_referencias.php`, `review/teste/api_get_imagens.php` e helpers `custos_helper.php`, `pendencias_operacionais_helper.php`, `alteracao_planner_helper.php`, `planejamento_alteracao_capacidade_helper.php`, `planejamento_alteracao_helper.php`, `unidade_trabalho_helper.php`. |
| Referências de testes                 | `tests/alteracao/PlannerTest.php`, `tests/planejamento_producao/PlanejamentoAlteracaoIntegracaoTest.php`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**Limitação.** A classificação detalhada de cada consulta, autores indiretos, SQL dinâmico, triggers e integrações fora do repositório ainda requer rastreamento. Este inventário é um ponto de partida, sem afirmar cobertura exaustiva.

### Fotografia

`photo-studio.js:96–132` clona a câmera de exploração, pausa o controlador, guarda o estado solar e restaura a navegação na saída. A câmera da Órbita precisa de validação específica porque a cena principal usa câmera ortográfica, enquanto a fotografia trabalha com perspectiva. `photo-optics.mjs` implementa cálculo do recorte e projeção. `photo-studio.js:136,173–177` alterna guias e calcula a posição/rotação do horizonte. `targetLocal` é construído como ponto a uma unidade na direção da câmera, sem equivaler a uma distância física ao objeto. A definição de referência de distância e sua edição nos três modos permanecem hipóteses de projeto a validar visualmente.

## 3. Reaproveitamento e alterações mínimas

Reaproveitar `historico_aprovacoes_imagens` como mídia submetida, `angulos_imagens` para seus vínculos existentes, `imagem_enquadramentos_3d` para composição e versão, comentários ligados à mídia, eventos Flow Connect e mecanismo de ciência. Conservar o contrato externo e os IDs históricos.

| Necessidade proposta                                   | Justificativa                                          | Condição para alteração                                                                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Representação única da escolha por imagem e constraint | Evitar escolhas simultâneas entre interfaces e versões | Inspecionar índices, flags, semântica de entrega e concorrência no banco ativo. Preferir mecanismo existente se satisfizer invariantes. |
| Identidade/estado de envio e unicidade do ativo        | Evitar dois lotes ativos e preservar numeração         | Confirmar se função e índice atuais já satisfazem ciclo e concorrência.                                                                 |
| Vínculo entre mídia histórica e composição 3D          | Restaurar versão e câmera da captura submetida         | Determinar cardinalidade e campo ou relação mínima após verificar esquema e consumidores.                                               |
| Chave idempotente e estado durável de efeitos          | Retry seguro de decisão e publicação                   | Reusar filas e chaves existentes quando cobrirem mesmo commit e deduplicação. Complementar apenas lacuna comprovada.                    |
| Auditoria de troca/reabertura                          | Preservar ator, motivo, escolha anterior e nova        | Verificar capacidade de `historico_aprovacoes` antes de propor campos ou extensão.                                                      |

Nenhuma tabela ou migration específica está validada nesta etapa. O plano da E1 depende de inventário do esquema ativo e reconciliação de dados legados.

## 4. Permissões

| Ação                     | Evidência atual                                                                                                                             | Direção para integração                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Consulta 3D              | Backend verifica sessão e obra, conforme `MapaPavimento/api.php` e helpers 3D                                                               | Manter escopo de obra e validar recursos privados individualmente.                                                                                                  |
| Edição 3D                | `enq_write()` usa autor ou administração do Mapa para operações existentes                                                                  | Adotar atribuição atual de Finalização nas escritas vinculadas, revalidada em cada request.                                                                         |
| Aprovação interna        | Endpoint identificado verifica sessão e contexto P00/Finalização. Competência por imagem e CSRF não foram demonstrados pela leitura parcial | Investigar guards efetivos e centralizar autorização no serviço. Ausência de evidência não comprova ausência de proteção em outra camada.                           |
| Troca                    | Lista de usuários, exceção por colaborador e responsável atual em `trocar_angulo.php:652–654`                                               | Mapear o significado de cada exceção e sua equivalência com competências atuais.                                                                                    |
| Reabertura               | Nenhum mecanismo equivalente confirmado                                                                                                     | Proposta: competência explícita de gestão do ciclo P00 no sistema de permissões do Flow, com escopo da obra/imagem e atribuição a papel existente após confirmação. |
| Comentários e exportação | Há endpoints de comentários e download JSON no cliente; política efetiva por perfil não comprovada                                          | Reutilizar competências vigentes de comentários e definir acesso à câmera oficial com o responsável operacional.                                                    |

## 5. Elegibilidade para troca e reabertura

| Situação                                                 | Regra aprovada                                                      | Evidência ainda necessária                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| R00, Finalização não iniciada                            | Elegível com autorização, justificativa e sem operação incompatível | Estado real da tarefa e vínculo da escolha.                                                                            |
| R00, Finalização iniciada                                | Elegível sob as mesmas condições                                    | Identificar renderizações, pós-produção e publicação que constituem incompatibilidade real.                            |
| R00 com operação incompatível                            | Bloqueada até resolução                                             | Catálogo de estados e responsáveis de render, pós-produção e arquivo.                                                  |
| Primeira entrega ao cliente efetivada ou etapa posterior | Bloqueada                                                           | Confirmar fonte autoritativa e semântica de `entregas_itens.data_entregue`, inclusive entregas canceladas ou refeitas. |
| Publicação NAS/VPS pendente                              | Não é bloqueio geral                                                | Identificar consumidores e bloquear exclusivamente a atividade que exige arquivo indisponível.                         |

Recomendação: verificar estado e autorização dentro da transação, preservar histórico, sinalizar impacto e não cancelar trabalho ou recalcular prazos. Definição da lista concreta de incompatibilidades permanece aberta.

## 6. Dependências operacionais e publicação

`atualizar_angulo.php` contém funções de publicação da mídia escolhida para NAS, registro de `arquivos` e tentativa VPS. `trocar_angulo.php` inclui publicação e arquivamento do arquivo anterior. `FlowConnect/application/FlowReviewEventFactory.php`, sua configuração de eventos e templates são os pontos existentes de comunicação. O planejamento consulta funções e entregas em `helpers/planejamento_producao_helper.php`; o código inclui R00 e classificação de pós-produção.

**Não comprovado:** quais aplicações realmente consomem cada caminho NAS/VPS, necessidade de publicação por tipo de arquivo, garantias dos workers, entrega efetiva e estados incompatíveis de renderização. JSON deverá ser servido por download autenticado quando suficiente. Um retry antigo deverá ter sua geração verificada no momento de promoção para impedir substituição da escolha vigente.

## 7. Contrato Max

`photo-review.js:135–140` exporta JSON `flow.photo/1`, contendo obra, imagem, modelo, versão, enquadramento, nome e composição. `photo-studio.js:231–237` inclui referência, unidade em metros, eixo Y para cima, direção local −Z, pose/óptica e matrizes de projeção. Esses são fatos do exportador, sem confirmação dos campos consumidos pelo importador.

**Informação fornecida pelo usuário:** Flow Import v0.2 lê `composicao.local` para posição e rotação, `composicao.focal` e `composicao.aspect`, converte Y-up para Z-up, multiplica posição por 100 e cria Corona Camera sem alvo. Preservar integralmente o JSON e o script. Os campos adicionais emitidos pelo Flow, entre eles `opticalLocal`, `projectionMatrix`, `shiftY`, `vertical`, `gate`, `solar`, `modelToScene` e `targetLocal`, não constam dos parâmetros informados como consumidos. Isso depende de conferência no código original, que será disponibilizado. Validar regressão no Max com cena e GLB de referência antes da homologação.

## 8. Baseline de desempenho

**Não medido.** Não foi executada coleta de abertura, restauração, frames, memória, rede ou salvamento. As metas do plano são propostas, não resultados observados. Para estabelecer baseline reproduzível, usar obra/GLB e dispositivo representativos, registrar navegador, resolução, DPR e rede/cache, realizar ao menos 15 repetições e medir mediana e p95 de abertura, restauração e salvamento. Separar render, encode, transferência, miniatura e persistência, além de 60 s de navegação e cinco alternâncias para memória. Não executar gravações em banco compartilhado. É necessário ambiente descartável para medir o fluxo completo de salvamento.

## 9. Riscos e limitações

Riscos principais incluem duplicidade de escolha sob concorrência, divergência entre leitores internos e externos, escrita indireta por Render ou upload, perda de associação de comentários, retry de publicação antiga, autorização diferente por ponto de entrada e divergência de escala/pivô no Max. O código encontrado em arquivos locais não comprova versão implantada. Não foi estabelecida matriz real de publicação, perfil de permissão, schema ativo ou baseline. Não foram executados testes funcionais ou visuais nesta etapa.

## 10. Pendências e insumos necessários

1. Confirmar compatibilidade do banco ativo antes de qualquer migration. A análise estrutural da E0 usa o backup de 24/11, sem exigir conexão direta a produção.
2. Disponibilizar o código original do Flow Import v0.2 e cena/GLB de referência para verificar o contrato e a regressão.
3. Disponibilizar base e mídia descartáveis para medir salvamento, junto de uma obra/GLB representativos e perfis autorizados de finalizador, aprovador e gestor.
4. Identificar responsável operacional que confirme o marco de primeira entrega aplicável, mapeamento dos estados e perfis de Gestão/Direção e dependências NAS/VPS. Fornecer configuração/topologia e inventário de filas em modalidade de leitura autorizada.

## 11. Proposta de E1

Após completar as verificações pendentes da E0 e obter autorização explícita para E1:

1. Confirmar inventário de escritores, baseline tradicional e casos ambíguos em dados descartáveis. Especificar invariantes e alteração mínima de schema, com plano de expansão, reconciliação e reversão.
2. Extrair serviço compartilhado para decisão tradicional, preservando contrato de entrada, tarefa, histórico, ciência, bloqueios e eventos. Coordenar todos os escritores que possam afetar a escolha.
3. Garantir concorrência por imagem, idempotência e publicação pós-commit recuperável utilizando filas existentes quando suficientes. Revalidar autorização e impedir publicação obsoleta.
4. Homologar envio tradicional, ajustes, duas modalidades de escolha, concorrência, falhas de mídia e publicação, comentários e leitura externa, em ambiente isolado.
5. Entregar relatório de arquivos, banco, testes, screenshots quando aplicável, riscos, reversão e critérios atendidos. A implantação depende de homologação e autorização próprias.

## 12. Critérios de saída da E0

| Critério                                     | Situação                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| Inventário de código e estruturas existentes | Parcial, com referências listadas e classificação detalhada pendente.            |
| Esquema, índices e triggers            | Investigação do backup executada parcialmente. Compatibilidade com o banco ativo deve ser conferida antes de migration. |
| Permissões e matriz de incompatibilidades    | Parcial, pendente de confirmação operacional e estado real.                      |
| Contrato Max e regressão                     | Bloqueado pela localização do script e fixtures.                                 |
| Dependências NAS/VPS e filas                 | Parcial, pontos de código identificados, consumidores efetivos pendentes.        |
| Baseline reproduzível                        | Pendente de ambiente isolado e medição.                                          |
| Proposta de esquema mínimo e E1              | Hipóteses e sequência registradas, dependentes das verificações acima.           |

**Conclusão da etapa:** E0 ainda não satisfaz integralmente seus critérios de saída. O avanço à E1 requer conclusão das verificações pendentes e autorização explícita.

## 13. Complementação E0 — decisões e evidências do backup

**Ambiente.** O usuário informa que o Flow local e o VPS compartilham o banco de produção. Navegação local somente em leitura. Qualquer teste persistente futuro usa banco temporário isolado e fixtures, configurações isoladas e simulação de NAS/VPS e notificações, sem infraestrutura permanente obrigatória.

**Backup de 24/11, fatos estruturais.** Em `Backup/backup_completo_2026-11-24_02-00-01.sql:867`, `angulos_imagens` possui FK de imagem e histórico, `UNIQUE(historico_id, imagem_id)`, índice em `imagem_id` e em `entrega_item_id`. O dump contém múltiplas linhas liberadas para uma mesma imagem, portanto `liberada` não pode ser tratada indiscriminadamente como escolha interna única. Em `:7158`, `historico_aprovacoes_imagens` possui função, índice de envio, mídia, caminho e FK para função, sem constraint de envio ativo por imagem. Em `:6124`, `funcao_imagem` possui `UNIQUE(imagem_id, funcao_id)`, atribuição e status. A migration local da fotografia não comprova presença no dump ou no banco atual.

`entregas_itens` em `:3712` contém `imagem_id`, `entrega_id`, `data_entregue`, `status` e `historico_id` com FKs. A interface local mostrou entregas P00 e R00 concluídas para uma obra. A regra de primeira entrega exige determinar qual entrega ao cliente conta para a imagem, evitando bloquear incorretamente pela entrega P00 anterior. O trigger `trg_entregas_itens_mark_posted` atua após update. Existem ainda triggers de `funcao_imagem` para logs, aprovação, atualização de imagem, pós e sincronização, além de triggers de histórico de imagem e de render. Seus efeitos e a ordem real precisam ser testados em cópia isolada antes de alterar transições.

**Mapeamento operacional.** O backup contém `render_alta.imagem_id/status/status_id/deadline_job_id/excluido_em`, `render_tentativas.render_id/imagem_id/status/ativa/deadline_job_id`, `pos_producao.imagem_id/render_id/status_pos/status_id` e `funcao_imagem.funcao_id/status`. `Render/ajax.php:797–844` classifica grupos `queued` e `rendering`, combinando informações de execução Deadline e status do render. Pós-produção é função 5 no planejamento. Esses campos são candidatos de consulta, porém o mapeamento completo de todas as fontes, sincronização e estados exige fixture e confirmação operacional.

| Situação em R00 | Decisão |
|---|---|
| Finalização não iniciada ou em andamento | Permitida, atendidas competência e justificativa. |
| Render em fila ou em andamento | Bloqueada. |
| Pós-produção em andamento | Bloqueada. |
| Primeira entrega aplicável efetivada, R01 ou etapa posterior | Bloqueada. |
| Render concluído, arquivo já publicado, pós concluída | Impacto deve ser analisado e apresentado para validação humana. Nenhuma restrição adicional foi aprovada. |

Não cancelar tarefas ou renders e não recalcular prazos. Somente Gestão e Direção de Produção podem reabrir P00, com justificativa, validação backend, histórico, notificação ao finalizador e sinalização no planejamento. O sistema de acesso existente em `Gestao/index.php` consulta autorização de tela por usuário. `FlowReview/revisarTarefa.php:541–553` possui identificação específica de direção para outro fluxo. Essas evidências não demonstram que tais IDs ou permissão de tela definam Gestão/Direção para reabertura. Confirmar o mapeamento de perfis com o responsável, sem criar administração paralela.

**Fila e publicação.** O backup contém `flow_connect_events`, `flow_connect_notifications`, `flow_connect_deliveries`, `flow_connect_delivery_attempts` e `flow_connect_dead_letters`. `flow_connect_deliveries` tem status, contagem, próxima tentativa, claim e unique por notificação/destino. `FlowConnect/Application/RetryPolicy.php` e testes registram retry e dead letter de notificações. Isso não demonstra que a fila execute publicação NAS/VPS nem que ofereça atomicidade com promoção do arquivo. `FlowReview/atualizar_angulo.php` publica mídia escolhida e registra `arquivos`, e `trocar_angulo.php` arquiva/publica. Confirmar consumidores efetivos e recuperação de SFTP em homologação isolada.

**Alterações candidatas individualizadas.** Para escolha interna única, a evidência de múltiplos `liberada` justifica um vínculo operacional exclusivo por imagem se nenhuma estrutura existente satisfizer o requisito. Um índice sobre `liberada` afetaria dados e semântica legados. Para ciclo ativo, o histórico possui índice de envio e carece de status de lote no DDL inspecionado, justificando vínculo/estado mínimo sob lock se a operação atual não conseguir garanti-lo. Para 3D, a associação mídia–composição é necessária para restaurar câmera e comentários, mas sua cardinalidade exata depende do schema implantado. Auditoria, idempotência e outbox devem reutilizar as estruturas atuais quando comprovadamente adequadas. Nenhuma migration foi definida ou executada.

**Controles.** `exploration-mode.js:470` devolve câmera de caminhada ou voo, enquanto a Órbita utiliza `orbitCamera`; `PhotoStudio.enter()` depende da câmera de exploração e de perspectiva. A adaptação orbital precisa de conversão explicitamente testada. `photo-studio.js:232` calcula `targetLocal` a uma unidade, sem representar distância ao edifício. Recomendação a validar: referência selecionada por interseção com geometria visível em caminhada/voo e alvo de órbita quando adequado, mantendo referência estável e indicando indisponibilidade quando não houver alvo confiável. Guias são overlays CSS dentro do recorte e o horizonte usa projeção em `photo-studio.js:168–177`; testar precisão visual antes de concluir equivalência aos requisitos.

**Observação local.** Em `https://improov/ImproovWeb/`, login e navegação por Projetos Ativos até a página do visualizador funcionaram. A primeira observação do visualizador mostrou controles de navegação desabilitados enquanto carregava. Não foi coletada uma série de tempos nem confirmado modelo interativo. A segunda URL oficial não precisou ser usada porque a primeira estava acessível. Não foram medidos p50/p95, FPS, memória, rede, restauração ou salvamento; não há baseline numérico válido. O fluxo de salvamento só pode ser medido com banco descartável.

**Critérios de saída.** Análise estrutural de backup e decisão operacional estão registradas. Inventário detalhado de todos os efeitos indiretos, correspondência exata de permissões, semântica de primeira entrega, consumidores NAS/VPS e baseline numérico permanecem parciais. Contrato Max está documentado segundo o usuário; inspeção do script e regressão seguem pendentes. Compatibilidade do banco ativo é condição prévia à aplicação de migration, não condição para iniciar investigação. E0 permanece aberta quanto às medições e verificações listadas.


## Encaminhamento após autorização da E1

A validação prática do Max e o baseline de salvamento foram transferidos para a E2. Distância, integração orbital e baseline do visualizador foram transferidos para a E3. Competência de reabertura, primeira entrega aplicável e estados complementares foram transferidos para a E4. Essas pendências continuam abertas e não impedem por si só a E1. As investigações de autorização, efeitos e consumidores indispensáveis à E1 devem preceder as alterações respectivas.
