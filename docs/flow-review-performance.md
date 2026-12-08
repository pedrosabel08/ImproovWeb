# Flow Review: otimização e homologação (2026-12-07)

## Escopo e arquitetura

O endpoint continua produzindo o mesmo snapshot completo e autorizado. Não há
paginação, Redis, cache persistente, novas tabelas calculadas, workers ou mudanças
visuais. Nenhuma migration ou publicação foi executada em produção.

`motor_requisitos_iniciar_snapshot()` habilita, exclusivamente neste endpoint,
o reaproveitamento de leituras nos mapas existentes de `MOTOR_REQUISITOS_CACHE`,
separados por conexão e limitados à requisição. Outros consumidores mantêm suas
leituras escalares e seus mecanismos de manutenção existentes.

`motor_requisitos_preparar_lote()` continua descobrindo todos os contextos e
predecessores necessários. A preparação adicional carrega checklists e itens,
Fotográfico, render, finalização, entregas e modelagem-base em lote. Cada mapa usa
todos os parâmetros de seleção: imagem/etapa, obra/imagem/etapa ou obra. Chaves
presentes com `null`/`false` representam ausências já consultadas; uma chave ausente
representa uma evidência ainda não carregada. Resultados preparados preservam os
tipos numéricos dos antigos statements escalares.

As consultas em lote mantêm os filtros e as ordenações anteriores. Entregas
comuns têm precedência sobre o fallback P00. Fotográfico continua priorizando
plano aberto, depois concluído e, finalmente, cancelado, com a mesma normalização
e precedência de link da obra.

O histórico compartilhado mantém duas informações independentes: a maior data
de entrada em aprovação para SLA/prioridade, e o evento de maior ID para direção
e pendências. Imagem e animação têm mapas separados. Os logs operacionais e as
transições de status de imagem foram mantidos: não há comprovação de que possam
ser truncados sem perder evidências de rodadas anteriores.

No frontend, todos os carregamentos usam uma promessa compartilhada. Um contador
de invalidação impede publicar respostas anteriores a uma ação/evento. Eventos
durante uma carga provocam nova busca sequencial; os consumidores aguardam a
carga atualizada. Tickets dos eventos já atendidos evitam novas buscas ao drenar
a fila realtime. Erros liberam o carregador para nova tentativa e não marcam
eventos malsucedidos como concluídos. Nenhum polling foi adicionado.

## Arquivos funcionais

- `FlowReview/atualizar.php`: inicia o snapshot, compartilha históricos e remove
  as duas rotinas de schema/manutenção da leitura.
- `helpers/motor_requisitos_helper.php`: amplia os mapas e o carregamento em lote
  existentes; preserva os leitores escalares fora do snapshot.
- `helpers/pendencias_operacionais_helper.php`: reutiliza planos/links e o
  resultado do Fotográfico quando preparados para o snapshot.
- `helpers/flow_review_pending_helper.php`: compartilha histórico de aprovação.
- `helpers/flow_review_prioridade_helper.php`: reutiliza a entrada cronológica em
  aprovação sem mudar o cálculo SQL de minutos.
- `FlowReview/script.js`: transporte compartilhado, consolidação e invalidação.
- `sql/2026-12-07_flow_review_schema.php`: migration versionada e idempotente.

Os scripts `tools/flow_review_*` são instrumentos de diagnóstico/fixture/relatório;
os testes novos e a adaptação do teste de eventos estão em `tests/`.

## Resultados medidos

Mesmo ambiente do diagnóstico: PHP 8.3.8 neste computador e MySQL remoto 8.0.46.
Três execuções sequenciais por perfil. Tempos incluem o processamento e a
serialização instrumentados; conexão e bootstrap de sessão ficam fora da medida.
Os tempos SQL incluem comunicação de rede. Não são medições de CPU do MySQL.

| Perfil (usuário/colaborador) | Tarefas | Consultas antes/depois | Mediana antes/depois |
|---|---:|---:|---:|
| Amplo (1/21) | 84 | 448 / 39 | 12,55 s / 1,16 s |
| Restrito amplo (7/14) | 82 | 425 / 39 | 11,43 s / 1,21 s |
| Restrito pequeno (42/46) | 7 | 82 / 32 | 2,14 s / 1,06 s |
| Regra especial (8/8) | 84 | 449 / 40 | 12,32 s / 1,31 s |
| Função 5 (5/13) | 1 | 40 / 19 | 1,10 s / 0,51 s |

No perfil amplo, redução de aproximadamente 91% nas consultas e no tempo. As
509 avaliações de requisitos foram mantidas. Fotográfico passou de 172 buscas
individuais para dois lotes (plano e link). Nenhuma tentativa de escrita foi
registrada nas execuções finais. Os seis perfis da fixture têm adicionalmente um
perfil de direção (3/31), e animações elegíveis aparecem nos perfis autorizados.

