> **Registro histórico:** a iniciativa foi descontinuada. Consulte [desktop_reversao.md](desktop_reversao.md) para o estado atual.

# Flow Connect Desktop — implementação e homologação

Atualização da homologação local em HTTP: consulte [local_homologation.md](local_homologation.md) para a versão separada 0.2.1, banco de estado local e instruções de pareamento. O relato abaixo registra a entrega inicial 0.2.0.

Data: 01/12/2026. Política: `2026-12-01.v1`. Aplicativo: `0.2.0`.

## Estado da entrega

Infraestrutura implementada, testes automatizados executados e instalador NSIS gerado. **Ainda não representa homologação integral de todos os fluxos do inventário.** A prova técnica Tauri 2/Win32/COM foi estendida; não foi recriada. O `.env` operacional não foi alterado, não houve deploy em produção nem publicação remota do backend e a migration Desktop não foi aplicada ao banco configurado.

O plano diretor anterior não estava disponível como documento separado nesta árvore. Foram usados a autorização anexada, `CATALOG_EVENTOS_FLOW_CONNECT.md`, os contratos e produtores existentes e o código da Central Web.

## Implementações

- Extração literal das regras de Flow Review para `helpers/central_review_pending_helper.php`, incluindo destinatários especiais, PDFs, direção, finalizadores e calendário de SLA. Cópia congelada anterior em `FlowConnect/tests/fixtures/central_review_original.php` para comparação.
- `CentralPendingService` compartilhado pela Página Principal e API Desktop. O cálculo usa America/Sao_Paulo independentemente do timezone do processo. A projeção não cria nem resolve responsabilidades.
- Consultas da Central em modo somente leitura. Os helpers legados de checklist, Links e HOLD não executam garantias de schema nesse caminho. Schemas devem ser preparados separadamente.
- Extensões comuns, opt-in, para tarefas atribuídas/ajustes/Flow Radar, tarefas avulsas, uploads, Briefing em conferência ou aguardando retorno/complemento e comunicados com confirmação pendente. As filas existentes de Pré-Alteração, Projeto, Imagem, Fotográfico, Pagamentos, Links, Render e Flow Block são reutilizadas.
- API autenticada com pareamento de cinco minutos, confirmação pela sessão Web e CSRF; segredo de troca de alta entropia; consumo único; token aleatório por dispositivo, armazenado como hash no servidor e protegido por DPAPI no Windows. Conta exata, colaborador, usuário ativo, papéis atuais, validade e participação no piloto são conferidos.
- Lista e revogação dos próprios dispositivos pela API e configurações do aplicativo. Token nunca é exposto ao JavaScript da interface. Validade inicial de 30 dias; novo pareamento na expiração.
- Política de distribuição central no backend, versionada, com canais, destinatários independentes, severidade, gatilhos, frequência, intervalo, agrupamento, expiração, escalonamento e disponibilidade de lembrete. A matriz por contrato está em `desktop_notification_matrix.md`.
- Fila Desktop e cursor independentes das entregas Slack. Falhas de identidade/entrega Slack não bloqueiam o consumo Desktop. O cursor começa no limite corrente, sem transformar todo o histórico em novos avisos.
- Resultado terminal de upload estruturado no produtor existente, antes da consulta de token/identidade Slack. Falha definitiva gera aviso individual; sucesso fica no Slack e cancela aviso/lembrete anterior do mesmo job. Retries transitórios não entram nesse caminho. A identidade usa o ID canônico dos metadados do job.
- Motor de marcos a partir da Central viva: 90%, SLA excedido e criticidade já definidos pela Central. Um ciclo só gera um aviso por marco e responsável; reconexão não dispara todos os marcos anteriores. HOLD silencia o motor. Sem SLA existente, não há prazo artificial.
- Resolução, cancelamento, mudança de responsável e novo ciclo são reconciliados a partir da fonte atual antes de cada consulta/ação. Resolução invalida também lembretes agendados.
- Lembrar depois persiste no servidor, libera o aviso no horário e incrementa a geração. Repetição COM da mesma geração não agenda duas vezes. O período exibido no toast vem do servidor. O lembrete não altera o prazo da responsabilidade.
- WinHTTP nativo com validação TLS padrão, timeouts, limite de resposta, sem redirecionamentos, cookies ou autenticação integrada. Links usam ShellExecuteW e ficam restritos à origem e diretório configurados do Flow. HTTP loopback é permitido apenas em compilação de desenvolvimento.
- Polling nativo continua com o popup fechado, com recuo em falhas. A interface informa quando exibe dados anteriores. Falhas de toast não impedem atualização da Central. Desativar avisos neste dispositivo não consome avisos para outros dispositivos.
- COM, bandeja, instância única e autostart foram preservados. Menu de demonstração aparece apenas em builds de desenvolvimento. A identidade técnica antiga é mantida para continuidade do ativador; o nome exibido é Flow Connect.
- Auditoria de pareamento, emissão/revogação e ações, correlação HTTP, erros sem tokens/payloads e health check CLI.

