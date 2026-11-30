# Diagnóstico técnico e funcional — ângulos P00

Data da investigação: 24/11/2026. Escopo: código local e inspeção autenticada somente de leitura. Este documento descreve o comportamento encontrado, não uma especificação desejada. A árvore de trabalho já continha alterações em `MapaPavimento/api.php`, `docs/fotografia-3d-relatorio-tecnico.md` e na migration 3D; elas foram consideradas na leitura e não alteradas. O estado instalado no banco não foi comprovado. Nenhuma decisão, envio ou alteração de registros foi executada.

## Resumo executivo

Há **três mecanismos diferentes**, sem fonte de verdade única demonstrada: (1) a decisão operacional interna do Flow Review, por imagem e histórico de envio; (2) uma decisão externa de cliente por item de entrega e ângulo; e (3) preferência/aprovação de enquadramento 3D por imagem **e versão do modelo**. Não são sinônimos. A decisão interna escolhida muda a imagem de P00 para R00, altera a função, registra histórico, gera comunicação e tenta publicar o arquivo. A decisão externa examinada grava outra tabela e notifica, sem executar essa transição. A aprovação 3D altera somente sua própria estrutura.

O fluxo externo P00 apresenta sinais de implementação parcial: o carrossel seleciona automaticamente uma miniatura e esconde o botão de decisão quando uma miniatura está selecionada; o endpoint de busca não filtra `liberada`, embora seu comentário diga o contrário. O endpoint de decisões gerais consulta outra tabela. Esses achados são de leitura estática e precisam de reprodução controlada antes de se afirmar o impacto em produção. A documentação antiga `FlowReviewExt/fluxo_P00.md` não deve ser tomada como prova do fluxo atual: ela afirma transferência de arquivo na decisão externa, enquanto o código atual afirma que essa operação foi removida.

Recomendação: preservar imagem contratada e histórico de mídias como pontos de integração, mas primeiro extrair uma operação de decisão operacional compartilhada, transacional e autorizada, com identidade de proposta e histórico explícitos. Adaptadores de propostas tradicionais e 3D devem invocar a mesma operação; o 3D conservaria câmera, versão GLB e linhagem como dados especializados. Não se deve apenas sincronizar duas flags de aprovação. A decisão sobre aprovação interna versus cliente precisa ser formalizada antes da implementação.

## Evidências e limites

- Em `https://improov/ImproovWeb/`, o login de desenvolvimento funcionou; em Produção → Flow Review, foram observados fila, filtros, uma tarefa P00 de Composição com cinco miniaturas no Envio 1, histórico, zoom, download, marcações e painel de aprovação. Esta é uma tarefa de revisão interna, não prova de uma escolha de ângulo de Finalização ou da interface externa. Não houve operação mutável. A segunda URL não precisou ser tentada porque a primeira funcionou.
- A interface externa não foi acessada autenticada: seu mecanismo de cookie `flow_auth` usa `usuario_externo`, separado da sessão interna (`FlowReviewExt/auth_cookie.php:2`). Assim, o inventário externo abaixo resulta de código, não de teste prático; não há captura de tela. Não foram testadas resoluções nem comportamento tátil real. CSS responsivo é evidência de intenção, não de correção visual.
- O esquema tradicional citado é o DDL do backup local de 24/11/2026 em `Backup/backup_completo_2026-11-24_02-00-01.sql`, não um `SHOW CREATE TABLE` do banco ativo. A tabela 3D é descrita pela migration local, que pode não estar instalada. Dados reais não foram consultados nem modificados. Resultados de SFTP, Slack, filas, permissões efetivas e transições completas não foram exercitados.
- Este relatório identifica caminhos de código relevantes; não afirma que todo consumidor, trigger, evento de banco ou integração fora do repositório tenha sido localizado. Limites de quantidade, políticas de negócio e reabertura não mencionados abaixo permanecem não verificados.

## Fluxo atual rastreado

