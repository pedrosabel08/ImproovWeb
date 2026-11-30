# Prédio 3D — Critérios de aceitação

**Versão:** 1.0 — 25/11/2026

Checklist para homologação. Cada item deverá ter evidência reproduzível (teste automatizado, inspeção de estado/histórico ou captura de tela, conforme aplicável). Testar operações mutáveis em ambiente isolado, com dados descartáveis; não validar decisões reais em produção. Os critérios descrevem resultados esperados, não testes já executados.

A [matriz de evidências](08-relatorio-implementacao-final.md#14-matriz-dos-critérios-de-aceitação) registra a cobertura de cada CA. O ensaio operacional no Max foi dispensado pelo usuário nesta entrega. A verificação do contrato de exportação continua aplicável.

## CA01 — Preservação e interface

- [ ] Abrir obra/modelo/versão e navegar em Órbita, Caminhada e Voo; demais ferramentas existentes continuam funcionando, incluindo pavimentos, ambientes, PDF, mapa, sol, versões, configuração espacial e medição.
- [ ] Ativar/desativar fotografia nos três modos, mantendo pose e contexto conforme regras do controlador; Esc não perde trabalho silenciosamente.
- [ ] Comparar visual com `referencias-visuais/visao_finalizador.png`: barra compacta em uma linha, câmera no topo, controles essenciais, guias, opções avançadas, imagem ativa e Salvar ângulo; ausência de botão Gerar captura e rótulos redundantes.
- [ ] Central suspensa abre pelo cabeçalho e fecha sem alterar enquadramento/canvas; seleção de imagem permanece identificada. Nomes longos não deformam a barra.
- [ ] Quatro guias podem ser acionadas independentemente; respeitam recorte e câmera, não alteram pose nem aparecem em capturas.
- [ ] Menu de opções avançadas abre para cima, controles acessíveis com tooltip; temas e resoluções suportadas não apresentam sobreposição impeditiva.

## CA02 — Rascunhos e biblioteca

- [ ] Finalizador seleciona imagem atribuída e salva múltiplos ângulos; cada um preserva câmera, recorte, óptica, sol, autor, versão GLB, vínculo e captura automática. Status operacional não muda, sem notificação de envio.
- [ ] Rascunho pode ser restaurado após recarregar página, editado, duplicado e excluído conforme permissão; duplicação preserva origem sem sobrescrever original.
- [ ] Falha na geração/gravação da captura é informada e recuperável; não há submissão de proposta sem prévia válida nem sucesso falso.
- [ ] Salvar sem vínculo mantém enquadramento na biblioteca da obra, compartilhado para consulta/reaproveitamento; não permite envio para revisão.
- [ ] Outro colaborador reaproveita via cópia para imagem própria; original mantém conteúdo e autoria. Não pode editar/excluir original sem autorização.

## CA03 — Envio e revisão

- [ ] Central suspensa lista imagens por status e responsável, filtro Minhas/Todas, detalhe com rascunhos, envios e escolha; clicar na miniatura restaura câmera sem alterar seleção para envio.
- [ ] Selecionar subconjunto de rascunhos e confirmar gera um envio numerado por imagem. Não selecionados permanecem rascunhos. Propostas enviadas são imutáveis.
- [ ] Prévia aparece no Flow Review interno sem upload manual; identificação de imagem, proposta, autor e envio é coerente. Abrir no Prédio 3D restaura versão e câmera quando disponíveis.
- [ ] Segundo envio durante revisão é bloqueado no frontend e backend; novos rascunhos continuam permitidos. Clique duplo/retry não duplica envio.
- [ ] Aprovador consulta fila autorizada, escolhe imagem e navega pelas propostas na galeria recolhível; barra de revisão mantém contexto e ações previstas no mockup `referencias-visuais/visao_aprovador.png`.
- [ ] Aprovador cria proposta derivada sem alterar original; autoria e origem registradas; pode sugerir ou escolher conforme competência, sem segundo envio ativo.

## CA04 — Comparação, central expandida e comentários

- [ ] Central expandida conforme `referencias-visuais/central_angulos_expandida.png`: resumo e lista por imagem, filtros, detalhe, histórico; contagens não confundem imagens com ângulos; sem badges de aprovação independente de cada proposta.
- [ ] Comparação conforme `referencias-visuais/comparacao.png`: 2/3/4 capturas, troca de propostas, ampliação, proporção real preservada, retorno ao contexto; não precisa carregar múltiplos GLBs.
- [ ] Comparar várias propostas não permite escolher mais de um candidato oficial; alternar preview não grava decisão.
- [ ] Comentários conforme `referencias-visuais/comentarios.png`: captura 2D, marcações existentes, painel, respostas conforme permissões, troca de proposta; coordenadas permanecem corretas após zoom/redimensionamento.
- [ ] Comentários permanecem vinculados à captura original e acessíveis no histórico; não migram automaticamente a novas perspectivas. Retorno ao 3D/comparação preserva contexto.

## CA05 — Decisão operacional e encerramento

- [ ] Solicitar ajustes mantém P00 e registra histórico/observações conforme Flow Review; permite novo envio numerado com propostas derivadas, novas e rascunhos existentes (RN03).
- [ ] Escolher ângulo transiciona imagem para R00 e mantém exatamente uma escolha vigente. Escolhido com ajustes também avança R00 e conserva observações, respeitando status de função existente.
- [ ] Após escolha, demais propostas e rascunhos ficam arquivados, consultáveis e bloqueados; criação/edição/envio negados. Não escolhidos não recebem aprovação/reprovação individual (RN01).
- [ ] Decisões em Flow Review e Prédio 3D produzem os mesmos efeitos operacionais e histórico, ciência, bloqueios e notificações aplicáveis. Mudança aparece na outra interface sem divergência persistente.
- [ ] Dois aprovadores simultâneos, inclusive em interfaces ou versões GLB diferentes, não geram duas escolhas vigentes; conflito é tratado explicitamente.
- [ ] Falha na publicação da mídia ou notificação tem tratamento recuperável, sem duplicar decisão ou transição, e com informação correta ao usuário.

## CA06 — Troca, versões e transferência

- [ ] Troca autorizada de proposta histórica elegível exige justificativa, mantém R00, substitui escolha vigente e preserva anterior no histórico; finalizador recebe notificação e impacto no planejamento é sinalizado, sem recálculo automático (RN04).
- [ ] Reabertura autorizada exige justificativa e retorna P00, permitindo novo ciclo, preservando escolhas e envios históricos. Testar semântica de escolha vigente conforme plano técnico aprovado.
- [ ] Nova versão GLB não altera propostas, capturas, envios ou escolhas anteriores. Reaproveitar em nova versão cria proposta distinta após conferência; versão original preservada (RN05).
- [ ] Modelo histórico ausente: captura permanece consultável quando disponível; restauração informa erro e não carrega modelo incorreto silenciosamente.
- [ ] Transferir tarefa com rascunhos transfere edição ao novo finalizador, mantém autoria e bloqueia escrita do anterior mesmo em sessão aberta; repetir com envio ativo e com escolha vigente, sem reiniciar estado (RN06).

## CA07 — Permissões e segurança

- [ ] Colaborador com acesso à obra consulta imagens de outros responsáveis, mas não cria, modifica, exclui, vincula ou envia propostas delas sem autorização específica.
- [ ] Finalizador não aprova por mera atribuição; aprovador não autorizado para determinada imagem não decide. Repetir por chamadas diretas ao backend, não apenas UI.
- [ ] IDs de obra/imagem/tarefa/proposta/envio/versão incompatíveis são rejeitados; acesso a captura privada e exportação respeita autorização; sessão e CSRF validados em escritas.
- [ ] Estado da imagem e atribuição são revalidados em cada escrita. Edições concorrentes não sobrescrevem mudanças sem tratamento de conflito.

## CA08 — Exportação manual e regressão

- [ ] Exportar câmera escolhida pelo Flow e Prédio 3D produz arquivo compatível com script Max existente, sem plugin novo; proposta tradicional sem câmera não oferece falsa exportação.
- [ ] Importar em cena de referência no 3ds Max e comparar pontos de controle, pose, lente, proporção, horizonte e correção vertical; validar escala/pivô/eixos e parâmetros solares suportados pelo script. Registrar tolerâncias e evidência no plano técnico antes da homologação.
- [ ] Importação não altera inadvertidamente geometria, materiais ou outras câmeras; exportação não muda etapa nem envia nova aprovação.
- [ ] Após troca, exportar obtém somente a escolha vigente; arquivo antigo permanece histórico e não é atualizado automaticamente.
- [ ] Fluxo tradicional de toons funciona sem GLB, inclusive aprovação e ajustes; coexistência de origens preserva consumidores existentes. Aprovação externa não sofre alterações no escopo.
- [ ] Medir abertura inicial, restauração de câmera, fluidez de navegação, memória e requisições antes/depois em cenário comparável. Não introduzir carregamentos desnecessários do GLB; definir orçamento mensurável no plano técnico, sem alegar metas já acordadas.

## Homologação e saída

Codex deve relacionar cada CA/RN à etapa de implementação, arquivos e testes. Registrar falhas, limitações e evidências. A aprovação do plano técnico precede qualquer implementação; a homologação funcional e visual precede liberação. Não considerar mockup isolado ou teste unitário suficiente para comprovar integração operacional completa.

## Complementação de homologação

Validar a matriz operacional da RN04, inclusive Finalização em andamento, renderização em fila ou execução, pós-produção em andamento, primeira entrega aplicável e R01. Verificar competência exclusiva de Gestão e Direção para reabertura. Testes persistentes usam banco temporário isolado e integrações simuladas, pois o ambiente local compartilha o banco de produção. Confirmar o esquema ativo antes de aplicar migration e executar regressão com o Flow Import v0.2 e cena de referência antes de homologar exportação.
