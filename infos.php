<?php
require_once __DIR__ . '/config/session_bootstrap.php';

if (!isset($_SESSION['idusuario'])) {
    // Redirecionar para a página de login se não estiver autenticado
    flow_auth_redirect_to_login();
    exit();
}

$__root = rtrim($_SERVER['DOCUMENT_ROOT'] ?? '', '/\\');
foreach ([$__root . '/flow/ImproovWeb/config/version.php', $__root . '/ImproovWeb/config/version.php'] as $__p) {
    if ($__p && is_file($__p)) {
        require_once $__p;
        break;
    }
}
unset($__root, $__p);

// session_start();


include 'conexao.php';

// Obter informações do usuário
$usuario_id = $_SESSION['idusuario'];
$colaborador_id = $_SESSION['idcolaborador'];
$query = "
    SELECT 
        u.nome_usuario,
        u.email,
        iu.telefone,
        iu.data_nascimento,
        iu.estado_civil,
        iu.filhos,
        iu.thumb,
        iu.cnpj,
        iu.nome_fantasia,
        iu.nome_empresarial,
        iu.cpf,
        e.rua,
        e.numero,
        e.bairro,
        e.complemento,
        e.cep,
        e.uf,
        e.localidade,
        ec.rua_cnpj,
        ec.numero_cnpj,
        ec.bairro_cnpj,
        ec.complemento_cnpj,
        ec.cep_cnpj,
        ec.uf_cnpj,
        ec.localidade_cnpj
        FROM 
        usuario u
    LEFT JOIN 
        informacoes_usuario iu ON u.idusuario = iu.usuario_id
    LEFT JOIN 
        endereco e ON u.idusuario = e.usuario_id
    LEFT JOIN 
        endereco_cnpj ec ON u.idusuario = ec.usuario_id
    WHERE 
        u.idusuario = ?
";

// Prepara a consulta
$stmt = $conn->prepare($query);
$stmt->bind_param("i", $usuario_id);
$stmt->execute();
$result = $stmt->get_result();
$userData = $result->fetch_assoc();

$stmt->close();

$sql = "SELECT * FROM perfil_colaborador WHERE colaborador_id = ?";
// Prepara a consulta
$stmt2 = $conn->prepare($sql);
$stmt2->bind_param("i", $colaborador_id);
$stmt2->execute();
$result2 = $stmt2->get_result();
$perfilData = $result2->fetch_assoc();


$stmt2->close();
$conn->close();
if (empty($_SESSION['profile_csrf'])) $_SESSION['profile_csrf'] = bin2hex(random_bytes(32));
$profileCsrf = $_SESSION['profile_csrf'];
?>

<?php
include 'conexaoMain.php';

$conn = conectarBanco();

$clientes = obterClientes($conn);
$obras = obterObras($conn);
$colaboradores = obterColaboradores($conn);
$status_imagens = obterStatusImagens($conn);
$funcoes = obterFuncoes($conn);

$conn->close();


?>

<!DOCTYPE html>
<html lang="pt-br">

<head>
    <?= flow_auth_navigation_script() ?>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <?php require __DIR__ . '/includes/page-head.php'; ?>
    <link rel="stylesheet" href="<?php echo asset_url('./css/master.css'); ?>">
    <link rel="stylesheet" href="<?php echo asset_url('./css/styleUsuario.css'); ?>&v=2">
    <link rel="stylesheet" href="<?php echo asset_url('./css/styleSidebar.css'); ?>">
    <script src="https://code.jquery.com/jquery-3.6.0.min.js"></script>

</head>

<body>

    <?php

    include 'sidebar.php';

    ?>
    <main class="container user-page"><header class="profile-header"><div><h1>Meu perfil</h1><p>Gerencie suas informações pessoais e preferências.</p></div><button class="profile-button primary" id="saveProfile" type="submit" form="userForm" disabled><canvas class="save-orb" data-thinking-orb data-orb-state="composing" data-orb-size="20" data-orb-theme="auto" aria-label="Salvando alterações" hidden></canvas><span>Salvar alterações</span></button></header>
