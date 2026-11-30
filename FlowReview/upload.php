<?php
require_once __DIR__ . '/../config/session_bootstrap.php';
// inclui conexao central (mantém compatibilidade com PDO local abaixo)
include_once __DIR__ . '/../conexao.php';
require_once __DIR__ . '/ws_notify.php';
require_once __DIR__ . '/../helpers/enquadramento_3d_revisao.php';
require_once __DIR__ . '/../conexaoMain.php';

header('Content-Type: application/json');
if (($_SESSION['logado'] ?? false)!==true) {
    http_response_code(401);
    exit(json_encode(['error'=>'Sua sessão expirou.']));
}
if ($_SERVER['REQUEST_METHOD']!=='POST' || !flow_angulo_csrf($_SESSION)) {
    http_response_code($_SERVER['REQUEST_METHOD']==='POST' ? 403 : 405);
    exit(json_encode(['error'=>'Atualize a página e tente novamente.']));
}

// A conexao PDO usa a mesma configuracao central carregada pelo conexao.php da raiz.

try {
    $pdo = improov_db_pdo();
} catch (PDOException $e) {
    echo json_encode(["error" => "Erro na conexão com o banco de dados: " . $e->getMessage()]);
    exit;
}

// Verifica se recebeu o ID
if (!isset($_POST['dataIdFuncoes'])) {
    echo json_encode(["error" => "ID da função não recebido."]);
    exit;
}

$dataIdFuncoes = json_decode($_POST['dataIdFuncoes'], true);
$funcao_imagem_id = $dataIdFuncoes[0] ?? null;
$indice_envio_forcado = isset($_POST['indice_envio']) ? (int)$_POST['indice_envio'] : 0;

if (!$funcao_imagem_id) {
    echo json_encode(["error" => "ID da função inválido."]);
    exit;
}

$angle = mp_row($conn,"SELECT f.imagem_id,i.obra_id FROM funcao_imagem f
    JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=f.imagem_id
    JOIN status_imagem s ON s.idstatus=i.status_id
    WHERE f.idfuncao_imagem=? AND f.funcao_id=4 AND s.nome_status='P00'",'i',[(int)$funcao_imagem_id]);
if ($angle) {
    try {
        mp_require_obra($conn,(int)$angle['obra_id']);
        $result = enq_submit($conn,(int)$angle['obra_id'],(int)($_SESSION['idcolaborador']??0),[
            'imagem_id'=>(int)$angle['imagem_id'],'enquadramentos'=>[],'chave'=>$_POST['chave']??'',
        ],enq_toon_uploads($_FILES['imagens']??null));
        if (empty($result['repetido'])) notifyFlowReviewUpdate($conn,'media.created',[
            'funcao_imagem_id'=>$result['tarefa'],'historico_ids'=>$result['historicos'],'indice_envio'=>$result['indice_envio'],
        ]);
        exit(json_encode(['success'=>'Imagens enviadas para aprovação.','imagens'=>[]]+$result));
    } catch (Throwable $error) {
        $code = $error instanceof InvalidArgumentException ? 422 : (int)$error->getCode();
        if (!in_array($code,[403,404,409,422,503],true)) $code=500;
        http_response_code($code);
        exit(json_encode(['error'=>$code===500?'Não foi possível enviar as imagens.':$error->getMessage()]));
    }
}

// Mantém o mesmo índice de envio quando informado (botão +), senão cria novo envio
if ($indice_envio_forcado > 0) {
    $indice_envio = $indice_envio_forcado;
} else {
    $query = $pdo->prepare("SELECT MAX(indice_envio) AS max_indice FROM historico_aprovacoes_imagens WHERE funcao_imagem_id = :funcao_imagem_id");
    $query->execute([':funcao_imagem_id' => $funcao_imagem_id]);
    $result = $query->fetch(PDO::FETCH_ASSOC);
    $indice_envio = ($result['max_indice'] ?? 0) + 1;
}

// Cria pasta se necessário
function uploadImagem($imagem, $destino)
{
    if (!is_dir($destino)) {
        mkdir($destino, 0777, true);
    }

    if ($imagem['error'] === UPLOAD_ERR_OK) {
        $extensao = pathinfo($imagem['name'], PATHINFO_EXTENSION);
        $nomeArquivo = uniqid('imagem_') . '.' . $extensao;
        $caminhoDestino = $destino . '/' . $nomeArquivo;

        if (move_uploaded_file($imagem['tmp_name'], $caminhoDestino)) {
            return $caminhoDestino;
        }
    }
    return false;
}

// Envio das imagens
if (isset($_FILES['imagens'])) {
    $imagens = $_FILES['imagens'];
    $total = count($imagens['name']);
    $destino = 'uploads';
    $enviadas = [];
    $historicoIds = [];

    for ($i = 0; $i < $total; $i++) {
        $atual = [
            'name' => $imagens['name'][$i],
            'type' => $imagens['type'][$i],
            'tmp_name' => $imagens['tmp_name'][$i],
            'error' => $imagens['error'][$i],
            'size' => $imagens['size'][$i]
        ];

        $caminho = uploadImagem($atual, $destino);

        if ($caminho) {
            try {
                $insert = $pdo->prepare("
                    INSERT INTO historico_aprovacoes_imagens (funcao_imagem_id, imagem, indice_envio) 
                    VALUES (:funcao_imagem_id, :imagem, :indice_envio)
                ");
                $insert->execute([
                    ':funcao_imagem_id' => $funcao_imagem_id,
                    ':imagem' => $caminho,
                    ':indice_envio' => $indice_envio
                ]);
                $enviadas[] = $caminho;
                $historicoIds[] = (int) $pdo->lastInsertId();
            } catch (PDOException $e) {
                echo json_encode(["error" => "Erro ao salvar imagem: " . $e->getMessage()]);
                exit;
            }
        } else {
            echo json_encode(["error" => "Falha ao mover imagem: " . $atual['name']]);
            exit;
        }
    }

    notifyFlowReviewUpdate($conn, 'media.created', [
        'funcao_imagem_id' => (int) $funcao_imagem_id,
        'historico_id' => $historicoIds ? (int) end($historicoIds) : null,
        'historico_ids' => $historicoIds,
        'indice_envio' => (int) $indice_envio,
        'versao' => (int) $indice_envio,
        'media_count' => count($enviadas),
    ]);

    echo json_encode([
        "success" => "Imagens enviadas com sucesso!",
        "indice_envio" => $indice_envio,
        "imagens" => $enviadas
    ]);
} else {
    echo json_encode(["error" => "Nenhuma imagem enviada."]);
}
