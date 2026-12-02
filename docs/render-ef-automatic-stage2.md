# Preparação automática EF — implementação local

Data: 02/12/2026. Publicação, migrations no banco compartilhado, ativação em produção,
reinício do worker real e submissões reais **não foram executados**.
As alterações locais da etapa estrutural foram preservadas.

## Funcionalidades e arquitetura

`DeadlineWorker.process_one_command()` chama `AutomaticEF.tick()`. O agendamento
usa executor de uma thread pertencente ao mesmo processo do worker e conexão DB
própria; não instala outro serviço nem implementa outro submissor. O classificador
e as leituras/hash no NAS ficam fora da thread principal e de transações longas.
Sincronização da farm, snapshots, comandos, reconciliação e submissão continuam
nos componentes existentes.

Fluxo: entrega EF criada/liberada → varredura por vínculo em `entregas_itens` →
classificação da imagem/versão → dispensa sem registros ou impedimento/preparação →
`render_ef_solicitacoes` → `NasSubmission.inspect_nas()` / `snapshot_plan()` →
PRONTO → conferência humana → endpoint EF existente → EXECUTAR_V2 → revalidação
de tentativa, snapshot, MAX, vínculo e permissões → submissão existente →
`DeadlineRepository.bind_ef_submission()` → acompanhamento normal em Pendentes.
A aprovação posterior continua no fluxo existente para Aprovados.

O gatilho é a existência da entrega EF, sem depender de envio ao cliente nem
botão de preparação. Não há job, mesmo suspenso, durante preparação. A aba
Pendentes continua padrão. A nova aba precede as demais, tem métricas próprias,
busca, obra/situação, entregas recolhíveis, lista compacta, seleção dos elegíveis,
conferência no modal existente e autorização individual/lote com resultado parcial.
Filtros e seleção não alteram dados de produção. Alteração do hash do plano remove
a seleção anterior no navegador.

## Responsável Flow

Consulta somente leitura no cadastro existente: **idcolaborador 38, Flow, ativo**.
O código não fixa esse número: exige exatamente um cadastro ativo cujo nome,
após trim e comparação sem distinção de caixa, seja Flow. Ausência/ambiguidade
bloqueia a operação. A solicitação guarda `responsavel_ef_id`; o vínculo final
grava **`render_alta.responsavel_id`** ao criar o novo render.

Preparação técnica usa `criado_por=Flow`; o identificador técnico do worker é
preservado na evidência/evento. Não simula usuário ativo ou autorização humana.
`confirmado_por/em` identifica exclusivamente o autorizador. A seleção automática
mantém `arquivo_confirmado_por/em` nulos até conferência/autorização humana.
Renders preexistentes, origem aprovada e jobs existentes não mudam de responsável.
Registro EF preexistente sem vínculo ao próprio novo job impede a submissão.

## Classificação, MAX e impedimentos

Reutilizados: `classify_image`, `delivery_dataset`, `SnapshotStore`,
`approved_attempt`, `decode_snapshot`, `required_resolution`, `dimensions`,
`snapshot_plan`, `inspect_nas`, solicitações, eventos e submissão existentes.
Reservas são verificadas antes de ler arquivos de saída. Configuração/nomenclatura
inconsistente em job existente agora gera impedimento e nunca duplicação.

Convencionais usam maior dimensão 5000 e arredondamento existente; originais
maiores não são reduzidos. Fotomontagem preserva exatamente largura e altura.
Dispensas não criam solicitação, preparação, render ou tentativa e não alteram
produção. Um impedimento pode existir antes de haver render/tentativa inequívocos.

MAX automático exige caminho permitido correspondente ao snapshot, um único
registro da imagem em `arquivo_log`, acesso real e hash/tamanho histórico iguais.
Não usa data, revisão textual, ordem do upload nem mtime como prova de versão.
Capturas futuras de cenas externas ao pacote Deadline preservam `scene_evidence`
com caminho e fingerprint; snapshots antigos permanecem imutáveis. Também aceita
evidência de MAX já preservada no snapshot. Ausência da prova histórica resulta
em preparação parcial aguardando seleção humana, sem inventar confirmação.

O modal permite escolher/confirmar outro MAX e refazer a preparação; isso remove
o plano anterior. Mantém dimensões editáveis onde o fluxo manual já as permite.
Tentativa ambígua pode ser resolvida por gestor informando ID e evidência
verificável, apenas quando o ponteiro ainda está vazio, com lock e auditoria
acumulada. Não há backfill dos 47 casos históricos. Outros impedimentos mostram
a mensagem técnica e permitem reprocessamento explícito.

`DEADLINE_SNAPSHOT_ROOT` continua sem fallback. Scripts auxiliares indisponíveis,
snapshot ausente/corrompido, MAX ausente/alterado, nomenclatura, resolução e
permissões impedem avanço. Seguir [procedimento do UNC privado](deadline-snapshot-root.md).

