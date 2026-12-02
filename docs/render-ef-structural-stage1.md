# Render EF — etapa estrutural e classificação somente leitura

## Escopo entregue

Esta etapa não conecta o classificador ao ciclo do DeadlineWorker. Não há
varredura agendada, criação automática de solicitações ou submissão automática.
O fluxo manual continua usando o modal atual, autorização, CSRF e confirmação.
Nenhuma migration ou regularização foi aplicada ao banco de produção.

### Identidade da aprovação

A migration proposta `sql/2026-12-02_render_approved_attempt.sql` acrescenta
`render_alta.tentativa_aprovada_id` e uma FK composta para
`render_tentativas(id, render_id, imagem_id)`. Não cria tabelas nem faz backfill.
Ela impede um ponteiro para tentativa de outro render/imagem e impede remover
tentativa referenciada. Não apaga ou reescreve histórico ou snapshots.

`deadline_flow_approve_locked()` registra o ponteiro na transação do chamador,
inclusive aprovação manual sem Job ID. Uma nova tentativa ativa aprovada substitui
o ponteiro vigente. Uma repetição da mesma aprovação mantém sua identidade,
sem fabricar nova tentativa. A exclusão do job continua limpando apenas o cache
`deadline_job_id`, preservando o ponteiro e os históricos.

Seleção no PHP e no Python: ponteiro válido é autoritativo. Se presente mas
inconsistente ou sem Job comprovado, não há fallback. Para o legado sem ponteiro,
mantém-se a seleção compatível de uma única candidata aprovada com Job ID e
vínculo ao mesmo render/imagem; nunca desempatar por data/número. Na confirmação
e revalidação, uma solicitação não pode trocar silenciosamente de tentativa.

Antes da migration, o código mantém aprovação manual compatível, porém não pode
persistir a nova referência. Isso é uma fase transitória, não a ativação completa
da rastreabilidade. O legado permanece sinalizado no diagnóstico.

### Nomenclatura

Preparação e submissão passam a validar a obra presente no nome/caminho da saída
e o número da imagem, quando numerada. Descrições abreviadas continuam aceitas;
não se exige igualdade literal de toda a descrição. Render Elements continuam
submetidos à checagem de prefixo da saída principal no fluxo NAS.

Caso Living: snapshot 157 pertence à tentativa 4857 da imagem 3298, mas seu
`RenderOutput` usa `16.RAY_BRH Piscinas angulo 1`. O plano da solicitação 21 herdou
esse nome e gerou o destino EF correspondente dentro da pasta RKS_DCF. O nome da
cena é da imagem 9; portanto há inconsistência de saída comprovada, sem prova de
que o conteúdo visual renderizado seja de outra imagem. A validação bloqueia
novas preparações com essa identidade. Não renomeia arquivos nem altera jobs.

## Classificador reutilizável

`Render/deadline_ef_classifier.py` expõe `classify_image()` e `classify_delivery()`.
Estados: `RESOLUCAO_ATENDIDA`, `RENDER_EXISTENTE`, `NECESSITA_RENDER`, `IMPEDIMENTO`.

- Convencional: maior dimensão 5.000, proporção e arredondamento existentes.
- Original convencional maior: preserva as duas dimensões, sem redução.
- Fotomontagem, sem distinção de caixa: preserva exatamente largura/altura.
- Fonte: tentativa aprovada e snapshot com hash e vínculos conferidos.
- Existente: precisa comprovar correspondência à origem; erros/submissões incertas
  reservadas impedem duplicação. Uma configuração divergente gera alerta.
- Arquivos: valida principal e elementos por frame com o validador atual e
  compara dimensões reais dos cabeçalhos com a resolução registrada. Não basta
  existir um preview, uma pasta ou uma linha em `render_alta`.
- Um impedimento não interrompe a análise dos outros itens.

O leitor aceita somente queries de leitura. A CLI também inicia transação MySQL
`READ ONLY`, usa visão consistente e termina com rollback. Não importa o worker,
não consome filas e não possui cliente Deadline. Somente o JSON local opcional
é gravado. Uma segunda transação independente compara hashes dos dados acompanhados;
mudanças legítimas de workers externos aparecem como divergência, não são desfeitas.