```mermaid
flowchart TD
 A[Imagem contratada em P00 e tarefa de Finalização] --> B[Envio de arquivos de proposta<br/>historico_aprovacoes_imagens / indice_envio]
 B --> C[Revisão interna por proposta]
 C -->|ajustes| D[liberada 0, sugerida 1<br/>função Ajuste; observação e histórico]
 D --> B
 C -->|escolhido| E[liberada 1, sugerida 0<br/>função Não iniciado; imagem R00]
 C -->|escolhido com ajustes| F[liberada 1, sugerida 1<br/>função Aprovado com ajustes; imagem R00]
 E --> G[Histórico, ciência, Flow Block e evento;<br/>depois tentativa de publicação NAS/VPS]
 F --> G
 G --> H[Produção continua em R00]
 C -->|troca posterior autorizada| I[Publica nova proposta e desmarca anterior;<br/>histórico de troca]
 B -. outro caminho condicional .-> J[Aprovação de tarefa elegível e item de entrega P00]
 J --> K[Vincula ângulos existentes ao item;<br/>Entrega pendente]
 K --> L[Liberação/entrega ao cliente por gestão<br/>detalhes não validados nesta investigação]
 L --> M[Review externo: carrossel e decisão por ângulo]
 M --> N[imagem_decisoes_angulos e tentativa Slack<br/>sem transição R00 encontrada nesse endpoint]
 M --> O[Solicitação de refazer: registro/log e Slack;<br/>sem transição automática encontrada]
 O -. nova produção depende de encaminhamento .-> B
```

O diagrama reúne caminhos existentes; não demonstra que todos ocorram sequencialmente na mesma obra. Em particular, `revisarTarefa.php:1131` só entra na atualização de entrega sob condições anteriores: aprovação permitida e função elegível, incluindo Finalização **para imagem humanizada** ou Pós-produção. Nesse ramo, P00 + Finalização vincula linhas já existentes da função ao item e define `Entrega pendente` (`:1133–1157`, `:1201–1240`). Não é correto generalizar que qualquer aprovação de Finalização cria ou vincula a entrega. Se não encontrar item, registra pendência (`:1289`). Outros ramos de Modelagem P00 criam entrega/versão sob condições específicas (`:1031–1126`).

### Cadastro, envio e seleção interna

`FlowReview/upload.php:26` aceita índice de envio forçado ou usa máximo da função + 1; cada arquivo gera linha própria em `historico_aprovacoes_imagens` (`:84`). Assim, ID do histórico identifica mídia/proposta e `indice_envio` agrupa uma submissão; não confundir a versão do envio com versão GLB. O arquivo é relacionado à imagem por `funcao_imagem`. `atualizar_angulo.php:811–864` exige histórico pertencente à função, imagem correspondente e função 4/Finalização em P00; cria se necessário a associação única imagem–histórico. Não foi estabelecido limite numérico de propostas.

As ações de `atualizar_angulo.php:778–789,874–995` são:

| Ação | `liberada` / `sugerida` | Função | Imagem | Histórico |
|---|---|---|---|---|
| ajustes | 0 / 1; motivo | Ajuste | permanece na etapa | Ajuste |
| escolhido | 1 / 0 | Não iniciado | R00 | Aprovado |
| escolhido com ajustes | 1 / 1; motivo | Aprovado com ajustes | R00 | Aprovado com ajustes |

A escolha exige a existência de R00. Ela não é apenas um destaque visual: muda estado operacional. O código atualiza a linha escolhida; nesse endpoint não foi encontrada limpeza geral das demais linhas liberadas. O índice do backup garante unicidade de `(historico_id, imagem_id)`, não um único liberado por imagem. Não afirmar que o banco imponha uma única escolha global.

Após escolha, a transação registra histórico, ciência ao colaborador, resolução de bloqueios elegíveis e evento FlowConnect (`atualizar_angulo.php:993–1046`). Depois do commit tenta enviar a mídia para servidores de clientes e VPS e inserir `arquivos` (`:570–769`, `:1063`); sucesso dos uploads não é garantia da transação do banco. O código tenta notificação legada quando o evento não a substitui. Para ajustes saindo de Em aprovação, existe criação condicional de ciclo operacional (`:950–963`). `helpers/angulo_ciencia_helper.php` mantém ciência separada, e Flow Block pode bloquear elegibilidade (`helpers/flow_review_eligibility_helper.php:26`). Dependências e planejamento devem ser verificados por cenário, não presumidos a partir da flag.