## Arquitetura

```mermaid
flowchart LR
  Modulos[Fontes de domínio] --> Central[CentralPendingService]
  Central --> Web[Central Web]
  Central --> API[API Desktop]
  API --> Motor[Reconciliação e marcos]
  Modulos --> Eventos[Outbox de eventos existente]
  Eventos --> Slack[Event worker e delivery worker Slack]
  Eventos --> DW[Worker Desktop e cursor próprio]
  DW --> Fila[Fila Desktop]
  Motor --> Fila
  Fila --> API
  API --> Nativo[Tauri / WinHTTP / DPAPI]
  Nativo --> UI[Central compacta]
  Nativo --> Toast[Toast Windows / COM]
  Toast --> Acoes[Consultar ou agendar lembrete no servidor]
  Acoes --> API
```

A Central continua sendo uma projeção das fontes, não uma tabela universal de tarefas. A fila de avisos armazena apenas entregas e lembretes. O Desktop não usa a fila Slack.

## Migration e pré-requisitos

`FlowConnect/migrations/003_desktop.sql` é aditiva e cria cinco tabelas: dispositivos, pareamentos, avisos, cursores e auditoria. Não altera tabelas do domínio. Requer PHP 8.2+ por `mysqli::execute_query`, MySQL 8 com `SKIP LOCKED`, migrations Flow Connect 001/002 e os schemas dos módulos usados pela Central. Aplicar somente depois de confirmar o destino de desenvolvimento/homologação.

As garantias de schema executadas anteriormente durante leitura devem ser executadas pelo procedimento de instalação de cada módulo, nunca pela nova API. Uma base incompleta gera indisponibilidade explícita, não exclusão silenciosa de responsabilidades.

## Configurações operacionais

No `.env` da instalação de homologação:

```dotenv
FLOW_CONNECT_DESKTOP_ENABLED=1
FLOW_CONNECT_DESKTOP_MODE=shadow
FLOW_CONNECT_DESKTOP_BASE_URL=https://homologacao.example/flow/ImproovWeb
FLOW_CONNECT_DESKTOP_PILOT_IDS=7,8
FLOW_CONNECT_DESKTOP_VERIFIED_EVENTS=
FLOW_CONNECT_CENTRAL_EXTENSIONS_ENABLED=1
FLOW_CONNECT_DISTRIBUTION_MODE=legacy
```

Os IDs acima são ilustrativos: selecionar colaboradores reais autorizados para o piloto. Sem lista explícita ninguém é admitido. `shadow` permite a Central e audita elegibilidade, mas não entrega toast. Alterar para `active` libera avisos aos dispositivos pareados do piloto. `config/desktop.php` define polling, duração de tokens/pareamento, expiração e opções de lembrete. Espera relevante sem critério aprovado e repetição arbitrária permanecem `null`.

`FLOW_CONNECT_DISTRIBUTION_MODE=approved` é um corte separado. Só suprime uma entrega Slack quando o evento consta explicitamente em `FLOW_CONNECT_DESKTOP_VERIFIED_EVENTS`, a política prevê Desktop e todos os responsáveis pertencem ao piloto e possuem dispositivos válidos. A lista de eventos comprovados começa vazia e permite migração por categoria. Manter `legacy` até comprovar equivalência; preencher a lista apenas para eventos efetivamente validados e autorizados para corte. Não foram desligados crons, webhooks, mensagens de primeiro acesso diário ou outros legados.

