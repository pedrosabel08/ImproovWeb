# Flow Timeline

A entrada autenticada integra Timeline, Entregas, Imagens e Equipe à API PHP do Flow. Consulte o [relatório da Fase 5](HOMOLOGACAO.md) para o estado da homologação e o plano de implantação. A [integração da Fase 4](INTEGRACAO.md) descreve a configuração e o [relatório do backend](BACKEND.md) documenta o contrato de leitura e as fontes dos dados.

O modo **Demonstração** usa fixtures locais. A primeira abertura seleciona **Residencial Horizonte**, uma obra simulada que demonstra o canvas, as ramificações, a convergência e as quatro visualizações. A seleção também oferece cenários de referência.

## Executar localmente

Com o Apache do XAMPP ativo, abra a [entrada autenticada](http://localhost/ImproovWeb/FlowTimeline/index.php) ou a [Demonstração](http://localhost/ImproovWeb/FlowTimeline/index.html). A entrada autenticada exige uma sessão autorizada do Flow e a conexão configurada no ambiente do PHP. Para usar o servidor de desenvolvimento do PHP, execute a partir da raiz do repositório e abra a [Demonstração na porta 8766](http://127.0.0.1:8766/ImproovWeb/FlowTimeline/index.html).

```powershell
php -S 127.0.0.1:8766 -t ..
```

A interface usa HTML, CSS, SVG, módulos JavaScript nativos e GSAP 3.13.0 versionado localmente. No modo Demonstração, as requisições se limitam a arquivos estáticos. A identidade visual adota tipografia, convenção de temas e ícone do Flow. O tema usa a chave de armazenamento `flowTimelineTheme`.

## Cenários

| Obra | Evidência ou comportamento disponível |
| --- | --- |
| Residencial Horizonte | Dados simulados. Entregas simultâneas e parciais, alterações em alta, EF com atraso, encerramento fora de EF, replanejamentos, funções paralelas, bônus, impedimento, HOLD, retornos parciais e registro sem data. O mapa inclui convergência, autorreferência com duas ocorrências sobre uma imagem e destino ausente. |
| #116 | Nove relações do grafo homologado. A #405 converge de duas origens. A #3151 tem liberação comprovada da #293 para a #353. O vínculo atual com a #357 aparece como associação, sem conexão de liberação. A #353 exibe escopo histórico 20, atual 19, cobertura 11/19 e cinco versões. A #406 permanece parcial, com 1/11 e conclusão registrada. As participações disponíveis para a #3148 usam identificadores anonimizados. |
| #85 | Quatro das sete R00 observadas, cada uma com datas e status próprios. A #137 apresenta status agregado parcial, 18 itens atuais entregues com atraso e conclusão integral desconhecida. |
| #133 | Trajetória #343 → #397 da imagem #3292, aprovação com ajustes e encaminhamento registrados juntos, render #358633 de 4.000 × 5.000, pós-produção, entrega em 09/12/2026 e retorno aberto. O encerramento continua sem comprovação. |
| Volume e estado vazio | Cenários simulados com 10, 30 e 60 entregas, até 240 imagens, 117 relações e 180 acontecimentos. O seletor inclui uma obra sem registros. |

## Interface

- A Timeline compartilha um eixo de datas entre acontecimentos, entregas, prazos e previsões. Oferece zoom ancorado, escalas de dia a trimestre, ajuste, centralização em hoje, arraste, tela cheia e camadas de acontecimentos. A área sem data e o mapa de relações permitem explorar vínculos cuja posição cronológica é insuficiente.
- Entregas permite ordenar, filtrar, comparar seleções e abrir grafo, imagens e equipe. O painel lateral permanece sobre a mesma visualização e apresenta resumo, imagens, equipe, planejamento e histórico.
- Imagens mostra relações explícitas em grafo, estados por escopo e Gantt de intervalos disponíveis. A equipe apresenta funções, papéis e evidências, com agrupamentos e navegação até as imagens e entregas associadas.
- A busca e os filtros são compartilhados pela obra entre as visões. O indicador de filtros ativos acompanha a seleção. Os indicadores da obra conservam seu universo quando a visualização é filtrada.

## Estrutura

| Arquivo | Responsabilidade |
| --- | --- |
| `index.php`, `index.html`, `frontend/timeline.css` | Entrada autenticada, demonstração explícita, temas e layout responsivo |
| `frontend/providers.mjs`, `frontend/api-model.mjs`, `frontend/data-state.mjs`, `frontend/provider-ui.mjs` | Providers, adaptadores, cancelamento, paginação e estados de consulta |
| `fixtures/projects.mjs`, `frontend/contract.mjs` | Cenários locais, projeções compatíveis com os nomes conceituais da Fase 1 e normalização para a interface |
| `frontend/model.mjs`, `frontend/state.mjs` | Semântica temporal, indicadores, confiabilidade, travessia de relações, estado e filtros |
| `frontend/layout.mjs`, `frontend/canvas.mjs` | Posicionamento, camadas, cabeçalho temporal, marcadores, curvas e mapa de relações |
| `frontend/app.mjs`, `frontend/ui.mjs` | Entrada JavaScript, navegação e controles compartilhados |
| `frontend/details.mjs`, `frontend/analysis-views.mjs` | Painel lateral, tabelas, comparativo, trajetória individual, Gantt e equipe |
| `frontend/animations.mjs` | Sequências e microinterações GSAP |
| `vendor/`, `tests/` | GSAP local com mapa de código e testes automatizados |

## Posicionamento e animações

O layout temporal ancora cada entrega na primeira data disponível segundo uma precedência semântica. Início comprovado, liberação, recebimento, envio, conclusão registrada e datas planejadas continuam identificados individualmente. A criação fica fora dessa precedência. O algoritmo encaixa nós em linhas sem colisão, reservando o espaço dos cartões e marcadores. Ao particionar as linhas, prefere a vizinhança vertical das origens já posicionadas. Barras e marcadores usam coordenadas calculadas diretamente pelas datas, independentemente da largura do cartão. As curvas SVG representam as relações explícitas.

O mapa organiza as entregas em colunas topológicas. Um conjunto de visitados encerra os percursos mesmo com ciclos e autorreferências. Entregas sem data usam esse mesmo arranjo fora da escala temporal. Uma entrega posicionada no eixo pode aparecer como referência nessa área para manter o vínculo navegável.

Uma timeline GSAP coordena a entrada inicial. O módulo de animações controla contadores em português, transições de layout com deslocamentos `x` e `y`, desenho SVG com traço, painel e gráficos. O pan nativo atualiza a rolagem diretamente. O zoom contínuo acumula as alterações por quadro. A abertura da Timeline e a troca de obra apresentam os registros consultados em uma sequência de aproximadamente 1,2 segundo. Com movimento reduzido, os controles continuam disponíveis com atualização direta.

## Validação funcional

```powershell
node --test FlowTimeline/tests/timeline.test.mjs FlowTimeline/tests/providers.test.mjs
```

O teste de navegador `tests/browser-smoke.js` roda na página do protótipo. Em uma sessão do Chromium, avalie a expressão abaixo para executar os testes de navegação e volume. Ela altera apenas o estado da aba de teste.

```js
await eval(await (await fetch('./tests/browser-smoke.js', { cache: 'no-store' })).text())
```

O teste retorna as verificações do GSAP, grafo, autorreferência, destino ausente, painel, comparação, filtros, Gantt, agrupamentos, navegação, camadas, cenários históricos, estado vazio e busca. Também informa os tamanhos do DOM nos três cenários de volume e o tempo síncrono de renderização inicial de cada troca. Esses tempos dependem da máquina e do navegador.

| Entregas | Imagens | Relações | Acontecimentos | Elementos no canvas | Renderização síncrona observada |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 40 | 17 | 30 | 321 | 21 ms |
| 30 | 120 | 57 | 90 | 905 | 49 ms |
| 60 | 240 | 117 | 180 | 1.667 | 72 ms |

A troca para o cenário de 60 entregas terminou com zero animações pendentes no GSAP. A contagem de acontecimentos da tabela se refere aos registros da fixture. O DOM reúne os acontecimentos próximos conforme a escala.

## Validação visual

Revisão no Chromium em 1440 × 900 e 390 × 844. Foram conferidos os temas escuro e claro, a posição dos rótulos após a animação inicial, a legibilidade do painel, a contenção da rolagem horizontal no canvas e a preferência de movimento reduzido. Tela cheia, arraste e centralização de hoje foram exercitados com os controles do navegador.

## Limites dos cenários de demonstração

- As amostras homologadas têm cobertura diferente. Campos sem evidência mantêm disponibilidade explícita. A janela registrada usa as datas extremas disponíveis. A métrica simulada de segunda a sexta usa um calendário semanal simples. Duração contratual e feriados históricos precisam de validação específica.
- Confirmar a fonte, o fuso e a precisão dos horários históricos, os calendários contratuais e a regra de encerramento em alta fora de EF.
- A projeção local usa a convenção da Fase 1 e completa apenas o necessário para a demonstração. O modo autenticado usa o contrato PHP de consulta e dispõe da própria validação de paginação e evidências. [Relatório da integração](INTEGRACAO.md)
- Nas amostras históricas, a origem de divergências, o universo de itens sem trajetória comprovada e a possível duplicidade de aprovações permanecem abertos à análise. Relações, conclusões e indicadores variam de acordo com a evidência de cada cenário.
- O layout recalcula o grafo quando escala, filtros ou largura mudam. O protótipo renderiza as amostras completas no DOM. Medições em obras maiores e longas sessões devem orientar uma eventual virtualização.

Biblioteca local [GSAP 3.13.0](https://www.npmjs.com/package/gsap/v/3.13.0) e [licença GreenSock](https://gsap.com/standard-license/).