### Troca, ajustes e ressubmissão

`FlowReview/trocar_angulo.php:602–710` valida Finalização, permissão específica e que o novo histórico pertença à tarefa e ao envio P00, mesmo se a imagem já avançou. Publica o novo arquivo, arquiva o anterior no fluxo NAS, desmarca o antigo, libera o novo e registra histórico (`:387–412`, `:748–799`). A lista de permissão inclui IDs internos específicos e, em certas condições, o colaborador da tarefa (`:650–658`). Isso é **troca de ângulo**, não evidência de um comando genérico de reabertura de aprovação externa. Não foi localizado mecanismo equivalente de reabertura de `imagem_decisoes_angulos`; o upsert pode sobrescrever a mesma combinação. Ressubmissão usa novos registros de histórico/índice; o tratamento integral de propostas não escolhidas e retenção de arquivos não foi comprovado. Elas não são apagadas pela escolha interna examinada.

### Caminho externo de cliente

`FlowReviewExt/atualizar.php:190–200,239–279` lê itens e contagem de ângulos, usando o primeiro como prévia. A flag do carrossel requer item sem `historico_id`, ângulos e status atual P00; o JavaScript também aceita etapa P00 como fallback (`script.js:798–817`). A mudança interna imediata a R00 pode, portanto, afetar a detecção: a sequência concreta e condições de entrega precisam de validação por cenário.

`get_angulos_imagem.php:30–53` busca por imagem ou item e junta histórico e decisão; apesar do comentário, não possui `WHERE ai.liberada = 1`. A junção de decisão usa apenas `angulo_id`, sem filtrar o item de decisão; múltiplas linhas de decisão para um ângulo podem multiplicar resultados. A URL de prévia é construída com base fixa. A seleção de miniatura altera `selectedAngleId` e a imagem principal; não grava decisão (`script.js:949–1028`). O primeiro ângulo é selecionado ao carregar e o botão de decisão é ocultado quando há seleção (`:1286–1301`, `:1005–1028`); testar o caminho efetivo de envio antes de depender dele. Teclas esquerda/direita funcionam com foco no carrossel.

`salvar_decisao.php:13–102` aceita item, histórico e/ou ângulo, decisão e observação; exige cookie externo válido, faz upsert em `imagem_decisoes` e/ou `imagem_decisoes_angulos` e tenta Slack. Não verifica nesse trecho a associação entre IDs, uma lista de perfis ou enum de decisão de ângulo; o controle de botão no JS usa IDs `[1,2,3,9,20]` (`script.js:1738`). A tabela de ângulos do backup tem `varchar` e unicidade por **par item–ângulo**, não por item: não garante uma única aprovação para o item. O upsert substitui autor, decisão, observação e data do mesmo par, sem histórico imutável. `buscar_decisoes.php:35` lê `imagem_decisoes`, enquanto o carrossel lê `imagem_decisoes_angulos`; isso impede tratá-las como uma única consulta de decisão. Não foi encontrada nesse endpoint mudança de status da imagem/função ou publicação de arquivo.

`solicitar_refazer_angulos.php:9–43` recebe item, observação opcional e ID no payload, tenta criar tabela e inserir, grava também log e tenta notificar. Não foi encontrada transição automática da função/etapa nessa rota. O arquivo não inclui o helper de autenticação no trecho examinado e toma o ID do corpo; `get_angulos_imagem.php` também não inclui guard de autenticação. São riscos de autorização e integridade a revisar em ambiente controlado; não se conclui exploração efetiva sem testar a configuração de implantação. Ações externas não foram executadas.

## Interface e experiência