<form id="userForm" class="user-form" enctype="multipart/form-data" novalidate><input type="hidden" name="csrf_token" value="<?= htmlspecialchars($profileCsrf, ENT_QUOTES, 'UTF-8') ?>"><section class="profile-identity" aria-label="Identificação do colaborador"><div class="avatar-block"><?php if (!empty($userData['thumb'])): ?><img id="avatarPreview" src="<?= htmlspecialchars($userData['thumb'], ENT_QUOTES, 'UTF-8') ?>" alt="Foto de perfil" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><div class="avatar-initial" hidden><?= htmlspecialchars(mb_strtoupper(mb_substr($userData['nome_usuario'] ?? '', 0, 1, 'UTF-8'))) ?></div><?php else: ?><div id="avatarPreview" class="avatar-initial"><?= htmlspecialchars(mb_strtoupper(mb_substr($userData['nome_usuario'] ?? '', 0, 1, 'UTF-8'))) ?></div><?php endif; ?></div><div class="identity-copy"><strong id="identityName"><?= htmlspecialchars($userData['nome_usuario'] ?? '') ?></strong><?php if (!empty($_SESSION['cargo_colaborador'])): ?><span><?= htmlspecialchars($_SESSION['cargo_colaborador']) ?></span><?php endif; ?><span id="identityEmail"><?= htmlspecialchars($userData['email'] ?? '') ?></span></div><label class="profile-button secondary file-label" for="thumb"><svg data-icon="camera" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3Z"/><circle cx="12" cy="13" r="3"/></svg>Alterar foto</label><input type="file" name="thumb" id="thumb" accept="image/jpeg,image/png,image/webp,image/gif" class="visually-hidden"></section><nav class="profile-tabs" role="tablist" aria-label="Configurações do perfil"><button type="button" role="tab" id="tab-pessoais" aria-controls="panel-pessoais" aria-selected="true" tabindex="0"><svg data-icon="user-round" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>Dados pessoais</button><button type="button" role="tab" id="tab-endereco" aria-controls="panel-endereco" aria-selected="false" tabindex="-1"><svg data-icon="map-pin" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>Endereço</button><button type="button" role="tab" id="tab-empresarial" aria-controls="panel-empresarial" aria-selected="false" tabindex="-1"><svg data-icon="building-2" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18M6 12H4a2 2 0 0 0-2 2v8h20v-8a2 2 0 0 0-2-2h-2M10 6h4M10 10h4M10 14h4M10 18h4"/></svg>Dados empresariais</button><button type="button" role="tab" id="tab-profissional" aria-controls="panel-profissional" aria-selected="false" tabindex="-1"><svg data-icon="briefcase" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>Perfil profissional</button><button type="button" role="tab" id="tab-seguranca" aria-controls="panel-seguranca" aria-selected="false" tabindex="-1"><svg data-icon="shield-check" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></svg>Segurança</button></nav><section class="profile-panel" id="panel-pessoais" role="tabpanel" aria-labelledby="tab-pessoais" ><h2>Dados pessoais</h2><div class="profile-grid"><div class="form-group field-nome">
                    <label for="nome">Nome:</label>
                    <input type="text" name="nome" id="nome"
                        value="<?php echo htmlspecialchars($userData['nome_usuario'] ?? ''); ?>" required>
                </div><div class="form-group field-email">
                    <label for="email">E-mail:</label>
                    <input type="email" name="email" id="email"
                        value="<?php echo htmlspecialchars($userData['email'] ?? ''); ?>" required>
                </div><div class="form-group field-telefone">
                    <label for="telefone">Telefone:</label>
                    <input type="text" name="telefone" id="telefone"
                        value="<?php echo htmlspecialchars($userData['telefone'] ?? ''); ?>" required>
                </div><div class="form-group field-cpf">
                    <label for="cpf">CPF:</label>
                    <input type="text" name="cpf" id="cpf" value="<?php echo htmlspecialchars($userData['cpf'] ?? ''); ?>"
                        required>
                </div><div class="form-group field-data">
                    <label for="data">Data de Nascimento:</label>
                    <input type="date" name="data" id="data"
                        value="<?php echo htmlspecialchars($userData['data_nascimento'] ?? ''); ?>" required>
                </div><div class="form-group field-estado_civil">
                    <label for="estado_civil">Estado Civil:</label>
                    <select name="estado_civil" id="estado_civil">
                        <option value="Solteiro" <?php echo ($userData['estado_civil'] === 'Solteiro') ? 'selected' : ''; ?>>Solteiro</option>
                        <option value="Casado" <?php echo ($userData['estado_civil'] === 'Casado') ? 'selected' : ''; ?>>
                            Casado</option>
                        <option value="Divorciado" <?php echo ($userData['estado_civil'] === 'Divorciado') ? 'selected' : ''; ?>>Divorciado</option>
                        <option value="Viúvo" <?php echo ($userData['estado_civil'] === 'Viúvo') ? 'selected' : ''; ?>>
                            Viúvo</option>
                    </select>
                </div><div class="form-group field-filho">
                    <label for="filho">Filhos:</label>
                    <input type="text" name="filho" id="filho"
                        value="<?php echo htmlspecialchars($userData['filhos'] ?? ''); ?>">
                </div></div></section><section class="profile-panel" id="panel-endereco" role="tabpanel" aria-labelledby="tab-endereco" hidden><h2>Endereço</h2><div class="profile-grid"><div class="form-group field-cep">
                    <label for="cep">CEP:</label>
                    <input type="text" inputmode="numeric" maxlength="8" id="cep" name="cep" onkeyup="buscaEndereco(this.value);"
                        value="<?php echo htmlspecialchars($userData['cep'] ?? ''); ?>" required>
                </div><div class="form-group field-rua">
                    <label for="rua">Rua:</label>
                    <input type="text" id="rua" name="rua" value="<?php echo htmlspecialchars($userData['rua'] ?? ''); ?>"
                        required>
                </div><div class="form-group field-numero">
                    <label for="numero">Número:</label>
                    <input type="number" id="numero" name="numero"
                        value="<?php echo htmlspecialchars($userData['numero'] ?? ''); ?>" required>
                </div><div class="form-group field-complemento">
                    <label for="complemento">Complemento:</label>
                    <input type="text" id="complemento" name="complemento" maxlength="45"
                        value="<?php echo htmlspecialchars($userData['complemento'] ?? ''); ?>">
                </div><div class="form-group field-bairro">
                    <label for="bairro">Bairro:</label>
                    <input type="text" id="bairro" name="bairro"
                        value="<?php echo htmlspecialchars($userData['bairro'] ?? ''); ?>" required>
                </div><div class="form-group field-localidade">
                    <label for="localidade">Cidade:</label>
                    <input type="text" id="localidade" name="localidade" maxlength="45"
                        value="<?php echo htmlspecialchars($userData['localidade'] ?? ''); ?>">
                </div><div class="form-group field-uf">
                    <label for="uf">UF:</label>
                    <input type="text" id="uf" name="uf" maxlength="45"
                        value="<?php echo htmlspecialchars($userData['uf'] ?? ''); ?>">
                </div></div></section><section class="profile-panel" id="panel-empresarial" role="tabpanel" aria-labelledby="tab-empresarial" hidden><h2>Dados empresariais</h2><div class="profile-grid"><div class="form-group field-cnpj">
                    <label for="cnpj">CNPJ:</label>
                    <input type="text" id="cnpj" name="cnpj" value="<?php echo htmlspecialchars($userData['cnpj'] ?? ''); ?>">
                </div><div class="form-group field-nome_empresarial">
                    <label for="nome_empresarial">Nome empresarial:</label>
                    <input type="text" id="nome_empresarial" name="nome_empresarial"
                        value="<?php echo htmlspecialchars($userData['nome_empresarial'] ?? ''); ?>">
                </div><div class="form-group field-nome_fantasia">
                    <label for="nome_fantasia">Nome fantasia:</label>
                    <input type="text" id="nome_fantasia" name="nome_fantasia"
                        value="<?php echo htmlspecialchars($userData['nome_fantasia'] ?? ''); ?>">
                </div><div class="form-group field-cep_cnpj">
                    <label for="cep_cnpj">CEP:</label>
                    <input type="text" inputmode="numeric" maxlength="8" id="cep_cnpj" name="cep_cnpj" onkeyup="buscaEnderecoCNPJ(this.value);"
                        value="<?php echo htmlspecialchars($userData['cep_cnpj'] ?? ''); ?>">
                </div><div class="form-group field-rua_cnpj">
                    <label for="rua_cnpj">Rua:</label>
                    <input type="text" id="rua_cnpj" name="rua_cnpj"
                        value="<?php echo htmlspecialchars($userData['rua_cnpj'] ?? ''); ?>">
                </div><div class="form-group field-numero_cnpj">
                    <label for="numero_cnpj">Número:</label>
                    <input type="number" id="numero_cnpj" name="numero_cnpj"
                        value="<?php echo htmlspecialchars($userData['numero_cnpj'] ?? ''); ?>">
                </div><div class="form-group field-complemento_cnpj">
                    <label for="complemento_cnpj">Complemento:</label>
                    <input type="text" id="complemento_cnpj" name="complemento_cnpj" maxlength="45"
                        value="<?php echo htmlspecialchars($userData['complemento_cnpj'] ?? ''); ?>">
                </div><div class="form-group field-bairro_cnpj">
                    <label for="bairro_cnpj">Bairro:</label>
                    <input type="text" id="bairro_cnpj" name="bairro_cnpj"
                        value="<?php echo htmlspecialchars($userData['bairro_cnpj'] ?? ''); ?>">
                </div><div class="form-group field-localidade_cnpj">
                    <label for="localidade_cnpj">Cidade:</label>
                    <input type="text" id="localidade_cnpj" name="localidade_cnpj"
                        value="<?php echo htmlspecialchars($userData['localidade_cnpj'] ?? ''); ?>">
                </div><div class="form-group field-uf_cnpj">
                    <label for="uf_cnpj">UF:</label>
                    <input type="text" id="uf_cnpj" name="uf_cnpj"
                        value="<?php echo htmlspecialchars($userData['uf_cnpj'] ?? ''); ?>">
                </div></div></section><section class="profile-panel" id="panel-profissional" role="tabpanel" aria-labelledby="tab-profissional" hidden><h2>Perfil profissional</h2><div class="profile-grid"><div class="form-group field-horario_disponivel">
                    <label for="horario_disponivel">Horário Disponível:</label>
                    <input type="text" name="horario_disponivel" id="horario_disponivel"
                        placeholder="Ex: Seg a Sex, 09h às 18h"
                        value="<?php echo htmlspecialchars($perfilData['horario_disponivel'] ?? ''); ?>">
                </div><div class="form-group field-modalidade">
                    <label for="modalidade">Modalidade:</label>
                    <select name="modalidade" id="modalidade">
                        <?php
                        $modalidades = ['Presencial', 'Híbrido', 'Remoto'];
                        foreach ($modalidades as $modo) {
                            $selected = ($perfilData['modalidade'] ?? '') === $modo ? 'selected' : '';
                            echo "<option value=\"$modo\" $selected>$modo</option>";
                        }
                        ?>
                    </select>
                </div><div class="form-group field-tamanho_camisa">
                    <label for="tamanho_camisa">Tamanho da Camisa:</label>
                    <input type="text" name="tamanho_camisa" id="tamanho_camisa" placeholder="Ex: P, M, G, GG"
                        value="<?php echo htmlspecialchars($perfilData['tamanho_camisa'] ?? ''); ?>">
                </div><div class="form-group field-tamanho_calcado">
                    <label for="tamanho_calcado">Tamanho do Calçado:</label>
                    <input type="text" name="tamanho_calcado" id="tamanho_calcado" placeholder="Ex: 37, 38, 39, 40"
                        value="<?php echo htmlspecialchars($perfilData['tamanho_calcado'] ?? ''); ?>">
                </div><div class="form-group field-observacoes">
                    <label for="observacoes">Observações:</label>
                    <textarea name="observacoes" id="observacoes" rows="4"
                        placeholder="Informe alergias, restrições alimentares, preferências, entre outras observações."><?php echo htmlspecialchars(trim($perfilData['observacoes'] ?? '')); ?></textarea>
                </div></div></section></form><section class="profile-panel" id="panel-seguranca" role="tabpanel" aria-labelledby="tab-seguranca" hidden><h2>Segurança</h2><p class="panel-description">Altere sua senha de acesso ao Flow.</p><form id="passwordForm" novalidate><input type="hidden" name="csrf_token" value="<?= htmlspecialchars($profileCsrf, ENT_QUOTES, 'UTF-8') ?>"><div class="profile-grid password-grid"><div class="form-group"><label for="senha_atual">Senha atual</label><div class="password-input"><input type="password" id="senha_atual" name="senha_atual" autocomplete="current-password" required><button type="button" class="password-toggle" aria-label="Mostrar senha atual" aria-pressed="false"><svg data-icon="eye" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button></div></div><div class="form-group"><label for="nova_senha">Nova senha</label><div class="password-input"><input type="password" id="nova_senha" name="nova_senha" autocomplete="new-password" required><button type="button" class="password-toggle" aria-label="Mostrar nova senha" aria-pressed="false"><svg data-icon="eye" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button></div></div><div class="form-group"><label for="confirmacao">Confirme a nova senha</label><div class="password-input"><input type="password" id="confirmacao" name="confirmacao" autocomplete="new-password" required><button type="button" class="password-toggle" aria-label="Mostrar confirme a nova senha" aria-pressed="false"><svg data-icon="eye" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button></div></div></div><button class="profile-button primary password-submit" type="submit">Alterar senha</button></form></section></main>
    <script src="<?php echo asset_url('./assets/js/thinking-orbs.js'); ?>"></script>
    <script src="<?php echo asset_url('./script/scriptUsuario.js'); ?>&build=<?= filemtime(__DIR__ . '/script/scriptUsuario.js') ?>"></script>
    <script src="<?php echo asset_url('./script/sidebar.js'); ?>"></script>
</body>

</html>