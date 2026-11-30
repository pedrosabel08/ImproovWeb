# Prédio 3D — Especificação visual e de interação

**Versão:** 1.0 — 25/11/2026

A inspeção das cinco telas, os resultados por resolução e os limites da fixture visual estão no [relatório de implementação](08-relatorio-implementacao-final.md#11-evidências-visuais).

Os cinco arquivos abaixo já foram adicionados pelo usuário ao repositório, na pasta `referencias-visuais/`. Usar os caminhos relativos sem renomear. Os mockups definem linguagem e hierarquia; as regras de negócio prevalecem sobre textos, números, exemplos e inconsistências das imagens. Não redesenhar a interface a cada mudança de estado.

## 1. Princípios comuns

- Edifício e entorno são o foco da experiência 3D. Evitar painéis permanentes que reduzam a viewport ou alterem o enquadramento ao abrir.
- Interface escura, compacta, com ícones de contorno simples, tipografia discreta, divisórias leves, azul para seleção/navegação e verde para ação principal ou câmera ativa. Amarelo para atenção/pendências. Preservar compatibilidade com tema claro existente.
- Manter cabeçalho com obra, modelo/versão, versões, configurações, Central de Ângulos e alternância Prédio 3D/mapa arquitetônico; preservar menu lateral e ViewCube. Ícones sem rótulo têm tooltip e nome acessível.
- Menus flutuantes abrem e fecham com transições discretas, sem redimensionar canvas. Esc e clique externo fecham menus quando apropriado, respeitando edições pendentes. Evitar conflito com atalhos de navegação.
- O modelo fotorealista dos mockups é ilustrativo, não uma exigência de qualidade do render GLB nem mídia real de obra. Não inventar miniaturas para imagens sem captura.

## 2. Visão do finalizador — fotografia

![Referência visual do finalizador](referencias-visuais/visao_finalizador.png)

### Navegação e barra fotográfica

Manter Órbita, Caminhada e Voo juntos no topo; botão de câmera independente, verde quando ativo, neutro quando inativo. A barra de fotografia aparece apenas quando a ferramenta está ativa, flutuante em uma única linha compacta. Não repetir título ou ícone Fotografia na barra.

Ordem: **Altura | Distância | Lente | 4:5 (ícone de recorte + proporção atual) | Horário solar | Guias (ícone) | Opções avançadas (ícone) | Imagem ativa | Salvar ângulo.**

Valores são controles acessíveis, não simples indicadores estáticos. Preservar ajustes de câmera existentes; opções avançadas abrem para cima, com coordenadas, direção, inclinação, horizonte, correção vertical, data solar e demais ajustes pertinentes. A definição geométrica de distância nos diferentes modos ainda deve ser validada tecnicamente; não exibir valor enganoso.

Nome da imagem ativa clicável, com troca rápida entre imagens autorizadas e opção Sem vínculo. Truncar nomes longos, mostrar nome completo em tooltip. O vínculo permanece visível quando a Central estiver fechada. Salvar ângulo cria rascunho e captura automática; não exibir botão Gerar captura.

### Guias de composição

Ícone dedicado junto às opções avançadas, abrindo popover para cima, com quatro toggles independentes: Regra dos terços, Centro, Linha do horizonte e Verticais. Permitir combinações e destacar o ícone quando alguma guia estiver ativa. Traços finos e discretos: grade 3×3, cruz central, linha do horizonte calculada conforme câmera e referências verticais. As guias devem respeitar o recorte efetivo da composição (não necessariamente toda a viewport); não fazem parte da captura exportada. Guias e correção de perspectiva são conceitos distintos: ativar a guia não altera a câmera. O cálculo exato das guias e persistência de preferências de exibição devem ser validados tecnicamente.

### Central suspensa — dois níveis

Ancorada ao botão do cabeçalho, recolhida por padrão. No primeiro nível: lista de imagens contratadas, busca, filtro Minhas/Todas, status por imagem (Não enviada, Em aprovação, Em ajustes, Escolhida), responsável e contagens de propostas/rascunhos. Acesso à biblioteca Sem vínculo e à Central expandida. Indicadores resumidos não devem duplicar informação desnecessariamente.

Ao clicar em uma imagem, o conteúdo do próprio menu muda para seu detalhe: seta Voltar, nome, responsável e status, grupos/abas Rascunhos, Envios e Escolhido. Rascunhos em grade compacta com miniatura, nome e menu contextual. Clicar na miniatura restaura a câmera; caixas de seleção independentes permitem escolher múltiplos rascunhos para envio. Rodapé com quantidade selecionada e Enviar para aprovação. O histórico de envios é agrupado, com originais bloqueados. O ângulo escolhido aparece em destaque quando existir. Outros colaboradores têm consulta, sem controles de escrita não autorizados.

A visualização do segundo nível foi definida funcionalmente, mas não recebeu um mockup final fiel à referência; não utilizar o mockup rejeitado que deslocava o painel para a esquerda ou mudava o empreendimento.

## 3. Visão do aprovador

![Referência visual do aprovador](referencias-visuais/visao_aprovador.png)

Mesmo cabeçalho, viewport, navegação e Central suspensa. Filtro inicial de imagens em aprovação sob sua competência; demais filtros e busca continuam disponíveis. Fechar a central sem perder imagem/ângulo ativos.

Ao abrir um envio: galeria inferior flutuante de miniaturas, recolhível, com indicação de envio e proposta atualmente visualizada. Clicar em miniatura restaura câmera quando disponível. Barra inferior de revisão com nome da imagem, índice da proposta, anterior/próximo, Comentários, Comparar, Nova proposta, Solicitar ajustes, Escolhido com ajustes e Escolher ângulo. A escolha é única e confirmada; navegar por miniaturas não aprova nada.

Nova proposta entra no mesmo contexto fotográfico do finalizador, preservando a origem. Ao voltar à revisão, restaurar o contexto. O ícone de câmera só deve indicar fotografia ativa quando efetivamente ativa, mesmo que o mockup mostre destaque em revisão. Não confundir seleção visual com escolha oficial.

## 4. Central de Ângulos expandida

![Referência visual da Central expandida](referencias-visuais/central_angulos_expandida.png)

Página de gerenciamento acessível pelo ícone de expandir no menu. Preservar cabeçalho e oferecer retorno ao 3D mantendo obra, imagem e contexto. Layout principal com lista de imagens e painel de detalhe; resumo por status, busca, filtro por colaborador/status e visualização lista/grade conforme referência. Contagens referem-se a imagens, não aprovações de ângulos.

Colunas: identificação/nome, miniatura disponível, quantidade de ângulos, status da imagem, responsável e atualização. Painel de detalhe com propostas, comentários, histórico e detalhes. Mostrar agrupamento por envio e rascunhos, escolha vigente, autoria e origem. Ações dependem da permissão e do estado da imagem; criar/abrir fotografia retorna ao visualizador. Não realizar aprovação coletiva de várias imagens via seleção de linhas; a finalidade de seleção de linhas do mockup não foi validada, portanto não introduzir ações em massa sem definição.

**Correção obrigatória do mockup:** retirar badges de aprovação individual dos cartões. Antes da decisão, a imagem está Em aprovação e nenhum ângulo está oficialmente escolhido. Após a decisão, a imagem está Escolhida (ou escolhida com ajustes), existe exatamente um destaque oficial e os demais ficam no histórico. Não manter simultaneamente imagem Em aprovação e proposta Escolhida no ciclo corrente.

O fluxo resumido P00 → revisão → R00 → EF é informativo, não cria novas etapas de banco nem altera o processo existente.

## 5. Comparação

![Referência visual da comparação](referencias-visuais/comparacao.png)

Área dedicada, com retorno ao contexto anterior, nome da imagem e envio. Comparar 2, 3 ou 4 capturas conforme referência, com galeria de propostas para substituir os itens exibidos, ampliação individual e tela cheia. Comparação baseada em capturas estáticas, evitando carregar múltiplas cenas 3D simultaneamente.

Preservar proporção real das capturas sem distorção ou recorte enganoso; usar espaço neutro quando necessário. O mockup mostra exemplos horizontais com rótulo 4:5; isso não define a geometria correta. Exibir parâmetros quando disponíveis. Comparação pode servir também ao finalizador para avaliar rascunhos, mas sem ações de aprovação quando não autorizado.

Separar visualmente: proposta exibida, proposta candidata à escolha e escolha oficial já confirmada. Apenas um candidato para decisão, independentemente de quantas capturas estão em comparação. A barra de decisão aplica à imagem. Comentários abrem a proposta correspondente. O mecanismo específico de preenchimento/substituição dos painéis pode ser refinado no plano técnico sem alterar o conceito.

## 6. Comentários e marcações

![Referência visual dos comentários](referencias-visuais/comentarios.png)

Área dedicada de revisão 2D: captura ampliada com zoom e navegação, ferramentas de marcação compactas à esquerda da imagem, painel de comentários à direita e galeria inferior. Reaproveitar recursos existentes do Flow Review (ponto, retângulo, círculo, desenho livre, cor, comentários e respostas). Outras ferramentas ilustradas no mockup só se existentes ou explicitamente validadas; não ampliar escopo por causa do desenho. Possibilidade de ocultar marcações para inspeção limpa.

Cada comentário/marcação pertence à captura e proposta originais. Coordenadas relativas à imagem devem permanecer corretas com zoom/redimensionamento. Alternar ângulo troca captura e comentários correspondentes; acesso a todos os comentários da imagem deve deixar clara a proposta de origem. Respostas e anexos conforme suporte e permissões existentes. Não transferir automaticamente marcações para outra perspectiva.

Botões de decisão continuam referindo-se à imagem, com escolha de um único candidato. Retornar ao 3D ou à comparação mantendo o contexto. Não implementar comentários espaciais 3D neste escopo.

## 7. Estados de interface

Prever carregamento, ausência de propostas, falta de captura, erro de gravação/envio, acesso somente leitura, modelo histórico indisponível e conflito de alteração concorrente. A interface não deve mostrar sucesso antes da confirmação do servidor. Em telas menores, adaptar/recolher controles sem ocultar ações essenciais; a referência é desktop, dimensões e breakpoints não foram formalmente aprovados. Não introduzir uma experiência mobile redesenhada sem necessidade.