Execução explícita, na conta com acesso ao NAS e banco:

```powershell
& 'C:/Users/usuario/AppData/Local/Python/bin/python.exe' -B Render/classify_ef.py --delivery 395 --diagnose-approvals --output '<arquivo-privado-local>.json'
```

Não salvar o JSON de evidências em uma pasta pública do servidor web. A CLI utiliza
a configuração de banco já existente da aplicação, sem imprimi-la.

`NECESSITA_RENDER` significa necessidade técnica identificada; não autoriza
preparação/submissão nem confirma automaticamente o `.max` final. Seleção de cena,
scripts e demais impedimentos da futura preparação continuam sujeitos ao fluxo
existente e à etapa seguinte aprovada.

## Homologação da entrega 395

Consulta de 02/12/2026. Obra 133, entrega 395. Banco não migrado.

| Imagem | ID | Resultado | Evidência |
|---|---:|---|---|
| 1 Fotomontagem | 3290 | RESOLUCAO_ATENDIDA | 9.210 × 6.634; snapshot 119; 21 arquivos conferidos |
| 4 Porte-cochere | 3293 | IMPEDIMENTO | tentativas 4809/4813/4816; snapshots 114/118/121; sem origem única |
| 5 Hall social | 3294 | RENDER_EXISTENTE | solicitação 20; tentativa EF 4932 em andamento, plano 5.000 × 2.500 |
| 7 Fire place | 3296 | RESOLUCAO_ATENDIDA | 5.000 × 3.069; snapshot 122; 21 arquivos conferidos |
| 8 Salão de festas | 3297 | RESOLUCAO_ATENDIDA | 5.000 × 2.900; snapshot 125; 21 arquivos conferidos |
| 9 Living | 3298 | IMPEDIMENTO | EF 358577 já aprovado, tentativa 4933 encerrada; saída RAY_BRH incompatível |

Resultado: **3 resolução + 1 existente + 2 impedimentos; zero novas operações**.
A diferença para 3+2+1 decorre de mudança externa do estado do Living desde a
inspeção: ele deixou de estar em execução. A rotina não aceita a nomenclatura
incompatível como evidência segura para dispensa automática de render concluído.
Se ainda estivesse executando, preservaria a classificação de existente com alerta
para evitar duplicação. Nenhum job foi cancelado, alterado ou reenviado.

Os hashes completos das linhas acompanhadas foram iguais antes/depois da
homologação. A leitura real comprovou resolução dos 63 arquivos dos três casos
dispensados. Não houve decodificação integral de pixels: a validação usa assinatura,
estrutura/cabeçalho, dimensões, frame e estabilidade do arquivo durante a leitura.

## Diagnóstico dos 47 renders ambíguos

Levantamento atual: **47 renders / 43 imagens / 99 tentativas candidatas**.
42 renders têm duas candidatas; cinco têm três. Há 27 snapshots disponíveis e
íntegros, e 72 candidatas sem snapshot. O JSON privado lista individualmente
render, imagem, tentativas, Jobs, snapshots, estados e resultado da integridade.
Nenhum dos 47 foi regularizado automaticamente.

Regularização segura, caso a caso:

1. Relacionar a versão entregue/aprovada ao artefato do cliente e à tentativa real
   mediante evidência verificável: registro de aprovação com identidade, artefato
   preservado ou conferência humana documentada. Data, resolução, nome comum ou
   sobrevivência de apenas um snapshot não provam qual aprovação vigora.
2. Apresentar o vínculo proposto com render/imagem/tentativa/Job/snapshot e a
   evidência ao responsável. Sem prova suficiente, manter impedimento e solicitar
   escolha humana explícita; não reclassificar aprovações históricas.
3. Após migration e autorização de regularização, abrir transação, bloquear o
   render, revalidar a identidade da tentativa e versão, gravar somente o ponteiro
   vigente e registrar evento técnico com autor, evidência e aprovação.