| Recurso | Evidência e comportamento | Limite |
|---|---|---|
| Organização interna | fila por obra, filtros de imagem, função, colaborador e status; cards e histórico de envios (`FlowReview/index.php`, `script.js`, `historico.php`) | Observados na tela interna; P00 observado era Composição. |
| Mídia interna | miniaturas, imagem ampliada, zoom, reset, download, seletor de envio | Cinco miniaturas observadas; comportamento de todos os formatos não testado. |
| Anotação interna | ponto, retângulo, círculo e desenho livre, cor; comentários e respostas em endpoints de `FlowReview/` | Persistência e permissões não exercitadas. |
| Seleção interna | controles específicos de ângulo e troca em `script.js:2950–3434`; decisões individuais e caminho de toda função para ajustes | Não testados por alterarem dados; não confundir com aprovação coletiva de várias imagens. |
| Carrossel externo | miniaturas, destaque da selecionada/aprovada, arraste e setas; imagem principal troca (`FlowReviewExt/script.js:892–1302`) | Comparação é sequencial; não foi identificado comparador lado a lado no carrossel. |
| Decisão externa | modal de decisão e observação, botão sujeito a IDs e visibilidade; destaque para decisão `aprovado` | Conflito de visibilidade descrito acima; não demonstrado funcionalmente. |
| Comentários externos | ponto com coordenadas, texto/anexo, respostas, edição/exclusão no JS (`:1903–2263`) | `comentarios_review.review_id` aponta ao histórico; no caso P00 com histórico nulo, vínculo com ângulo selecionado não foi demonstrado. A decisão geral bloqueia comentários na UI (`:867`, `:1452`). |
| Refazer | modal com observação opcional (`:1147`, `:1308`) | Botão depende de nenhuma miniatura selecionada e pode ser ocultado pela seleção automática. |
| Mobile | CSS de carrossel em 640px e layout em 768px/landscape até 1024px (`carrossel_angulos.css:104`, `style.css:1340`) | Nenhuma validação visual ou de toque nesta investigação. |
| Histórico | seletor de envio interno e dados `indice_envio`; decisão externa do mesmo par é sobrescrita | Não equivale a trilha completa de todas as decisões. |

## Banco de dados e relacionamentos

No quadro, PK/FK e unicidade tradicional referem-se **ao backup**, não ao banco atual. Uma linha que não menciona FK descreve relação lógica, não restrição comprovada.

| Tabela | Finalidade, campos e restrições relevantes |
|---|---|
| `imagens_cliente_obra` | Unidade contratada; PK `idimagens_cliente_obra`, `obra_id`, `status_id`, nome/tipo. `status_id` referencia a etapa via `status_imagem` nas consultas. |
| `funcao_imagem` | Tarefa da imagem: PK `idfuncao_imagem`, `imagem_id`, `funcao_id`, `colaborador_id`, `status`. `funcao_id=4` é a Finalização usada na escolha interna. |
| `historico_aprovacoes_imagens` | PK `id`, FK `funcao_imagem_id`, `imagem`, `nome_arquivo`, `caminho_imagem`, `indice_envio`, `data_envio`, tipo/MIME. Registros de mídia, não decisão. |
| `angulos_imagens` | PK `id`, FKs `imagem_id` e `historico_id` com cascade; `entrega_item_id` indexado, sem FK no backup; flags `liberada`, `sugerida`, `motivo_sugerida`; UNIQUE (`historico_id`,`imagem_id`). |
| `historico_aprovacoes` | PK `id`, FK de função e colaboradores; status anterior/novo, data, responsável, observações. Registro da tarefa, não uma FK direta para o ângulo selecionado. |
| `entregas` / `entregas_itens` | Entrega por obra/etapa; item PK `id`, FKs `entrega_id`, `imagem_id`, `historico_id`, datas, observações e enum de status incluindo `Entrega pendente`. |
| `imagem_decisoes` | PK; FKs item, histórico e usuário externo; UNIQUE (item,histórico); enum aprovado, aprovado com ajustes, ajuste. Upsert substitui decisão. |
| `imagem_decisoes_angulos` | PK; item, ângulo, decisão varchar, observação, usuário, data; UNIQUE (item,ângulo), **sem FKs no DDL do backup**. |
| `comentarios_review` | PK; FK `review_id` para histórico de mídia e `usuario_id` externo; número, x/y, texto, anexo, data. Respostas em endpoints próprios. |
| `solicitacoes_refazer_angulos` | PK, item, observação, ID de usuário e data; sem FKs no backup; criada se ausente pela própria rota. |
| `arquivos` | Registro do arquivo publicado, obra/imagem, nomes, caminho, versão, origem, status e colaborador (`atualizar_angulo.php:570–604`). FK/índices não auditados. |
| `funcao_imagem_angulo_ciencia` | Ciência da escolha ao colaborador (`helpers/angulo_ciencia_helper.php:4–30`); esquema físico não auditado. |
| `imagem_enquadramentos_3d` | Migration local: PK `id`, FKs obra, imagem nullable, versão GLB, origem autorreferente, autor e responsáveis; nome, JSON, revisão, chave UUID, flags e datas de preferência/aprovação, hash de captura. UNIQUE (autor,chave), (imagem,versão,preferido), (imagem,versão,aprovado); valores nulos permitem diversas linhas sem flag. |
| `mapa_modelo_3d_versoes` | Versão do GLB referenciada pelo enquadramento; relação com modelo e número de versão (`helpers/enquadramento_3d_helper.php:30–42`). |

