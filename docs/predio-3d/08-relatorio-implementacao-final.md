# Prédio 3D — Relatório de implementação final

25/11/2026

## 1. Resumo executivo

O Prédio 3D e o Flow Review interno passaram a compartilhar o ciclo de aprovação de ângulos da imagem contratada. A implementação local cobre E1 a E4 e tem evidência em MariaDB isolado, PHP-CGI e navegador interno com fixture visual. A homologação do fluxo autenticado com uma obra de referência, o comparativo de desempenho e a validação operacional dos destinos de publicação permanecem pendentes. A versão está disponível para revisão e homologação isolada.

## 2. Implementação realizada

A fotografia funciona como ferramenta separada de Órbita, Caminhada e Voo. **Salvar ângulo** grava a composição, o JPEG e a miniatura no mesmo fluxo. O envio é uma ação separada e aceita rascunhos 3D e arquivos tradicionais. O aprovador revisa as prévias, sugere ou escolhe uma derivada e decide sobre a imagem. O finalizador atual pode baixar a câmera oficial para o Flow Import v0.2.

## 3. Arquitetura resultante

`historico_aprovacoes_imagens.id` identifica a proposta submetida e continua sendo a referência dos comentários. Enquadramentos preservam câmera, face de recorte, autoria, origem e versão GLB. O cabeçalho do envio usa imagem e `indice_envio`. Uma linha única por imagem indica a escolha vigente, com geração crescente quando a escolha muda ou é retirada. Escritas operacionais serializam na imagem e na tarefa de Finalização.

A decisão persiste sem depender do NAS ou do VPS. A publicação verifica a geração vigente, usa nome estável por decisão, escreve em caminho temporário e promove o arquivo após confirmar o tamanho. A fila mantém resultados por destino. Uma publicação anterior fica obsoleta quando a geração muda. Falhas no registro do evento de decisão no Flow Connect são retentadas pelo worker quando o modo de integração está habilitado.

## 4. Arquivos criados e alterados

| Área | Arquivos |
| --- | --- |
| Núcleo | `helpers/flow_review_angulo_decisao.php`, `flow_angulo_contexto.php`, `flow_angulo_revisao_especial.php`, `flow_angulo_publicacao.php` |
| Persistência e API | `MapaPavimento/api.php`, `helpers/enquadramento_3d_helper.php`, `enquadramento_3d_captura.php`, `enquadramento_3d_revisao.php` |
| Visualizador | `photo-studio.js`, `photo-studio.css`, `photo-library.js`, `photo-review.js`, `photo-comments.js`, `visualizador-glb-navegacao.js`, `empreendimento-map-bridge.js` em `MapaPavimento/predio-3d/` |
| Review interno e entradas tradicionais | `FlowReview/index.php`, `script.js`, `historico.php`, `atualizar_angulo.php`, `trocar_angulo.php`, `liberar_angulo.php`, `substituir_angulo.php`, `revisarTarefa.php`, `excluir_imagem.php`, `upload.php`, `buscar_comentarios.php`, `salvar_comentario.php`, `responder_comentario.php`, `uploadArquivos.php`, `Render/ajax.php` |
| Eventos e publicação | `FlowConnect/application/FlowReviewEventFactory.php`, `config/events/flow_review.php`, templates `angle_changed.php` e `angle_submitted.php`, worker `angle_publication_worker.php` |
| Banco e verificação | `sql/2026-11-25_fluxo_angulos.sql`, `tests/flow_angulo_integration_test.php`, `tests/flow_angulo_http_fixture.php`, fixture visual local em `output/predio-3d-qa.html` |

O trabalho continuou sobre a extração E1 e a migration 3D preexistentes. A migration de 24/11 permanece como pré-requisito. O inventário inclui os arquivos de execução deste fluxo.

## 5. Estruturas reaproveitadas

Histórico de mídia, `indice_envio`, comentários, respostas, marcações em porcentagem, histórico de aprovação, ciência, Flow Block, janela operacional, Flow Connect, composição óptica, render da captura, GD, armazenamento privado, autenticação, permissões de obra e navegação dos módulos existentes. O visualizador reutiliza o Three.js do projeto e o Thinking Orbs global.

