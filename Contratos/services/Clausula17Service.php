<?php

class Clausula17Service
{
    private const BONUS_21_30 = 1;
    private const BONUS_31_PLUS = 2;

    public function buildClausula17(array $funcoes, ?int $colaboradorId = null): array
    {
        // Exceção: colaborador 16 possui valores específicos para modelagem de fachada
        if ($colaboradorId === 16) {
            $trechos = [];

            $trechos[] = '<strong>VII. DO PREÇO E DAS CONDIÇÕES DE PAGAMENTO</strong>';

            $trechos[] = '<strong>Cláusula 17ª.</strong> Em contrapartida à efetiva execução do objeto do presente contrato, a CONTRATANTE pagará à parte CONTRATADA o valor correspondente à complexidade de cada modelagem de fachada de ambiente virtual desenvolvida, conforme exposto abaixo:<br>';

            $linhas = [];

            $linhas[] = '<span class="titulo-funcao">Modelagem de fachada:</span>';

            $linhas[] = '<span>Valor fixo por modelagem de fachada de ambiente virtual desenvolvido conforme a complexidade:</span><br>';

            $linhas[] = '<span>R$ 700,00 - Complexidade baixa;</span>';
            $linhas[] = '<span>R$ 1.000,00 - Complexidade moderada;</span>';
            $linhas[] = '<span>R$ 1.300,00 - Complexidade alta.</span><br>';

            $trechos[] = implode("\n", $linhas);
            $trechos[] = $this->buildParagrafos(false);

            $texto = implode("\n", $trechos);

            return [
                'texto' => $texto,
                'funcoes' => [],
            ];
        }
        // Exceção: colaborador 13 tem preço fixo e ignora demais funções
        if ($colaboradorId === 45) {
            $funcoesNomes = $this->getFuncoesNomes($funcoes);
            $trechos = [];
            $trechos[] = '<strong>VII. DO PREÇO E DAS CONDIÇÕES DE PAGAMENTO</strong>';
            $trechos[] = '<strong>Cláusula 17ª.</strong> Em contrapartida à efetiva execução do objeto do presente contrato, a CONTRATANTE pagará à parte CONTRATADA o valor correspondente à complexidade de cada modelagem de fachada de ambiente virtual desenvolvida, conforme exposto abaixo:<br>';
            $linhas = [
                '<span class="titulo-funcao">Modelagem de fachada:</span>',
                '<span>Valor fixo por modelagem de fachada de ambiente virtual desenvolvido conforme a complexidade:</span><br>',
                '<span>R$ 700,00 - Complexidade baixa;</span>',
                '<span>R$ 1.000,00 - Complexidade moderada;</span>',
                '<span>R$ 1.300,00 - Complexidade alta.</span><br>',
            ];
            $linhas = array_merge($linhas, $this->buildModelagemComposicaoLines($funcoesNomes, true));
            $trechos[] = implode("\n", $linhas);
            $trechos[] = $this->buildParagrafos(false);
            return ['texto' => implode("\n", $trechos), 'funcoes' => $funcoesNomes];
        }
        if ($colaboradorId === 13) {
            $trechos = [];
            $trechos[] = '<strong>VII. DO PREÇO E DAS CONDIÇÕES DE PAGAMENTO</strong>';
            $trechos[] = '<strong>Cláusula 17ª.</strong> Em contrapartida à efetiva execução do objeto do presente contrato, a CONTRATANTE pagará à parte CONTRATADA o valor gradual de acordo com a quantidade de imagens virtuais entregues com suas respectivas imagens conforme exposto na tabela abaixo:<br>';
            $animacaoInfo = $this->getAnimacaoInfo($this->getNivelAnimacao($funcoes));
            $linhas = [$this->buildAnimacaoBlock($animacaoInfo)];
            $trechos[] = implode("\n", $linhas);
            $trechos[] = $this->buildParagrafos(false);
            $texto = implode("\n", $trechos);

            return [
                'texto' => $texto,
                'funcoes' => [],
            ];
        }
        // Exceção: colaborador 39 — usar bloco de finalização, porém com "cenas" (sem referência a prévias / R0)
        if ($colaboradorId === 39) {
            $trechos = [];
            $trechos[] = '<strong>VII. DO PREÇO E DAS CONDIÇÕES DE PAGAMENTO</strong>';
            $trechos[] = '<strong>Cláusula 17ª.</strong> Em contrapartida à efetiva execução do objeto do presente contrato, a CONTRATANTE pagará à parte CONTRATADA o valor gradual de acordo com a quantidade de imagens virtuais entregues com suas respectivas imagens conforme exposto na tabela abaixo:<br>';

            $animacaoInfo = $this->getAnimacaoInfo($this->getNivelAnimacao($funcoes));
            $valor = $animacaoInfo['valor'] ?? 'valor a definir';
            $titulo = $animacaoInfo['titulo'] ?? '';

            $linhas = [];
            $linhas[] = '<p>';
            $linhas[] = '<span class="titulo-funcao">Animação:</span>';
            $linhas[] = '<span class="titulo-funcao">' . $this->escapeHtmlInline($titulo) . '</span>';
            $linhas[] = '<span class="lista-seta-bullet">›</span><span class="lista-seta-text">Produção mínima esperada de 20 cenas finalizadas;</span>';
            $linhas[] = '<span class="lista-seta-bullet">›</span><span class="lista-seta-text">Pagamento de ' . $this->escapeHtmlInline($valor) . ' por cena produzida e finalizada;</span>';
            $linhas[] = '<span class="lista-seta-bullet">›</span><span class="lista-seta-text">Bônus quando produzir de 21 a 30 cenas finalizadas;</span>';
            $linhas[] = '<span class="lista-seta-sub">Pagamento normal das cenas produzidas + pagamento de ' . self::BONUS_21_30 . ' cena' . (self::BONUS_21_30 > 1 ? 's' : '') . ' como bônus.</span>';
            $linhas[] = '<span class="lista-seta-bullet">›</span><span class="lista-seta-text">Bônus quando produzir acima de 31 cenas finalizadas;</span>';
            $linhas[] = '<span class="lista-seta-sub">Pagamento normal das cenas produzidas + pagamento de ' . self::BONUS_31_PLUS . ' cenas como bônus.</span>';
            $linhas[] = '</p>';

            $trechos[] = implode("\n", $linhas);
            $trechos[] = $this->buildParagrafos(false);
            $texto = implode("\n", $trechos);

            return [
                'texto' => $texto,
                'funcoes' => [],
            ];
        }
        // Exceção: colaborador 44 possui tabela própria por volume de cenas.
        if ($colaboradorId === 44) {
            $animacaoInfo = $this->getAnimacaoInfo($this->getNivelAnimacao($funcoes));
            $titulo = $animacaoInfo['titulo'] ?? 'Artista digital Nível não definido';
            $trechos = [];
            $trechos[] = '<strong>VII. DO PREÇO E DAS CONDIÇÕES DE PAGAMENTO</strong>';
            $trechos[] = '<strong>Cláusula 17ª.</strong> Em contrapartida à efetiva execução do objeto do presente contrato, a CONTRATANTE pagará à parte CONTRATADA o valor gradual de acordo com a quantidade de imagens virtuais entregues com suas respectivas imagens conforme exposto na tabela abaixo:<br>';

            $linhas = [];
            $linhas[] = '<p>';
            $linhas[] = '<span class="titulo-funcao">Animação:</span>';
            $linhas[] = '<span class="titulo-funcao">' . $this->escapeHtmlInline($titulo) . '</span>';
            $linhas[] = '<span>Até 9 cenas: R$ 275,00 por cena</span>';
            $linhas[] = '<span>A partir de 10 cenas: R$ 300,00 por cena</span>';
            $linhas[] = '</p>';

            $trechos[] = implode("\n", $linhas);
            $trechos[] = $this->buildParagrafos(false);

            return [
                'texto' => implode("\n", $trechos),
                'funcoes' => [],
            ];
        }

        $funcoesNomes = $this->getFuncoesNomes($funcoes);

        $temFinalizacao = $this->temFinalizacao($funcoesNomes);
        $temPlantaHumanizada = $this->hasFuncao($funcoesNomes, ['planta humanizada', 'planta-humanizada']);
        $temPosProducao = $this->hasFuncao($funcoesNomes, ['pós-produção', 'pos-producao', 'pos producao', 'pos-produção']);
        $temCaderno = $this->hasFuncao($funcoesNomes, ['caderno']);
        $temFiltroAssets = $this->hasFuncao($funcoesNomes, ['filtro de assets', 'filtro assets', 'filtro']);
        $temArquitetura = $temCaderno || $temFiltroAssets;
        $nivelFinalizacao = $this->getNivelFinalizacao($funcoes);
        $finalizacaoInfo = $this->getFinalizacaoInfo($nivelFinalizacao);
        $nivelArquitetura = $this->getNivelArquitetura($funcoes);
        $arquiteturaInfo = $this->getArquiteturaInfo($nivelArquitetura);
        $nivelAnimacao = $this->getNivelAnimacao($funcoes);
        $animacaoInfo = $this->getAnimacaoInfo($nivelAnimacao);

        // Se tiver planta humanizada + finalização, prioriza planta (não exibe bloco/parágrafos de finalização)
        $temFinalizacaoEfetiva = $temFinalizacao && !$temPlantaHumanizada;

        $trechos = [];
        $trechos[] = '<strong>VII. DO PREÇO E DAS CONDIÇÕES DE PAGAMENTO</strong>';
        $trechos[] = '<strong>Cláusula 17ª.</strong> Em contrapartida à efetiva execução do objeto do presente contrato, a CONTRATANTE pagará à parte CONTRATADA o valor gradual de acordo com a quantidade de imagens virtuais entregues com suas respectivas imagens conforme exposto na tabela abaixo:<br>';

        $linhas = [];
        if ($temPosProducao) {
            $linhas[] = '<span class="titulo-funcao">Pós-produção:</span>';
            $linhas[] = '<span>Valor fixo de R$ 60,00 (Sessenta reais) por desenvolvimento de pós-produção para os ambientes virtuais.</span>';
        }
        if ($temArquitetura) {
            $linhas[] = $this->buildArquiteturaBlock($arquiteturaInfo);
        }

        $linhas = array_merge($linhas, $this->buildModelagemComposicaoLines($funcoesNomes));

        if ($temPlantaHumanizada) {
            $linhas[] = $this->buildPlantaHumanizadaBlock($finalizacaoInfo, $nivelFinalizacao);
        } elseif ($temFinalizacaoEfetiva) {
            $linhas[] = $this->buildFinalizacaoBlock($finalizacaoInfo);
        }

        if ($temAnimacao = $this->hasFuncao($funcoesNomes, ['animação', 'animacao'])) {
            $linhas[] = $this->buildAnimacaoBlock($animacaoInfo);
        }

        if (!empty($linhas)) {
            $trechos[] = implode("\n", $linhas);
        }

        $trechos[] = $this->buildParagrafos($temFinalizacaoEfetiva);

        $texto = implode("\n", $trechos);

        return [
            'texto' => $texto,
            'funcoes' => $funcoesNomes,
        ];
    }

