# Render manual em alta, independente da etapa

Implementação local de 10/12/2026. Não houve implantação, migration no banco da
aplicação, reinício do worker operacional, envio ao Deadline ou alteração de dados
produtivos para simular cenários.

## Diagnóstico anterior

O gatilho automático era a entrega EF elegível em `entregas`/`entregas_itens`.
`AutomaticEF` classificava a imagem e gravava impedimentos em
`render_ef_preparacoes`; somente uma origem tecnicamente comprovada podia gerar
`render_ef_solicitacoes`. `RenderEF`/`NasSubmission` consumiam essa solicitação no
worker contínuo existente. Depois do plano PRONTO e autorização humana, o job era
submetido suspenso, validado, vinculado a render/tentativa e liberado.

As seguintes restrições eram regras da automação ou do armazenamento EF, e não
requisitos técnicos universais:

- Gate da imagem em EF no classificador, endpoint e contexto do worker.
- Entrega/item obrigatórios na preparação e invalidação ao perder o vínculo EF.
- Sufixo `_EF` e diretório `renders2/<obra>/EF` no plano.
- Reutilização de `render_alta` por imagem/etapa no vínculo do job.
- Aprovação, monitoramento e complementos com efeitos produtivos/Pós/arquivo EF.

O diagnóstico READ ONLY confirmou `UNIQUE idx_imagem_status(imagem_id,status_id)`
no banco. Simplesmente remover o gate EF faria a alta R02 substituir o render
produtivo aprovado, suas tentativas e arquivos. Essa incompatibilidade foi
comunicada antes da implementação. Não foi criada uma entrega EF artificial.

## Implementação

Há três origens, sem reinterpretar registros antigos:

| Valor persistido | Significado |
| --- | --- |
| `AUTOMATICA` | Automática — Entrega EF; mantém escopo/flags/restrições anteriores |
| `MANUAL_ALTA` | Manual — Render em alta; seleção explícita de imagens, sem entrega |
| `MANUAL` | Procedimento manual EF legado; mantém comportamento e armazenamento |

O endpoint `render_manual_high.php` usa sessão, CSRF e a mesma autorização de
render em alta por imagem/obra (gestor, responsável ou função autorizada).
Pesquisa e preview consultam somente o banco e apresentam os limites da evidência.
Não afirmam conferir hashes, integridade ou acesso NAS pelo PHP.

A seleção cria apenas uma preparação manual PENDENTE. Guarda solicitante,
data/hora, etapa original, evidência preliminar e auditoria. Entrega/item ficam
NULL. Até 50 imagens podem ser selecionadas, com resultados individuais e sem
repetir IDs. O lock da imagem serializa seleção, descoberta EF e decisões humanas.
Uma operação existente é reaproveitada ou apresentada como reserva, sem gerar job
duplicado. Contextos próprios por preparação preservam seleções repetidas depois
de dispensa/descarte, sem colisão da chave única.

O mesmo `AutomaticEF` consome somente essas seleções explícitas, inclusive quando
`DEADLINE_EF_AUTO_ENABLED=0`. Essa flag continua controlando exclusivamente a
descoberta automática de entregas EF. Não há novo serviço nem segundo submissor.
`image_dataset` compartilha as leituras e `classify_image(manual=True)` remove
somente a exigência da etapa EF. Obra ativa, tipo aplicável e demais verificações
continuam obrigatórios. Planta Humanizada conserva a exclusão anterior.

## Validações e ordem

1. Revisão produtiva aprovada vigente e render/tentativa inequívocos. Não escolher
   aprovação por data. Renders técnicos não constituem aprovação produtiva.
2. Snapshot correspondente à imagem/tentativa/Job, hash e integridade.
3. Resolução exigida e arquivos físicos, identidade, formatos, frames, saída
   principal e elementos. Fotomontagem preserva largura/altura; originais maiores
   não são reduzidos.
4. Alta aprovada suficiente retorna `RESOLUCAO_ATENDIDA` antes do MAX. A dispensa
   permanece possível sem MAX/configuração de reprodução desnecessários.
