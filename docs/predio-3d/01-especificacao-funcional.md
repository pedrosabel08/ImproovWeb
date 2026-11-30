# Prédio 3D — Especificação funcional

**Versão 1.0 · 25/11/2026.** Referência aprovada para a implementação E1–E4 autorizada pelo usuário. O estado realizado e a evidência de cada etapa estão no [relatório de implementação](08-relatorio-implementacao-final.md).

Documentos associados [Interface](02-especificacao-visual.md), [Regras de negócio](03-regras-de-negocio.md), [Plano técnico](04-plano-tecnico.md) e [Aceitação](05-criterios-de-aceitacao.md).

## 1. Objetivo e escopo

Transformar o Prédio 3D do Flow em uma ferramenta de produção integrada ao processo interno de escolha de ângulos P00. Substituir progressivamente a geração e postagem manual de toons pela definição de câmeras interativas, com prévias automáticas, aprovação interna e exportação da câmera escolhida ao 3ds Max.

A imagem contratada é a unidade de produção e aprovação. Cada ângulo é uma proposta de câmera para essa imagem. Uma imagem admite múltiplas propostas, mas somente uma escolha vigente, independentemente da versão do GLB. A escolha não é uma aprovação independente de cada ângulo.

Preservar o processo tradicional de envio de arquivos pelo Flow Review, inclusive para obras sem GLB. Não incluir aprovação de clientes, plugin direto do Max, galeria independente de capturas, novos modos de navegação ou efeitos cinematográficos neste escopo.

## 2. Conceitos

| Entidade | Significado |
|---|---|
| Obra | Contexto de acesso e agrupamento das imagens e modelos. |
| Imagem contratada | Item de produção já existente no Flow, associado à tarefa de Finalização. |
| Enquadramento/ângulo | Proposta de câmera, com pose, óptica, recorte, iluminação e referência ao modelo. |
| Captura | Representação 2D automática do enquadramento, usada em miniaturas, revisão e comentários; não é uma entidade que o usuário administra separadamente. |
| Rascunho | Proposta editável, ainda não submetida à decisão operacional. |
| Envio | Conjunto de propostas de uma imagem enviado em um ciclo de revisão (Envio 1, 2 etc.). |
| Escolha | Decisão interna sobre a imagem que referencia exatamente um ângulo vigente. |
| Versão GLB | Versão do modelo usada para criar a proposta; não equivale ao número do envio. |
| Sem vínculo | Enquadramento salvo na biblioteca da obra, ainda sem imagem contratada. |

## 3. Fluxo de ponta a ponta

```mermaid
flowchart TD
 A[Abrir obra e modelo] --> B[Explorar: Órbita, Caminhada ou Voo]
 B --> C{Imagem selecionada?}
 C -->|Sim| D[Fotografar para a imagem]
 C -->|Não| E[Fotografar livremente]
 D --> F[Salvar câmera e captura automática]
 E --> G[Salvar sem vínculo]
 G --> H[Reaproveitar e vincular a imagem autorizada]
 H --> F
 F --> I[Rascunhos da imagem]
 I --> J[Selecionar propostas e enviar em conjunto]
 J --> K[Revisão interna: Flow Review ou Prédio 3D]
 K --> L{Decisão sobre a imagem}
 L -->|Solicitar ajustes| M[P00: preparar novo envio]
 M --> I
 L -->|Escolhido ou escolhido com ajustes| N[R00: um ângulo vigente]
 N --> O[Arquivar demais propostas e bloquear criação]
 O --> P[Exportar câmera escolhida]
 P --> Q[Importar com script existente no 3ds Max]
 Q --> R[Continuar produção normal]
 N -->|Troca autorizada| N
 N -->|Reabertura autorizada| M
```

## 4. Jornada do finalizador

1. Abrir a obra, selecionar modelo e versão e navegar normalmente. O edifício e o entorno permanecem protagonistas.
2. Abrir a Central de Ângulos no cabeçalho. O filtro inicial proposto é Minhas imagens; Todas as imagens permite consulta conforme acesso à obra. A seleção identifica a imagem contratada ativa, inclusive quando a central é recolhida.
3. Ativar a fotografia pelo botão de câmera junto aos controles de navegação. Fotografia é ferramenta, não quarto modo de navegação; deve funcionar com Órbita, Caminhada e Voo.
4. Ajustar a câmera: altura, distância, lente, proporção, horário solar, guias e opções avançadas. Salvar ângulo grava o enquadramento e sua captura automaticamente, sem envio ou notificação.
5. Na central, consultar miniaturas, restaurar a câmera ao clicar na prévia, editar/duplicar/excluir rascunhos permitidos, selecionar várias propostas para um envio. Seleção para envio e câmera atualmente visualizada são estados distintos.
6. Confirmar envio agrupado por imagem. As propostas submetidas ficam imutáveis. Um único envio ativo por imagem. O sistema disponibiliza as prévias no Flow Review interno, sem postagem manual do colaborador.
7. Receber decisão interna. Em ajustes, preparar o próximo envio. Se escolhida, consultar/exportar a câmera oficial e continuar R00 com o script de importação existente.