```mermaid
erDiagram
 OBRA ||--o{ IMAGEM : possui
 IMAGEM ||--o{ FUNCAO_IMAGEM : possui
 FUNCAO_IMAGEM ||--o{ HISTORICO_MIDIA : recebe
 FUNCAO_IMAGEM ||--o{ HISTORICO_APROVACAO : registra
 IMAGEM ||--o{ ANGULO : possui
 HISTORICO_MIDIA ||--o{ ANGULO : referencia
 ENTREGA ||--o{ ENTREGA_ITEM : contem
 IMAGEM ||--o{ ENTREGA_ITEM : vinculada
 ENTREGA_ITEM o|--o{ ANGULO : vinculo_logico
 ANGULO ||--o{ DECISAO_ANGULO : vinculo_logico
 ENTREGA_ITEM ||--o{ DECISAO_ANGULO : vinculo_logico
 HISTORICO_MIDIA ||--o{ COMENTARIO_REVIEW : possui
 IMAGEM o|--o{ ENQUADRAMENTO_3D : possui
 VERSAO_GLB ||--o{ ENQUADRAMENTO_3D : referencia
 ENQUADRAMENTO_3D o|--o{ ENQUADRAMENTO_3D : origem
```

O diagrama é conceitual: as relações explicitadas como lógicas não têm FK confirmada. Comentário externo está ligado à mídia histórica, não ao ID de enquadramento 3D. O armazenamento da captura 3D é privado e usa hash na linha, não o caminho público tradicional (`helpers/enquadramento_3d_captura.php:6,24–50`).

## Arquitetura e requisições

