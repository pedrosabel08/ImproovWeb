# Identificação da origem EF e reprocessamento

**Atualização:** a ordem de validação desta primeira revisão foi corrigida em
[Dispensa EF por outputs aprovados existentes](render-ef-output-reuse.md).
A validação histórica do MAX aplica-se à preparação de nova renderização e não
precede mais o aproveitamento de outputs aprovados e suficientes. A seção de
regras abaixo documenta a implementação anterior; para o comportamento vigente,
seguir o documento da atualização.

## Causa raiz e fluxo manual inspecionado

O modal manual anterior à automação recebia um `render_id` escolhido pelo usuário.
Consultava todos os `.max` da imagem, ordenados por `criado_em DESC,id DESC`, com
status `concluido`, `atualizado`, `finalizado` ou `historico`. Não filtrava função,
etapa ou revisão. A escolha do MAX final era uma confirmação humana explícita.
Essa implementação foi conferida no histórico Git (`643bceb4`), além do código
atual em `Render/render_ef.php`, `render_ef_helpers.php` e `deadline_nas_submission.py`.

A tentativa tinha de pertencer ao mesmo render/imagem, estar aprovada e possuir
Job ID. O ponteiro de aprovação prevalecia; no legado, exigia-se uma tentativa
única depois de restringir pelo Job corrente, quando informado. Não havia regra
segura de escolher a última tentativa por data. A implementação inicial
`d3776f2d` fazia isso e foi substituída; esta revisão não restaura esse comportamento.

O automático passou a escolher a origem entre todos os renders aprovados da
imagem, sem delimitar a revisão. A interface repetia essa abrangência. Além disso,
a resolução manual alterava o ponteiro e, consequentemente, o SHA do contexto.
O ciclo seguinte procurava somente a preparação do SHA novo e deixava para trás
a auditoria e o sinal de reprocessamento. Mesmo com ponteiro correto, a regra
de render único continuava bloqueando a imagem por causa das revisões antigas.

## Regras de identificação

- O ponto de partida é o último upload `.max` final válido do `arquivo_log`, por
  data/ID, das funções 4 (Finalização), 6 (Alteração) ou 9 (Pré-Finalização), tipo
  `IMG`, status `concluido`, `atualizado` ou `finalizado`, com caminho informado.
  Modelagem, uploads incompletos e registros marcados `historico` permanecem na
  consulta de histórico, sem substituir a referência final atual.
- A revisão no nome gerado pelo Flow delimita o `status_imagem` do render
  aprovado, usando o catálogo de etapas. Não se ordenam IDs de etapa para inferir
  revisão. Um upload de revisão anterior não faz retornar a uma aprovação antiga.
- Essas convenções foram conferidas em `scripts/upload_worker.php`:
  `resolve_revisao_worker`, resolução das funções e `flow_upload_image_filename`.
  O card legado mostra o último arquivo por função, com status atualizado/concluído;
  essa consulta não equivalia à seleção de MAX do modal EF.
- O nome enviado pelo colaborador pode ser renomeado pelo Flow. Um arquivo
  original R08 pode ser publicado durante a etapa R03. Diferença ou igualdade de
  nomes não prova correspondência ou divergência de conteúdo.
- A aprovação continua usando o ponteiro autoritativo ou uma única tentativa
  legada comprovada do mesmo render/imagem/Job. Múltiplas tentativas dessa mesma
  versão, sem ponteiro ou outro desempate comprovado, exigem intervenção humana.
- A seleção automática exige SHA-256 e tamanho históricos da cena aprovada,
  comparados ao MAX atual. As novas capturas também registram fingerprint da
  cena principal quando ela é auxiliar do Job, além de cenas externas. Snapshots
  antigos permanecem imutáveis; não há backfill ou atualização em produção.
- Sem hash histórico, a cópia ainda preservada no diretório do Job pode demonstrar
  divergência binária atual. Seu hash calculado agora não é promovido a prova
  histórica para autorizar um novo envio automático. Igualdade nessa leitura
  ainda resulta em evidência histórica insuficiente. Falha de leitura também
  permanece impedimento, sem fallback de aprovação por nome/data.
- Arquivos renderizados continuam sujeitos às verificações existentes de frame,
  pasta, nomenclatura, formato, integridade e dimensões reais, incluindo elementos.
  Um render comprovado com resolução suficiente dispensa nova renderização.

## Impedimentos e interface

O resultado inclui `blocker_code`: `MAX_NAO_LOCALIZADO`, `MAX_DIVERGENTE`,
`MAX_ALTERADO_APOS_APROVACAO`, `RENDER_APROVADO_NAO_LOCALIZADO`,
`AMBIGUIDADE_VERSAO_APROVADA`, `AMBIGUIDADE_TENTATIVAS_APROVADAS`,
`SNAPSHOT_INDISPONIVEL`, `SNAPSHOT_INSUFICIENTE` e `ARQUIVOS_RENDER_INVALIDOS`.
MAX inacessível, ponteiro inconsistente e tentativa ausente também recebem códigos
próprios; não são apresentados como ambiguidade entre tentativas.
Outras inconsistências de configuração mantêm mensagem técnica específica.

