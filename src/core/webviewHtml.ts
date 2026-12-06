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
  <title>Norma AI Gateway</title>
</head>
<body>
  <header class="nh-header">
    <div class="nh-title-row">
      <div class="nh-brand">
        <span class="nh-brand-mark" aria-hidden="true">
          <svg viewBox="5 5 54 54" width="24" height="24" fill="none">
            <defs>
              <linearGradient id="nh-logo-g" x1="7" y1="7" x2="57" y2="57" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#7537FB" />
                <stop offset="52%" stop-color="#B634CD" />
                <stop offset="100%" stop-color="#E92B9F" />
              </linearGradient>
              <linearGradient id="nh-logo-p" x1="17" y1="34" x2="34" y2="47" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#7F34F5" />
                <stop offset="100%" stop-color="#B234D1" />
              </linearGradient>
            </defs>
            <path d="M10.5 10.5H20.2L53.5 43.8V56.9H45L39.8 53H10.5Z" fill="#130C22" />
            <path fill-rule="evenodd" fill="url(#nh-logo-g)" d="M12.2 7H22.8L51.6 35.8V13.8C51.6 13 51 12.4 50.2 12.4H41.6C41.1 12.4 40.8 12 40.8 11.5V7.9C40.8 7.4 41.1 7 41.6 7H51.8C54.7 7 57 9.3 57 12.2V56.2C57 56.6 56.6 57 56.2 57H52.4C52 57 51.6 56.6 51.6 56.2V44L21 13.4C20.4 12.8 19.8 12.4 19 12.4H13.8C13 12.4 12.4 13 12.4 13.8V50.2C12.4 51 13 51.6 13.8 51.6H41.2L46.6 57H12.2C9.3 57 7 54.7 7 51.8V12.2C7 9.3 9.3 7 12.2 7Z" />
            <path d="M18 34L23.4 39.4L18 44.8" stroke="url(#nh-logo-p)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M26 46.2H33.4" stroke="url(#nh-logo-p)" stroke-width="3.5" stroke-linecap="round" />
          </svg>
        </span>
        <div>
          <div class="nh-title">Norma</div>
          <div class="nh-subtitle">VS Code BYOK · Live Catalog</div>
        </div>
      </div>
      <span class="nh-badge nh-badge-idle" id="diagBadge">Not checked</span>
    </div>
  </header>

  <nav class="nh-tabs" role="tablist" aria-label="Norma sections">
    <button class="nh-tab active" data-tab="overview" role="tab" type="button">Connection</button>
    <button class="nh-tab" data-tab="models" role="tab" type="button">Models</button>
    <button class="nh-tab" data-tab="playground" role="tab" type="button">Playground</button>
    <button class="nh-tab" data-tab="tools" role="tab" type="button">Setup</button>
  </nav>

  <main class="nh-content">
    <section class="nh-panel active" id="panel-overview">
      <div class="nh-card nh-onboarding nh-hidden" id="onboardingCard">
        <div class="nh-section-head">
          <span class="nh-section-title">Quick Onboarding</span>
          <span class="nh-pill-mono">2 steps</span>
        </div>
        <ol class="nh-onboard-steps">
          <li>Issue an API key in your <strong>Norma Dashboard</strong> (cards &amp; SBP, no VPN).</li>
          <li>Paste it below — saved securely in <code>OS SecretStorage</code>.</li>
        </ol>
        <div class="nh-row">
          <button id="onboardDashboardBtn" class="nh-btn nh-btn-primary" type="button">Get API Key</button>
          <button id="onboardFocusKeyBtn" class="nh-btn" type="button">Enter Key Below</button>
        </div>
      </div>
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
