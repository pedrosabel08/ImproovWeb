# Dispensa EF por outputs aprovados existentes

Esta revisão substitui a ordem descrita na primeira implementação de
`render-ef-identity-review.md`. A reprodução do MAX é uma decisão posterior ao
aproveitamento dos arquivos renderizados. Não houve publicação ou reprocessamento
de registros reais durante a homologação.

## Ordem efetiva

1. Exigir imagem em EF e identificar a revisão aprovada pertinente a partir das
   etapas registradas nos renders do Flow, sem usar o MAX disponível como filtro.
   Entre etapas de revisão reconhecidas, selecionar a revisão aprovada mais
   avançada; multiplicidade dentro dessa revisão continua exigindo origem inequívoca.
2. Comprovar o render e a tentativa aprovada pelo ponteiro autoritativo ou pela
   regra legada inequívoca. Nunca escolher tentativa por data. Preservar exclusão,
   aprovação, imagem e Job como vínculos obrigatórios.
3. Verificar integridade do snapshot e seu vínculo com imagem/tentativa/Job. Usar
   dele as dimensões, frames, nomes e caminhos dos outputs, elementos e padding.
   O hash do snapshot continua obrigatório; ele é diferente do hash histórico do MAX.
4. Calcular a resolução final exigida. Preservar fotomontagem e originais maiores
   que 5000 pixels. Validar nomenclatura, pasta permitida, formatos, integridade,
   frames, saída principal, elementos e dimensões reais com os validadores existentes.
5. Se os outputs aprovados atendem à resolução final, retornar imediatamente
   `RESOLUCAO_ATENDIDA`, com `scene_validation=NAO_NECESSARIA`. Não procurar,
   abrir ou calcular hash do MAX e não exigir parâmetros de reprodução da cena.
6. Se a origem é menor, verificar também eventual EF já concluído e aprovado,
   vinculado à mesma origem e à tentativa/Job comprovados, usando seus outputs
   finais diretamente. Não exigir a presença dos arquivos de baixa para essa dispensa.
7. Sem alta aproveitável, manter a proteção contra preparações, reservas e jobs
   existentes. Não duplicar uma operação em curso ou de submissão incerta.
8. Somente para nova renderização, validar os arquivos de origem e os requisitos
   de reprodução: último MAX final válido da função/revisão pertinente, caminho
   autorizado, acesso, correspondência, SHA-256 e tamanho históricos, snapshot
   completo, Max 2024 e parâmetros necessários. As validações posteriores de plano,
   permissões, aprovação humana, CSRF, fingerprint e UUID não foram flexibilizadas.

Ausência do MAX, revisão do MAX diferente, nome original diferente do nome de
destino ou falta de hash histórico não participam da decisão de dispensa. Esses
dados continuam relevantes quando há necessidade de preparar uma nova renderização.
Snapshot ausente/corrompido ou sem os dados indispensáveis dos outputs continua
impedindo a dispensa; não são inventados caminhos, frames ou dimensões.

## Efeitos da dispensa

`AutomaticEF.analyze` registra o resultado no logger técnico, inclusive quando a
dispensa inicial não exige nenhuma escrita de banco. O log contém decisão,
imagem, contexto, origem, tentativa, quantidade de arquivos e resolução exigida.

Sem histórico anterior, não cria sequer uma preparação. Com histórico, invalida
contextos antigos e registra o contexto atual como `DISPENSADO`, preservando e
transportando a auditoria, limpando flags de reprocessamento e retirando o bloqueio
da listagem. A versão da política no contexto SHA passou de 2 para 3 para que
impedimentos da política anterior não sejam reutilizados como resultado definitivo.

Solicitações automáticas anteriores, ainda sem autorização, Job ou intenção de
submissão e em estados seguros de preparação, são encerradas como `CANCELADO`.
Jobs já submetidos, autorizações e intenções de submissão não são cancelados
automaticamente. Não são criados render, tentativa, solicitação EF ou Job, nem
iniciados upload, alteração de responsável ou mudança do status da imagem.

Locks da imagem, rechecagem do contexto e índices de operação ativa permanecem.
Reprocessamentos repetidos não recriam solicitações nem o mesmo impedimento.

## Testes

Suíte padrão: **229 testes, 177 aprovados e 52 integrações opt-in ignoradas**.
Integrações executadas separadamente em MariaDB 10.4.32 exclusivo, loopback 3338,
schemas aleatórios `flow_ef_test_*`: **15 automáticas e 12 legadas aprovadas**.
Não confundir os testes ignorados da suíte padrão com as integrações executadas.
NAS/Deadline/Max são simulados nessas integrações. Schemas removidos pela suíte;
instância de testes desligada ao terminar.

