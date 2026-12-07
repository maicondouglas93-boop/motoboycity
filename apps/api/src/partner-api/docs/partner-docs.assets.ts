export const PARTNER_DOCS_CSS = `:root {
  --mbc-asfalto: #10252f;
  --mbc-concreto: #f4f7f8;
  --mbc-papel: #ffffff;
  --mbc-colete: #fda02e;
  --mbc-portal: #0f6b70;
  --mbc-portal-soft: #e4f3f2;
  --mbc-placa: #0b6e4f;
  --mbc-alerta: #d92d20;
  --mbc-borda: #d9e3e7;
  --mbc-muted: #586a72;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background-color: var(--mbc-concreto);
  color: var(--mbc-asfalto);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  line-height: 1.5;
}

.mbc-header {
  background-color: var(--mbc-asfalto);
  color: #ffffff;
  border-bottom: 3px solid var(--mbc-colete);
  padding: 20px 24px;
}

.mbc-header-inner {
  max-width: 1200px;
  margin: 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.mbc-brand {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mbc-brand-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.mbc-brand-name {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--mbc-colete);
}

.mbc-title {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.mbc-subtitle {
  margin: 0;
  font-size: 14px;
  color: #d9e3e7;
  max-width: 680px;
}

.mbc-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.mbc-badge {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  background-color: rgba(255, 255, 255, 0.12);
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.2);
}

.mbc-badge-spec {
  background-color: var(--mbc-portal);
  border-color: transparent;
}

.mbc-badge-mode {
  background-color: var(--mbc-colete);
  color: var(--mbc-asfalto);
  border-color: transparent;
}

.mbc-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.mbc-btn {
  display: inline-flex;
  align-items: center;
  padding: 8px 14px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  background-color: var(--mbc-colete);
  color: var(--mbc-asfalto);
  border: 1px solid var(--mbc-colete);
}

.mbc-btn:hover {
  background-color: #f29318;
}

.mbc-btn:focus-visible {
  outline: 2px solid #ffffff;
  outline-offset: 2px;
}

.mbc-main {
  max-width: 1200px;
  margin: 20px auto 48px;
  padding: 0 16px;
}

.mbc-notice {
  background-color: var(--mbc-papel);
  border: 1px solid var(--mbc-borda);
  border-left: 4px solid var(--mbc-portal);
  border-radius: 10px;
  padding: 12px 16px;
  margin-bottom: 16px;
  font-size: 13px;
  color: var(--mbc-asfalto);
}

.mbc-notice strong {
  color: var(--mbc-portal);
}

.mbc-swagger-card {
  background-color: var(--mbc-papel);
  border: 1px solid var(--mbc-borda);
  border-radius: 10px;
  overflow: hidden;
}

.swagger-ui .topbar {
  display: none;
}

.swagger-ui .info {
  margin: 24px 0 16px;
}

.swagger-ui .info .title {
  color: var(--mbc-asfalto);
}

.swagger-ui .scheme-container {
  background-color: var(--mbc-concreto);
  box-shadow: none;
  border-top: 1px solid var(--mbc-borda);
  border-bottom: 1px solid var(--mbc-borda);
}

.swagger-ui .opblock.opblock-get {
  border-color: var(--mbc-portal);
  background: rgba(15, 107, 112, 0.04);
}

.swagger-ui .opblock.opblock-get .opblock-summary-method {
  background: var(--mbc-portal);
}

.swagger-ui .opblock.opblock-post {
  border-color: var(--mbc-placa);
  background: rgba(11, 110, 79, 0.04);
}

.swagger-ui .opblock.opblock-post .opblock-summary-method {
  background: var(--mbc-placa);
}

.swagger-ui .btn.authorize {
  color: var(--mbc-portal);
  border-color: var(--mbc-portal);
}

.swagger-ui .btn.authorize svg {
  fill: var(--mbc-portal);
}
`;