No cliente, informar a URL raiz HTTPS da instalação, autorizar o código exibido no navegador e consultar a Central. Autostart é opt-in. As preferências de toast são por dispositivo; a responsabilidade continua na Central.

## Cobertura e condicionamentos

**Com fonte atual implementada:** filas existentes da Central (Flow Review, Pré-Alteração, Projeto, Imagem, Fotográfico, Pagamentos, Links, Render e Flow Block), extensões descritas acima, menções pelo evento atual, solicitações de aprovação de dependência, SIRE pelo evento existente e incidentes críticos com severidade/destinatário estruturados. Os ciclos da Central são derivados da presença, atribuição e início/prazo atuais; não dependem de contratos fictícios de ciclo de vida.

**Condicionados, sem alegação de equivalência completa:**

- `review.tarefa.reprovada` continua desativado: contrato reservado sem produtor atual demonstrado. Não foi ativado apenas por existir no catálogo.
- Uploads pendentes e falhas definitivas do worker estão implementados. A transferência SFTP integral e os demais caminhos legados de upload ainda precisam de teste de ambiente; não foram acionados os destinos reais como teste.
- Render legado e diagnóstico Deadline não compartilham uma identidade de incidente suficiente para demonstrar deduplicação entre ambos. Deduplicação interna por ocorrência funciona; seleção do produtor oficial e fusão entre workers permanecem pendentes. Atualização/resolução informativa fica no Slack; incidente crítico usa ambos apenas quando classificado.
- Bloqueio crítico de pagamento, escalonamento excepcional e espera relevante sem marco aprovado continuam sem gatilho novo. As competências, fechamentos e pagamentos pendentes existentes aparecem pela projeção financeira atual.
- Comunicados com ação sem `exige_confirmacao` não têm estado de conclusão estruturado; os informativos permanecem no fluxo existente. Confirmações pendentes estão integradas.
- Eliminação de notificações legadas de pós-produção, uploads, resumos e cobranças ainda exige comparação por produtor e autorização do corte. Foram preservadas. Não se considera o inventário inteiro migrado.
- Agrupamento de sucessos de upload e confirmações de leitura foi avaliado: não se deve inferir uma única ocorrência a partir do texto. Permanecem informativos no Slack até existir chave de lote/ocorrência comum comprovada.
- A política usa os produtores atuais e não recupera eventos que não foram publicados porque o modo do produtor estava `off`. Configurar o modo de cada família no piloto antes de provocar o evento.
- Ausência de token/usuário inativo ou revogado exige novo pareamento. Não há rotação automática de refresh token; o prazo de validade é explícito.
- Ação COM durante indisponibilidade de rede registra falha local e não informa sucesso. Não existe fila local persistente de ações offline. Repetir a ação quando a conexão voltar.
- A entrega Windows usa lease e confirmação depois de `Show`, com tag estável para substituir retries. Exatamente uma exibição perceptível em todas as falhas de processo/Windows não pode ser garantida.
- O botão de ação não resolve pendências pelo Desktop; abre o módulo Web, que valida novamente a permissão e executa a operação normal.

## Testes e evidências