    private function getFuncoesNomes(array $funcoes): array
    {
        return array_map(function ($f) {
            return mb_strtolower(trim($f['nome_funcao'] ?? ''), 'UTF-8');
        }, $funcoes);
    }

    private function buildModelagemComposicaoLines(
        array $funcoesNomes,
        bool $interiores = false
    ): array {
        $temModelagem = $this->hasFuncao($funcoesNomes, ['modelagem']);
        $temComposicao = $this->hasFuncao(
            $funcoesNomes,
            ['composição', 'composicao']
        );
        $temAlteracao = $this->hasFuncao(
            $funcoesNomes,
            ['alteração', 'alteracao']
        );

        $sufixo = $interiores ? ' de interiores' : '';
        $linhas = [];

        if (($temModelagem && $temComposicao) || $temAlteracao) {
            $linhas[] = '<span class="titulo-funcao">Modelagem e composição' . $sufixo . ':</span>';
            $linhas[] = '<span>Valor fixo de R$ 50,00 (Cinquenta reais) por modelagem e R$ 50,00 (Cinquenta reais) por composição por ambiente.</span>';
        } else {
            if ($temModelagem) {
                $linhas[] = '<span class="titulo-funcao">Modelagem' . $sufixo . ':</span>';
                $linhas[] = '<span>Valor fixo de R$ 50,00 (Cinquenta reais) por modelagem por ambiente.</span>';
            }

            if ($temComposicao) {
                $linhas[] = '<span class="titulo-funcao">Composição' . $sufixo . ':</span>';
                $linhas[] = '<span>Valor fixo de R$ 50,00 (Cinquenta reais) por composição por ambiente.</span>';
            }
        }

        if (!empty($linhas)) {
            $linhas[] = '<br>';
        }

        return $linhas;
    }