4. Exigir atualização condicional do ponteiro ainda não regularizado ou igual ao
   valor anterior revisado. Se o estado mudou, rollback e nova revisão.
5. Reexecutar diagnóstico. Não alterar snapshots, apagar tentativas, resetar etapas,
   submeter jobs ou adotar automaticamente a última tentativa.

Não foi preparado um UPDATE em lote: as evidências disponíveis não autorizam
resolver os 47 vínculos. Para Porte-cochere, ter três snapshots íntegros com mesma
resolução não elimina a ambiguidade das três cenas históricas diferentes.

## Snapshots e publicação

Ver `docs/deadline-snapshot-root.md` para causa, ACLs, UNC ainda a aprovar e
procedimento de recuperação das capturas 4932/4933. Nenhuma configuração ou fila
foi modificada. É necessário definir/provisionar um UNC privado concreto e validar
permissões sob a conta efetiva do worker antes de retomar capturas.

Publicação desta etapa, após revisão operacional:

1. Revisar a migration, backup/restauração e compatibilidade do servidor MySQL.
2. Em janela controlada, pausar somente o worker de integração e evitar aprovações
   concorrentes; aplicar a migration aprovada sem backfill e publicar PHP/Python
   juntos. Não alterar jobs de renderização da farm.
3. Configurar o UNC aprovado e validar ACLs antes do reinício controlado do worker.
4. Conferir heartbeat, aprovação e ponteiro em homologação autorizada, além de
   preservação do ponteiro após exclusão. A CLI permanece de execução explícita.
5. Recuperar somente capturas autorizadas e regularizar legados caso a caso.
6. Não habilitar varredura ou preparação automática nesta publicação.

Rollback de código não deve excluir histórico. Antes de remover a nova coluna em
um rollback estrutural, exportar os ponteiros já gravados e revisar as FKs.

## Testes

- Suíte `Render/tests/test_*.py`: 170 executados, 37 ignorados por integrações
  opcionais; restantes aprovados, incluindo regras, arquivos, paridade PHP/Python,
  snapshots, preparação manual, worker e recuperação.
- Cinco testes adicionais opt-in em MariaDB 10.4.32 local temporário: migration
  real, FK composta, aprovação PHP, rollback, aprovação manual e exclusão pelo
  repositório Python; tentativa com imagem divergente causa rollback integral.
- Doze testes EF legados adicionais aprovados em schema local independente sem
  a nova migration: endpoint PHP real, concorrência, permissões e snapshots.
  Schemas, conta local de teste e instância foram descartados ao terminar.
- PHP lint dos arquivos modificados e `git diff --check`.
- Navegador interno: login na URL oficial, navegação por Produção > Flow Render,
  filtro RKS_DCF, abertura de Porte-cochere e do modal EF. Consulta carregou
  contexto, arquivos `.max` e formulário manual; não foi acionada preparação/envio.
  Não houve alteração de HTML/CSS/layout nesta etapa.

## Arquivos desta etapa

| Grupo | Arquivos |
|---|---|
| Aprovação | `Render/render_approval.php`, `Render/deadline_approval.py`, `Render/deadline_flow.php`, `Render/render_ef.php` |
| Classificação explícita | `Render/classify_ef.py`, `Render/deadline_ef_classifier.py`, `Render/deadline_ef_files.py`, `Render/deadline_ef_rules.py` |
| Integração manual e snapshots | `Render/deadline_nas_submission.py`, `Render/deadline_render_ef.py`, `Render/deadline_snapshots.py` |
| Migration proposta | `sql/2026-12-02_render_approved_attempt.sql` |
| Testes novos | `Render/tests/test_approval_transaction.py`, `Render/tests/test_ef_classifier.py`, `Render/tests/test_snapshot_root.py` |
| Fixtures/testes existentes ajustados | `Render/tests/test_ef_database.py`, `Render/tests/test_render_ef.py`, `Render/tests/test_snapshots.py` |
| Documentação | este documento e `docs/deadline-snapshot-root.md` |
