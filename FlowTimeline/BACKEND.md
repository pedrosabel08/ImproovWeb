# Flow Timeline — Fase 3

A API PHP disponibiliza a visão geral e os detalhes das quatro visualizações. O trabalho foi exercitado em MariaDB local com fixtures sintéticas, conta limitada a `SELECT` e sessões PHP isoladas. A interface carrega os recursos de forma incremental a partir dos contratos abaixo. [Integração da Fase 4](INTEGRACAO.md)

## Execução por subfase

| Subfase | Implementação | Validação |
| --- | --- | --- |
| 3.1 | Sessão do Flow, política de gestão, snapshot somente leitura, erros, proveniência e disponibilidade | HTTP local, privilégios da conta e encerramento da transação |
| 3.2 | Seletor, contexto da obra, entregas individuais e grafo de liberações | Bifurcação, convergência, autorreferência, destino ausente, identidade desconhecida e divergências em fixture |
| 3.3 | Acontecimentos por cursor, ciclos, pausas, impedimentos e avaliação externa | Filtros, empates no cursor, precisão de dia, agrupamento macro e limites de página |
| 3.4 | Detalhamento, contagem de unidades, P00 e versões de planejamento | Item reaberto, entrega parcial, mudança de prazo e mudança de responsável em fixture |
| 3.5 | Listagem e trajetória de imagens, revisões, renders, funções e papéis comprováveis | Imagem exclusiva do histórico, tentativa com dimensões, retorno aberto e duplicidade de aprovação em fixture |
| 3.6 | Indicadores, janelas, união, interseção, simultaneidade e cobertura | Casos temporais determinísticos, volumes sintéticos e plano SQL representativo |

As limitações de fonte abaixo continuam aplicáveis. Os cenários operacionais aguardam uma conexão autorizada de leitura.

## Arquivos

| Caminho | Função |
| --- | --- |
| `api/*.php` | Entradas GET, uma por recurso |
| `backend/Http.php`, `backend/ReadDatabase.php`, `backend/bootstrap.php` | Sessão, autorização, conexão, snapshot, erros e composição |
| `backend/Repository.php`, `backend/DetailRepository.php`, `backend/HistoryRepository.php` | Projeções SQL, vínculos, planejamento, paginação e fontes históricas |
| `backend/Timeline.php`, `backend/Delivery.php`, `backend/People.php` | Composição das respostas, grafo, entrega, equipe e intervalos |
| `backend/Contract.php`, `backend/ApiContract.php` | Tipos de valor, datas, intervalos, filtros, cursores e evidências |
| `tests/backend.php`, `tests/http.php`, `tests/synthetic.sql` | Testes determinísticos, autorização HTTP e dados sintéticos |

## Endpoints e parâmetros

Todos ficam em `FlowTimeline/api/`. Identificadores são inteiros positivos. Datas de filtro usam `AAAA-MM-DD`, com início e fim inclusivos. `limit` tem padrão 50 e máximo 200. Cada requisição tem seu próprio snapshot.

| Endpoint | Parâmetros obrigatórios | Filtros e paginação |
| --- | --- | --- |
| `obras.php` | — | `q` por nome, código ou ID, `status` armazenado (0, 1 ou 2), `cursor`, `limit`. Ordem por ID. |
| `overview.php` | `obra_id` | Entregas e conexões completas no contexto consultado, com até 100 acontecimentos macro sinalizados como resumo. |
| `entrega.php` | `obra_id`, `entrega_id` | `cursor`, `limit` em `data.current_items.page`. |
| `imagens.php` | `obra_id` | `q`, `categoria`, `etapa`, `bonus` (0 ou 1), `entrega_id`, `imagem_id`, `colaborador_id`, `funcao_id`, `cursor`, `limit`. |
| `imagem.php` | `obra_id`, `imagem_id` | Trajetória, fontes consultadas e primeira página de acontecimentos. |
| `participantes.php` | `obra_id` | `q`, `entrega_id`, `imagem_id`, `funcao_id`, `colaborador_id`, `papel`, `inicio`, `fim`, `agrupar`, `cursor`, `limit`. |
| `acontecimentos.php` | `obra_id` | `q`, `categoria`, `inicio`, `fim`, `entrega_id`, `imagem_id`, `funcao_id`, `natureza` (`occurred`, `planned`, `unknown`), `autor_id`, `cursor`, `limit`. |