    private function temFinalizacao(array $funcoesNomes): bool
    {
        return $this->hasFuncao($funcoesNomes, ['finalização', 'finalizacao']);
    }

    private function hasFuncao(array $funcoesNomes, array $needles): bool
    {
        foreach ($needles as $needle) {
            if (in_array($needle, $funcoesNomes, true)) {
                return true;
            }
        }
        return false;
    }

    private function getNivelFinalizacao(array $funcoes): ?int
    {
        foreach ($funcoes as $f) {
            $nome = mb_strtolower(trim($f['nome_funcao'] ?? ''), 'UTF-8');

            if (in_array($nome, ['finalização', 'finalizacao'], true)) {
                $nivel = null;

                if (isset($f['nivel_finalizacao'])) {
                    $nivel = (int) $f['nivel_finalizacao'];
                } elseif (isset($f['nivel'])) {
                    $nivel = (int) $f['nivel'];
                }

                if ($nivel && in_array($nivel, [1, 2, 3], true)) {
                    return $nivel;
                }
            }
        }

        return null;
    }

    private function getFinalizacaoInfo(?int $nivel): array
    {
        switch ($nivel) {
            case 1:
                return ['titulo' => 'Artista digital Nivel I - Heartstarter', 'valor' => 'R$ 250,00'];
            case 2:
                return ['titulo' => 'Artista digital Nivel II - Heartmaker', 'valor' => 'R$ 300,00'];
            case 3:
                return ['titulo' => 'Artista digital Nivel III - Heartmaster', 'valor' => 'R$ 380,00'];
            default:
                return ['titulo' => 'Artista digital Nivel não definido', 'valor' => 'valor a definir'];
        }
    }