5. Sem saída aproveitável, reservas e jobs existentes impedem duplicidade.
6. Nova renderização exige MAX final vigente da origem aprovada, correspondência
   histórica por SHA/tamanho, acesso e fingerprint, snapshot e reprodução Max2024.
7. Plano PRONTO, conferência/autorização humana, CSRF e hash do plano. O worker
   revalida origem, snapshot, MAX histórico, arquivos e permissões antes do envio.

O modo manual não permite escolher outro MAX ou confirmar dimensões para contornar
essas provas. Reprocessar na fila repete a análise completa. O worker não atribui
ao solicitante uma confirmação humana de arquivo que ele não realizou.

## Etapas, nomes, armazenamento e efeitos

O novo render usa `finalidade=ALTA_MANUAL`, separado do render produtivo. Render e
tentativa técnicos guardam a etapa da solicitação; a revisão de origem permanece
no plano/evidência. Se a imagem avançar R02→EF sem nova aprovação, a solicitação
continua vinculada à mesma origem e não retrocede a imagem para R02.

O diretório é `renders2/<obra>/ALTA_MANUAL/<nome-de-origem>_<UUID>`. Os nomes dos
outputs e elementos conservam o nome/revisão de origem; o job recebe um nome de
alta com UUID. Tentativas/solicitações diferentes têm destinos diferentes. Não
há renomeação artificial para EF, sobrescrita dos outputs anteriores ou cópia de
MAX para a função/diretório EF. Os caminhos ficam no plano/histórico e no registro
do render para localização posterior.

O monitor valida a saída e atualiza somente o registro técnico. Não cria Pós,
não altera substatus da imagem/responsáveis/funções e não emite notificações de
entrega EF. A prévia antiga achatada não é sobrescrita: os resultados novos ficam
no diretório técnico próprio. Não existe geração de nova prévia web neste escopo.

A aprovação usa `approveManualHigh` e o mecanismo existente de aprovação da
tentativa, com evento `APROVACAO_TECNICA_ALTA_MANUAL`. Exige conclusão técnica e
vínculo exato com a origem ainda aprovada; não inventa aprovação de cliente. Não
finaliza entrega, libera etapa, conclui funções, cria Pós/Follow-up ou troca
responsáveis. Refação/conclusão manual produtiva e troca de responsável ficam
bloqueadas para esse registro técnico; uma nova preparação passa pelas validações.

Leitores de requisitos, WIP, planejamento, aprovação interna, entregas e
descoberta/bind produtivos ignoram renders técnicos, com fallback para schema
anterior à migration. Contadores e acompanhamento de render continuam exibindo
trabalho técnico quando apropriado.

## Fluxo do usuário e reaproveitamento

Produção → Flow Render → Preparação → **Preparar render em alta** → buscar e
selecionar imagens → **Conferir solicitação** → **Confirmar preparação**.
O preview mostra imagem/obra/etapa, revisão/tentativa, resolução registrada,
política desejada e verificações/impedimentos disponíveis. A fila mostra análise,
impedimentos, reprocessamento/descarte/restauração e origem da solicitação.
Após PRONTO, o modal existente apresenta dimensões/destino/configuração para
autorização individual ou em lote. Nenhum job é criado durante a preparação.
O envio bem-sucedido sai das pendências e segue na gestão de renders. O filtro
**Histórico manual** conserva resultados, inclusive dispensas sem solicitação/job.

Uma entrega EF posterior continua sendo o gatilho exclusivo da automação. A alta
manual só satisfaz essa entrega quando fonte, tentativa, snapshot e Job final
aprovado correspondem à aprovação vigente, e os outputs físicos atendem à
resolução. Nova revisão/tentativa aprovada invalida o aproveitamento. Intenção
de submissão incerta mantém UUID/reserva e usa reconciliação existente.

## Migration

