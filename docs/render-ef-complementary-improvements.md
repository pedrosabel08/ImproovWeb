# Render EF — melhorias complementares

Implementação local de 03/12/2026. Não foram publicados arquivos, aplicadas migrations em produção, alteradas permissões do NAS, reiniciados serviços reais, corrigidos registros históricos ou submetidos jobs reais.

## 1. Funcionalidades implementadas

- MAX efetivamente selecionado para a submissão é enviado automaticamente pelo DeadlineWorker ao endpoint de upload existente. Recebimento na VPS não representa conclusão do armazenamento.
- Novas submissões automáticas mantêm Flow no render e atribuem Flow à função Alteração EF, respeitando atividade anterior, ciclo operacional e planejamento.
- Aprovação EF é técnica: exige aprovação anterior comprovada e não solicita novamente a origem da aprovação do cliente. R00/R01 e demais revisões conservam sua política.

## 2. Arquivos criados e modificados

Novos:

- `Render/deadline_ef_complements.py`: recibo transacional das operações posteriores à submissão.
- `Render/deadline_ef_upload.py`: envio HTTPS por streaming dentro do processo DeadlineWorker.
- `Render/render_ef_approval.php`: validação de aprovação anterior e auditoria técnica.
- `helpers/render_ef_complementos_helper.php`: processamento pelo worker de upload existente.
- `helpers/render_ef_upload_intake.php`: recebimento autenticado no endpoint existente.
- `sql/2026-12-03_render_ef_complementos.sql`: persistência dos complementos.
- `Render/tests/test_ef_upload.py`, `Render/tests/ef_complementos_storage.php`, `Render/tests/ef_complementos_database.php`.
- Este relatório.

Modificados:

- `Render/deadline_repository.py`, `Render/deadline_render_ef.py`, `Render/deadline_worker.py`.
- `upload_enqueue.php`, `scripts/upload_worker.php`.
- `Render/ajax.php`, `Render/deadline_flow.php`, `Render/reference-review.js`, `Render/script.js`.
- `.env.example`.
- Fixtures de `Render/tests/test_ef_auto_database.py`, `test_ef_recovery_transaction.py` e `test_approval_transaction.py`: migration nova, verificação do recibo e senha opcional exclusivamente do banco descartável.

## 3. Diagnóstico da arquitetura atual

`upload_enqueue.php` recebe o multipart, mantém arquivos em `uploads/staging` e publica envelopes JSON. `scripts/upload_worker.php` faz claim por rename, retoma envelopes em processamento e envia via phpseclib/SFTP. A conclusão utiliza `arquivo_log` e `mark_funcao_upload_quitado()`. Existem diretórios `uploads/sent` e `uploads/failed` e o serviço de reprocessamento existente.

Inspeção somente leitura da VPS confirmou:

| Item | Resultado observado |
|---|---|
| Diretório do projeto | `/home/improov/web/improov.com.br/public_html/flow/ImproovWeb` |
| `upload_worker.service` | ativo; usuário/grupo `improov`; `/usr/bin/php scripts/upload_worker.php --daemon` |
| `improov-retry-uploads.service` | ativo; usuário `www-data`; `scripts/retry_failed_uploads.php --daemon --sleep=60` |
| PHP-FPM do domínio | usuário/grupo `improov` |
| `uploads/staging` | proprietário `improov:improov`, modo existente 777; não alterado |
| SFTP da conta existente | autenticação bem-sucedida; `/mnt/clientes/2026` disponível |
| Execução de ferramentas no NAS | marcador de capacidade não confirmado pela conta atual |
| PHP-FPM 8.3 | `upload_max_filesize=10G`, `post_max_size=10G`, `max_input_time=3600` |

Não foram testadas escritas com a conta do NAS nem copiadas cenas reais. O limite efetivo continua sujeito ao proxy, ao espaço livre, à configuração PHP e ao overhead multipart.

## 4. Abordagem escolhida

**Opção B.** A cópia interna não foi adotada: a conta atual confirmou SFTP, mas não confirmou a execução de `sha256sum`, `stat`, `ln`, `cat` e `cut` no NAS. Não se presume acesso shell nem se ampliam permissões.

O DeadlineWorker lê o MAX que já está autorizado a ler e o envia por HTTPS ao próprio `upload_enqueue.php`. O upload entra no staging e na fila JSON existentes. O worker de upload existente continua sendo o único responsável pela escrita no NAS. O custo é a transferência NAS → DeadlineWorker → VPS → NAS; a escolha preserva o modelo de permissões e evita um serviço de cópia paralelo.