    private function getNivelAnimacao(array $funcoes): ?int
    {
        foreach ($funcoes as $f) {
            $nome = mb_strtolower(trim($f['nome_funcao'] ?? ''), 'UTF-8');
            if (!in_array($nome, ['animação', 'animacao'], true)) {
                continue;
            }

            $nivel = isset($f['nivel_finalizacao']) ? (int) $f['nivel_finalizacao'] : null;
            if (in_array($nivel, [1, 2, 3], true)) {
                return $nivel;
            }
        }

        return null;
    }

    private function getAnimacaoInfo(?int $nivel): array
    {
        switch ($nivel) {
            case 1:
                return ['titulo' => 'Artista digital Nível I - Heartstarter', 'valor' => 'R$ 230,00 (Duzentos e trinta reais)'];
            case 2:
                return ['titulo' => 'Artista digital Nível II - Heartmaker', 'valor' => 'R$ 275,00 (Duzentos e setenta e cinco reais)'];
            case 3:
                return ['titulo' => 'Artista digital Nível III - Heartmaster', 'valor' => 'R$ 350,00 (Trezentos e cinquenta reais)'];
            default:
                return ['titulo' => 'Artista digital Nível não definido', 'valor' => 'valor a definir'];
        }
    }

    private function getNivelArquitetura(array $funcoes): ?int
    {
        $nivelCaderno = null;
        $nivelFiltroAssets = null;

        foreach ($funcoes as $f) {
            $nome = mb_strtolower(trim($f['nome_funcao'] ?? ''), 'UTF-8');
            if (!in_array($nome, ['caderno', 'filtro de assets', 'filtro assets', 'filtro'], true)) {
                continue;
            }

            $nivel = isset($f['nivel_finalizacao']) ? (int) $f['nivel_finalizacao'] : null;
            if (!in_array($nivel, [1, 2, 3], true)) {
                continue;
            }

            if ($nome === 'caderno') {
                $nivelCaderno = $nivel;
            } elseif ($nivelFiltroAssets === null) {
                $nivelFiltroAssets = $nivel;
            }
        }

        return $nivelCaderno ?? $nivelFiltroAssets;
    }

    private function getArquiteturaInfo(?int $nivel): array
    {
        switch ($nivel) {
            case 1:
                return [
                    'titulo' => 'Arquiteto(a) digital Nível I - Heartstarter',
                    'valor_caderno' => 'R$ 50,00 (Cinquenta reais)',
                    'valor_filtro_assets' => 'R$ 20,00 (Vinte reais)',
                ];
            case 2:
                return [
                    'titulo' => 'Arquiteto(a) digital Nível II - Heartmaker',
                    'valor_caderno' => 'R$ 60,00 (Sessenta reais)',
                    'valor_filtro_assets' => 'R$ 25,00 (Vinte e cinco reais)',
                ];
            case 3:
                return [
                    'titulo' => 'Arquiteto(a) digital Nível III - Heartmaster',
                    'valor_caderno' => 'R$ 75,00 (Setenta e cinco reais)',
                    'valor_filtro_assets' => 'R$ 30,00 (Trinta reais)',
                ];
            default:
                return [
                    'titulo' => 'Arquiteto(a) digital Nível não definido',
                    'valor_caderno' => 'valor a definir',
                    'valor_filtro_assets' => 'valor a definir',
                ];
        }
    }