## Migrations e persistência

Pré-requisitos: migrations existentes de solicitações NAS e snapshots, além de
`sql/2026-12-02_render_approved_attempt.sql` da etapa estrutural, sem backfill.

Nova: `sql/2026-12-02_render_ef_automatic.sql`, aplicada **somente em schema
descartável** nesta homologação. Acrescenta origem técnica, responsável EF,
evidência de seleção, entrega/item e identidade na solicitação. Mantém índices
de operação ativa e UUID existentes.

Uma única tabela nova, `render_ef_preparacoes`, é necessária porque uma tentativa
ambígua/inexistente não permite preencher com segurança `render_origem_id` e
`origem_tentativa_id` da solicitação. Guarda impedimentos, relação com solicitação,
identidade analisada, reprocessamento e auditoria da resolução manual. Não é tabela
de renders e nunca cria dados fictícios em `render_alta`/`render_tentativas`.
Não há DDL em runtime. Sem migration, a nova aba mostra estado indisponível/vazio.

## Idempotência, concorrência e alterações posteriores

- Lock MySQL `GET_LOCK('flow_ef_automatic',0)` serializa ciclos entre hosts. É lock
  de conexão, sem transação aberta durante NAS. Perda de conexão libera o lock.
- Limite por ciclo e cursor entrega/item percorrem elegíveis sem depender do
  último momento online. Reinício recomeça leitura e reaproveita contexto/reserva.
- Identidade inclui imagem, etapa, nome/obra e identidade das aprovações; índice
  único de imagem/contexto evita recriação do mesmo resultado. Parâmetros EF
  automáticos são determinados por essa versão/resolução, sem opção implícita.
- Lock da imagem, rechecagem da identidade antes de inserir e índice existente
  `uniq_render_ef_operacao_ativa` são compartilhados com preparação manual.
- Cancelamento humano não recria a preparação a cada ciclo. Reprocessamento é
  explícito no modal/histórico ou na ação da entrega; mudança de aprovação invalida
  preparação antiga não autorizada. Histórico anterior permanece preservado.
- Remoção/arquivamento/cancelamento/hold sem outro vínculo elegível invalida a
  preparação não autorizada. Outro vínculo preserva o trabalho e a listagem usa
  uma entrega elegível atual. Nenhum job é cancelado automaticamente.
- Autorização valida origem/versão, permissões, vínculo, plano e CSRF. O worker
  repete contexto e validação NAS imediatamente antes da submissão. Falha de
  preflight sem job/intenção de submissão retira a autorização vigente e devolve
  a imagem como impedimento; eventos da autorização anterior são preservados.
- Intenção de submissão é persistida antes da chamada externa. Submissão incerta
  conserva reserva e reconcilia o mesmo UUID; nunca cria job novo por reinício.

## Configuração do DeadlineWorker

| Variável | Padrão / uso |
|---|---|
| `DEADLINE_EF_AUTO_ENABLED` | `0`; precisa `1` para varrer |
| `DEADLINE_EF_AUTO_INTERVAL_SECONDS` | `60` |
| `DEADLINE_EF_AUTO_MAX_IMAGES` | `5`, limitado a 1–100 por ciclo |
| `DEADLINE_EF_AUTO_ACTIVATED_AT` | vazio; marco explícito em horário do banco, formato `YYYY-MM-DD HH:MM:SS` |
| `DEADLINE_EF_AUTO_DELIVERY_IDS` | vazio; IDs separados por vírgula para incluir entregas anteriores explicitamente |
| `DEADLINE_EF_SNAPSHOT_ENABLED` | flag existente; necessária para preparar |
| `DEADLINE_SNAPSHOT_CAPTURE_ENABLED` | flag existente; captura de configurações ausentes |
| `DEADLINE_SNAPSHOT_ROOT` | UNC privado previamente provisionado e autorizado |
| `DEADLINE_EF_SUBMIT_ENABLED` | flag existente independente; manter `0` até aprovação da ativação real |

Sem marco e sem IDs explícitos, não há varredura histórica, mesmo com a flag ligada.
Heartbeat informa `ef_auto_enabled`. Nenhuma dessas configurações foi modificada
no worker de produção.

## Testes automatizados

Suíte principal: `python -B -m unittest discover -s Render/tests -p 'test_*.py' -q`.
Resultado final: **192 testes, 144 aprovados e 48 integrações opt-in ignoradas**
nessa execução padrão. As suítes EF de banco foram executadas separadamente:
**23 testes aprovados** (11 novos + 12 existentes). Não confundir os demais testes
opt-in ignorados com integrações executadas.