## 6. Alterações de banco de dados

| Estrutura | Finalidade |
| --- | --- |
| `flow_angulo_escolha` | Ponteiro único por imagem e geração operacional |
| `flow_angulo_envio` | Identidade do lote, chave de repetição e uma imagem ativa por vez |
| `flow_angulo_decisao` | Auditoria, decisão por envio, origem e destino de uma troca, estado NAS/VPS e evento pendente |
| `imagem_enquadramentos_3d` | Vínculo único com histórico submetido, assinatura de gravação e arquivo/exclusão lógica |
| `historico_aprovacoes_imagens` | Novas linhas da revisão interna. Toons privados usam uma referência autenticada em `caminho_imagem` |

As flags de entrega legadas continuam em `angulos_imagens`. Capturas e toons privados usam o ponteiro interno e ficam fora desse leitor externo. Escolhas legadas múltiplas continuam consultáveis, com indicação de ambiguidade e sem promoção automática.

## 7. Migrations e instruções de aplicação

Em banco de homologação, aplicar [2026-11-24_imagem_enquadramentos_3d.sql](../../sql/2026-11-24_imagem_enquadramentos_3d.sql) e depois [2026-11-25_fluxo_angulos.sql](../../sql/2026-11-25_fluxo_angulos.sql), nessa ordem. A segunda depende das tabelas de tarefas, status, mídia e versão GLB, além dos pré-requisitos existentes de ciência e Flow Block.

O teste extrai somente os DDLs necessários do backup de 24/11, troca a collation exclusiva do MySQL 8 por equivalente disponível na fixture MariaDB e semeia dados sintéticos. As duas migrations foram reaplicadas no MariaDB 10.4.32. A compatibilidade deve ser confirmada também na versão e no DDL do destino.

## 8. Funcionalidades por etapa

| Etapa | Implementação |
| --- | --- |
| E1 | Publicação após a decisão, três transições operacionais, controle de concorrência por imagem, idempotência, ciência, histórico, bloqueios e fila de recuperação |
| E2 | Persistência conjunta de composição e mídias, biblioteca, atribuição atual, múltiplas propostas, propostas imutáveis no envio, prévias internas e abertura na versão correspondente |
| E3 | Barra fotográfica, guias, Central suspensa e expandida, galeria do aprovador, comparação estática e comentários com ponto, retângulo, círculo e desenho livre |
| E4 | Arquivamento, troca com justificativa, reabertura com matriz de R00, transferências através da tarefa existente, envio misto e exportação pelo servidor |

## 9. Testes executados

- `tests/flow_angulo_integration_test.php` e `tests/flow_angulo_http_fixture.php` com MariaDB descartável, GD, duas conexões concorrentes e PHP-CGI em sessões próprias. O teste valida explicitamente porta, endereço de loopback e datadir antes de criar o schema. O PHP-CGI usa configuração de banco explícita e o armazenamento fica fora da raiz pública. A publicação usa um adaptador simulado e o Flow Connect opera desligado nessa suíte.
- `FlowConnect/tests/run.php`, `tests/flow_review_eligibility_test.php`, `tests/photo_optics_test.mjs`, `tools/test_auth_navigation.php` e `tools/test_page_metadata.php`.
- Navegador interno em uma fixture com os módulos de fotografia do produto, cena Three.js sintética, mídia e respostas simuladas. Essa fixture não autentica no servidor compartilhado. A abertura das duas URLs oficiais alcançou o formulário real de login. O login nessa instância atualiza presença e grava atividade no banco compartilhado.
- Lint dos arquivos PHP e verificação de sintaxe JavaScript.

## 10. Resultados dos testes

50 verificações de integração passaram. Cobrem a reaplicação das migrations, captura e miniatura, repetição, transferência, revisão sem GLB, escolha única sob disputa real, avanço para R00, recuperação de VPS, geração obsoleta, troca, a matriz de reabertura, novo ciclo, escolha atômica de derivada, legado ambíguo, toon tradicional, envio misto e exportação autorizada. O teste HTTP confirmou que a troca para toon deixa de oferecer câmera.