O modal mostra o último MAX válido, a etapa do Flow, a execução da tentativa e
o nome original registrado no snapshot, sem confundir número de tentativa com
revisão. O ponteiro resolvido aparece selecionado e não solicita nova resolução.
Histórico de tentativas é uma consulta explícita e não oferece rádios obrigatórios.
O servidor revalida o escopo atual sob o lock da imagem antes de aceitar resolução.

Na seleção MAX de solicitações automáticas, a lista principal contém o último
arquivo válido e o arquivo selecionado, quando diferente. O histórico pode ser
expandido. A seleção manual anterior continua disponível no fluxo manual.
Foi corrigido também o posicionamento do nome da imagem na grade mobile.

## Reprocessamento e segurança

A identidade considera a referência MAX e a aprovação pertinente. Atualizações
de aprovação em revisões antigas não recriam o contexto atual. Ao trocar o SHA,
o ponteiro continua no render e a auditoria acumulada acompanha a nova preparação,
sem converter automaticamente uma decisão antiga em autorização de submissão.

Dispensas posteriores à resolução retiram o impedimento anterior e registram o
resultado terminal do contexto novo; flags de reprocessamento antigas são limpas.
Uma imagem inicialmente dispensada continua sem novas escritas de preparação.
O índice por imagem/contexto, o lock da imagem, a rechecagem antes da persistência
e a reserva de operação ativa continuam impedindo duplicidades. Submissão humana,
CSRF, permissões, fingerprints, aprovação e reconciliação do mesmo UUID permanecem.

## Validação

- Suíte padrão: 216 testes executados, 167 aprovados e 49 integrações opt-in
  ignoradas. As integrações abaixo são execuções separadas, não testes ignorados.
- MariaDB 10.4.32 dedicado em loopback, porta 3338, diretório
  `.tmp_ef_identity_mysql`, schemas aleatórios `flow_ef_test_*`: 12 integrações
  automáticas e 12 integrações legadas aprovadas. NAS, Max e Deadline simulados.
  O processo de teste foi desligado ao concluir; nenhum serviço real foi parado.
- Cobertura nova: históricos, uploads repetidos, funções, revisão Flow versus
  nome original, ponteiro, ambiguidade real, MAX alterado, hash ausente, cópia
  preservada divergente, alta válida/inválida, baixa resolução e mudança de contexto.
- Resolução via endpoint PHP real seguida de ciclo/reinício, troca SHA, dispensa
  e reprocessamento repetido: auditoria preservada, flag consumida e uma única
  solicitação ativa. O ponteiro não foi escolhido por data.
- Navegador interno: login real pela URL oficial HTTPS e navegação Produção →
  Flow Render → Preparação EF. Consulta de candidatos e histórico sem POST de
  resolução, reprocessamento, autorização ou submissão sobre registros reais.
- Desktop 1440×1000, notebook 1366×768, iPad landscape 1180×820, portrait
  820×1180 e mobile 390×844: lista e modal sem overflow horizontal; leitura mobile
  corrigida e conferida visualmente. Viewport restaurado ao terminar.
- PHP/JavaScript com sintaxe válida e `git diff --check` sem erros.

Os registros reais foram lidos em transações READ ONLY. Os snapshots de dados
antes/depois permaneceram iguais. Evidências do caso, nomes, caminhos e hashes
reais foram mantidos fora da pasta pública; não incluir esses arquivos no deploy.

## Publicação

1. Revisar o diff e o conjunto anterior das etapas EF; não publicar mudanças de
   outros trabalhos sem revisão. Não copiar `.env`, `.tmp_*`, testes ou evidências.
2. Pausar somente o serviço de integração DeadlineWorker na janela de atualização;
   não parar jobs da farm. Manter submissão automática desabilitada e evitar
   autorizações concorrentes durante a troca.
3. Publicar juntos na VPS os PHP `render_ef.php`, `render_ef_helpers.php`,
   `render_ef_preparations.php`, os JS `render-ef.js`, `render-preparation.js` e
   `center.css`. Manter os helpers centrais de sessão, permissões e metadata.
4. No Windows, atualizar juntos `deadline_ef_identity.py`,
   `deadline_ef_classifier.py`, `deadline_ef_automatic.py`, `classify_ef.py` e
   `deadline_snapshots.py`, no ambiente/serviço existente.
5. Esta revisão não exige migration nova. Conferir apenas os pré-requisitos EF
   já documentados; não aplicar migrations nem fazer backfill como parte desta correção.
6. Iniciar com submissão desabilitada. Executar primeiro diagnóstico somente
   leitura; depois, em janela autorizada, reprocessar a preparação selecionada.
   Não zerar ponteiros, apagar auditoria, remover impedimentos via SQL ou abrir
   liberação de envio para homologar a seleção.
7. Conferir origem, MAX, impedimentos específicos, dispensas e ausência de
   duplicidades antes de reativar gradualmente a configuração anteriormente aprovada.

Rollback: desabilitar preparação/envio, restaurar o conjunto anterior de código
e preservar tabelas, ponteiros, auditoria e jobs. Não há DDL de rollback nesta revisão.
Não houve publicação, alteração de flags de produção ou submissão real nesta tarefa.