Integração efetiva em MariaDB 10.4.32 dedicado, loopback portas 3318/3317, schemas
aleatórios `flow_ef_test_*`: migrations reais, fila e endpoint PHP reais. NAS e
Deadline simulados. A instância é desligada depois da suíte; schemas concluídos
são removidos pela própria suíte. Não usa o banco configurado da aplicação para
escritas de homologação.

Cobertura nova: flag desativada, prova histórica MAX/overwrite, resolução e
fotomontagem, bloqueio de envio sem autorização, contexto de entrega, cadastro Flow,
zero writes nas dispensas, detecção pelo ciclo, reinício, concorrência manual/auto,
lock entre instâncias, cancelamento/reprocessamento, aprovação ambígua posterior,
arquivamento, falha de preflight e fluxo positivo até vínculo render/tentativa.
Inclui as 12 regressões EF de banco existentes. A captura/seleção MAX aceita prova
histórica em teste unitário; o fluxo DB positivo simula a seleção e o acesso NAS.

Fluxo positivo: entrega/item em schema isolado → ciclo detecta → classificação
de baixa resolução → solicitação automática → fila existente prepara PRONTO →
endpoint lista a preparação → confirmação PHP real → `RenderEF.execute()` com
Deadline simulado → revalidação → vínculo real no repositório → render em estado
de acompanhamento. Teste comprova Flow 38 no novo render, responsável 7 preservado
na origem, autorizador 7 na auditoria, nenhum comando Deadline real.

Autorização parcial em lote: navegador executa o JavaScript efetivo com endpoints
interceptados no contexto de teste, uma aprovação e uma falha simulada. Isso testa
a apresentação/orquestração; não representa dois jobs reais ou um NAS de produção.

Verificações adicionais: lint PHP/JS, diff sem whitespace inválido, retorno
pós-login (190 verificações sem falhas). O teste global de metadata tem uma falha
preexistente: falta `assets/ImproovFlow - logo.png`, arquivo usado na comparação
de referência do teste. Os PNGs OG/favicon existentes foram validados; helpers,
catálogo institucional e autenticação da página Renders foram preservados.

## Homologação RKS_DCF — entrega 395

Reexecutada CLI somente leitura com transação READ ONLY e fingerprint dos registros
antes/depois. Resultado: **3 resolução atendida + 1 render existente + 2 impedimentos**.
`tracked_rows_unchanged=true`. Nenhuma solicitação, render, tentativa ou job criado.

| Imagem | Resultado |
|---|---|
| 1 Fotomontagem (3290) | dispensada, 9210 × 6634 |
| 4 Porte-cochere (3293) | impedimento: tentativa aprovada sem seleção inequívoca |
| 5 Hall social (3294) | render EF existente, não duplicar |
| 7 Fire place (3296) | dispensada, arquivos na resolução necessária |
| 8 Salão de festas (3297) | dispensada, arquivos na resolução necessária |
| 9 Living (3298) | impedimento: saída RAY_BRH incompatível com a obra |

JSON integral de leitura mantido em diretório privado de evidências da tarefa,
fora do servidor web. Não publicar esse arquivo com o site.

## Homologação visual e evidências

Login real em `https://improov/ImproovWeb/`, navegação Produção → Flow Render.
Pendentes permanece padrão; nova aba abre com estado vazio real (migration não
aplicada ao banco compartilhado). Navegador interno foi tentado nas duas URLs e
falhou com `GetCursorPos: acesso negado`, antes de abrir página. Alternativa:
Chrome headless com Playwright do runtime, usando a URL oficial e o fluxo real.

Depois, somente nesse contexto de navegador, respostas de preparação/submissão
foram substituídas por fixtures sintéticas para validar a interface preenchida.
Nenhum POST de submissão de fixture alcança a aplicação. Capturas:

- `output/ef-automatic/empty.png`: estado real, sem migration.
- `output/ef-automatic/fixture-desktop.png`, `fixture-notebook.png`.
- `output/ef-automatic/fixture-ipad-landscape.png`, `fixture-ipad-portrait.png`.
- `output/ef-automatic/fixture-mobile.png`, `fixture-light.png`.
- `output/ef-automatic/fixture-modal.png`, `fixture-partial-batch.png`.
- `output/ef-automatic/browser-results.json`: verificações de UI.

Resultado final do navegador: **24 verificações aprovadas**, incluindo contraste
dos inputs claros, largura legível das ações nas cinco resoluções e API anônima
bloqueada com HTTP 401. Resoluções: 1440×1000, 1366×768, 1180×820,
820×1180 e 390×844.

Foram corrigidos controles comprimidos no mobile/iPad, contraste dos campos no
tema claro e seleção preservada indevidamente quando o plano muda. A página atual
mantém seu tema no shell; o conteúdo novo respeita o tema claro/escuro sem redesenhar
Pendentes/Aprovados/Farm.