O fluxo dirigido à imagem é principal; exploração sem vínculo é alternativa complementar. A seleção de outra imagem não deve vincular silenciosamente um rascunho em edição nem sobrescrever seu original. A estratégia de confirmação de alterações pendentes deve ser detalhada no plano técnico.

## 5. Jornada do aprovador

A aprovação é exclusivamente interna. O aprovador acessa imagens sob sua competência, independentemente do finalizador atribuído. Central, comparação, comentários e visualizador são contextos de um mesmo fluxo.

- Consultar fila de imagens em aprovação e histórico de envios; navegar pelas propostas de uma imagem.
- Restaurar a câmera de propostas 3D na versão correspondente. Para propostas tradicionais sem câmera, oferecer a visualização da mídia, sem prometer restauração 3D.
- Comparar capturas estáticas lado a lado, selecionar apenas um candidato para escolha e abrir comentários 2D vinculados à proposta.
- Solicitar ajustes na imagem, mantendo P00; escolher um ângulo ou escolher com ajustes, avançando a imagem para R00 conforme operação existente.
- Quando necessário, abrir fotografia a partir de uma proposta, ajustar a câmera e salvar uma nova proposta de autoria do aprovador, sem sobrescrever a submissão original. Pode sugerir a nova proposta ou escolhê-la diretamente, se autorizado. O plano técnico deve definir como registrar essa proposta no histórico de revisão, sem criar um segundo envio ativo.

## 6. Integração operacional

### Flow Review interno

Os dois pontos de entrada (Flow Review e Prédio 3D) devem usar a mesma decisão operacional, com estado, histórico, permissões e notificações coerentes. O Flow Review recebe a captura da proposta 3D como mídia revisável; a proposta deve conservar vínculo com os dados de câmera, versão, autor e envio. A ação Abrir no Prédio 3D restaura a câmera quando disponível. O Review não precisa carregar o GLB para aprovar ou comentar capturas.

Não sincronizar cegamente flags independentes de aprovação. O Codex deve investigar reaproveitamento da operação tradicional e seus consumidores, incluindo vínculos com tarefa, histórico, ciência, bloqueios, publicação de mídia e eventos. A estrutura de persistência concreta e eventual convivência de origens no mesmo envio são decisões técnicas a validar; não desativar o processo tradicional.

### Flow Connect e planejamento

Usar os eventos existentes ou adaptá-los de forma compatível para envio/revisão, escolha, ajustes, troca e reabertura, conforme regras vigentes. Evitar notificações duplicadas e não notificar por simples rascunho. Troca/reabertura exigem notificação ao finalizador e sinalização de impacto no planejamento, sem recalcular prazos automaticamente.

### 3ds Max

Exportação manual, disponível para a câmera oficialmente escolhida, pelo Flow ou Prédio 3D. O usuário informou que já existe script funcional de importação no 3ds Max. Preservar seu formato e comportamento; inspecionar o contrato real antes de alterá-lo. Não implementar plugin ou integração direta. A escolha e a exportação são operações distintas: exportar não altera a etapa de produção. Conferir posição, orientação, escala, lente, proporção e perspectiva após a reformulação; confirmar quais parâmetros solares o script efetivamente suporta.

## 7. Preservar / reformular / retirar

| Preservar | Reformular | Retirar da experiência |
|---|---|---|
| Navegação, pavimentos/ambientes, PDF, mapa, versões, configuração espacial, terreno/entorno, estudo solar, medição e funcionalidades existentes fora do escopo | HUD fotográfica, biblioteca de propostas, autorização por tarefa, integração operacional, miniaturas e comentários | Fotografia como modo de navegação independente, quando aplicável |
| Dados ópticos, pose local, versão GLB, restauração e exportação já existentes | Captura automática, ciclo de envio, escolha única por imagem | Botão manual Gerar captura e gerenciamento independente de capturas |
| Histórico e segurança existentes | Aprovação interna compartilhada e rastreável | Preferência/aprovação 3D independente como fonte de decisão operacional |

A retirada de controles não implica apagar dados históricos, endpoints ou estruturas sem análise de compatibilidade. A transição dos registros legados deve ser definida pelo Codex.

## 8. Limites da especificação

As decisões funcionais foram validadas em conversa. Os mockups são referências e os relatórios anteriores descrevem o estado observado em cada etapa. A implantação depende da homologação dos pontos ainda abertos no relatório de implementação, incluindo elegibilidade com dados representativos e compatibilidade com o banco de destino.