Também passaram 184 asserções do Flow Connect, 190 verificações da navegação autenticada, 850 de metadata e 20 combinações de óptica. As verificações de elegibilidade e sintaxe passaram.

A instância descartável respondeu com cliente e servidor executados no mesmo comando elevado em loopback na porta 33987. A tentativa por named pipe na sandbox foi negada, e fora dela o pipe respondeu até a autenticação do usuário do banco. O caminho TCP no mesmo processo resolveu as condições anteriores de 10013, 10060 e encerramento prematuro do servidor. Nenhuma migration foi aplicada à base compartilhada.

## 11. Evidências visuais

A [fixture visual local](../../output/predio-3d-qa.html) reproduz a inspeção das cinco telas em navegador, a partir da origem HTTP de desenvolvimento. O roteiro abre Fotografia, combina guias, abre a Central, consulta a imagem em aprovação, expande a Central, compara e acessa comentários. Foram observadas no navegador interno as dimensões 1920 × 1080, 1366 × 768, 1180 × 820, 820 × 1180 e 390 × 844. A última rodada manteve o botão Salvar dentro da barra e evitou rolagem horizontal do documento. A barra ficou em uma linha em desktop, notebook e iPad landscape. O tema claro foi observado no perfil móvel.

O canvas manteve 1280 × 640 ao abrir a Central na amostra. A comparação mostrou 2, 3 e 4 quadros, um só candidato e retorno da tela de comentários para quatro quadros. Ocultar marcações funcionou e a rodada não apresentou erros JavaScript no console.

## 12. Comparação com os mockups

| Referência | Resultado na fixture |
| --- | --- |
| Finalizador | Câmera junto à navegação, barra inferior, guias combináveis e ações compactadas nas telas estreitas |
| Aprovador | Galeria recolhível, navegação por proposta, Central suspensa e decisão no contexto da imagem |
| Central expandida | Resumo por imagem, filtros, detalhe, histórico e seleção de candidato independente da prévia |
| Comparação | 2, 3 e 4 capturas sem distorção, ampliação e seleção exclusiva do candidato |
| Comentários | Imagem, ferramenta de marcação, painel lateral, miniaturas e controles de revisão |

A geometria e a mídia da fixture são sintéticas. A fidelidade de espaçamento, o shell autenticado, o comportamento por toque e a regressão dos outros recursos do 3D dependem de homologação com obra representativa.

## 13. Resultados de desempenho

A comparação e os comentários recuperam imagens estáticas. O carregamento histórico de GLB ocorre quando o usuário pede restauração em outra versão. A fixture mediu o tamanho do canvas ao alternar o painel, sem resize.

Os valores históricos em [Fotografia 3D](../fotografia-3d-relatorio-tecnico.md) pertencem à versão anterior. Faltam medições comparáveis de carregamento do modelo, tempo até interação, restauração, salvamento, FPS, p95 de frame, memória e tráfego com uma obra de referência.

## 14. Matriz dos critérios de aceitação

