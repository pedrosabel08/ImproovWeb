# Flow Timeline · Fase 5

**A liberação para produção continua bloqueada.** O túnel operacional voltou a responder. O PHP do Apache local ainda precisa da configuração da conta dedicada. Os dados atuais das obras, as permissões efetivas da conta e o desempenho em MySQL continuam pendentes.

## Conexão operacional

| Verificação | Evidência | Resultado |
| --- | --- | --- |
| Encaminhamento local | Listener `127.0.0.1:13306` pertencente ao `ssh`, com pacote de saudação MySQL recebido pelo túnel | Comprovado até a abertura do protocolo |
| PHP do Apache local | Sonda por HTTPS em loopback, com `PHP_SAPI=apache2handler` | Comprovado. O fuso padrão observado foi `Europe/Berlin` |
| Configuração de leitura | Busca das cinco variáveis pelo mesmo `improov_env()` usado pelo módulo | Ausentes no Apache e no PHP CLI verificados |
| Sessão MySQL | Identidade efetiva `flow_readonly@localhost`, schema `flowdb`, privilégios `SELECT` e `SHOW VIEW` | Pendente de autenticação |
| Schema e consultas | Tabelas, colunas, tipos, relacionamentos, estados, legados e planos do MySQL | Ainda sem validação operacional |

O próximo passo é disponibilizar ao Apache `FLOW_TIMELINE_DB_HOST`, `FLOW_TIMELINE_DB_PORT`, `FLOW_TIMELINE_DB_USERNAME`, `FLOW_TIMELINE_DB_PASSWORD` e `FLOW_TIMELINE_DB_DATABASE` pelo mecanismo de configuração autorizado. A seguir, conferir `CURRENT_USER()`, `DATABASE()`, os privilégios efetivos e os fusos do servidor e da sessão MySQL antes das consultas de domínio. A sonda provisória foi removida após a verificação.

## Endpoints, dados e interface

O estado operacional de cada endpoint é **pendente**. Os valores de referência das fases anteriores servem para orientar a conferência e registrar diferenças demonstráveis quando houver acesso. Os resultados sintéticos ficam no [relatório da integração](INTEGRACAO.md) e na seção de regressão abaixo.

| Endpoint | Conferência independente no MySQL | Conferência na interface |
| --- | --- | --- |
| `obras.php` | Universo visível à gestão, estados, busca e cursor | Seletor e abertura direta |
| `overview.php` | Entregas, liberações por par de entregas, imagens distintas, imagem bônus, replanejamentos, impedimentos, janela e indicadores por papel | Timeline, grafo, eixo, camadas e indicadores |
| `entrega.php` | Itens ou versões, distribuição por estado, primeira entrega, escopos atual e histórico, prazos, impedimentos, planejamento e cobertura | Entregas, comparação e cinco seções do painel |
| `imagens.php` | Associação atual, histórico comprovado, filtros e progressão do cursor | Busca, escopo e paginação |
| `imagem.php` | Liberações, funções, ciclos, aprovações, renders, avaliações e encerramento | Trajetória, Gantt e estados independentes |
| `participantes.php` | Identidades autorizadas, papéis, vínculo de imagem, entrega, função e agrupamentos | Equipe, cobertura e navegação contextual |
| `acontecimentos.php` | Fontes, precisão, data, ordenação, duplicidades, filtros e cursor | Camadas, resumo e histórico paginado |

Em cada endpoint, conferir status HTTP, contrato `1.0`, escopo, evidências, disponibilidade e confiança. Comparar os resultados com projeções independentes das tabelas de origem, mantendo as consultas de conferência em transações somente leitura.

| Caso operacional pendente | Evidência a conferir |
| --- | --- |
| #116 | Mesmo recorte histórico de nove relações, bifurcações de #293, convergência em #405, entregas independentes e simultâneas, versões de #353, progresso de #406 e escopo de #3151. |
| #85 | R00 independentes, datas e prazos distintos, registros inválidos e divergência agregada de #137. |
| #133 | Imagem #3292, #343 → #397, aprovação #26048, render #358633, tentativa #4955, pós-produção #115283, review #292 e evidências posteriores de retorno ou encerramento. |
| Relações históricas | Imagens #3151 e #3003, autorreferência em #378, destinos #355 e #374 e possíveis duplicidades de aprovação de #3148. |
| Obras complementares | Recente, antiga, concluída, grande volume, R00 múltiplas, etapas simultâneas, bônus, impedimentos, planejamento versionado, histórico limitado, P00 e outras modalidades. |