O envio usa uma thread limitada dentro do mesmo processo DeadlineWorker, com conexão DB própria. Nenhum processo/serviço adicional é instalado e o acompanhamento dos jobs continua na thread principal.

## 5. Mecanismos reutilizados

- Solicitações EF, versão aprovada, seleção do MAX, fingerprint e plano já validados pela preparação/submissão.
- `DeadlineRepository.bind_ef_submission()` e a transação que vincula a nova tentativa.
- `upload_enqueue.php`, `uploads/staging`, envelopes JSON, claim, retomada e diretório de enviados.
- `enviarArquivoSFTP()`, conversão para caminho Windows, mapeamento de função, construção convencional do nome, `create_log_entries_if_missing()` e `mark_funcao_upload_quitado()`.
- Helpers de planejamento e ciclo operacional para impedir reatribuição indevida.
- `deadline_flow_approve_locked()`, suas validações técnicas e o fluxo existente para Pós-Produção.
- Eventos EF e eventos de tentativa para auditoria.

Os uploads convencionais continuam no caminho anterior; a autenticação adicional é aplicada somente à entrada automática identificada pelo header EF.

## 6. Fluxo do MAX e registro

1. O job é submetido e validado pelos mecanismos existentes.
2. O vínculo da nova tentativa insere um único recibo por solicitação, guardando MAX, SHA-256, tamanho, mtime, job, imagem, responsável e autorizador.
3. O worker de upload registra a pendência da atividade EF; ela não é quitada no recebimento da VPS.
4. O DeadlineWorker valida novamente caminho e fingerprint. O multipart é transmitido em blocos, sem carregar o MAX inteiro na memória. Mudança durante a leitura impede o fechamento do multipart.
5. A VPS verifica HMAC, prazo da assinatura, solicitação, vínculo do job e hash/tamanho do arquivo recebido. O cliente não escolhe o destino nem a função.
6. O arquivo permanece no staging e recebe um envelope `ef-{id}.json` na mesma fila usada pelos uploads convencionais. Recebimentos repetidos reaproveitam o mesmo arquivo/envelope.
7. O worker existente valida o contexto EF e deriva o destino da obra, imagem e função. Aceita cenas iniciais em `Final/` e revisões em `Final/Rxx/`; os caminhos oficiais de modelos selecionados manualmente também são restritos à mesma obra/imagem.
8. O nome segue o construtor compartilhado com os uploads convencionais: número, nomenclatura, primeira palavra da descrição, `MAX`, `ALT`, `EF` e extensão `max`.
9. Para imagens comuns, o destino é `03.Models/{imagem sanitizada}/Final/EF/{nome oficial}`. Plantas preservam o mapeamento especial já utilizado pelo upload convencional e identificam EF no nome e nos registros.
10. A transferência usa um arquivo temporário remoto, valida SHA-256/tamanho e publica por rename sem sobrescrita. Destino idêntico é reutilizado; divergência impede a operação.
11. Registro/reaproveitamento em `arquivo_log`, resolução da pendência, auditoria e recibo concluído são confirmados na mesma transação. O temporário VPS é removido depois do commit; o envelope segue para `uploads/sent`.

O original não é movido, renomeado ou modificado. Caminhos redirecionados e travessia são recusados. Não são selecionadas versões por mtime; mtime é somente uma verificação adicional de integridade da versão já identificada.

## 7. Atribuição de responsabilidades

O responsável do novo render automático continua sendo definido pelo vínculo existente, com identificação dinâmica de um único colaborador ativo chamado Flow. A nova atribuição de Alteração ocorre somente depois de confirmado o job e seu vínculo, dentro do processamento dos complementos.

A imagem precisa continuar na mesma etapa EF, com uma única função Alteração e registro da atividade em `alteracoes`. A atribuição não muda o status da imagem ou da função. Atividade em andamento, ciclo operacional ativo ou conflito com responsável planejado impede a transferência automática; o responsável anterior é preservado. O erro fica recuperável sem nova submissão. As demais funções e os renders anteriores não são reatribuídos.

`ATRIBUICAO_EF` registra função, responsável anterior/novo, job e autorizador. Repetição não duplica função nem evento de troca já realizada. Preparações manuais não recebem a atribuição automática ao Flow.

## 8. Aprovação técnica EF

Os dois caminhos de aprovação (`approveToPos` e `updateRender`) reconhecem a aprovação técnica pelo status EF e pelo vínculo persistido em `render_ef_solicitacoes.render_ef_id`, sem confiar no JavaScript. A consulta de revisão informa `technical_ef` e dispensa a origem da aprovação interna somente nesse contexto. Renders EF enviados fora do worker seguem a aprovação convencional, incluindo a confirmação da origem quando houver aprovação interna pendente.