    private function buildArquiteturaBlock(array $arquiteturaInfo): string
    {
        $titulo = $arquiteturaInfo['titulo'] ?? '';
        $valorCaderno = $arquiteturaInfo['valor_caderno'] ?? 'valor a definir';
        $valorFiltroAssets = $arquiteturaInfo['valor_filtro_assets'] ?? 'valor a definir';

        $html = [];
        $html[] = '<p>';
        $html[] = '<span class="titulo-funcao">Caderno e filtro de assets:</span>';
        $html[] = '<span class="titulo-funcao">' . $this->escapeHtmlInline($titulo) . '</span>';
        $html[] = '<span>Valor fixo de ' . $this->escapeHtmlInline($valorCaderno) . ' por desenvolvimento de caderno de interiores e ' . $this->escapeHtmlInline($valorFiltroAssets) . ' pela separação de assets para a produção dos interiores dos ambientes virtuais.</span>';
        $html[] = '</p>';

        return implode("\n", $html);
    }

    private function buildFinalizacaoBlock(array $finalizacaoInfo): string
    {
        $valor = $finalizacaoInfo['valor'] ?? 'valor a definir';
        $titulo = $finalizacaoInfo['titulo'] ?? '';

        $html = [];
        $html[] = '<p>';
        $html[] = '<span class="titulo-funcao">Finalização:</span>';
        $html[] = '<span class="titulo-funcao">' . $this->escapeHtmlInline($titulo) . '</span>';
        $html[] = '<span class="lista-seta-bullet">›</span><span class="lista-seta-text">Produção mínima esperada de 20 imagens finalizadas no processo de prévias / R0;</span>';
        $html[] = '<span class="lista-seta-bullet">›</span><span class="lista-seta-text">Pagamento de ' . $this->escapeHtmlInline($valor) . ' por imagem produzida e finalizada no processo de prévias / R0;</span>';
        $html[] = '<span class="lista-seta-bullet">›</span><span class="lista-seta-text">Bônus quando produzir de 21 a 30 imagens finalizadas no processo de prévias / R0;</span>';
        $html[] = '<span class="lista-seta-sub">Pagamento normal das imagens produzidas + pagamento de ' . self::BONUS_21_30 . ' imagem' . (self::BONUS_21_30 > 1 ? 's' : '') . ' como bônus.</span>';
        $html[] = '<span class="lista-seta-bullet">›</span><span class="lista-seta-text">Bônus quando produzir acima de 31 imagens finalizadas no processo de prévias / R0;</span>';
        $html[] = '<span class="lista-seta-sub">Pagamento normal das imagens produzidas + pagamento de ' . self::BONUS_31_PLUS . ' imagens como bônus.</span>';
        $html[] = '</p>';

        return implode("\n", $html);
    }

    private function buildPlantaHumanizadaBlock(array $finalizacaoInfo, ?int $nivel): string
    {
        $titulo = $finalizacaoInfo['titulo'] ?? 'Artista Nivel 1 - Heartstarter';
        $valoresPorNivel = [
            1 => [
                'Apto individual - R$ 130,00',
                'Apto Variação (repetição com alteração de poucos itens) - R$ 80,00',
                'Pavimento aptos/garagem - R$ 150,00',
                'Pavimento de garagem (repetição com alteração de poucos itens) - R$ 80,00',
                'Pavimento Lazer/Implantação grande - R$ 200,00',
            ],
            2 => [
                'Apto individual - R$ 150,00',
                'Apto Variação (repetição com alteração de poucos itens) - R$ 90,00',
                'Pavimento aptos/garagem - R$ 180,00',
                'Pavimento de garagem (repetição com alteração de poucos itens) - R$ 90,00',
                'Pavimento Lazer/Implantação grande - R$ 220,00',
            ],
            3 => [
                'Apto individual - R$ 180,00',
                'Apto Variação (repetição com alteração de poucos itens) - R$ 100,00',
                'Pavimento aptos/garagem - R$ 200,00',
                'Pavimento de garagem (repetição com alteração de poucos itens) - R$ 100,00',
                'Pavimento Lazer/Implantação grande - R$ 230,00',
            ],
        ];
        $valores = $valoresPorNivel[$nivel ?? 0] ?? $valoresPorNivel[1];

        $html = [];
        $html[] = '<p>';
        $html[] = '<span class="titulo-funcao">Planta Humanizada:</span>';
        $html[] = '<span class="titulo-funcao">' . $this->escapeHtmlInline($titulo) . '</span>';
        foreach ($valores as $valor) {
            $html[] = '<span class="lista-seta-bullet">›</span><span class="lista-seta-text">' . $this->escapeHtmlInline($valor) . '</span>';
        }
        $html[] = '</p>';

        return implode("\n", $html);
    }