| Critério | Evidência e estado |
| --- | --- |
| CA01 | Parcial. Barra, guias, canvas e dimensões verificados na fixture. Caminhada/Voo reais, sol, PDF, mapa, medição e navegação autenticada aguardam regressão. |
| CA02 | Parcial. Salvamento, falha de JPEG, atomicidade observável, miniatura e repetição no banco/CGI. Biblioteca, edição de sessão concorrente e falha real de disco aguardam rodada completa. |
| CA03 | Parcial. Lote numerado, prévia interna, escolha direta de derivada com linhagem, rascunhos durante revisão e segundo envio bloqueado no banco. Galeria na fixture. Falta o ensaio autenticado no navegador. |
| CA04 | Parcial. Central, comparação de 2/3/4, candidato, anotação em mídia e retorno verificados na fixture. Escrita de comentários, resposta, anexos e zoom em ambiente autenticado aguardam ensaio integrado. |
| CA05 | Parcial. Transições, disputa, arquivamento e retentativas verificadas com fixture. Integrações reais, ciência/bloqueios com dados representativos e regressão externa completa pendentes. |
| CA06 | Parcial. Troca R00, transferência, reabertura, bloqueios em fila/execução, pós ativa, entrega e R01 verificados. Também passaram as restrições para render e pós concluídos. Falta validar a matriz em dados de referência e a restauração com GLB histórico presente ou ausente. |
| CA07 | Parcial. Sessão, CSRF, obra e atribuição verificados no CGI e MariaDB. Faltam perfis reais completos, endpoints históricos e mídias auxiliares. |
| CA08 | Parcial. Contrato JSON, exportação e escolha misturada verificados. A validação prática no Max foi dispensada pelo usuário para esta entrega. Regressão externa e benchmark pendentes. |

RN01–RN04 têm testes na operação compartilhada. RN05 teve versão persistida e submissão de duas versões verificadas em banco. RN06 teve atribuição revalidada após mudança de colaborador. RN07 está implementada no backend e na Central, com jornada completa de compartilhamento pendente. RN08 teve verificação do JSON entregue pela API, inclusive retirada de download ao trocar para toon.

## 15. Limitações e pendências reais

- Provar a jornada autenticada ponta a ponta no navegador em um host local ligado a banco, sessões, mídia e integrações isolados. Nas duas URLs oficiais atuais, o login registra atividade em produção.
- Confirmar o contrato operacional de entrega efetivada, render/pós concluídos, dependências de arquivos e a matriz completa de perfis. A edição de R00 exige status compatível e restringe render e pós ainda sem semântica homologada. O sinal de planejamento está no histórico de revisão e no evento de troca/reabertura.
- Validar a publicação com os adaptadores de NAS/VPS e Flow Connect em homologação. O teste com adaptador falso cobre retomada, destinos e obsolescência.
- O usuário dispensou a validação prática no 3ds Max. A tentativa de inicializar o Max Batch foi encerrada sem resultado de importação. A verificação desta entrega cobre o JSON real da API e a leitura do script. O Flow Import v0.2 lê `local`, `focal` e `aspect`, converte eixos, multiplica a posição por 100 e cria Corona Camera sem alvo. O código do importador deixa de fora os campos de sol e correção vertical.
- Executar benchmark representativo e regressão do Flow Review externo e do processo tradicional completo. A verificação isolada mostrou que a escolha privada não cria registro no leitor legado por imagem.
- Os testes antigos de fotografia referem-se à aprovação local e à ação manual de captura da implementação anterior. Os resultados históricos deles não são evidência para este ciclo.

## 16. Procedimento de implantação

1. Montar ambiente de homologação com serviços simulados e configurar a raiz privada, GD, autenticação e revisão interna.
2. Confirmar o DDL e versão do banco, guardar backup e ensaiar as migrations em cópia.
3. Publicar o código e as migrations como conjunto para os escritores de ângulo, com invalidação de cache dos assets. Agendar o worker CLI `FlowConnect/workers/angle_publication_worker.php` no mesmo mecanismo operacional dos workers do Flow Connect.
4. Validar permissões, entregas, publicação, histórico, eventos, regressões e desempenho em homologação antes da ativação. Produção exige autorização própria.

## 17. Procedimento de reversão

Suspender novas decisões e envios durante a reversão. Parar o worker e preservar schema, históricos, pendências e mídia privada. Se já houver envios 3D aceitos, manter o adaptador interno que permite consultá-los e tratar decisões pendentes. Avaliar separadamente a reconciliação de escolhas feitas após o corte antes de reativar escritores preexistentes. A reversão deve manter os IDs das propostas e comentários.

## 18. Recomendação de prontidão para produção

Encaminhar o código para homologação isolada. A liberação de produção fica condicionada à jornada autenticada, à regressão tradicional e externa, à matriz completa de RN04, à prova dos destinos de publicação e às medições comparáveis.
