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
      <div class="nh-brand">
        <span class="nh-brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2.5" y="2.5" width="19" height="19" rx="4" />
            <path d="M7.5 16V8l5.5 8V8" />
            <path d="M15.5 10.5l2 1.5-2 1.5" />
          </svg>
        </span>
        <div>
          <div class="nh-title">NormaHub</div>
          <div class="nh-subtitle">VS Code BYOK · Live Catalog</div>
        </div>
      </div>
      <span class="nh-badge nh-badge-idle" id="diagBadge">Not checked</span>
    </div>
  </header>

  <nav class="nh-tabs" role="tablist" aria-label="NormaHub sections">
    <button class="nh-tab active" data-tab="overview" role="tab" type="button">Connection</button>
    <button class="nh-tab" data-tab="models" role="tab" type="button">Models</button>
    <button class="nh-tab" data-tab="playground" role="tab" type="button">Playground</button>
    <button class="nh-tab" data-tab="tools" role="tab" type="button">Setup</button>
  </nav>

  <main class="nh-content">
    <section class="nh-panel active" id="panel-overview">
      <div class="nh-card">
        <div class="nh-section-head">
          <span class="nh-section-title">Gateway Status</span>
          <span class="nh-pill-mono" id="activeProtocolPill">-</span>
        </div>
        <div class="nh-kv-list">
          <div class="nh-kv">
            <span class="nh-label">Key source</span>
            <code id="keySourceVal">-</code>
          </div>
          <div class="nh-kv">
            <span class="nh-label">Stored key</span>
            <code id="maskedKeyVal">-</code>
          </div>
          <div class="nh-kv">
            <span class="nh-label">Endpoint</span>
            <span class="nh-kv-inline">
              <code id="baseUrlVal">-</code>
              <button class="nh-icon-btn" id="copyEndpointBtn" type="button" title="Copy Gateway URL">Copy</button>
            </span>
          </div>
          <div class="nh-kv">
            <span class="nh-label">Catalog</span>
            <code id="catalogInfoVal">-</code>
          </div>
        </div>
      </div>

      <div class="nh-card">
        <div class="nh-section-head">
          <label class="nh-section-title" for="apiKeyInput">API Key</label>
          <span class="nh-hint-inline">OS SecretStorage</span>
        </div>
        <div class="nh-input-group">
          <input id="apiKeyInput" type="password" placeholder="nr_hub_..." autocomplete="off" />
          <button id="toggleKeyVisBtn" class="nh-input-addon" type="button">Show</button>
        </div>
        <div class="nh-row">
          <button id="saveKeyBtn" class="nh-btn nh-btn-primary" type="button">Save Key</button>
          <button id="clearKeyBtn" class="nh-btn nh-btn-danger" type="button">Clear</button>
        </div>
        <p id="keyFeedback" class="nh-hint"></p>
      </div>

      <div class="nh-card">
        <div class="nh-section-head">
          <label class="nh-section-title" for="defaultModelSelect">Default Model</label>
          <span class="nh-hint-inline" id="defaultModelMeta">Copilot BYOK</span>
        </div>
        <select id="defaultModelSelect"></select>
        <div class="nh-grid-2">
          <button id="pingBtn" class="nh-btn" type="button">Run Diagnostics</button>
          <button id="refreshCatalogBtn" class="nh-btn" type="button">Sync Models</button>
          <button id="docsBtn" class="nh-btn" type="button">Docs</button>
          <button id="dashboardBtn" class="nh-btn" type="button">Dashboard</button>
        </div>
      </div>
    </section>

    <section class="nh-panel" id="panel-models">
      <div class="nh-card">
        <div class="nh-section-head">
          <span class="nh-section-title">Live Model Catalog</span>
          <span class="nh-pill-mono" id="modelsCountPill">0</span>
        </div>
        <input id="modelSearchInput" type="search" placeholder="Filter by ID or vendor..." autocomplete="off" />
        <div id="vendorChips" class="nh-chips" role="group" aria-label="Vendor filter"></div>
      </div>
      <div id="modelsList" class="nh-models-list"></div>
    </section>

    <section class="nh-panel" id="panel-playground">
      <div class="nh-card">
        <div class="nh-row nh-row-between">
          <label class="nh-section-title" for="playModelSelect">Model</label>
          <span id="playMeta" class="nh-hint-inline"></span>
        </div>
        <select id="playModelSelect"></select>
        <div id="chatLog" class="nh-chat-log"></div>
        <div class="nh-composer">
          <textarea id="promptInput" rows="3" placeholder="Ask a technical question (Ctrl/Cmd + Enter to send)..."></textarea>
          <div class="nh-row">
            <button id="sendBtn" class="nh-btn nh-btn-primary" type="button">Send</button>
            <button id="stopBtn" class="nh-btn nh-btn-danger" type="button" disabled>Stop</button>
            <button id="clearChatBtn" class="nh-btn" type="button">Clear</button>
          </div>
        </div>
      </div>
    </section>

    <section class="nh-panel" id="panel-tools">
      <div class="nh-card">
        <div class="nh-section-head">
          <h3 class="nh-section-title">Quick Copy for External IDEs</h3>
          <span class="nh-hint-inline">No secret export</span>
        </div>
        <p class="nh-hint nh-hint-spaced">
          Paste these values into Cursor, Cline, Roo Code, or Continue without exposing keys in workspace files.
        </p>
        <div class="nh-kv-list">
          <div class="nh-kv">
            <span class="nh-label">OpenAI URL</span>
            <span class="nh-kv-inline">
              <code id="setupOpenAiUrl">-</code>
              <button class="nh-icon-btn nh-copy-static" data-copy-target="setupOpenAiUrl" type="button">Copy</button>
            </span>
          </div>
          <div class="nh-kv">
            <span class="nh-label">Anthropic URL</span>
            <span class="nh-kv-inline">
              <code id="setupAnthropicUrl">-</code>
              <button class="nh-icon-btn nh-copy-static" data-copy-target="setupAnthropicUrl" type="button">Copy</button>
            </span>
          </div>
          <div class="nh-kv">
            <span class="nh-label">Model ID</span>
            <span class="nh-kv-inline">
              <code id="setupModelVal">-</code>
              <button class="nh-icon-btn nh-copy-static" data-copy-target="setupModelVal" type="button">Copy</button>
            </span>
          </div>
        </div>
      </div>

      <div class="nh-card">
        <div class="nh-section-head">
          <h3 class="nh-section-title">Workspace Setup Wizard</h3>
          <span class="nh-hint-inline">workspace.fs</span>
        </div>
        <p class="nh-hint nh-hint-spaced">
          Non-destructive config generator via workspace filesystem API for Continue, Claude Code, Codex CLI, and Aider.
        </p>
        <div class="nh-stack">
          <button id="configureToolsBtn" class="nh-btn nh-btn-primary" type="button">
            Configure Workspace Tools...
          </button>
          <button id="ideGuideBtn" class="nh-btn" type="button">
            Open Cursor / Windsurf / Cline Guide
          </button>
        </div>
      </div>
    </section>
  </main>

  <script nonce="${opts.nonce}" src="${opts.scriptUri}"></script>
</body>
</html>`;
}