`sql/2026-12-10_render_manual_alta.sql`, após todas as migrations EF/snapshot/
approved_attempt/automática/complementos/lifecycle anteriores:

- `render_alta.finalidade`, default `PRODUCAO` para registros anteriores.
- `imagem_produtiva_id` gerada e substituição de `idx_imagem_status` por UNIQUE
  `(imagem_produtiva_id,status_id)`. Preserva um render produtivo por imagem/etapa;
  admite registros técnicos separados.
- Etapa solicitada em `render_ef_solicitacoes`.
- Entrega/item nullable, origem default `AUTOMATICA`, solicitante e etapa em
  `render_ef_preparacoes`, com índice para consumo manual.

Sem DDL em runtime e sem backfill de aprovações ou dados fictícios. A ação manual
fica bloqueada se a migration estiver pendente; a automação EF antiga continua
compatível. A migration foi aplicada apenas a schemas descartáveis de testes.

## Arquivos

Novos:

- `Render/render_manual_high.php`, `render_manual_high_helpers.php`,
  `render-manual-high.js`: seleção, preview, autorização e entrada na fila.
- `Render/deadline_render_policy.py`, `helpers/render_finalidade_helper.php`:
  filtro produtivo compatível com schema anterior.
- `sql/2026-12-10_render_manual_alta.sql` e este documento.
- `Render/tests/test_ef_manual.py`, `test_ef_manual_database.py`,
  `manual_high_approval.php`, `manual_high_approval_database.php`,
  `manual_high_browser.cjs`.

Alterados:

- Python: `Render/classify_ef.py`, `deadline_ef_classifier.py`,
  `deadline_ef_identity.py`, `deadline_ef_automatic.py`, `deadline_ef_lifecycle.py`,
  `deadline_nas_submission.py`, `deadline_render_ef.py`, `deadline_repository.py`,
  `deadline_monitor.py`, `script.py`.
- Render PHP: `index.php`, `overview-panel.php`, `preparation-panel.php`,
  `render_ef.php`, `render_ef_helpers.php`, `render_ef_automatic_helpers.php`,
  `render_ef_preparations.php`, `render_ef_preparation_actions.php`,
  `render_ef_approval.php`, `deadline_flow.php`, `ajax.php`.
- Interface: `Render/script.js`, `render-ef.js`, `render-preparation.js`,
  `reference-review.js`, `style.css`.
- Leitores/efeitos produtivos: `addRender.php`, `scripts/upload_worker.php`,
  `PaginaPrincipal/getFuncoesPorColaborador.php`, `Gestao/getDashboardData.php`;
  helpers `aprovacao_interna_helper.php`, `entrega_imagem_etapa_helper.php`,
  `alteracao_planner_helper.php`, `flow_angulo_revisao_especial.php`,
  `motor_requisitos_helper.php`, `pendencias_operacionais_helper.php`,
  `unidade_trabalho_helper.php`, `render_ef_complementos_helper.php`,
  `render_ef_upload_intake.php`.
- Suporte a testes: `Render/tests/ef_api.php`, `test_ef_automatic.py`,
  `test_ef_auto_database.py`.

## Testes executados

- Python padrão: 290 testes descobertos, **200 executados com sucesso**, 90
  integrações opt-in ignoradas nessa execução. Não contabilizar skips como passes.
- MariaDB10.4.32 dedicado loopback3348, schemas aleatórios `flow_ef_test_*`:
  **65 integrações efetivamente executadas e aprovadas** (12 legadas EF +32
  automáticas +21 manuais). NAS, Max e Deadline simulados; migrations e endpoints
  PHP/repositório/locks reais. Nenhum teste de escrita usou o banco do app.
- Aprovação PHP: 18 verificações puras +19 verificações em schema descartável.
- Navegador interno: login real em `https://improov/ImproovWeb/`, navegação pela
  sidebar, seleção manual bloqueada corretamente pela migration pendente; modal
  conferido em1440×1000,1366×768,1180×820,820×1180,390×844, sem overflow.