Obras e imagens usam o último ID como cursor. Participantes e itens de entrega usam o ID do último registro no conjunto ordenado. Acontecimentos usam cursor opaco vinculado à obra e aos filtros. A ordenação usa data e precisão disponíveis, fonte e ID. Empates de ordenação permanecem registros independentes. `agrupar` aceita `collaborator_id`, `function_id`, `delivery_id`, `image_id` e `role`.

### Contrato JSON

O exemplo é um recorte de `entrega.php?obra_id=116&entrega_id=353` com a fixture sintética. A API retorna também `schema_version`, `filters_applied`, `navigation_context`, `related_ids`, `coverage`, `quality_alerts` e `page`. As coleções incluem `availability`, `loaded`, `complete` e `items`.

```json
{
  "schema_version": "1.0",
  "scope": { "obra_id": 116 },
  "data": {
    "delivery": {
      "id": 353,
      "stage": "R01",
      "type": "PADRAO",
      "status": { "availability": "available", "value": "Parcial", "confidence": "confirmed", "source": "entregas" },
      "current_progress": {
        "availability": "available",
        "value": { "delivered": 1, "pending": 1, "other": 0, "total": 2 },
        "confidence": "derived",
        "source": "entregas_itens"
      },
      "evidence_refs": ["entregas:353"]
    }
  },
  "evidence": {
    "entregas:353": { "id": "entregas:353", "source": "entregas", "record_id": "353", "scope": { "obra_id": 116 } }
  }
}
```

Uma observação tem `snapshot.observed_at` em UTC e `snapshot.consistency` igual a `request_read_only_snapshot`. O fuso das datas históricas permanece `null`. Os estados de disponibilidade são `available`, `unknown`, `not_applicable` e `not_loaded`. A confiança usa `confirmed`, `derived`, `partial` e `divergent` quando aplicáveis. Uma coleção consultada e vazia tem estado `available`. Em coleções indisponíveis, interprete `items` junto com `availability`. Uma falha interna responde com mensagem genérica e código 500. O bootstrap já existente produz o erro `AUTH_REQUIRED` quando a sessão expira. As demais falhas usam `error.status` e `error.message`. As respostas usam `Cache-Control: no-store`.

## Autorização e leitura

A API exige a sessão PHP do Flow, `logado` e um usuário identificado. Reutiliza `improov_usuario_eh_gestor_sidebar()` e `improov_usuario_pode_acessar_obra()`. Na política atual, gestão abrange níveis 1 e 5 e cargos de gestor, gerente ou diretor conforme o helper. O contexto de gestão autoriza todas as obras existentes. O seletor aplica esse mesmo contexto. Recursos de outra obra e referências sem comprovação retornam 404. Uma imagem exclusivamente histórica é elegível por associação a item ou por liberação explícita. Quando sua ficha atual pertence a outra obra, a resposta histórica fica limitada à referência e às evidências do escopo consultado.

A conexão usa somente as variáveis `FLOW_TIMELINE_DB_HOST`, `FLOW_TIMELINE_DB_PORT`, `FLOW_TIMELINE_DB_USERNAME`, `FLOW_TIMELINE_DB_PASSWORD` e `FLOW_TIMELINE_DB_DATABASE`. Configure uma conta com `SELECT` nas fontes necessárias. Cada requisição inicia `REPEATABLE READ` com snapshot consistente e transação `READ ONLY`. O executor aceita projeções `SELECT` parametrizadas, encerra por rollback em `finally` e fecha a sessão do banco. Os helpers de autorização consultam o banco dentro do snapshot. O helper de calendário usado nos indicadores executa apenas cálculo. O carregamento de esquema consulta `INFORMATION_SCHEMA.COLUMNS`.

## Fontes e semântica

