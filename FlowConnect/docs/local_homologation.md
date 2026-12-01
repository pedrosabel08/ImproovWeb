> **Registro histórico:** a iniciativa foi descontinuada. Consulte [desktop_reversao.md](desktop_reversao.md) para o estado atual.

# Homologação local — Flow Connect Desktop 0.2.1

Ambiente preparado em 01/12/2026 para `http://localhost:8066/ImproovWeb`.

## Versão de desenvolvimento

Instalador: `FlowConnectDesktop/src-tauri/target/release/bundle/nsis/Flow Connect Homologacao_0.2.1_x64-setup.exe`.

A feature de compilação `local-homologation` e `tauri.homologation.conf.json` permitem HTTP somente nos nomes literais `localhost` e `127.0.0.1`. IPs de rede, outros nomes, subdomínios, IPv6 e representações alternativas de 127.0.0.1 são rejeitados. Produção continua exigindo HTTPS; não há chave em tempo de execução para enfraquecê-la.

A homologação tem produto, executável (`flow-connect-homolog.exe`), AppUserModelID, GUID COM, atalho e diretório de credenciais próprios. Não substitui o aplicativo 0.2.0 nem suas credenciais.

## API Desktop

Disponível no Apache local, PHP 8.2.12:

- `http://localhost:8066/ImproovWeb/FlowConnect/desktop/api.php?action=snapshot`
- Sem pareamento/token, o resultado correto é HTTP **401 unauthorized**.
- Diagnóstico restrito ao contexto local: `http://localhost:8066/ImproovWeb/FlowConnect/desktop/local_health.php`.

O perfil só se aplica a requisições de loopback na porta configurada, ou CLI com `--local`. Outra porta não captura este perfil. Com o perfil local instalado, uma tentativa de usar a configuração remota para gravar estado Desktop falha explicitamente; não há fallback de gravação para produção.

## Banco de dados

O `.env` compartilhado aponta para o `flowdb` remoto, MySQL 8.0.46. Ele foi preservado.

- Pendências, usuários e outbox: leitura dessa fonte com `ReadOnlyDomainConnection`. Escritas, DDL e locks são recusados antes do envio; a sessão MySQL também usa `TRANSACTION READ ONLY`.
- Dispositivos, pareamentos, avisos, cursores e auditoria: MySQL local **8.0.39**, `127.0.0.1:3332`, banco **`flow_connect_desktop_local`**.
- Datadir exclusivo: `output/flow-connect-local/mysql-data`.
- Conta de aplicação limitada a SELECT/INSERT/UPDATE/DELETE nesse banco local. Senha aleatória no perfil local ignorado pelo Git.

A Central real de Pedro foi consultada com proteção contra escrita. Na verificação havia 60 responsabilidades; a quantidade varia com o trabalho normal.

O Flow Web mantém sua conexão original. Operações realizadas manualmente nas telas Web continuam seguindo a configuração remota. O isolamento cobre o Desktop e seu worker; não transforma todo o Flow Web em um sandbox de edição.

## Migration 003

Aplicada somente no novo banco local, após validar o datadir. As cinco tabelas foram verificadas, incluindo `user_id` em dispositivos. As tabelas Desktop já existiam na fonte remota quando inspecionadas; não foram criadas nem alteradas nesta etapa. A outbox 001 existente é lida na fonte, enquanto o estado 003 fica local.

## Variáveis de ambiente

O `.env` compartilhado não foi alterado. Foi criado `.env.desktop.local`, ignorado pelo Git e bloqueado via HTTP (403):

```dotenv
FLOW_CONNECT_DESKTOP_LOCAL_PROFILE=1
FLOW_CONNECT_DESKTOP_BASE_URL=http://localhost:8066/ImproovWeb
FLOW_CONNECT_DESKTOP_PILOT_IDS=21
FLOW_CONNECT_DESKTOP_MODE=shadow
FLOW_CONNECT_DESKTOP_STATE_DB_HOST=127.0.0.1
FLOW_CONNECT_DESKTOP_STATE_DB_PORT=3332
FLOW_CONNECT_DESKTOP_STATE_DB_DATABASE=flow_connect_desktop_local
FLOW_CONNECT_DESKTOP_STATE_DB_USERNAME=flow_desktop_local
# Senha gerada localmente; não copiar para documentação ou Git.
```

`shadow` permite parear e consultar pendências reais, mas mantém os toasts Windows em observação. Evita disparar todos os avisos antigos ao começar. Para uma etapa posterior de teste dos avisos, alterar somente nesse arquivo para `FLOW_CONNECT_DESKTOP_MODE=active` e reiniciar o worker local com `-Restart`.

O Slack permanece com `FLOW_CONNECT_DISTRIBUTION_MODE=legacy`; a lista local de eventos para corte é vazia. Nenhum worker Slack foi iniciado, encerrado ou reconfigurado.

## Usuário piloto

Conta confirmada: **Pedro**, `idusuario=1`, `idcolaborador=21`, ativa. O colaborador 21 está habilitado no perfil local. A autorização exige sua sessão real no navegador e confirmação do código; não foi fabricada sessão nem pareado um dispositivo em seu nome.