A política técnica exige um render anterior aprovado e disponível, uma tentativa aprovada comprovada e aprovação anterior do cliente registrada no Flow Review Externo para a mesma imagem antes da solicitação EF. Origem e tentativa precisam corresponder à solicitação integrada. Origem ausente, alterada ou ambígua impede a aprovação técnica. Renders EF manuais sem solicitação não usam essa exceção nem recebem o evento de aprovação técnica.

A aprovação técnica é auditada em `render_tentativa_eventos`, com tipo `APROVACAO_TECNICA_EF`, colaborador autenticado e a observação:

> Aprovação técnica do render em alta resolução (EF). A aprovação do cliente foi registrada em etapa anterior.

Nenhum registro novo de aprovação do cliente é criado por essa exceção. Os históricos anteriores, a origem da aprovação do cliente, as validações de finalização, as tentativas e a continuidade para Pós permanecem no fluxo existente.

## 9. Recuperação e concorrência

- Recibo com chave primária por solicitação; não há varredura retroativa para criar recibos de jobs antigos já vinculados.
- Lock de conexão por complemento serializa recebimento, atribuição e confirmação do armazenamento entre processos.
- Lock global do emissor evita envios simultâneos por diferentes instâncias DeadlineWorker.
- Atribuição e arquivo possuem estados e erros independentes. Tentativas usam intervalo de cinco minutos, sem acionar o submissor.
- Falha de comunicação antes do recebimento permite reenviar o mesmo MAX e identificador.
- Falha depois do recebimento reaproveita staging/envelope; perda do temporário agenda reenvio automático.
- Interrupção depois da transferência, antes do commit, encontra o destino idêntico na retomada e conclui os registros sem duplicá-los.
- Erros e resultados ficam no recibo e no histórico EF. Erros repetidos iguais não inundam o histórico.
- A ausência da migration é detectada antes de uma nova submissão; nenhum job é criado nessa situação.

## 10. Testes específicos

Passaram:

- `test_ef_upload.py`: streaming multipart com Content-Length correto, HMAC, HTTPS obrigatório, rejeição de origem alterada/ausente, mudança durante o envio e resposta não confirmada da VPS.
- `ef_complementos_storage.php`: R00, revisão posterior, Finalização inicial sem pasta de revisão, mapeamento de Planta, origem preservada, destino idêntico/divergente, staging alterado, falha de comunicação, interrupção e retomada, caminho redirecionado, travessia, outra obra e nome convencional.
- `ef_complementos_database.php`: banco MariaDB descartável real; ausência de atribuição antes do vínculo, Flow dinâmico, idempotência, preservação de outras funções e atividade anterior, Flow inativo, aprovação anterior ausente, tentativa divergente, EF manual/automático, R00/R01, auditoria técnica, HMAC inválido/expirado, upload corrompido, repetição HTTP, entrada na fila existente, pendência preservada no recebimento/falha DB e recuperação sem duplicação.

Transportes externos são simulados nesses testes; as transações, queries e migrations são reais, exclusivamente em schemas descartáveis. Não houve uso de cenas reais ou jobs da farm.

## 11. Regressão

Suíte `Render/tests`: **198 testes, 197 aprovados e 1 ignorado**, incluindo os testes opt-in de banco EF, recuperação, transações de aprovação e diagnóstico. O único ignorado é o contrato opcional executado pelo 3ds Max Batch, que exige `FLOW_TEST_MAXBATCH`.

Sintaxe PHP/JavaScript e `git diff --check` conferidos. A regressão inclui snapshots, preparação automática, submissão simulada, tentativas, prevenção de duplicação, diagnóstico, recuperação e preservação dos vínculos aprovados.

Evidências locais: [regressão Python](../output/ef-complementos/python-tests.txt), [armazenamento](../output/ef-complementos/storage-tests.txt) e [transações/recebimento](../output/ef-complementos/database-tests.txt). Esses arquivos são resultados de teste, não arquivos para publicação.

## 12. Validação visual

No navegador interno, login em `https://improov/ImproovWeb/` e navegação real por Produção → Flow Render funcionaram. Foi inspecionado um render EF existente, sem clicar em Aprovar, Reprovar ou executar ações de produção. Conferidos desktop, notebook, iPad landscape/portrait e mobile; screenshots foram apresentados na conversa. A política de aprovação foi homologada no banco descartável, sem alterar esse render real.

Não foram criadas páginas HTML nem loaders. Head, metadata institucional, autenticação central, autorização e temas existentes não foram alterados.

## 13. Migration

`sql/2026-12-03_render_ef_complementos.sql`, aplicada somente em schemas descartáveis nesta tarefa.