- `obra`, `obra_pacote`, `imagens_cliente_obra`, `entregas`, `status_imagem`, `entregas_itens` e `entregas_p00_versoes` fornecem contexto atual, prazos registrados, status e unidades. P00 usa versões. Status de item determina o progresso atual. A primeira data registrada permanece visível após reabertura.
- `pre_alt_lotes`, `pre_alt_itens` e `pre_alt_liberacao_itens` sustentam as conexões. O agrupamento usa obra, origem, destino e resultado. Contagem de ocorrências e contagem de imagens distintas são independentes. Destinos ausentes retêm o ID comprovado. Destinos sem identidade ficam no acontecimento. Uma imagem compartilhada entre entregas permanece apenas uma associação.
- `entrega_planejamento_producao`, `entrega_planejamento_versao`, `entrega_planejamento_item` e `entrega_planejamento_funcao` fornecem versões, funções, datas, confirmação, autor e motivo codificado. O comparativo registra inclusões, exclusões e mudanças nos itens de versões consecutivas. Data de confirmação e previsão são campos separados.
- `acompanhamento_email`, `arquivos`, `eventos_obra`, `feed_atualizacoes`, liberações, versões, reviews, impedimentos e pausas compõem a trilha. Um arquivo com vínculo direto é representado pelo seu próprio registro. Títulos genéricos preservam o tipo e a proveniência sem retornar corpo de email, ata, comentário livre ou caminho privado. Eventos calendários e lançamentos cuja natureza não foi estabelecida usam `unknown`.
- `janela_operacional_ciclo` e seus itens registram janela, vínculo direto com a entrega quando disponível, responsabilidade original e responsabilidade do ciclo. Pausas são intervalos separados. `flow_issue` e `flow_issue_ciclo` mantêm abertura, resolução, confirmação e sucessão de ciclos. O detalhe de entrega limita impedimentos ao vínculo explícito pela pausa de ciclo. O Gantt de avaliação externa usa `review_batch_items` e conserva os extremos registrados por imagem.
- `funcao_imagem`, `historico_aprovacoes` e `log_alteracoes` mantêm funções atuais, transições e atores comprovados no contexto da imagem. Coincidências em tarefa, data, estados, autor e responsável geram alerta de possível duplicidade. Registros coincidentes continuam consultáveis individualmente.
- `render_alta`, `render_tentativas`, `render_job_snapshots`, `render_ef_preparacoes` e `pos_producao` fornecem os dados técnicos disponíveis. A resolução usa dimensões do snapshot da tentativa e do job correspondente. As quatro dimensões de conclusão têm escopo explícito. A abertura da avaliação e a entrega registrada têm interpretação própria. O encerramento permanece `unproven`.

## Indicadores e limites

A visão geral retorna contagens por etapa e status, escopo atual, bônus, imagens e entregas com registro de envio, planejamento, impedimentos, liberações, conexões, divergências e participações observadas no planejamento e nos ciclos. O máximo de simultaneidade usa ciclos fechados com vínculo direto, unindo primeiro a janela de cada entrega. O período é a janela dos marcos registrados disponíveis. Dias úteis usam a regra atual de feriados do Flow como cálculo gerencial. A data contratual originalmente vigente depende de evidência histórica adicional.

No detalhe, a diferença em dias entre primeiro envio e prazo registrado, baseline ou previsão é publicada por referencial. O backend calcula duração acumulada, união e interseção com pausas em intervalos fechados elegíveis. Resultados de ciclos abertos ou sem extremos permanecem desconhecidos. A janela de estados registra tempo decorrido. Esforço produtivo, cumprimento de prazo individual, última entrega confirmada em fontes que preservam apenas a primeira data e encerramento integral permanecem sem base suficiente.

A API distingue responsável planejado, original, de ciclo, atual e participante em aprovação. Os papéis de executor e responsável pela conclusão permanecem sem classificação onde o registro identifica apenas atribuição ou o autor de uma transição. O histórico de uma tarefa reutilizada fica no contexto da imagem se a entrega da transição não puder ser vinculada. A regra comercial de encerramento em alta e as particularidades de modalidades além de PADRAO e P00 requerem validação específica. Contratos/adendos, criação histórica de obra, inclusão de bônus, material complementar, retomada e resolução confirmada só podem ganhar marcos próprios quando a fonte registrar esses atos com semântica comprovada.

A paginação de participantes envolve uma projeção por obra e agregação em PHP após restrição de escopo. Detalhes de versões, ciclos e tentativas de uma única imagem ainda são conjuntos completos. A consulta de acontecimentos aplica restrições e cursor em SQL sobre a união das fontes. Para produção, medir a materialização da união, a consulta de escopo histórico na listagem de imagens e os conjuntos de equipe de obras maiores. Os planos sintéticos da agregação de itens usaram os índices `obra_id` e `entrega_id` por referência.

## Validação e desempenho

