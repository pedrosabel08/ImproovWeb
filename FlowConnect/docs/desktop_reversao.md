# Reversão do Flow Connect Desktop

Em 1º de dezembro de 2026, a implementação local Desktop foi descontinuada. Não houve deploy.

## Código e instalação

Foram removidos o projeto Windows, APIs e autenticação por dispositivo, serviços de avisos e pareamento, política de substituição de Slack, configuração, migration 003, worker, scripts e testes exclusivos. A Central voltou à consulta e aos helpers anteriores; o planejador voltou a respeitar o modo de entrega configurado e o worker de upload voltou ao produtor legado. Alterações independentes de formatação e a proteção geral de arquivos `.env` foram mantidas.

Os desinstaladores das variantes Flow Connect, Demo e Homologação retornaram código 0. Os dois CLSIDs específicos, atalhos encontrados e diretórios de dados do aplicativo foram removidos. O worker Desktop foi encerrado; foi solicitado desligamento normal da instância MySQL local dedicada. Nenhuma entrada Desktop foi encontrada em Run ou tarefas agendadas na inspeção.

Os documentos `desktop_files.md`, `desktop_implementation.md`, `desktop_notification_matrix.md` e `local_homologation.md` são registros históricos, não instruções atuais de operação.

## Banco e primeiro teste

Na fonte configurada existem as cinco tabelas Desktop: audit, cursors, devices, notices e pairings. Havia uma linha em cursors e nenhuma nas demais. No banco local dedicado havia, respectivamente, 14, 2, 4, 33 e 4 linhas. Não foram encontradas chaves estrangeiras para essas tabelas; a inspeção local também não retornou views, rotinas, triggers ou eventos referentes a elas, sujeita à visibilidade da conta. Nenhuma estrutura ou dado foi removido: há estado persistido e não foi possível comprovar todas as dependências externas nem a origem de cada alteração. O perfil e o datadir locais permanecem para investigação e recuperação.

O primeiro teste de equivalência pode ter executado as garantias legadas de schema de Links, checklist e HOLD, incluindo `CREATE TABLE`, `ALTER TABLE` e backfill que atribui ao responsável padrão pendências Google Earth sem responsável. A fonte contém as tabelas e colunas correspondentes. A inspeção atual não permite distinguir o que já existia do que foi criado ou alterado naquele teste, nem identificar com segurança as linhas atualizadas. Não se tentou desfazer essas mudanças ou dados de negócio.

## Verificação

- Antes da remoção, comparação em transação somente leitura e bloqueio de escrita no cliente: 46 colaboradores passaram.
- Após a reversão: 184 asserções da suíte unitária e de contratos Flow Connect passaram, incluindo modos, destinatários e pendências operacionais.
- 30 verificações de pendências mensais e 9 testes do modelo Central de entregas passaram.
- Sintaxe PHP dos arquivos funcionais alterados passou. Nenhuma mensagem real foi enviada ao Slack; não houve teste ponta a ponta autenticado após a reversão.