export function renderPartnerDocsHtml(options: {
  tryItOutEnabled: boolean;
  sandbox?: boolean;
}): string {
  const sandbox = options.sandbox === true;
  const modeLabel = options.tryItOutEnabled
    ? 'Try it out habilitado (ambiente não produtivo)'
    : 'Somente leitura (Try it out desativado)';
  const sandboxBadge = sandbox
    ? '\n            <span class="mbc-badge mbc-badge-mode">AMBIENTE SANDBOX (TESTES)</span>'
    : '';
  const sandboxBanner = sandbox
    ? `\n      <div class="mbc-notice">
        <strong>AMBIENTE SANDBOX:</strong> Entregas criadas aqui são fictícias e não acionam motoboys, cobranças ou notificações reais. Utilize apenas chaves de teste (<code>mbc_test_...</code>).
      </div>`
    : '';

  const noticeText = options.tryItOutEnabled
    ? 'Autenticação exclusiva servidor-para-servidor via <code>Authorization: Bearer &lt;SUA_API_KEY&gt;</code> ou <code>X-API-Key</code>. Nunca utilize credenciais reais em navegador ou ambiente público.'
    : 'Modo somente leitura ativo por segurança: utilize esta página para consultar contratos, payloads, cabeçalhos e erros. Para executar testes reais, utilize o backend do ERP ou a coleção Postman em homologação.';

  return `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>Motoboy City — Partner API v1.0.0 (OpenAPI 3.1.0)</title>
    <link rel="icon" type="image/png" sizes="32x32" href="/partner/docs/assets/favicon-32x32.png" />
    <link rel="icon" type="image/png" sizes="16x16" href="/partner/docs/assets/favicon-16x16.png" />
    <link rel="stylesheet" href="/partner/docs/assets/swagger-ui.css" />
    <link rel="stylesheet" href="/partner/docs/partner-docs.css" />
  </head>
  <body>
    <header class="mbc-header">
      <div class="mbc-header-inner">
        <div class="mbc-brand">
          <div class="mbc-brand-top">
            <span class="mbc-brand-name">Motoboy City</span>
            <span class="mbc-badge">v1.0.0</span>
            <span class="mbc-badge mbc-badge-spec">OpenAPI 3.1.0</span>
            <span class="mbc-badge mbc-badge-mode">${modeLabel}</span>${sandboxBadge}
          </div>
          <h1 class="mbc-title">Partner API</h1>
          <p class="mbc-subtitle">
            API B2B para criação idempotente (Modos A e B), consulta e cancelamento de entregas por sistemas parceiros.
          </p>
        </div>
        <div class="mbc-actions">
          <a class="mbc-btn" href="/partner/openapi.yaml" target="_blank" rel="noopener noreferrer">
            Baixar OpenAPI YAML
          </a>
        </div>
      </div>
    </header>
    <main class="mbc-main">${sandboxBanner}
      <div class="mbc-notice">
        <strong>Integração B2B (<code>/partner/v1</code>):</strong> ${noticeText}
      </div>
      <div class="mbc-swagger-card">
        <div id="swagger-ui"></div>
      </div>
    </main>
    <script src="/partner/docs/assets/swagger-ui-bundle.js"></script>
    <script src="/partner/docs/swagger-init.js"></script>
  </body>
</html>
`;
}

export function renderPartnerDocsInitScript(options: { tryItOutEnabled: boolean }): string {
  const supportedMethods = options.tryItOutEnabled ? ['get', 'post'] : [];

  const readOnlyAuthPlugin = options.tryItOutEnabled
    ? ''
    : `function DisableAuthReadOnlyPlugin() {
  return {
    wrapComponents: {
      AuthorizeBtnContainer: function () { return function () { return null; }; },
      authorizeBtn: function () { return function () { return null; }; },
      authorizeOperationBtn: function () { return function () { return null; }; },
      authorizationPopup: function () { return function () { return null; }; }
    },
    statePlugins: {
      auth: {
        wrapActions: {
          showDefinitions: function () {
            return function () {
              return { type: 'PARTNER_DOCS_AUTH_DISABLED_READ_ONLY' };
            };
          }
        }
      }
    }
  };
}

`;

  const pluginsLine = options.tryItOutEnabled
    ? ''
    : `    plugins: [DisableAuthReadOnlyPlugin],\n`;

  return `${readOnlyAuthPlugin}window.addEventListener('DOMContentLoaded', function () {
  window.ui = SwaggerUIBundle({
    url: '/partner/openapi.yaml',
    dom_id: '#swagger-ui',
    layout: 'BaseLayout',
    validatorUrl: null,
    deepLinking: true,
    docExpansion: 'list',
    defaultModelsExpandDepth: 1,
    defaultModelExpandDepth: 2,
    displayRequestDuration: true,
    filter: true,
    persistAuthorization: false,
    supportedSubmitMethods: ${JSON.stringify(supportedMethods)},
${pluginsLine}    presets: [
      SwaggerUIBundle.presets.apis
    ]
  });
});
`;
}
