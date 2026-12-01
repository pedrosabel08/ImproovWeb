> **Registro histórico:** a iniciativa foi descontinuada. Consulte [desktop_reversao.md](desktop_reversao.md) para o estado atual.

# Arquivos da entrega Flow Connect Desktop

## Arquivos rastreados alterados

- `.env.example`
- `FlowConnect/application/EventPlanner.php`
- `FlowConnect/tests/run.php`
- `helpers/pendencias_links_obra_helper.php`
- `helpers/pendencias_operacionais_helper.php`
- `PaginaPrincipal/getFuncoesPorColaborador.php`
- `scripts/upload_worker.php`

## Arquivos backend, testes e documentação criados

- `FlowConnect/application/CentralPendingService.php`
- `FlowConnect/application/DesktopDeviceService.php`
- `FlowConnect/application/DesktopNoticeService.php`
- `FlowConnect/application/DistributionPolicy.php`
- `FlowConnect/application/UploadWorkerEventFactory.php`
- `FlowConnect/config/desktop.php`
- `FlowConnect/desktop/api.php`
- `FlowConnect/desktop/authorize.php`
- `FlowConnect/docs/desktop_files.md`
- `FlowConnect/docs/desktop_implementation.md`
- `FlowConnect/docs/desktop_notification_matrix.md`
- `FlowConnect/migrations/003_desktop.sql`
- `FlowConnect/scripts/desktop_health.php`
- `FlowConnect/scripts/export_desktop_policy.php`
- `FlowConnect/systemd/flow-connect-desktop.service.example`
- `FlowConnect/tests/central_equivalence.php`
- `FlowConnect/tests/cleanup_desktop_qa.php`
- `FlowConnect/tests/desktop_http_fixture.php`
- `FlowConnect/tests/desktop_http_test.php`
- `FlowConnect/tests/desktop_integration.php`
- `FlowConnect/tests/desktop_worker_integration.php`
- `FlowConnect/tests/DesktopPolicyTest.php`
- `FlowConnect/tests/fixtures/central_review_original.php`
- `FlowConnect/tests/run_central_equivalence.ps1`
- `FlowConnect/tests/start_desktop_http.ps1`
- `FlowConnect/tests/start_isolated_mysql.ps1`
- `FlowConnect/workers/desktop_worker.php`
- `helpers/central_pending_extensions_helper.php`
- `helpers/central_review_pending_helper.php`

## Projeto Desktop presente na entrega

Este diretório já existia e estava não rastreado antes do trabalho. A lista inclui arquivos preservados do protótipo; não implica que todos foram criados nesta etapa. Builds e instalações de teste são excluídos.

- `FlowConnectDesktop/.gitignore`
- `FlowConnectDesktop/index.html`
- `FlowConnectDesktop/package-lock.json`
- `FlowConnectDesktop/package.json`
- `FlowConnectDesktop/README.md`
- `FlowConnectDesktop/src-tauri/build.rs`
- `FlowConnectDesktop/src-tauri/capabilities/default.json`
- `FlowConnectDesktop/src-tauri/Cargo.lock`
- `FlowConnectDesktop/src-tauri/Cargo.toml`
- `FlowConnectDesktop/src-tauri/gen/schemas/acl-manifests.json`
- `FlowConnectDesktop/src-tauri/gen/schemas/capabilities.json`
- `FlowConnectDesktop/src-tauri/gen/schemas/desktop-schema.json`
- `FlowConnectDesktop/src-tauri/gen/schemas/windows-schema.json`
- `FlowConnectDesktop/src-tauri/icons/icon.ico`
- `FlowConnectDesktop/src-tauri/icons/icon.png`
- `FlowConnectDesktop/src-tauri/installer-hooks.nsh`
- `FlowConnectDesktop/src-tauri/src/desktop_api.rs`
- `FlowConnectDesktop/src-tauri/src/main.rs`
- `FlowConnectDesktop/src-tauri/src/windows_notifications.rs`
- `FlowConnectDesktop/src-tauri/tauri.conf.json`
- `FlowConnectDesktop/src/demo-provider.js`
- `FlowConnectDesktop/src/main.js`
- `FlowConnectDesktop/src/style.css`
- `FlowConnectDesktop/TESTES_NOTIFICACOES_WINDOWS.md`
- `FlowConnectDesktop/vite.config.js`