- Interface com APIs interceptadas: 16 verificações aprovadas, incluindo dados
  em etapas distintas, seleção entre buscas, lote, duplicidade, grupos mistos,
  aprovação técnica/CSRF e 401 anônimo. Cinco resoluções com conteúdo preenchido.
  Os POSTs de negócio são bloqueados ou simulados nesse navegador de teste.
- Lint PHP/JS e `git diff --check` aprovados; autenticação:190 verificações sem
  falhas. Metadata:850 verificações com uma falha **preexistente**, logo de
  referência `assets/ImproovFlow - logo.png` ausente. Head, catálogo institucional,
  favicon/OG, canonical e autenticação existentes foram preservados.

Cobertura do pedido:

| Cenários | Evidência |
| --- | --- |
| 1–2 Automática EF / R02 sem seleção | regressões automáticas e teste manual de descoberta |
| 3–4 R02 aprovada sem entrega | integração manual de enqueue/análise/fila |
| 5–7 MAX alterado / snapshot / resolução atendida antes MAX | unitários e integração manual |
| 8–9 Duplicidade e lote | PHP real, threads/subprocessos e interface simulada |
| 10–11 EF posterior com alta / nova revisão | integração com snapshot/aprovação final e outputs exatos |
| 12 Concorrência manual/auto | conexões reais, locks e índice de operação ativa |
| 13 Etapa e status preservados | vínculo real, monitor unitário e aprovação PHP real |
| 14 Fotomontagem | regras compartilhadas e teste de plano/resolução |
| 15 Permissões | testes PHP real/CSRF/sem permissão e HTTP401 |
| 16 Nomes e arquivos | plano mantém nomes/revisão, destino único por UUID e origem intacta |
| 17 Legado | regressões EF +migration preservando dados/unicidade |

Evidências locais ignoradas pelo Git: `output/test-manual-alta/`, incluindo
resultados das três suítes DB e `browser/results.json`/screenshots sintéticos.

## Implantação e homologação

1. Revisar o conjunto completo; não publicar somente o botão ou remover gates EF
   isoladamente. Fazer backup do código/schema. Pausar o worker de integração em
   janela operacional, sem cancelar jobs da farm.
2. Publicar juntos os arquivos web/helpers e Python acima. Os filtros de leitores
   produtivos são essenciais após permitir mais de um header por etapa.
3. Aplicar a migration versionada no processo controlado de implantação, com
   pré-requisitos e o índice legado conferidos. Não foi executada em produção.
4. Reiniciar o worker atualizado preservando flags operacionais, inicialmente com
   `DEADLINE_EF_SUBMIT_ENABLED=0`. Não ampliar escopo/marco das entregas automáticas.
5. Em homologação isolada, reproduzir R02→preparação→PRONTO, impedimentos, dispensa,
   concorrência e avanço EF. Conferir origem/solicitante/etapa, paths UUID, fonte
   intacta, fila/histórico e ausência de alterações em funções/entregas/Pós.
6. Só depois da liberação operacional, habilitar a submissão existente conforme o
   procedimento da infraestrutura. Um envio real exige conferir o plano e clicar
   em Autorizar; esta tarefa não realizou essa etapa nem ligou flags reais.

Pontos de atenção: acesso NAS/ACL e disponibilidade de snapshots continuam
dependências externas. Não é possível provar nesta homologação o comportamento
de uma farm real; o consumo técnico/arquivos foi exercitado com simuladores.
A falha de logo do teste global deve ser tratada separadamente. Ações externas
de upload, notificações ou novas rotinas produtivas futuras devem respeitar
`finalidade=PRODUCAO` quando interpretarem um render como avanço produtivo.

Rollback após existir render técnico exige manter schema, evidências e filtros.
Não restaurar o UNIQUE antigo, remover headers/arquivos técnicos ou publicar
leitores antigos que tratem qualquer render da etapa como produtivo. Suspender
novas autorizações e preservar/reconciliar jobs existentes antes de uma reversão
controlada; não usar rollback destrutivo de dados.