| Componente | Responsabilidade e evidência |
|---|---|
| `FlowReview/index.php`, `script.js`, `style.css` | Fila, filtros, visualizador e ações internas; `script.js:3031` chama escolha, `:3179` troca, `:3434` ajuste da função. |
| `FlowReview/upload.php`, `historico.php`, `buscar_comentarios.php`, `salvar_comentario.php` | Mídias, envios e comentários internos. `historico.php:298` associa flags de ângulo às mídias. |
| `FlowReview/atualizar_angulo.php` | Validação, decisão operacional, R00, histórico, ciência, bloqueios, evento, publicação e notificações. |
| `FlowReview/trocar_angulo.php`, `substituir_angulo.php` | Troca/publicação e desmarcação de registros; regras não equivalem a reabrir qualquer aprovação. |
| `FlowReview/revisarTarefa.php` | Aprovação da tarefa, regras condicionais de entrega, pendência, eventos e SFTP. |
| `FlowReviewExt/index.php`, `script.js`, `style.css`, `carrossel_angulos.css` | Visualização externa, carrossel, modal de decisão, comentários e layout. |
| `FlowReviewExt/atualizar.php`, `get_angulos_imagem.php`, `buscar_decisoes.php` | GET de entregas, propostas e decisões gerais. |
| `FlowReviewExt/salvar_decisao.php`, `solicitar_refazer_angulos.php`, `salvar_comentario.php`, `responder_comentario.php`, `excluir_comentario.php` | Escritas externas por POST; diferenças de autenticação e vínculo descritas acima. |
| `FlowConnect/application/FlowReviewEventFactory.php`, `config/events/flow_review.php`, templates `FlowConnect/templates/slack/flow_review/` | Eventos de escolha, ajuste e notificações, condicionados à configuração; `FlowReview/sla_check_cron.php` trata SLA. Não foi rastreada entrega efetiva de worker. |
| `MapaPavimento/api.php:64–78`, `helpers/enquadramento_3d_helper.php`, `helpers/enquadramento_3d_captura.php` | GET `enquadramentos_listar`/`enquadramento_arquivo`; POST `enquadramento_gravar`/`enquadramento_capturar`, sessão e CSRF. |
| `photo-studio.js`, `photo-optics.mjs`, `photo-library.js`, `photo-review.js` em `MapaPavimento/predio-3d/` | Composição, óptica, biblioteca, captura, preferência, aprovação, comparação e marcadores. |
| `FlowConnect/tests/integration/FlowReviewAngleIntegrationTest.php`, `tests/enquadramentos_3d_test.php`, `tests/photo_optics_test.mjs`, `tests/photo_capture_test.cjs` | Testes existentes; não foram executados nesta investigação para evitar mudanças em ambiente compartilhado. Sua existência não prova comportamento do ambiente atual. |

## Comparação com fotografia 3D

| Funcionalidade | Flow Review | Prédio 3D | Classificação e reaproveitamento |
|---|---|---|---|
| Unidade contratada | imagem + função e histórico | imagem opcional | Parcialmente equivalente; usar ID da imagem comum. |
| Propostas | mídias por histórico/envio | composição JSON por versão GLB | Parcial; adaptar captura a mídia revisável, sem perder JSON. |
| Sem vínculo | caminho tradicional rastreado depende da função/imagem | permite imagem nula | Exclusiva do 3D; manter rascunho fora da decisão operacional. |
| Visualização/comparação | miniaturas, ampliação e navegação; externo sequencial | prévias e comparação de capturas | Parcial; reaproveitar experiência de cada contexto. |
| Preferência | destaque de miniatura não persistente e flags de sugestão interna | `preferido` persistido por imagem/versão | Parcial; intenção diferente, não equiparar. |
| Aprovação | flags internas + transição R00; decisão externa separada | `aprovado` por imagem/versão; admin | Duplicada semanticamente e incompatível como fonte única; integrar operação, não sincronizar cegamente. |
| Comentários/pinos | internos e externos por mídia histórica | nenhum mecanismo próprio identificado nos módulos de fotografia examinados | Ausente no 3D; reutilizar comentários ligados a mídia/proposta comum. |
| Ajustes | ação interna muda tarefa; externa registra pedido | duplicação de composição, sem solicitação de ajuste equivalente identificada | Ausente/parcial; reutilizar ciclo e histórico. |
| Histórico/autoria | envios e histórico de tarefa; upsert externo sobrescreve | autor, origem, revisão e datas; aprovação anterior preservada na linha | Parcial; complementar trilha imutável e identidade comum. |
| Permissões | regras diferentes para tarefa, troca e cliente | sessão/obra, autor ou admin para edição; admin para aprovação | Parcial e potencialmente incompatível; centralizar autorização por ação. |
| Câmera/GLB/sol | arquivo visual, sem parâmetros 3D identificados | pose, óptica, recorte, sol, versão GLB | Exclusiva do 3D; manter dados e restauração. |
| Publicação e produção | R00, ciência, eventos, SFTP e arquivo | aprovação não chama fluxo de produção | Ausente no 3D; reaproveitar serviço operacional após integração. |