Contagem final de consultas por bloco (históricos complementares chamados por
pendências permanecem contabilizados em pendências):

| Perfil | Base | SLA | Histórico compartilhado inicial | Prioridade | Pendências | Migration runtime | Total |
|---|---:|---:|---:|---:|---:|---:|---:|
| Amplo | 7 | 1 | 1 | 2 | 28 | 0 | 39 |
| Restrito amplo | 7 | 1 | 1 | 2 | 28 | 0 | 39 |
| Restrito pequeno | 6 | 1 | 0 | 0 | 25 | 0 | 32 |
| Especial | 8 | 1 | 1 | 2 | 28 | 0 | 40 |
| Função 5 | 5 | 1 | 1 | 0 | 12 | 0 | 19 |

As amostras, faixas, Server-Timing e a contagem por bloco estão em
`tmp/flow-review-optimization/comparison.json`; os rastros ficam em `remote/`.
As evidências são locais e não devem ser publicadas como arquivos estáticos.

## Equivalência e testes

Antes de alterar o código funcional, foi preservada uma cópia do código original
e exportado um snapshot consistente, somente leitura, de 34 tabelas de negócio.
Posteriormente foi acrescentado apenas o schema de comentários, sem seus dados,
para validar a migration. Senhas de usuário não foram exportadas.

A base isolada é MariaDB 10.4.32, em `127.0.0.1:13317`, banco
`flow_review_fixture`. A collation MySQL `utf8mb4_0900_ai_ci`, quando presente,
é convertida pelo importador para `utf8mb4_unicode_ci`. Esta diferença exige
repetir a homologação de equivalência em MySQL 8 antes da publicação.

Foram criadas três animações elegíveis, registros ausentes conhecidos e
históricos com ordem de ID diferente da ordem cronológica, somente na fixture.
O relógio PHP e `NOW()` SQL foram congelados para comparar o JSON integral,
incluindo campos, tipos, valores nulos, ordenação e dados dependentes do horário.
Nenhum campo foi removido ou ignorado na comparação. Todos os seis perfis
passaram nas etapas de Fotográfico, evidências em lote e histórico/schema, e no
cenário ampliado de cronologia/animação.

O teste escalar/lote compara 5.098 evidências da fixture, incluindo checklists,
itens, Fotográfico, render, finalização, entregas e fallback P00. Também verifica
que ausências carregadas não geram novas consultas e que SLA/direção usam a
ordem correta. As suítes de prioridade, pendências, carregamento, elegibilidade,
Render e visualização passaram. O teste de transporte cobre promessa
compartilhada, invalidação durante carga, rejeição de resposta antiga,
consolidação de rajadas e recuperação após erro. A migration foi aplicada duas
vezes apenas à base isolada, incluindo nova conexão, sem alterar o schema na
segunda execução.

Há uma falha preexistente em `tests/unidade_trabalho/StartRequirementPolicyTest.php`:
o teste rejeita `title: "Pendências ativas"` em `PaginaPrincipal/scriptIndex.js`.
O mesmo trecho está no HEAD anterior e esse arquivo não foi alterado nesta tarefa.

## Planos e índices

Após os lotes, foram obtidos novamente EXPLAIN e SHOW INDEX em MySQL 8:
`tmp/flow-review-optimization/remote/explain-optimized-broad-2.json`.
Render usa `idx_imagem_status`; finalização usa o índice imagem/função; itens de
entrega usam o índice de entrega. Persistem pequenas ordenações e algumas
varreduras em tabelas pequenas. Nenhum índice adicional foi proposto nesta
entrega: a meta foi atingida e os custos restantes não justificaram novos índices
ou índices redundantes. Reavaliar com a carga e os volumes do servidor da aplicação.

## Migration e ordem de publicação

1. Fazer backup e validar em homologação com MySQL 8, permissões, collation e
   timezone equivalentes aos da aplicação.
2. Com autorização explícita do responsável pelo banco, executar no ambiente
   aprovado, com as variáveis DB já configuradas pelo mecanismo seguro do projeto:

   ```sh
   php sql/2026-12-07_flow_review_schema.php --apply
   ```

3. A migration reutiliza as definições antigas de colunas, nulabilidade e índices
   de mídia/PDF e a correção de mídias legadas. Não é uma transação atômica: DDL no
   MySQL pode provocar commit implícito. Ela verifica a existência antes de criar
   e pode ser retomada. Os helpers de manutenção continuam disponíveis para os
   outros consumidores, cujo comportamento não foi alterado.
4. Somente após concluir a migration, publicar juntos os seis arquivos funcionais
   e invalidar o cache do JavaScript conforme o processo existente da aplicação.
5. Validar os fluxos descritos abaixo e acompanhar erros/Server-Timing.