A captura da Fase 4 retrata uma fixture sintética. As quatro visualizações, o painel, o movimento reduzido e as animações ainda precisam de inspeção e captura com obras reais autorizadas.

## Permissões

A matriz descreve a política observada no código e o que a suíte HTTP sintética cobre. A classificação dos cargos e os limites por obra precisam ser conferidos com perfis operacionais autorizados. Os nomes individuais são dispensáveis no relatório.

| Contexto | Política verificada pelo código | Exercício sintético |
| --- | --- | --- |
| Gestão por nível | Níveis 1 e 5 passam pela política. Em modo gestão, o seletor abrange as obras existentes. | Nível 1 autorizado |
| Gestão e direção por cargo | O helper busca `gestor`, `gerente` ou `diretor` no cargo de sessão ou cadastrado. A comparação textual também reconhece cargos compostos. | A cobertura principal da suíte usa níveis de acesso |
| Produção sem critério de gestão | Entrada e endpoints negam acesso. As permissões de produção por pacote do Flow não estendem o acesso à Timeline. | Perfil de nível 2 sem cargo de gestão retorna 403 |
| Sessão ausente ou expirada | A entrada redireciona ao Flow. A API responde 401. | Ausência e expiração exercitadas |
| Entrega, imagem ou participante alheio ao contexto | A consulta precisa corresponder à obra autorizada e ao vínculo do recurso. | Recursos fora do contexto retornam 404 |
| Imagem exclusivamente histórica | Pode ser consultada na obra que comprova o vínculo, com escopo limitado à evidência pertinente. | Imagem histórica aceita |

O acesso a todas as obras para gestão e o reconhecimento amplo de cargos são decisões a confirmar com gestão e direção antes da publicação. A política de acesso permaneceu a do Flow.

## Datas, escrita e semântica

- Os sete endpoints passam pelo mesmo executor. O código inicia `REPEATABLE READ` com snapshot `READ ONLY`, limita o executor de dados a `SELECT` e encerra com rollback. Os helpers de autorização consultam a conexão já em snapshot. A inspeção não encontrou chamada de `ensure_schema` na Timeline. A suíte sintética verifica a recusa de escrita e o encerramento do snapshot.
- A validação de datas usa calendário e faixas de horas. Os detalhes conservam os valores registrados, e o eixo usa o dia da fonte. O fuso do Apache identifica a configuração do PHP, enquanto o significado histórico depende de cada coluna e de como a aplicação gravou os valores. O MySQL operacional ainda precisa ser conferido.
- Os dias úteis seguem o calendário de Entregas atualmente configurado no Flow. A revisão do helper confirmou a exclusão de fins de semana e a aplicação das listas fixa e móvel. A amostra de 02/04/2026 a 06/04/2026 retornou um dia útil em `Europe/Berlin`, `America/Sao_Paulo` e UTC. O resultado é gerencial. A regra contratual vigente a cada data, quando comprovável, exige a fonte do contrato.
- O cálculo usa somente limites elegíveis para duração, união, sobreposição e simultaneidade. A ausência de fechamento comprovado permanece explícita. A duração registrada em operação e pausas representa tempo decorrido no estado.

## Classificação e correções

| Prioridade | Achado | Tratamento |
| --- | --- | --- |
| P0, condição de liberação | A leitura efetiva da conta e a autorização com dados operacionais ainda não foram comprovadas. | Bloqueio documentado. Aguardar configuração do Apache e perfis autorizados. |
| P1 | Um limite final anterior ao inicial recebia o estado `closed` com duração vazia. Reproduzido com datas controladas. | Estado passa a indeterminado, com datas de origem preservadas. O Gantt e a Timeline não desenham o trecho como período confirmado. Teste cobre limites invertidos e precisão de dia. |
| P2 | Rótulos de planejamento e ausência de registros eram pouco claros no modo autenticado. O resumo ainda podia identificar a ponta errada de uma relação como ausente. | Rótulos gerenciais e mensagens sobre registros disponíveis. A indicação de ausência acompanha a ponta consultada. |