No 3D, `enq_write()` (`helpers/enquadramento_3d_helper.php:51–110`) serializa por obra, verifica revisão e versão, exige imagem para preferir/aprovar, restringe aprovação a admin e desmarca a flag de outra linha **na mesma imagem e versão**. Uma composição com `aprovado_em` permanece imutável mesmo após perder a flag; para refiná-la é preciso duplicar. Como a unicidade inclui versão GLB, podem existir aprovados simultâneos para a mesma imagem em versões distintas. Aprovação não exige captura no trecho examinado; `photo-review.js:127–131` gera captura mediante ação explícita. Não assumir que toda proposta salva tem representação visual automática.

## Alternativas de integração — propostas futuras

1. **Adaptador para estrutura tradicional existente.** Gerar uma mídia histórica e associação `angulos_imagens` para cada captura 3D, guardar referência recíproca e chamar uma operação comum de decisão. Vantagens: aproveita visualizador, histórico, fluxos, ciência e publicação. Riscos: esquema histórico pressupõe função/arquivo e armazenamento diferente; rascunhos sem imagem não cabem diretamente; comentários e autoria precisam mapear corretamente. Corrigir garantias de autorização, ciclo, unicidade e transação antes de expor novo produtor.
2. **Entidade de proposta canônica com adaptadores tradicionais e 3D.** A proposta tem identidade, origem, imagem opcional enquanto rascunho, mídia, ciclo, linhagem e decisões append-only; mídia tradicional e enquadramento 3D são extensões. Vantagens: modelos claros, auditoria e evolução; permite comentários por proposta e uma única decisão operacional. Custos: migração e compatibilidade dos consumidores, rollout e reconciliação histórica. Preservar IDs legados e arquivo tradicional; publicar por adaptador compatível.
3. **Espelhar flags entre sistemas.** Menor intervenção inicial, mas concorrência, falhas parciais, escopos imagem/versão diferentes e decisões externas geram divergência. Não recomendada como fonte única.

Recomenda-se a alternativa 2 como arquitetura-alvo, com implantação incremental pelo adaptador da alternativa 1 e uma única operação de decisão no servidor. A decisão canônica deve ter contexto explícito (interna operacional ou cliente), ator, versão/ciclo, proposta e evento; se ambas forem aprovações independentes, modelar duas decisões relacionadas, sem colapsá-las numa flag. Definir atomicidade, idempotência e publicação externa com tentativas/compensação: hoje o upload da escolha interna ocorre após commit. Manter a entrada tradicional e seus consumidores durante a transição. Isto é uma proposta, não funcionalidade já implementada.

## Decisões e riscos antes de implementar

1. Definir quem escolhe e aprova, se cliente e direção têm decisões distintas, qual delas autoriza R00 e quantas propostas podem estar escolhidas por imagem/ciclo. A implementação atual não impõe globalmente essa unicidade.
2. Definir reabertura, substituição, histórico imutável, tratamento das não escolhidas, retenção de mídia, revisão de aprovação e o que ocorre com uma escolha anterior ao receber novo envio ou versão GLB.
3. Decidir quando capturar e publicar prévia, regras de acesso à captura privada e de conversão para mídia histórica; garantir que rascunho sem vínculo não avance produção.
4. Revisar autenticação, autorização por obra e proposta, CSRF, validação de associação dos IDs e condições de corrida em todas as rotas, inclusive externas; não confiar em ocultação de botão como permissão.
5. Investigar a divergência entre carrossel, seleção automática e botão, a ausência de filtro `liberada`, o vínculo de comentários P00 e a consulta de decisões distintas. Reproduzir com dados descartáveis e sessão externa legítima.
6. Validar índices e FKs do banco ativo, triggers/eventos, configurações FlowConnect, notificações, SFTP, arquivos órfãos, liberação das entregas e comportamento em todos os dispositivos. Não presumir que migration local 3D esteja instalada.
7. Testar regressão do fluxo tradicional sem GLB, concorrência entre Flow e 3D, múltiplas versões, falha após commit, reenvios, autorização e comentários. Capturar evidências apenas em ambiente apropriado e sem expor dados privados.
