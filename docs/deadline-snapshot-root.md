# Armazenamento privado dos snapshots Deadline

## Diagnóstico confirmado em 02/12/2026

- `Render/.env` contém `DEADLINE_SNAPSHOT_CAPTURE_ENABLED=1` e
  `DEADLINE_EF_SNAPSHOT_ENABLED=1`, mas não contém `DEADLINE_SNAPSHOT_ROOT`.
- A variável também não está definida no ambiente da sessão de diagnóstico.
  O ambiente completo do processo worker já iniciado não foi extraído.
- A fila confirma cinco falhas para cada captura abaixo, com erro de configuração
  da raiz privada. Nenhum reset ou nova captura foi solicitado nesta etapa.

| Imagem | Tentativa | Job |
|---|---:|---|
| Hall social, 3294 | 4932 | `6b1044af730c171d67acd974` |
| Living, 3298 | 4933 | `6b10454cdc3f866cf5708ba0` |

`export_snapshot()` só precisa da raiz quando existem auxiliares além da cena
principal. A submissão EF inclui scripts PreLoad/PostLoad; esses auxiliares precisam
ser preservados com seus hashes. Jobs originais contendo somente a cena principal
puderam ser capturados sem expor a configuração ausente. Não é erro de associação
de imagem, tentativa ou snapshot.

O código agora distingue variável ausente, UNC inválido, raiz inexistente ou
inacessível, falta de permissão para criar pasta e falha de armazenamento. Não usa
fallback, não cria a raiz e não desabilita a preservação dos auxiliares.

## Caminho UNC e permissões ainda necessários

O inventário SMB de `\\192.168.0.250` publicou `clientes`, `exchange`, `exchange2`,
`maps`, `renderanima`, `renders` e `renders2`. Não foi comprovado um diretório
destinado aos snapshots nem suas ACLs. A existência dessas shares **não autoriza
escolher uma delas**. Portanto, não há caminho concreto aprovado para configurar.

Antes da publicação, a infraestrutura precisa apresentar e aprovar um diretório
UNC privado existente, no formato `\\servidor\compartilhamento\diretorio`, fora
da árvore pública do Flow e sem publicação HTTP. O valor deve ser configurado em
`Render/.env` (arquivo usado por `deadline_config.py` quando existente) ou no ambiente
efetivo do serviço. Não usar M:, Z:, diretórios locais, aliases de dispositivos nem
apontar para a pasta web. Nenhum arquivo de configuração foi alterado nesta etapa.

A conta real do worker deve ter:

- listagem e travessia da raiz e das subpastas;
- criação de pastas exclusivas e escrita, leitura e fechamento dos auxiliares;
- leitura dos auxiliares do repositório Deadline;
- acesso ao banco para a fila, eventos e inserção dos snapshots.

As permissões efetivas são a interseção das ACLs do compartilhamento e do sistema
de arquivos do NAS. Restrinja leitores/escritores às contas autorizadas e inclua
backup, capacidade e retenção administrativa. A captura não precisa sobrescrever
histórico nem excluir arquivos históricos. A leitura de diretório não comprova
permissão de escrita.

O PID observado na inspeção foi 15924 em IMP-PC011. A consulta CIM não revelou
identidade/caminho da conta efetiva, e nenhum serviço Flow/Deadline foi retornado.
Isso não prova que o worker execute sem serviço; a identidade precisa ser conferida
na máquina responsável, pelo processo/serviço/tarefa realmente utilizado. A conta
de uma sessão interativa não deve ser tomada como a conta do worker.

## Validação e publicação, somente após aprovação operacional

1. Apresentar o UNC aprovado, a conta efetiva, as ACLs e espaço disponível.
2. Provisionar e autorizar a pasta fora da web. Registrar a configuração exata.
3. Validar, sob a conta efetiva, criação/leitura de um arquivo descartável em pasta
   de teste separada, e leitura do repositório Deadline. Esse teste de escrita não
   foi executado nesta etapa.
4. Alterar a variável no ambiente realmente carregado pelo worker e fazer reinício
   controlado, verificando heartbeat e logs. Não interromper jobs da farm. Não
   publicar/ativar varredura automática EF por causa dessa correção.
5. Confirmar que os jobs/auxiliares ainda podem ser exportados com as mesmas
   identidades; a recuperação suporta jobs excluídos pelo SDK quando disponíveis.
   Se o repositório não tiver mais os auxiliares, reportar impedimento sem inventar
   scripts e sem restaurar, copiar de outra tentativa ou reenviar o render.

## Recuperação controlada das duas capturas

O limite de cinco tentativas impede recuperação espontânea. Depois de validar o
ambiente, um administrador autorizado deve reabrir **somente as duas linhas**,
mantendo os eventos históricos. Não modificar `render_alta`, `render_tentativas`,
`render_ef_solicitacoes`, conteúdo de snapshots nem os jobs em execução.

Procedimento para revisão, **não aplicado**:

1. Abrir uma transação e bloquear as duas linhas da fila. Confirmar que cada
   `tentativa_id`, `imagem_id` e `deadline_job_id` ainda corresponde à mesma linha
   de `render_tentativas`, que a captura está em `ERRO` por configuração da raiz e
   que não existe snapshot histórico para aquele Job ID.
2. Registrar em `render_job_snapshot_eventos` um evento
   `RECUPERACAO_AUTORIZADA` com aprovação administrativa, contador anterior e motivo.
3. Para as duas linhas confirmadas, definir `estado='PENDENTE'`, `tentativas=0`,
   `disponivel_em=NOW()` e `iniciado_em=NULL`. Manter `ultimo_erro` até o sucesso;
   o histórico dos cinco erros continua nos eventos. Se alguma condição divergir,
   desfazer a transação e rever o caso. Confirmar exatamente as linhas esperadas.
4. Confirmar a transação e deixar o capturador existente consumir a fila. Ele
   exporta configuração e copia auxiliares, sem submeter ou liberar jobs.
5. Conferir estado `CONCLUIDO`, vínculos e SHA-256 do novo snapshot, arquivos
   auxiliares preservados e ausência de novas solicitações/jobs. Um snapshot já
   existente não deve ser substituído: `INSERT IGNORE` e validação dos vínculos
   preservam o histórico.

Não reabrir toda a fila, não zerar os eventos e não aumentar indiscriminadamente
o limite de tentativas. Diretórios órfãos de tentativas interrompidas exigem
retenção administrativa; não apagar pastas referenciadas por snapshots.

## Testes locais

`Render/tests/test_snapshot_root.py` cobre ausência de configuração, UNC inválidos
(incluindo unidades mapeadas, dispositivos e travessia), raiz não provisionada,
permissão negada e alias resolvido para a árvore pública. Os testes usam mocks e
não acessam compartilhamentos de produção.
