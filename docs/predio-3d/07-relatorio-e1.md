# Prédio 3D — Relatório de andamento da E1

Registro histórico do início da E1. As migrations, a decisão compartilhada, a retomada de publicação e o resultado dos testes isolados estão no [relatório 08](08-relatorio-implementacao-final.md).

## Resumo executivo

A E1 está incompleta. Foi iniciado o levantamento do fluxo tradicional e executada a suíte unitária existente do Flow Connect. As subdivisões E1.1, E1.2 e E1.3 ainda não foram implementadas ou homologadas. O ambiente local e o VPS usam o banco de produção, conforme informado pelo usuário.

## Investigação

O endpoint `FlowReview/atualizar_angulo.php` verifica sessão e vínculos de histórico, função e P00. A política de apresentação da interface em `FlowReview/script.js:4692` inclui usuários específicos, direção, exceção por responsável e critérios de tarefa. A implementação examinada do endpoint não demonstra o mesmo controle de competência. `FlowReview/trocar_angulo.php:652` tem outra regra de autorização e efetua publicação NAS durante a transação. A extração deve preservar os comportamentos legítimos e verificar autorização em servidor. O histórico de mídia e a flag `liberada` têm consumidores tradicionais e externos listados no relatório E0. A existência de múltiplas linhas liberadas por imagem impede o uso ingênuo dessa flag como escolha única.

## Subdivisões e arquitetura

- E1.1 pendente. Extrair operação compartilhada, preservar os três resultados, contratos e efeitos, e validar o fluxo tradicional.
- E1.2 pendente. Definir persistência operacional única por imagem com concorrência, idempotência e migração expansiva somente quando justificada, coordenando os escritores.
- E1.3 pendente. Implementar publicação recuperável e evitar promoções obsoletas e notificações duplicadas, preservando as integrações.

Estruturas candidatas a reuso incluem `historico_aprovacoes_imagens`, `angulos_imagens`, `historico_aprovacoes`, ciência, bloqueios e Flow Connect. A arquitetura final e a migration ainda não foram implementadas ou validadas.

## Arquivos e banco

Atualizados `04-plano-tecnico.md` e `06-relatorio-e0.md`, com redistribuição das pendências, e criado este relatório. Nenhum código de produto foi alterado. Nenhuma migration foi criada ou aplicada. Nenhuma mudança de banco foi executada.

## Testes e evidências

`php FlowConnect/tests/run.php` passou com 184 asserções em nove grupos unitários e de contrato. Esse resultado cobre a suíte existente e não comprova a integração da E1. A versão local de MariaDB foi identificada em `C:/xampp/mysql/bin/mysqld.exe`. Não foi preparado banco temporário nesta execução. Não foram executados testes de fluxo mutável, concorrência, autorização, publicação, retry ou revisão externa. Nenhum desses critérios foi homologado.

## Riscos, limitações e pendências

A autorização real de decisão precisa ser caracterizada e validada no backend. Publicação, eventos e escritas concorrentes exigem fixture isolada e simulação de integrações. A implementação deve conservar registros e comentários legados e tratar separadamente escolhas históricas ambíguas. Os baselines, Max e regras operacionais posteriores foram transferidos conforme plano.

## Reversão e critérios

A reversão desta execução consiste em reverter apenas as alterações documentais se desejado. Como não há implementação, nenhum critério funcional de E1 está comprovadamente atendido e não há recomendação de prontidão para E2. A E1 precisa ser concluída e homologada antes da E2.

## Atualização da implementação iniciada

Foi extraído o bloco transacional existente de decisão para `helpers/flow_review_angulo_decisao.php`, chamado por `FlowReview/atualizar_angulo.php`. A extração ainda não foi homologada com banco. A autorização no backend, idempotência, escolha única, migration e publicação recuperável continuam pendentes. O estado atual não deve ser liberado.

Executados com sucesso `php -l` nos dois arquivos e `php tests/flow_review_eligibility_test.php`. A suíte existente de Flow Connect passou anteriormente com 184 asserções. Estes testes não substituem a regressão operacional.

Instância MariaDB 10.4 descartável inicializada em `.tmp_e1_db/data`, porta 33987, com escuta em loopback. O servidor informou estar pronto, mas o cliente executado na sandbox retornou erro Windows 10013 ao conectar. A tentativa fora da sandbox terminou por timeout 10060. A instância foi interrompida. Nenhuma fixture ou migration foi aplicada e nenhum teste de integração transacional foi executado. Prosseguir apenas após resolver a conectividade com a instância isolada e confirmar seu datadir e porta na mesma sessão de teste.

Não foram implementados os critérios de E1.2 ou E1.3, nem comprovado o fluxo tradicional ou externo. O rollback da mudança de produto é remover a chamada e o helper, restaurando o bloco transacional original do diff, preservando demais mudanças locais. E2 permanece sem prontidão.