- Suíte Flow Connect: 212 asserções aprovadas, incluindo políticas Desktop, destinatários, produtor de upload e preservação de Slack para usuários fora do piloto e eventos sem equivalência comprovada.
- Equivalência: 46 colaboradores, consulta original congelada versus extraída e Central compartilhada. Resultado final aprovado usando bloqueio SQL antes do envio: só `SELECT` e `SHOW`, além da transação somente leitura.
- MySQL isolado local 8.0.39: 35 asserções aprovadas para migration aditiva, pareamento/expiração/uso único, conta ativa, papéis atuais, hash de token, isolamento, leases, deduplicação, snooze/gerações, resolução, reatribuição, reabertura, estado real de incidente e cancelamento de falha de upload após envio/reatribuição.
- API HTTP com fontes sintéticas: 30 asserções para métodos, bearer, origem, dispositivos, ciclos das extensões, mute sem consumir outra entrega e lembrete persistente. Nenhum Slack/SFTP ou serviço de produção acionado por esses testes.
- Worker Desktop real em processo separado: nove asserções para independência de falha Slack, idempotência, agrupamento de incidente por episódio, resolução, exclusão de destinatários fora do piloto e produtor terminal de upload. As migrations 001 e 003 foram aplicadas somente em banco sintético.
- Rust: três testes unitários para DPAPI, links e protocolo de ativação; teste adicional de transporte WinHTTP real contra a API sintética local aprovado.
- Vite e Rust release compilados; NSIS gerado. Sintaxe PHP e `git diff --check` verificados.
- Instalação silenciosa local executada duas vezes, código de saída 0, versão 0.2.0 e ativador COM apontando à cópia instalada confirmados. O teste revelou atalho legado duplicado com a mesma identidade; o hook foi corrigido e a reinstalação confirmou somente `Flow Connect.lnk`. A instalação está em `FlowConnectDesktop/.pilot-test-install`; a cópia anterior foi preservada em `output/flow-connect-qa/prototype-install-backup`.
- Ativador COM instalado iniciado em processo separado: fábrica registrada e saída 0 após encerramento normal. Nenhuma notificação ou ação real foi emitida nesse teste. Servidores temporários HTTP/MySQL foram encerrados e os dois bancos sintéticos remanescentes foram removidos pelo procedimento com validação de datadir.
- Regressões adicionais: elegibilidade e prioridade do Flow Review aprovadas; 30 verificações de pendências mensais aprovadas.
- Inspeção visual nativa: estado sem conta, indicadores sem dados inventados e configurações observados. Popup fecha ao perder foco; a ferramenta não conseguiu completar interações subsequentes. A matriz instalada de COM/Windows com conta real, ativação fria, múltiplos monitores/DPI e autostart após reiniciar ainda requer piloto assistido.

**Ocorrência no teste inicial:** a primeira comparação usou helpers antigos que também executavam garantias de schema (`CREATE/ALTER` e backfill de Links), apesar da intenção de leitura. Uma transação somente leitura não foi proteção suficiente contra DDL implícito. Esses caminhos foram removidos do agregador compartilhado e a comparação final foi repetida com bloqueio de comandos no cliente. Não foi aplicado o novo schema Desktop ao banco configurado. Não se afirma que a primeira execução foi estritamente somente leitura.

Comandos reproduzíveis:

```powershell
php FlowConnect/tests/run.php
php FlowConnect/tests/central_equivalence.php
./FlowConnect/tests/run_central_equivalence.ps1
./FlowConnect/tests/start_isolated_mysql.ps1
php FlowConnect/tests/desktop_integration.php
php FlowConnect/tests/desktop_worker_integration.php
php FlowConnect/tests/desktop_http_fixture.php
./FlowConnect/tests/start_desktop_http.ps1
php FlowConnect/tests/desktop_http_test.php
cargo test --offline --manifest-path FlowConnectDesktop/src-tauri/Cargo.toml
cargo test --offline --manifest-path FlowConnectDesktop/src-tauri/Cargo.toml native_http_transport -- --ignored
npm run tauri --prefix FlowConnectDesktop -- build
```

O teste de equivalência exige as variáveis DB da raiz no processo. As fixtures HTTP usam somente loopback:3331/8331 e dados sintéticos; não apontar esses scripts para outro banco.

A limpeza dos bancos sintéticos usa `cleanup_desktop_qa.php`, que confere o datadir exato dentro de `output/flow-connect-qa/mysql-data` antes de remover somente bancos com o prefixo de teste e encerrar a instância isolada. Logs e backup do protótipo são preservados.

## Implantação piloto

