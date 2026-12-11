# Flow Timeline · Fase 4

As quatro visualizações foram integradas à API PHP e exercitadas contra MariaDB sintético. A homologação do schema, dos dados e do desempenho no MySQL operacional está pendente. Na verificação local de 10/12/2026, a porta 13306 estava sem listener e as cinco variáveis da conta dedicada de leitura estavam ausentes.

## Ambiente e acesso

Com o Apache do XAMPP ativo e sessão autorizada no Flow, acesse [Flow Timeline](http://localhost/ImproovWeb/FlowTimeline/index.php). O endereço aceita a [seleção direta de obra](http://localhost/ImproovWeb/FlowTimeline/index.php?obra_id=116), validada pela API. A [Demonstração](http://localhost/ImproovWeb/FlowTimeline/index.html) carrega apenas as fixtures versionadas e é identificada na interface.

Configure o ambiente do PHP usando a conta autorizada `flow_readonly@localhost`, com `SELECT` e `SHOW VIEW`, e restabeleça o encaminhamento local autorizado pela porta 13306 quando aplicável. O módulo usa `FLOW_TIMELINE_DB_HOST`, `FLOW_TIMELINE_DB_PORT`, `FLOW_TIMELINE_DB_USERNAME`, `FLOW_TIMELINE_DB_PASSWORD` e `FLOW_TIMELINE_DB_DATABASE`. A configuração detalhada está no [relatório do backend](BACKEND.md).

`index.php` usa a sessão do Flow e a política de gestão compartilhada com os endpoints. Valem os níveis 1 e 5 e o reconhecimento de cargos de gestão pelo helper existente. A API aplica a política e verifica se o recurso pertence à obra consultada, inclusive ao consultar participantes. O universo de obras para a gestão segue o comportamento da Fase 3. Antes da liberação, confirmar com o responsável pelo produto se esse universo deve abranger todas as obras e quais cargos devem ter acesso.

## Carregamento, paginação e filtros

O `ApiProvider` valida a versão `1.0`, o envelope `data` e o escopo da obra. O adaptador converte IDs para o formato da interface e preserva disponibilidade, confiança, evidências e referências de navegação. Os indicadores globais vêm do overview. O eixo usa a parte de calendário de cada data e o detalhe conserva o valor registrado. O `FixtureProvider` entrega dados compatíveis com a apresentação e é carregado apenas pela entrada demonstrativa. Uma falha no modo autenticado permanece um erro da consulta, com nova tentativa para falhas transitórias.

| Recurso | Uso na interface |
| --- | --- |
| `obras.php` | Seletor paginado, com nome, código, ID e status da obra. |
| `overview.php` | Abertura e troca de obra, indicadores, marcos, entregas, alertas, grafo e resumo dos acontecimentos. As coordenadas são calculadas pela interface. |
| `entrega.php` | Detalhes sob demanda no painel lateral, com itens atuais paginados, vínculos históricos, equipe, planejamento, impedimentos e evidências. |
| `imagens.php` | Lista paginada, com escopo atual ou histórico e filtros aplicados no servidor. |
| `imagem.php` | Trajetória comprovada, papéis, estados independentes, funções, Gantt, aprovações, renders, pós-produção e retornos. |
| `participantes.php` | Lista paginada, busca e agrupamento por colaborador, função, entrega, imagem ou papel. |
| `acontecimentos.php` | Consulta paginada da obra, uma entrega ou uma imagem. O histórico da obra pode ampliar o resumo inicial de até 100 acontecimentos. |

O estado de dados é isolado por obra. Ao trocar de obra, o cliente cancela as consultas da anterior e invalida suas respostas, seleções e páginas. Alterações de consulta reiniciam o respectivo cursor. Entregas e conexões admitem filtragem local sobre o conjunto completo do overview. Quando um filtro do grafo depende de imagens, equipe ou acontecimentos, os resultados necessários são buscados por páginas no servidor. As listas de Imagens, Equipe e Histórico carregam a próxima página sob demanda e exibem a quantidade carregada. A busca em Equipe e Acontecimentos e os filtros de imagem e função em Imagens foram acrescentados aos parâmetros aceitos pela API.

As animações GSAP desenham as conexões após o posicionamento e coordenam a entrada dos registros ao abrir ou trocar de obra. A navegação e as consultas de detalhe usam transições curtas. A preferência por movimento reduzido mantém o estado final e os controles disponíveis.

## Arquivos da Fase 4

| Alteração | Arquivos |
| --- | --- |
| Novos | `index.php`, `frontend/providers.mjs`, `frontend/api-model.mjs`, `frontend/data-state.mjs`, `frontend/provider-ui.mjs`, `tests/providers.test.mjs`, `tests/browser-live.js`, `INTEGRACAO.md` |
| Interface | `index.html`, `frontend/app.mjs`, `frontend/model.mjs`, `frontend/state.mjs`, `frontend/canvas.mjs`, `frontend/details.mjs`, `frontend/analysis-views.mjs`, `frontend/ui.mjs`, `frontend/timeline.css` |
| Backend | `backend/Http.php`, `backend/ApiContract.php`, `backend/Timeline.php`, `backend/HistoryRepository.php` |
| Validação e documentação | `tests/http.php`, `README.md`, `BACKEND.md` |

## Validação sintética

```powershell
node --test FlowTimeline/tests/timeline.test.mjs FlowTimeline/tests/providers.test.mjs
php FlowTimeline/tests/backend.php
php -d 'session.save_path=<diretorio-descartavel>' FlowTimeline/tests/http.php
```

O teste HTTP exige o servidor isolado na porta 8877 e usa o mesmo `session.save_path` temporário do servidor, com nome começando por `flowtimeline-test-sessions-`. O teste de navegador integrado parte da entrada autenticada com a obra sintética #116. Execute a expressão abaixo em uma aba de teste. Para a demonstração, abra `index.html` e use `browser-smoke.js`.

```js
(async () => eval(await (await fetch('./tests/browser-live.js', { cache: 'no-store' })).text()))()
```

| Verificação | Resultado |
| --- | --- |
| Node | 14 testes, incluindo adaptação do contrato, campos desconhecidos, datas, cursores, rejeição de escopo incorreto e descarte de resposta atrasada. |
| PHP | Suíte de serviço aprovada com conta `SELECT`, incluindo escopo, evidências, plano SQL sintético e encerramento do snapshot. |
| HTTP | 17 verificações de autorização, expiração de sessão, escopo, parâmetros, método, imagem histórica e entrada autenticada. |
| Chromium autenticado | Sete cenários cobrindo as quatro visões, filtros, comparação, detalhes, paginação, navegação contextual e troca rápida de obras. Também foram conferidos zoom, arraste, tela cheia, temas, movimento reduzido em 390 × 844 e recuperação após falha de rede, com a interface vazia até a tentativa bem-sucedida. |
| Chromium demonstração | 14 verificações, incluindo grafo, vínculos, planejamento, Gantt, remoção do player e cenários de volume. |

| Obra sintética | Evidência conferida |
| --- | --- |
| #116 | Bifurcações, convergência em #405, autorreferência, destino ausente, painel de #353, histórico, divergência de escopo da imagem #3151, equipe e comparação entre #353 e #368. |
| #85 | Entregas R00 independentes. A fixture também cobre data inválida e divergência agregada em #137 nos testes de backend. |
| #133 | Imagem #3292, trajetória #343 → #397, Gantt, render com tentativa de 4.000 × 5.000 e estados de retorno e encerramento apresentados separadamente. |
| #250 | 60 entregas, 1.200 imagens e 1.200 acontecimentos. Foram exercitadas as duas primeiras páginas de imagens e acontecimentos, com 50 registros por página, e a busca com resultado vazio. |

## Desempenho observado

Uma execução do Chromium em loopback registrou as durações e tamanhos JSON abaixo. A abertura direta em Timeline fez duas requisições à API (`obras.php` e `overview.php`), e os detalhes foram solicitados pela navegação. Uma troca rápida cancelou a consulta anterior de overview em 3 ms, com 0 bytes recebidos. Os tempos SQL e números de consultas da instância sintética estão no [relatório do backend](BACKEND.md).

| Recurso | Tempo HTTP | JSON decodificado |
| --- | ---: | ---: |
| Seletor, primeira página | 17 ms | 2.324 B |
| Overview #116 | 48 ms | 50.261 B |
| Entrega #353 | 32 ms | 35.115 B |
| Imagem #3292 | 33 ms | 19.020 B |
| Equipe #116 | 30 ms | 5.697 B |
| Overview #250 | 35 ms | 315.375 B |
| Imagens #250, páginas 1 e 2 | 22 ms e 36 ms | 59.039 B e 59.049 B |
| Acontecimentos #250, páginas 1 e 2 | 25 ms e 26 ms | 48.809 B por página |

Em uma medição separada por quadros do navegador, o canvas de #250 tinha 606 elementos para 60 entregas, sem conexões nessa fixture. O primeiro quadro com os nós ocorreu 43 ms após a troca e o maior intervalo entre quadros observado foi 25 ms. Em #116, com seis conexões, o primeiro quadro com os nós ocorreu em 41 ms e o desenho SVG terminou cerca de 1,13 s depois. O cenário de demonstração com 60 entregas e 117 relações levou 61 ms para renderização síncrona, com 1.667 elementos no canvas. São amostras locais de chaves de volume e relacionamento diferentes.

## Homologação operacional pendente

- Conferir o schema MySQL, seus dados legados e os sete endpoints com a conexão autorizada de leitura, incluindo obras #116, #85 e #133, uma obra recente, uma concluída, uma antiga e uma de grande volume.
- Medir as consultas e a renderização com dados operacionais. A listagem de imagens consulta o escopo histórico, o histórico une múltiplas fontes e a equipe agrega participações. Versões, ciclos e tentativas de uma imagem são consultados em conjunto. O grafo conserva as entregas e as relações do overview em memória.
- Confirmar a política de acesso com a gestão e registrar as evidências visuais da homologação operacional. As verificações e capturas desta entrega correspondem à base sintética.