    private function buildAnimacaoBlock(array $animacaoInfo): string
    {
        $titulo = $animacaoInfo['titulo'] ?? '';
        $valor = $animacaoInfo['valor'] ?? 'valor a definir';

        $html = [];
        $html[] = '<p>';
        $html[] = '<span class="titulo-funcao">Animação:</span>';
        $html[] = '<span class="titulo-funcao">' . $this->escapeHtmlInline($titulo) . '</span>';
        $html[] = '<span>Valor fixo de ' . $this->escapeHtmlInline($valor) . ' por cena de animação produzida e finalizada.</span>';
        $html[] = '</p>';

        return implode("\n", $html);
    }

    private function escapeHtmlInline(string $v): string
    {
        return htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    private function buildParagrafos(bool $temFinalizacao): string
    {
        if ($temFinalizacao) {
            $paragrafos = [
                '<p class="paragrafo"><strong>Parágrafo primeiro.</strong> Para recebimento dos valores descritos acima a parte CONTRATADA deverá fazer a entrega das R00 (imagem prévia) dentro do prazo de cada etapa do serviço que será estipulado entre as partes e deverá ter a aprovação final do cliente.</p>',
                '<p class="paragrafo"><strong>Parágrafo segundo.</strong> Em caso de entrega das imagens e pagamento dos valores referente aos serviços aqui prestados, fica ciente a parte CONTRATADA que a imagem deverá seguir o processo até ser aprovada pelo cliente da parte CONTRATANTE, a parte CONTRATADA deverá fazer todas as revisões necessárias até a entrega final da imagem em alta resolução conforme as especificações de cada trabalho e a entrega dos arquivos correspondentes.</p>',
                '<p class="paragrafo"><strong>Parágrafo terceiro.</strong> O pagamento da prestação de serviço será feito no 5º (quinto) dia útil do mês subsequente a contratação.</p>',
                '<p class="paragrafo"><strong>Parágrafo quarto.</strong> Para recebimento dos valores descritos acima, a parte CONTRATADA deverá apresentar à parte CONTRATANTE a respectiva NOTA FISCAL/FATURA, com antecedência mínima de 05 (cinco) dias da data do seu recebimento, sob pena de ser prorrogar o prazo para o pagamento por igual número de dias ao do atraso.</p>'
            ];
        } else {
            $paragrafos = [
                '<p class="paragrafo"><strong>Parágrafo primeiro.</strong> Para recebimento dos valores descritos acima parte CONTRATANTE deverá fazer a entrega das imagens dentro do prazo de cada etapa do serviço que será estipulado entre as partes e deverá ter a aprovação final do cliente.</p>',
                '<p class="paragrafo"><strong>Parágrafo segundo.</strong> Em caso de entrega das imagens e pagamento dos valores referente aos serviços aqui prestados, fica ciente a parte CONTRATADA que a imagem deverá seguir o processo até ser aprovada pelo cliente da parte CONTRATANTE, a parte CONTRATADA deverá fazer todas as revisões necessárias até a entrega final da imagem em alta resolução conforme as especificações de cada trabalho e a entrega dos arquivos correspondentes.</p>',
                '<p class="paragrafo"><strong>Parágrafo terceiro.</strong> O pagamento da prestação de serviço será feito no 5º (quinto) dia útil do mês subsequente a contratação.</p>',
                '<p class="paragrafo"><strong>Parágrafo quarto.</strong> Para recebimento dos valores descritos acima, a parte CONTRATADA deverá apresentar à parte CONTRATANTE a respectiva NOTA FISCAL/FATURA, com antecedência mínima de 05 (cinco) dias da data do seu recebimento, sob pena de ser prorrogar o prazo para o pagamento por igual número de dias ao do atraso.</p>'
            ];
        }

        return '<div class="clausula17-paragrafos">' . implode("<br>", $paragrafos) . '</div>';
    }
}