O script de migration não opera pela web e, sem `--apply`, imprime instruções sem
abrir a conexão. Nada nesta entrega dispara a migration automaticamente.

## Homologação e reprodução

No servidor da aplicação, com uma base MySQL 8 isolada, executar baseline e versão
otimizada contra os mesmos dados e relógio. A fixture local e os instrumentos não
substituem o controle de acesso do endpoint HTTP real.

Para reproduzir os testes já preparados neste workspace, manter o banco isolado
em localhost:13317 e a cópia original em
`tmp/flow-review-optimization/baseline`. Nunca apontar os importadores para produção:
eles possuem o destino local fixo.

O servidor temporário foi encerrado após os testes. Neste Windows, a fixture pode
ser reaberta com `C:/xampp/mysql/bin/mysqld.exe`, usando
`--defaults-file=C:/xampp/htdocs/ImproovWeb/tmp/flow-review-optimization/db/my.ini`,
`--bind-address=127.0.0.1` e `--port=13317`. Encerrá-lo com mysqladmin apontando
explicitamente para esse host/porta após a validação.

```sh
php tests/flow_review_evidence_equivalence_test.php --isolated-fixture
php tests/flow_review_schema_migration_test.php --isolated-fixture
php tests/flow_review_prioridade_test.php
php tests/flow_review_pending_test.php
php tests/flow_review_pending_loading_test.php
php tests/flow_review_eligibility_test.php
php tests/flow_review_render_pending_test.php
node tests/flow_review_snapshot_loading_test.cjs
node tests/flow_review_view_test.cjs
node tools/flow_review_optimization_report.cjs
```

O profiler aceita, somente no processo de diagnóstico, `FR_PROFILE_ISOLATED=1`,
`FR_PROFILE_SOURCE` (diretório da cópia baseline), `FR_PROFILE_SAVE_PAYLOAD=1` e
`FR_PROFILE_TIME=2026-12-07 10:00:00`. Sem a opção de isolamento, continua usando
somente leituras da conexão do projeto e bloqueia SQL de escrita antes do envio:

```sh
php tools/flow_review_profile.php <diretorio-saida> run 1 21 amostra-ampla
php tools/flow_review_profile.php <diretorio-saida> explain <amostra-ampla.json>
```

Para construir outra fixture, preservar primeiro o código baseline; usar
`export-fixture` no profiler, o importador local e `flow_review_fixture_cases.php`.
Os dados/artefatos de `tmp/` devem permanecer fora da publicação e do versionamento.

Na interface, testar aprovação/ajuste/direção, próxima tarefa com filtros,
troca de obra, retry após falha, chegada de mídia com tarefa aberta, eventos de
render/Pós-produção e vários eventos durante uma requisição lenta. No painel de
rede, conferir uma única requisição em andamento, seguida de atualização quando
houver invalidação. Conferir que comentários e navegação continuam atualizando.
Não foi feito teste interativo completo no navegador nesta entrega.

Medir pelo menos 30 amostras por perfil no servidor da aplicação, com TTFB,
Server-Timing, mediana e p95, primeiro sem concorrência e depois com carga
controlada. A medição atual tem três amostras por perfil e não sustenta um p95.

## Gargalos remanescentes, riscos e rollback

- O contexto ainda precisa avaliar todas as tarefas relacionadas; a redução foi
  nas leituras, não nas regras ou no número de avaliações.
- Permanecem verificações somente leitura de disponibilidade de módulos
  opcionais nos helpers compartilhados (unidades/janelas/Fotográfico). Elas foram
  mantidas para preservar o fallback quando esses módulos não estão disponíveis.
  Não há verificação/criação de colunas ou índices nem correção de dados na leitura.
- Histórico operacional, ordenações e chamadas residuais por subtipo ainda têm
  custo; os dados observados não justificaram alterar esses critérios.
- Os mapas aumentam a memória da requisição e precisam ser reavaliados em obras
  com volume muito maior. O contexto não deve ser reaproveitado entre requisições
  ou habilitado automaticamente em endpoints que escrevem e reavaliam dados.
- Uma sequência contínua de invalidações pode prolongar a espera pela resposta
  mais recente; evita-se publicar dados anteriores a ações já conhecidas.
- A diferença MariaDB/MySQL e a ausência de E2E interativo são limites explícitos
  da validação. O tráfego real do navegador e a latência produção/banco podem
  produzir tempos diferentes dos medidos neste computador.

Rollback: reverter juntos os seis arquivos funcionais para a versão anterior,
invalidar o cache de JavaScript e monitorar a retomada do comportamento anterior.
Manter as colunas e índices aditivos da migration: são compatíveis com o código
antigo e sua remoção destruiria dados. A correção de mídia é uma migração de dados;
qualquer reversão dessa correção exige backup e autorização específica. Não há
Redis, worker, tabela de cache ou dados calculados persistidos a desfazer.