As credenciais dedicadas estavam ausentes. A confirmação das obras reais #116, #85 e #133, dos demais cenários operacionais e de seus planos de execução ficou pendente por falta da conexão autorizada. Os IDs usados nas fixtures são marcadores de cenário, e os valores abaixo descrevem a execução sintética.

| Cenário | Resultado sintético |
| --- | --- |
| #116 | R00 #293 bifurca para #353 e #368. As duas R01 convergem em #405. Existe autorreferência em #353 e destino ausente #355. Para #3151, a conexão #293 → #353 registra duas liberações e uma imagem distinta ausente do escopo atual. |
| #85 | R00 independentes, data inválida na obra, divergência entre status agregado de #137 e seus itens, além de P00 com progresso por versão. |
| #133 | #343 → #397, aprovação #26048, render #358633, tentativa #4955 com 4.000 × 5.000, pós-produção #115283 e review #292 aberto. Encerramento sem comprovação. |
| Outros | Obra vazia, ciclo com pausa, revisão de planejamento com mudança de responsável, imagem histórica, obra com 60 entregas, 1.200 imagens e 1.200 acontecimentos. |

As verificações HTTP distinguiram 401 sem sessão ou com sessão expirada, 403 para perfil fora da política, 404 para entidade fora de escopo, 400 para parâmetro inválido e 405 para método não aceito. Também verificaram sucesso com gestão e imagem legítima do histórico. A suíte SQL confirmou as concessões da conta de teste, a rejeição de operação de escrita no executor e a limpeza do snapshot ao sair com exceção. Passaram oito testes Node e 14 verificações no Chromium para o protótipo com fixtures.

As medições abaixo são amostras locais da camada de serviço em MariaDB, sem latência HTTP e sem as consultas de autenticação. O tempo SQL inclui preparação e leitura pelo driver. O tempo total inclui transformação e snapshot. Os valores variam entre execuções.

| Recurso sintético | SELECTs | SQL ms | Serviço ms | JSON aproximado |
| --- | ---: | ---: | ---: | ---: |
| Obras, limite 1 | 1 | 0,55 | 1,04 | 0,8 KB |
| Overview, obra A | 16 | 18,11 | 23,36 | 50 KB |
| Entrega #353, limite 1 | 15 | 12,14 | 13,35 | 35 KB |
| Imagem #3292 | 21 | 25,50 | 26,90 | 19 KB |
| Imagens de #353 | 10 | 9,15 | 9,92 | 6,7 KB |
| Participantes, obra A | 6 | 7,79 | 8,44 | 9 KB |
| Acontecimentos de aprovação, limite 1 | 3 | 7,26 | 7,88 | 2,1 KB |
| Overview, obra de volume | 16 | 20,33 | 23,95 | 316 KB |
| Imagens, obra de volume, primeira página | 6 | 8,72 | 9,55 | 59 KB |
| Acontecimentos, obra de volume, primeira página | 3 | 10,50 | 11,53 | 49 KB |

## Execução local e Fase 4

Com a conexão configurada no ambiente do PHP e a sessão normal do Flow, sirva o projeto pelo Apache local ou pelo servidor PHP documentado no README. A chamada autenticada de overview usa `GET /ImproovWeb/FlowTimeline/api/overview.php?obra_id=116`. A API não configura túnel por conta própria. O script `tests/synthetic.sql` é para uma instância descartável de MariaDB e cria uma base exclusiva de testes. Carregue a fixture apenas nessa instância, conceda `SELECT` à conta de teste e configure as cinco variáveis acima. Execute `php FlowTimeline/tests/backend.php` a partir da raiz do projeto. Sem variáveis, o mesmo script executa as verificações puras. O teste `tests/http.php` usa servidor isolado na porta 8877 e um `session.save_path` temporário cujo nome começa com `flowtimeline-test-sessions-`. Use o mesmo diretório no servidor e no PHP CLI usado pelo teste. Os testes do protótipo estão descritos no README.

O adaptador da Fase 4 consome `response.data`, preserva a disponibilidade das coleções e usa a parte de calendário das datas para posicionamento. A precisão histórica e a proveniência permanecem disponíveis nos detalhes. A interface mantém os cursores por recurso e agrupa os registros de equipe de acordo com o contexto escolhido. [Integração da Fase 4](INTEGRACAO.md)
