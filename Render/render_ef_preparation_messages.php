<?php

/** Technical codes remain untouched in evidence; presentation is evidence based. */
function render_ef_preparation_message(array $row, ?array $capture = null): array
{
    $e = $row['evidence'];
    $code = $e['blocker_code'] ?? '';
    if ($code === 'SNAPSHOT_INDISPONIVEL' && $capture) {
        if (in_array($capture['estado'], ['PENDENTE','CAPTURANDO'], true)) {
            $code = 'CAPTURA_PENDENTE';
        } elseif ($capture['estado'] === 'ERRO') {
            $code = 'CAPTURA_ERRO';
        }
    }
    $messages = [
        'SNAPSHOT_INDISPONIVEL' => ['Configurações do render indisponíveis','As configurações do render aprovado ainda não foram recuperadas.','Solicite a recuperação ou descarte a preparação para usar o envio tradicional.','recover'],
        'CAPTURA_PENDENTE' => ['Captura das configurações pendente','O sistema está aguardando a recuperação das configurações do render original.','Aguarde a captura. A análise será atualizada automaticamente.',null],
        'CAPTURA_ERRO' => ['Falha ao recuperar as configurações','A última tentativa não conseguiu recuperar as configurações do render aprovado.','Tente recuperar novamente. Se a origem não estiver mais disponível, use o envio tradicional.','recover'],
        'SNAPSHOT_INSUFICIENTE' => ['Configurações do render incompletas','As configurações preservadas não permitem preparar o envio com segurança.','Consulte os detalhes e corrija a origem antes de reprocessar.',null],
        'SNAPSHOT_AMBIGUO' => ['Mais de uma configuração de origem','Há mais de um snapshot associado à origem aprovada.','A associação precisa de revisão técnica.',null],
        'RENDER_APROVADO_NAO_LOCALIZADO' => ['Render aprovado não identificado','Não foi possível identificar a versão aprovada que deve servir de origem.','Confira a aprovação na Gestão de Renders.',null],
        'TENTATIVA_APROVADA_NAO_LOCALIZADA' => ['Render aprovado não identificado','A aprovação não possui uma tentativa de render identificável com segurança.','Confira o histórico de aprovação na Gestão de Renders.',null],
        'AMBIGUIDADE_VERSAO_APROVADA' => ['Mais de um render de origem encontrado','Múltiplos renders correspondem à revisão aprovada vigente.','A origem correta precisa ser confirmada na Gestão de Renders.',null],
        'AMBIGUIDADE_TENTATIVAS_APROVADAS' => ['Mais de uma tentativa aprovada','Múltiplas execuções podem corresponder à imagem aprovada.','Um gestor pode selecionar a tentativa com evidência verificável.','resolve'],
        'APROVACAO_INCONSISTENTE' => ['Aprovação precisa de revisão','O vínculo da tentativa aprovada está inconsistente.','Confira a aprovação na Gestão de Renders.',null],
        'MAX_NAO_LOCALIZADO' => ['Arquivo 3ds Max não localizado','O arquivo final da versão aprovada não foi encontrado.','Confira o arquivo no armazenamento e solicite nova análise.',null],
        'MAX_INACESSIVEL' => ['Arquivo 3ds Max indisponível','O sistema não conseguiu acessar o arquivo final.','Verifique o acesso ao armazenamento e reprocese.',null],
        'MAX_DIVERGENTE' => ['Arquivo diferente da versão aprovada','O arquivo disponível não corresponde à versão aprovada identificada.','Confira a revisão e o arquivo final antes de reprocessar.',null],
        'MAX_ALTERADO_APOS_APROVACAO' => ['Arquivo diferente da versão aprovada','O conteúdo do arquivo mudou desde a versão utilizada no render aprovado.','Recupere o arquivo correspondente à aprovação ou selecione-o para conferência manual.',null],
        'ARQUIVOS_RENDER_INVALIDOS' => ['Arquivos de render incompletos','Um ou mais arquivos necessários estão ausentes ou inválidos.','Confira os arquivos no armazenamento e solicite nova análise.',null],
        'CONFIGURACAO_INCONSISTENTE' => ['Preparação precisa de conferência','Não foi possível comprovar todos os requisitos para o envio automático.','Consulte os detalhes antes de reprocessar ou usar o envio tradicional.',null],
    ];
    [$title,$description,$guidance,$action] = $messages[$code] ?? ['Preparação precisa de atenção','A análise encontrou um impedimento para o envio automático.','Consulte os detalhes para conferir a causa.',null];
    $details = array_filter([
        'Código' => $code ?: null,'Render de origem' => $e['render_origem_id'] ?? $row['render_origem_id'] ?? null,
        'Tentativa' => $e['tentativa_id'] ?? null,'Job de origem' => $e['deadline_job_id'] ?? null,
        'Revisão' => $e['revision'] ?? null,'Snapshot' => $e['snapshot_id'] ?? null,
        'Estado da captura' => $capture['estado'] ?? $e['capture']['estado'] ?? null,
        'Tentativas de captura' => $capture['tentativas'] ?? $e['capture']['tentativas'] ?? null,
        'Erro da captura' => $capture['ultimo_erro'] ?? $e['capture']['ultimo_erro'] ?? null,
        'Última análise' => $e['analyzed_at'] ?? $row['atualizado_em'] ?? null,'Motivo técnico original' => $e['reason'] ?? $row['mensagem'] ?? null,
    ], static fn ($v) => $v !== null && $v !== '');
    return compact('title', 'description', 'guidance', 'action', 'details');
}