| Cenário | Resultado validado |
|---|---|
| Alta válida com MAX divergente | Dispensa; nenhum acesso à cena |
| Alta válida sem hash histórico | Dispensa; hash do snapshot continua conferido |
| Alta válida sem MAX registrado/acessível | Dispensa; sem exigência de seleção humana |
| MAX de etapa anterior/posterior | Não muda a origem aprovada da alta existente |
| Snapshot sem configuração de reprodução | Dispensa se preserva dados suficientes dos outputs |
| Alta após resolução manual e mudança SHA | Dispensa; ponteiro/auditoria preservados |
| Alta incompleta ou nomenclatura divergente | Impedimento; não dispensa |
| Aprovação ausente/ambígua ou snapshot adulterado | Impedimento antes de conferir os arquivos |
| Baixa com MAX correspondente | Necessita render, com prova e configuração verificadas |
| Baixa com MAX divergente/alterado | Impedimento correspondente |
| Baixa sem hash histórico | Evidência insuficiente; não autoriza envio automático |
| Fotomontagem 9210 × 6634 | Preserva resolução original e dispensa sem MAX |
| EF concluído da mesma origem | Valida a tentativa final e os outputs finais |
| Reprocessamento com impedimento antigo | Encerra preparação e solicitação obsoletas; preserva auditoria |
| Dispensa repetida | Nenhuma nova solicitação, render, tentativa, comando Deadline ou alteração de responsável/status |

O teste de referência usa os identificadores do caso solicitado e gera 23 PNGs
válidos locais, 2813 × 5000. O classificador dispensa com origem comprovada e sem
MAX; ao remover um elemento, bloqueia com `ARQUIVOS_RENDER_INVALIDOS`.

O diagnóstico real foi repetido em transações READ ONLY, conferindo os 23 arquivos
no NAS. Retornou `RESOLUCAO_ATENDIDA`, resolução existente/exigida 2813 × 5000,
zero leituras do MAX e dados acompanhados idênticos antes/depois. Evidência JSON
privada foi salva fora da pasta pública. Nenhum ciclo mutável foi executado no caso real.

Navegador interno: login pela URL oficial HTTPS, navegação Produção → Flow Render →
Preparação EF. O registro persistido anterior permaneceu inalterado, como esperado
sem publicação/reprocessamento real. Não houve POST de negócio. Esta revisão não
altera HTML, CSS, metadata, autenticação ou controles visuais.

## Arquivos desta correção

- `Render/deadline_ef_classifier.py`: ordem de aproveitamento e reprodução.
- `Render/deadline_ef_identity.py`: revisão aprovada independente do MAX.
- `Render/deadline_ef_automatic.py`: política v3, log técnico e encerramento seguro.
- `Render/tests/test_ef_reuse.py`: regressões novas de aproveitamento.
- `Render/tests/test_ef_identity.py`: preservação das regras de MAX para baixa.
- `Render/tests/test_ef_classifier.py`: dispensa prevalece sobre preparação obsoleta.
- `Render/tests/test_ef_auto_database.py`: persistência, auditoria, ausência de efeitos e reprocessamento.
- `docs/render-ef-output-reuse.md` e `docs/render-ef-identity-review.md`: documentação.

## Publicação e reprocessamento

1. Revisar o diff desta correção separado dos trabalhos já presentes no workspace.
   Garantir que o conjunto EF anterior esteja publicado e guardar backup do código.
2. Em janela autorizada, pausar somente o serviço de integração DeadlineWorker,
   preservando os jobs da farm e evitando autorizações concorrentes durante a troca.
3. Atualizar juntos `deadline_ef_classifier.py`, `deadline_ef_identity.py` e
   `deadline_ef_automatic.py` no Windows/venv do worker existente. Se o conjunto
   anterior ainda não foi publicado, seguir também seu procedimento para PHP/JS/CSS
   e demais módulos; esta correção isolada não modifica arquivos web.
4. **Não há migration nova.** Não zerar ponteiros, editar snapshots, remover
   auditoria ou atualizar os impedimentos manualmente por SQL.
5. Reiniciar com submissão desabilitada e executar primeiro o diagnóstico somente
   leitura. Depois, em janela autorizada, usar Reprocessar na preparação existente
   ou deixar o ciclo elegível analisar a política v3. Nesta tarefa esse passo real
   não foi executado.
6. Conferir no log `RESOLUCAO_ATENDIDA`, 23 arquivos válidos no caso de referência,
   preparação `DISPENSADO`, auditoria preservada e ausência de nova solicitação/Job.
   A mensagem antiga do banco permanece até esse reprocessamento real.
7. Restaurar gradualmente a configuração operacional previamente aprovada, sem
   habilitar submissões ou ampliar entregas como parte desta homologação.

Rollback: desabilitar a automação e restaurar juntos os três módulos Python;
preservar auditoria, preparações, solicitações e jobs. Não há DDL de rollback.
