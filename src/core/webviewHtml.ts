export interface WebviewShellOptions {
    cspSource: string;
    nonce: string;
    scriptUri: string;
    styleUri: string;
}

/**
 * Generates an inert, strictly CSP-locked HTML shell with zero inline scripts
 * and zero dynamic user-data interpolation (all state arrives via postMessage).
 */
export function buildWebviewShellHtml(opts: WebviewShellOptions): string {
    const csp = [
        "default-src 'none'",
        `style-src ${opts.cspSource}`,
        `script-src 'nonce-${opts.nonce}'`,
        `img-src ${opts.cspSource} data:`,
        "font-src 'none'",
        "connect-src 'none'",
    ].join('; ');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${opts.styleUri}" />
  <title>NormaHub AI Gateway</title>
</head>
<body>
  <header class="nh-header">
    <div class="nh-title-row">
      <span class="nh-title">NormaHub Gateway</span>
      <span class="nh-badge nh-badge-idle" id="diagBadge">Not checked</span>
    </div>
    <p class="nh-subtitle">Native VS Code BYOK + Live Model Catalog</p>
  </header>

  <nav class="nh-tabs" role="tablist">
    <button class="nh-tab active" data-tab="overview" type="button">Connection</button>
    <button class="nh-tab" data-tab="playground" type="button">Playground</button>
    <button class="nh-tab" data-tab="tools" type="button">Tools</button>
  </nav>

  <main class="nh-content">
    <section class="nh-panel active" id="panel-overview">
      <div class="nh-card">
        <div class="nh-kv">
          <span class="nh-label">API Key Source</span>
          <code id="keySourceVal">-</code>
        </div>
        <div class="nh-kv">
          <span class="nh-label">Stored Key</span>
          <code id="maskedKeyVal">-</code>
        </div>
        <div class="nh-kv">
          <span class="nh-label">Gateway URL</span>
          <code id="baseUrlVal">-</code>
        </div>
        <div class="nh-kv">
          <span class="nh-label">Catalog</span>
          <code id="catalogInfoVal">-</code>
        </div>
      </div>

      <div class="nh-card">
        <label class="nh-label" for="apiKeyInput">Save API Key to OS SecretStorage</label>
        <input id="apiKeyInput" type="password" placeholder="nr_hub_..." autocomplete="off" />
        <div class="nh-row">
          <button id="saveKeyBtn" class="nh-btn nh-btn-primary" type="button">Save Key</button>
          <button id="clearKeyBtn" class="nh-btn nh-btn-danger" type="button">Clear Key</button>
        </div>
        <p id="keyFeedback" class="nh-hint"></p>
      </div>

      <div class="nh-card">
        <label class="nh-label" for="defaultModelSelect">Default Model</label>
        <select id="defaultModelSelect"></select>
        <div class="nh-row">
          <button id="pingBtn" class="nh-btn" type="button">Run Diagnostics</button>
          <button id="refreshCatalogBtn" class="nh-btn" type="button">Sync Models</button>
        </div>
        <div class="nh-row">
          <button id="docsBtn" class="nh-btn" type="button">Docs</button>
          <button id="dashboardBtn" class="nh-btn" type="button">Dashboard</button>
        </div>
      </div>
    </section>

    <section class="nh-panel" id="panel-playground">
      <div class="nh-card">
        <div class="nh-row nh-row-between">
          <label class="nh-label" for="playModelSelect">Model</label>
          <span id="playMeta" class="nh-hint"></span>
        </div>
        <select id="playModelSelect"></select>
        <div id="chatLog" class="nh-chat-log"></div>
        <textarea id="promptInput" rows="3" placeholder="Ask a coding question..."></textarea>
        <div class="nh-row">
          <button id="sendBtn" class="nh-btn nh-btn-primary" type="button">Send</button>
          <button id="stopBtn" class="nh-btn nh-btn-danger" type="button" disabled>Stop</button>
          <button id="clearChatBtn" class="nh-btn" type="button">Clear</button>
        </div>
      </div>
    </section>

    <section class="nh-panel" id="panel-tools">
      <div class="nh-card">
        <h3 class="nh-h3">Verified Assistant Setup</h3>
        <p class="nh-hint">
          Non-destructive workspace setup for Continue, Claude Code, Codex CLI, and Aider.
          No plaintext secrets are written to project files.
        </p>
        <button id="configureToolsBtn" class="nh-btn nh-btn-primary" type="button">
          Configure Workspace Tools...
        </button>
        <button id="ideGuideBtn" class="nh-btn" type="button">
          Open Cursor / Windsurf / Cline Guide
        </button>
      </div>
    </section>
  </main>

  <script nonce="${opts.nonce}" src="${opts.scriptUri}"></script>
</body>
</html>`;
}