## Regressão executada na Fase 5

| Verificação | Resultado |
| --- | --- |
| Node | 14 testes aprovados, incluindo a preservação da data de fim de origem fora da barra temporal quando o intervalo é inconsistente. |
| PHP | Verificações puras e suíte de serviço aprovadas com MariaDB 10.4 e conta sintética limitada a `SELECT`. Sintaxe PHP e JavaScript conferida nos arquivos alterados. |
| HTTP | 17 verificações aprovadas no servidor isolado, incluindo a entrada autenticada, a sessão expirada e os recursos fora de escopo. |
| Chromium, demonstração | 14 verificações aprovadas, com grafo, filtros, detalhes, navegação e cenário de 60 entregas e 117 relações. |
| Chromium, modo autenticado sintético | Sete cenários aprovados, cobrindo as quatro visualizações, paginação, as referências sintéticas #116, #85 e #133 e uma obra sintética de grande volume. Nenhum erro de console nesses fluxos. |
| Movimento reduzido | Obra sintética #133 a 390 × 844, com os três nós acessíveis, sem rolagem horizontal na página e sem animações GSAP pendentes. |

## Desempenho

Os tempos HTTP, SQL, posicionamento, renderização e GSAP para obras operacionais estão pendentes. A comparação deve usar obras de diferentes tamanhos e registrar consultas por recurso, tamanho do JSON, elementos no DOM e duração das interações. Priorizar os planos da união de acontecimentos, busca de imagens históricas, agrupamento de participantes e detalhes com ciclos e tentativas em grande volume. Os números sintéticos anteriores estão em [BACKEND.md](BACKEND.md) e [INTEGRACAO.md](INTEGRACAO.md).

| Recurso sintético nesta execução | Consultas e tempo SQL | Tempo HTTP e tamanho JSON |
| --- | --- | --- |
| Overview #116 | 16 consultas em 36,62 ms | 62 ms e 50.261 B |
| Entrega #353 | 15 consultas em 10,29 ms para uma página de um item | 35 ms e 35.115 B com o limite padrão |
| Imagem #3292 | 21 consultas em 20,17 ms | 42 ms e 19.020 B |
| Overview #250, 60 entregas | 16 consultas em 16 ms | 37 ms e 315.375 B |
| Imagens #250, primeira página | 6 consultas em 6,56 ms | 23 ms e 59.039 B |
| Acontecimentos #250, primeira página | 3 consultas em 9,36 ms | 27 ms e 48.809 B |

Os tempos SQL são da execução direta do serviço e excluem o custo da autenticação HTTP. O modo demonstração renderizou 1.667 elementos de canvas no cenário de 60 entregas e 117 relações, em 66 ms de trabalho síncrono. Esses resultados descrevem apenas este ambiente local.

## Plano de implantação

1. Concluir a homologação com a conta dedicada e registrar aprovação da política de acesso. Confirmar quais segredos e permissões o PHP recebe no ambiente definitivo. O ambiente local usa encaminhamento SSH, enquanto a produção deve usar o caminho privado autorizado entre PHP e MySQL.
2. Publicar `index.php`, o template `index.html` usado pela entrada, `api/`, `backend/`, `frontend/` e `vendor/`, mantendo a estrutura de caminhos. Disponibilizar fixtures e testes somente onde o modo de demonstração estiver previsto. O acesso ao template deve ser planejado junto da publicação para preservar o uso autenticado como entrada oficial.
3. Integrar o atalho à navegação do Flow após a aprovação da gestão. Exercitar a entrada direta e a visibilidade do atalho com os perfis aprovados.
4. Após a publicação autorizada, verificar sessão, controle de escopo, uma obra recente e uma obra histórica, quatro visualizações, paginação, mensagens de falha e métricas HTTP. Monitorar latência, taxa de erros 5xx e sessões recusadas, sem registrar conteúdo de payload ou credenciais.
5. Em rollback, retirar o atalho e restaurar a versão anterior do módulo. Como a implantação não depende de alterações de dados ou schema, não há reversão de migração.

As condições de liberação são homologação operacional registrada, confirmação da autorização, resolução dos P0/P1 e aprovação posterior do deploy. Nenhuma alteração foi aplicada ao banco operacional, às regras compartilhadas do Flow ou ao ambiente de produção.
