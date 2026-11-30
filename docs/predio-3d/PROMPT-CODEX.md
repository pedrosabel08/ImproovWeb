# Prompt para Codex — elaborar plano técnico (não implementar)

Leia integralmente `docs/predio-3d/01-especificacao-funcional.md`, `02-especificacao-visual.md`, `03-regras-de-negocio.md`, `05-criterios-de-aceitacao.md` e as cinco imagens em `docs/predio-3d/referencias-visuais/`. Elas são as referências funcionais e visuais acordadas. Em divergência, prevalecem as regras de negócio; especialmente: aprovação por imagem contratada, uma única escolha vigente, não por ângulo nem por versão GLB.

**Tarefa:** inspecionar o código existente em modo de leitura e elaborar `docs/predio-3d/04-plano-tecnico.md`. Não implementar alterações de produto, migrations, deploy, mudanças no banco, decisões reais, notificações ou envios. A única alteração autorizada é a criação desse documento. Preserve mudanças locais existentes. Não use banco compartilhado para testes mutáveis.

## Investigação

1. Mapear visualizador Prédio 3D, HUD, fotografia, biblioteca, óptica, captura, revisão, GLB, permissões e exportação. Identificar arquivos, funções, rotas, tabelas, testes e dependências atuais, distinguindo fatos observados de hipóteses.
2. Inspecionar Flow Review interno, operação de escolha, ajustes, troca, histórico de mídia/envios, comentários, função Finalização, ciência, bloqueios, publicação NAS/VPS, planejamento e eventos Flow Connect. Não modificar fluxo externo. Confirmar estado real do esquema quando possível por inspeção segura; backup/migration não equivalem a banco ativo.
3. Propor integração com fonte única de decisão operacional e compatibilidade com propostas tradicionais. Avaliar reaproveitamento de `angulos_imagens`, `historico_aprovacoes_imagens`, `imagem_enquadramentos_3d` e serviços existentes versus entidade comum, justificando custo e migração. Não espelhar flags independentes. Garantir unicidade por imagem, transações, idempotência, autorização e recuperação de falhas pós-commit.
4. Verificar script de importação de câmera no 3ds Max já funcional segundo o usuário. Identificar contrato atual, preservação da exportação manual, parâmetros suportados, teste de regressão e tolerâncias de correspondência. Sem plugin novo. Se script não estiver no repositório, registrar dependência, não inventar formato.
5. Analisar as oito RN e todos os CA; explicar como cada um será atendido. Resolver ou destacar para decisão as pendências técnicas listadas, em particular reabertura/troca em etapas avançadas, proposta própria do aprovador, elegibilidade histórica, permissões, distância fotográfica, guias no recorte, captura automática, compatibilidade/migração e mistura de origens no envio.
6. Avaliar UX conforme referências: preservar shell, modelo protagonista, fotografia independente da navegação, barra compacta, Central dropdown em dois níveis, detalhe dos rascunhos, revisão, Central expandida, comparação 2D e comentários. Não copiar inconsistências dos mockups; não propor novo design geral.

## Estrutura obrigatória de 04-plano-tecnico.md

- Resumo executivo e diagnóstico atual com evidência (arquivo/função/linha quando útil).
- Matriz preservar/reformular/descontinuar; dependências e lacunas.
- Arquitetura-alvo, identidade de proposta, estado/ciclo, integração operacional e estratégia de migração sem perda de histórico.
- Modelo de dados/constraints e plano de compatibilidade; distinguir propostas de mudanças já existentes.
- Contratos de API, autorização por ação e tratamento de concorrência, erros, retries, publicação e notificações.
- Plano frontend por tela/componente, mapeado às referências visuais.
- Exportação Max e regressão; riscos de escala, pivô, óptica e versões.
- Etapas incrementais com objetivos, arquivos previstos, dependências, riscos, rollback e critérios de saída. Priorizar validação do contrato Max e da operação compartilhada antes de mudanças amplas de UI.
- Matriz de rastreabilidade RN01–RN08 e CA01–CA08; testes unitários, integração, E2E, segurança, visual e desempenho. Definir métricas de comparação com baseline.
- Pendências de decisão, limitações da investigação e perguntas objetivas para validação humana.

Ao concluir, apresente o caminho do documento, resumo das alternativas e decisões que exigem validação. Aguarde aprovação explícita do plano antes de implementar. Não trate a criação do plano como autorização para executar as etapas.