## Arquivos desta etapa

Novos: `Render/deadline_ef_automatic.py`, `Render/preparation-panel.php`,
`Render/render-preparation.js`, `Render/render_ef_automatic_helpers.php`,
`Render/render_ef_preparations.php`, `Render/tests/test_ef_automatic.py`,
`Render/tests/test_ef_auto_database.py`, `Render/tests/ef_browser.cjs`,
`sql/2026-12-02_render_ef_automatic.sql`, este documento.

Alterados: `Render/deadline_worker.py`, `Render/deadline_nas_submission.py`,
`Render/deadline_render_ef.py`, `Render/deadline_repository.py`,
`Render/deadline_snapshots.py`, `Render/deadline_ef_classifier.py`,
`Render/render_ef.php`, `Render/render-ef.js`, `Render/index.php`,
`Render/overview-panel.php`, `Render/script.js`, `Render/center.css`,
`Render/tests/ef_api.php`, `Render/tests/test_ef_classifier.py`,
`Render/tests/test_ef_database.py`.

Arquivos da etapa1 já presentes e necessários continuam no conjunto, conforme
[relatório estrutural](render-ef-structural-stage1.md). Não publicar só um arquivo
do worker ou só o JavaScript.

## Publicação na VPS, atualização Windows e ativação gradual

**Executar apenas após autorização de publicação e ativação.**

1. Revisar o diff completo (inclui etapa1), backup/restauração e migrations.
   Confirmar cadastro Flow e versões PHP/MySQL. Não copiar `.env`, logs, testes,
   credenciais ou evidências privadas para diretórios públicos.
2. Pausar o serviço de integração DeadlineWorker e evitar autorizações concorrentes
   na janela. Não parar/cancelar jobs da farm. Fazer backup das tabelas envolvidas.
3. Aplicar, na ordem, pré-requisitos NAS/snapshots ainda pendentes, migration de
   ponteiro aprovado da etapa1 e migration automática. Não executar backfill.
4. Publicar na VPS o conjunto PHP/HTML/JS/CSS e helpers compartilhados. Conferir
   sessão, permissões, CSRF, metadata, assets públicos e cache/versionamento.
5. No Windows, atualizar os módulos Python do mesmo conjunto, mantendo o serviço,
   Python/venv e launcher existentes. Não instalar outro worker ou serviço.
   Configurar UNC privado aprovado e validar leitura/escrita sob a conta efetiva
   do serviço conforme `deadline-snapshot-root.md`. Não pressupor drive mapeado.
6. Iniciar com `DEADLINE_EF_AUTO_ENABLED=0` e `DEADLINE_EF_SUBMIT_ENABLED=0`.
   Conferir heartbeat, snapshots, farm, sincronização e comandos existentes.
7. Após autorização de ativação, testar preparação com ID explícito de entrega
   controlada, limite baixo e envio ainda desativado. Conferir dispensas e ausência
   de registros indevidos, bloqueios, planos, Flow e auditoria.
8. A aprovação para habilitar submissão deve ser explícita. Só então liberar a
   flag de envio existente e autorizar humanos a confirmar o lote controlado.
   Observar vínculo/outputs/Pendentes/aprovação, sem reenviar submissões incertas.
9. Definir marco de ativação no horário do banco e ampliar gradualmente o escopo;
   remover IDs de homologação quando não necessários. Monitorar latência,
   impedimentos, locks, heartbeat e uso do NAS. Não varrer histórico sem inclusão.

## Rollback e pendências

Desativar a flag automática e a flag de envio, parar somente o worker de integração
e restaurar o conjunto anterior de código. Preservar banco aditivo, solicitações,
snapshots, auditoria e jobs. Jobs existentes não devem ser cancelados; submissões
incertas precisam de reconciliação antes de qualquer nova tentativa.

Rollback de código não exige remover tabelas/colunas. Caso seja necessário rollback
estrutural, primeiro exportar todas as novas colunas, ponteiros e a tabela de
preparações, validar restauração e verificar solicitações/jobs em curso. Remover
somente a tabela/colunas da migration automática em janela separada autorizada;
nunca apagar renders/tentativas para satisfazer FK. A migration de aprovação tem
seu próprio procedimento de exportação dos ponteiros. Nenhum DROP destrutivo é
executado automaticamente pelo código ou por este relatório.

Pendências operacionais: autorizar publicação/migrations e ativação; provisionar
UNC privado e ACL da conta real; recuperação de capturas falhas conforme etapa1;
resolver legados por evidência humana; restaurar o arquivo de referência ausente
do teste global de metadata. Seleção automática conservadora deixará snapshots
históricos sem hash do MAX aguardando seleção manual. Não houve teste real de
renderização Max/Deadline nesta etapa, conforme a restrição do pedido.