## Worker Desktop

O worker antigo, PID 30976, foi encerrado após sua autorização específica. O substituto usa `--local`: lê a outbox por conexão protegida e atualiza o cursor apenas no banco local. Não marca eventos da fonte como processados e não compete com Slack.

Após reiniciar o computador, abra PowerShell na raiz do projeto:

```powershell
./FlowConnect/scripts/start_local_desktop_mysql.ps1
./FlowConnect/scripts/start_local_desktop_worker.ps1
```

Para recarregar configurações/código:

```powershell
./FlowConnect/scripts/start_local_desktop_worker.ps1 -Restart
```

Logs e PID: `output/flow-connect-local/`. Os scripts não iniciam uma segunda cópia local. O MySQL fica restrito ao loopback. Não foram criados serviços nem tarefas de logon.

## Iniciar e parear

1. Abra `http://localhost:8066/ImproovWeb` no navegador e faça login normalmente como Pedro. Prefira localhost, sem alternar com 127.0.0.1, para conservar a sessão/cookie.
2. Instale/inicie **Flow Connect Homologacao**. Ele fica na bandeja, nos ícones próximos ao relógio.
3. Clique no ícone identificado como **Flow Connect — Homologação local** e abra **Configurações**.
4. Confira `http://localhost:8066/ImproovWeb` e clique **Conectar conta**.
5. No navegador, compare o código com o exibido no aplicativo e clique **Autorizar este dispositivo**.
6. Volte ao aplicativo. A troca é concluída automaticamente, o token é protegido pelo Windows no diretório de homologação e suas pendências são carregadas. O código expira em cinco minutos; se expirar, inicie novo pareamento.

Não informe senha no aplicativo. Em `shadow`, o painel funciona e os toasts ainda não aparecem.

## Validações

- API local: HTTP 401 esperado sem token; diagnóstico HTTP 200; perfil secreto HTTP 403.
- Fonte: bloqueio de escrita e sessão read-only confirmados; consulta real da Central aprovada.
- PHP 8.2.12; fonte MySQL 8.0.46; estado local MySQL 8.0.39 com 003 completa.
- Backend: 212 asserções unitárias/contratos, 35 de integração, 30 HTTP e nove do worker aprovadas.
- Separação de bancos: 12 asserções para autenticação, ausência de tabelas Desktop na fonte sintética, bloqueio de escrita, resolução local e usuário inativo aprovadas.
- Rust release produção: cinco testes aprovados, inclusive recusa de HTTP; integração local ignorada nessa variante.
- Rust release homologação: seis testes aprovados, inclusive WinHTTP contra API sintética e restrição de HTTP a localhost/127.0.0.1.

As instâncias sintéticas 3331/8331 são separadas da homologação persistente 3332/8066. Nenhuma gravação de teste foi feita na fonte remota e não houve deploy na VPS.

## Instalação e estado final

Instalação local validada com saída 0, versão 0.2.1 e executável próprio em `FlowConnectDesktop/.homolog-install/flow-connect-homolog.exe`. O registro COM de produção foi comparado antes/depois e permaneceu igual; o ativador da homologação aponta para o executável separado. O aplicativo foi iniciado na bandeja.

O endpoint de pareamento real em 8066 retornou HTTP 200; a troca permaneceu `pending` sem confirmação no navegador. A solicitação automática de teste foi removida apenas do banco local. Sua conta continua aguardando o pareamento manual descrito acima.

Verificação adicional: localhost e 127.0.0.1 retornam 401 sem token; diagnóstico com outro Host retorna 404; CLI sem `--local` é bloqueado antes da conexão de estado remota. Repetir os scripts de inicialização confirmou que não criam processos duplicados.

SHA-256 do instalador: `2876FA5E3E7D58C5B88CA42001386DE6C4AF37D71D59B68A118022B7C2A75AE3`.

## Correção de autenticação no Apache local

O Apache deste ambiente entrega `Authorization` em `getallheaders()`, mas inicialmente não preenchia `$_SERVER['HTTP_AUTHORIZATION']`. O token era emitido corretamente e continuava válido; a primeira consulta autenticada recebia 401 por ausência do cabeçalho no caminho lido pela API.

A API passou a usar `DesktopBearerToken`, que aceita as representações padrão, rewrite e nativa do cabeçalho, recusa representações conflitantes e mantém a validação do token, dispositivo, piloto e conta ativa. A regra Apache do endpoint também encaminha explicitamente Authorization. Tokens em query string ou cookies não são aceitos. Não é necessário reinstalar o aplicativo nem refazer o pareamento por essa correção.

Regressão: dez verificações do leitor de bearer adicionadas, totalizando 222 asserções na suíte. Tokens ausentes ou inválidos continuam retornando HTTP 401.

Validação real após a correção: o aplicativo de homologação foi reiniciado preservando a credencial existente; duas consultas consecutivas de pendências retornaram HTTP 200 e o dispositivo passou a registrar `last_seen_at`. Nenhum novo pareamento foi necessário.