1. Confirmar host e banco de homologação, versões PHP/MySQL, schemas dos módulos e backup restaurável. Não usar o banco operacional como alvo da migration Desktop.
2. Publicar o código backend em homologação e aplicar 003. Usar conta da API com `SELECT` nos domínios e DML somente nas cinco tabelas Desktop; sem DDL durante requisições. O worker precisa ainda de `SELECT` na outbox. Em proxy reverso, configurar a indicação HTTPS no servidor apenas a partir do proxy confiável; a aplicação não confia livremente em `X-Forwarded-Proto`.
3. Ativar a lista de piloto e Central em `shadow`, mantendo distribuição `legacy`. Executar equivalência com as extensões desligadas; depois validar os novos módulos com casos controlados e habilitar extensões igualmente para Web e Desktop.
4. Iniciar `desktop_worker.php --daemon` antes das novas ocorrências. Usar o exemplo systemd ou tarefa equivalente; não executar workers Slack ativos contra destinos reais como teste.
5. Instalar o NSIS em uma máquina de homologação, parear e conferir contagens/itens/destinatários, expiração/revogação e alterações de responsabilidade.
6. Ativar `FLOW_CONNECT_DESKTOP_MODE=active` no ambiente de homologação. Provocar menção, marco real de SLA, resolução e snooze. Validar Windows ativo/encerrado, corpo e botões, notificações acumuladas, navegador fechado, DPI/monitores e autostart.
7. Conferir health check, auditoria, cursor e ausência de duplicatas. Validar cada produtor legado antes de considerar `DISTRIBUTION_MODE=approved`. As lacunas acima impedem declarar migração integral ou retirar todos os legados.
8. Assinar o instalador pelo processo corporativo antes de distribuição ampla. Não foi configurada assinatura nem atualização automática.

## Rollback

- Repor `FLOW_CONNECT_DISTRIBUTION_MODE=legacy` preserva envios existentes. Desativar `FLOW_CONNECT_DESKTOP_ENABLED` e parar apenas o worker Desktop. A API responderá indisponível e o cliente manterá a última sincronização sinalizada.
- Desativar `FLOW_CONNECT_CENTRAL_EXTENSIONS_ENABLED` recolhe as extensões novas em ambos os clientes. As fontes de domínio não foram alteradas pela projeção.
- Revogar dispositivos antes de encerrar o piloto se necessário. Não apagar tabelas ou histórico como rollback; a migration é aditiva e pode permanecer inerte.
- Reinstalar a versão anterior do aplicativo se necessário; preservar a identidade COM e o atalho correspondente. Preferências de autostart são do usuário. A desinstalação remove o registro COM pelo hook existente.
- Para reverter a extração Web, restaurar a versão anterior de `PaginaPrincipal/getFuncoesPorColaborador.php` e os helpers, sem executar migração inversa em dados de domínio.

## Instalador

`C:\xampp\htdocs\ImproovWeb\FlowConnectDesktop\src-tauri\target\release\bundle\nsis\Flow Connect_0.2.0_x64-setup.exe`

Artefato local para homologação. A geração não substitui a matriz de validação Windows instalada descrita acima.

SHA-256: `11D1D79A4194B8998905C3BB0AFD167BDFA984F4A891B60DC7F64C188CAC150E`.

## Arquivos

Alterados: `PaginaPrincipal/getFuncoesPorColaborador.php`, `helpers/pendencias_operacionais_helper.php`, `helpers/pendencias_links_obra_helper.php`, `scripts/upload_worker.php`, `FlowConnect/application/EventPlanner.php`, `FlowConnect/tests/run.php`, `.env.example` e o projeto Desktop já existente (interface, Rust, configuração, hooks e locks).

Criados: helpers `central_review_pending_helper.php` e `central_pending_extensions_helper.php`; serviços `CentralPendingService`, `DesktopDeviceService`, `DesktopNoticeService`, `DistributionPolicy`, `UploadWorkerEventFactory`; `config/desktop.php`; API/autorizar em `desktop/`; migration 003; worker Desktop; health/exportadores; serviço systemd exemplo; testes/fixtures e este relatório/matriz. O diretório Desktop já estava não rastreado no Git antes desta implementação; isso deve ser considerado ao revisar/adicionar os arquivos.

A relação de caminhos está em [desktop_files.md](desktop_files.md).