A tabela é necessária para separar e recuperar as duas operações posteriores ao vínculo, preservar o fingerprint e o recibo de staging e tornar atômica a confirmação do registro do arquivo. Ela não é outra tabela de renders e não instala outro mecanismo de transferência. Não há DDL novo em runtime nem backfill.

## 14. Variáveis de ambiente

| Variável | Onde configurar | Regra |
|---|---|---|
| `FLOW_EF_UPLOAD_SECRET` | VPS e conta do serviço DeadlineWorker | Mesmo segredo aleatório, ao menos 32 caracteres; não versionar nem exibir nos logs |
| `FLOW_EF_UPLOAD_URL` | DeadlineWorker | URL HTTPS exata do `upload_enqueue.php` existente, sem query, fragmento, credenciais ou redirects |

As variáveis existentes de DB, NAS/SFTP, snapshots e autorização de submissão continuam sendo utilizadas. Não há dependências novas em `requirements-deadline-worker.txt`.

## 15. Publicação na VPS — procedimento, não executado

1. Efetuar backup e combinar a janela operacional. Parar os serviços existentes de upload/reprocessamento e o DeadlineWorker durante a atualização consistente.
2. Publicar todos os arquivos de implementação listados na seção 2, mantendo a configuração privada e os arquivos pendentes do staging.
3. Aplicar uma vez a migration nova, após os pré-requisitos EF/snapshots/preparação automática já existentes. Não executar backfills.
4. Configurar o segredo compartilhado na VPS e a URL/mesmo segredo no serviço Windows. O endpoint deve continuar utilizando HTTPS válido e seus limites atuais de upload.
5. Conferir acesso de PHP-FPM/worker ao staging. O código não amplia as permissões existentes; os novos arquivos usam modo 0660, compatível com os usuários/grupos `improov` observados.
6. Validar lint e teste de recebimento/armazenamento com arquivo sintético e solicitação de homologação, fora dos registros reais. Não habilitar submissão real somente para testar estes complementos.
7. Reiniciar os serviços existentes e acompanhar eventos/recibos, fila JSON e logs. Confirmar que uploads convencionais continuam sendo processados.

## 16. Atualização do DeadlineWorker

Copiar também `deadline_ef_complements.py` e `deadline_ef_upload.py`, junto com `deadline_repository.py`, `deadline_render_ef.py` e `deadline_worker.py`, para a instalação existente. Configurar as variáveis no ambiente da conta que executa o serviço; variável definida apenas no terminal interativo não basta. Preservar snapshots, logs, configuração de acesso somente leitura ao NAS e gates de submissão atuais.

Reiniciar **a instalação existente**: o script de instalação usa o nome `FlowDeadlineWorker`. Se o ambiente usa os scripts BAT em vez de serviço, utilizar o procedimento existente `Render/restart_deadline_worker.bat`; não iniciar uma segunda instância.

## 17. Atualização do worker de upload

Publicar `scripts/upload_worker.php` e ambos os novos helpers PHP, além do intake no `upload_enqueue.php`. Não executar o worker manualmente junto com o serviço ativo. A fila e os arquivos temporários existentes devem ser mantidos.

## 18. Serviços a reiniciar

- `upload_worker.service`, confirmado na VPS.
- `improov-retry-uploads.service`, caso tenha sido parado para a janela de atualização.
- A instalação existente do DeadlineWorker (`FlowDeadlineWorker` no instalador do repositório).
- PHP-FPM somente se a política de OPcache/configuração do ambiente exigir; nenhum arquivo de configuração de serviço foi alterado nesta tarefa.

## 19. Pendências e limites da homologação

- Publicação, migration/configuração em produção e reinício dos serviços reais não foram executados, conforme as restrições do pedido.
- O percurso HTTPS real DeadlineWorker → VPS → NAS ainda precisa de homologação controlada após a configuração e a migration. Foram confirmados leitura da infraestrutura e autenticação SFTP; não houve escrita de teste no NAS real.
- Arquivo acima dos limites atuais de proxy/PHP, falta de espaço e indisponibilidade de rede mantêm a operação pendente para reprocessamento, sem recriar o job.
- Atividade anterior não concluída, conflito de planejamento, destino divergente, origem ambígua ou aprovação anterior não comprovada exigem regularização pelo fluxo existente. O sistema não presume aprovação nem transfere responsabilidades à força.
- A sondagem CLI na VPS emitiu um aviso preexistente de carregamento de `apcu.so`; nenhuma configuração PHP foi alterada por esta implementação.

Esses limites distinguem a validação local/isolada da homologação da infraestrutura após publicação.
