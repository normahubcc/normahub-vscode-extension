interface ModelSummary {
    id: string;
    displayName: string;
    vendor: string;
    protocol: string;
    contextWindow?: number;
    inputPricePerMillion?: number | null;
    outputPricePerMillion?: number | null;
}

interface StateSnapshot {
    baseUrl: string;
    defaultModel: string;
    fastModel: string;
    keySource: 'secretStorage' | 'env' | 'none';
    maskedKey: string;
    catalogSource: string;
    models: ModelSummary[];
    diagnostics: {
        status: 'idle' | 'ok' | 'error' | 'checking';
        text: string;
    };
}

interface PersistedUiState {
    activeTab?: string;
    draftPrompt?: string;
    playModel?: string;
    vendorFilter?: string;
    modelSearch?: string;
    turns?: Array<{ role: 'user' | 'assistant' | 'error'; model?: string; text: string; meta?: string }>;
}

interface VsCodeWebviewApi {
    postMessage(message: unknown): void;
    getState(): PersistedUiState | undefined;
    setState(state: PersistedUiState): void;
}

declare function acquireVsCodeApi(): VsCodeWebviewApi;

const vscodeApi = acquireVsCodeApi();

const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.nh-tab'));
const panels = Array.from(document.querySelectorAll<HTMLElement>('.nh-panel'));
const diagBadge = document.getElementById('diagBadge') as HTMLSpanElement;
const activeProtocolPill = document.getElementById('activeProtocolPill') as HTMLSpanElement | null;
const keySourceVal = document.getElementById('keySourceVal') as HTMLElement;
const maskedKeyVal = document.getElementById('maskedKeyVal') as HTMLElement;
const baseUrlVal = document.getElementById('baseUrlVal') as HTMLElement;
const catalogInfoVal = document.getElementById('catalogInfoVal') as HTMLElement;
const apiKeyInput = document.getElementById('apiKeyInput') as HTMLInputElement;
const toggleKeyVisBtn = document.getElementById('toggleKeyVisBtn') as HTMLButtonElement | null;
const keyFeedback = document.getElementById('keyFeedback') as HTMLParagraphElement;
const defaultModelSelect = document.getElementById('defaultModelSelect') as HTMLSelectElement;
const playModelSelect = document.getElementById('playModelSelect') as HTMLSelectElement;
const modelSearchInput = document.getElementById('modelSearchInput') as HTMLInputElement | null;
const vendorChips = document.getElementById('vendorChips') as HTMLDivElement | null;
const modelsList = document.getElementById('modelsList') as HTMLDivElement | null;
const modelsCountPill = document.getElementById('modelsCountPill') as HTMLSpanElement | null;
const onboardingCard = document.getElementById('onboardingCard') as HTMLDivElement | null;
const setupOpenAiUrl = document.getElementById('setupOpenAiUrl') as HTMLElement | null;
const setupAnthropicUrl = document.getElementById('setupAnthropicUrl') as HTMLElement | null;
const setupModelVal = document.getElementById('setupModelVal') as HTMLElement | null;
const chatLog = document.getElementById('chatLog') as HTMLDivElement;
const promptInput = document.getElementById('promptInput') as HTMLTextAreaElement;
const playMeta = document.getElementById('playMeta') as HTMLSpanElement;
const sendBtn = document.getElementById('sendBtn') as HTMLButtonElement;
const stopBtn = document.getElementById('stopBtn') as HTMLButtonElement;

const VALID_TABS = new Set(['overview', 'models', 'playground', 'tools']);
const VALID_DIAG_STATUS = new Set(['idle', 'ok', 'error', 'checking']);
const MAX_PERSISTED_TURNS = 40;
const STARTER_PROMPTS = [
    'Review this diff for race conditions and missing error handling',
    'Write concise TypeScript unit tests with node:test for edge cases',
    'Compare /v1/responses vs /v1/chat/completions trade-offs',
];

type PersistedTurn = {
    role: 'user' | 'assistant' | 'error';
    model?: string;
    text: string;
    meta?: string;
};

let latestModels: ModelSummary[] = [];
let latestDefaultModel = '';

function trimPersistedTurns(turns: unknown): PersistedTurn[] {
    if (!Array.isArray(turns)) {
        return [];
    }
    const clean: PersistedTurn[] = [];
    for (const item of turns) {
        if (!item || typeof item !== 'object') {
            continue;
        }
        const rec = item as Record<string, unknown>;
        const role =
            rec.role === 'user' || rec.role === 'assistant' || rec.role === 'error'
                ? rec.role
                : null;
        if (!role || typeof rec.text !== 'string') {
            continue;
        }
        clean.push({
            role,
            text: rec.text,
            model: typeof rec.model === 'string' ? rec.model : undefined,
            meta: typeof rec.meta === 'string' ? rec.meta : undefined,
        });
    }
    return clean.slice(-MAX_PERSISTED_TURNS);
}

const rawSavedState = vscodeApi.getState();
const uiState: PersistedUiState = {
    activeTab:
        typeof rawSavedState?.activeTab === 'string' && VALID_TABS.has(rawSavedState.activeTab)
            ? rawSavedState.activeTab
            : 'overview',
    draftPrompt: typeof rawSavedState?.draftPrompt === 'string' ? rawSavedState.draftPrompt : '',
    playModel: typeof rawSavedState?.playModel === 'string' ? rawSavedState.playModel : undefined,
    vendorFilter: typeof rawSavedState?.vendorFilter === 'string' ? rawSavedState.vendorFilter : 'All',
    modelSearch: typeof rawSavedState?.modelSearch === 'string' ? rawSavedState.modelSearch : '',
    turns: trimPersistedTurns(rawSavedState?.turns),
};
let activeAssistantEl: HTMLDivElement | null = null;
let activeAssistantMetaEl: HTMLDivElement | null = null;
let activeStreamId: string | null = null;
let activeStreamModel: string | null = null;

function saveUiState(): void {
    vscodeApi.setState(uiState);
}

function setActiveTab(tabName: string): void {
    const normalized = VALID_TABS.has(tabName) ? tabName : 'overview';
    uiState.activeTab = normalized;
    for (const btn of tabs) {
        btn.classList.toggle('active', btn.dataset.tab === normalized);
    }
    for (const panel of panels) {
        panel.classList.toggle('active', panel.id === `panel-${normalized}`);
    }
    saveUiState();
}

function formatProtocolLabel(protocol: string): string {
    if (protocol === 'anthropic-messages') {
        return '/v1/messages';
    }
    if (protocol === 'openai-responses') {
        return '/v1/responses';
    }
    if (protocol === 'openai-chat') {
        return '/v1/chat';
    }
    return protocol || '-';
}

function formatContext(ctx?: number): string {
    if (typeof ctx !== 'number' || !Number.isFinite(ctx) || ctx <= 0) {
        return '-';
    }
    if (ctx >= 1_000_000) {
        return `${(ctx / 1_000_000).toFixed(ctx % 1_000_000 === 0 ? 0 : 1)}M ctx`;
    }
    return `${Math.round(ctx / 1000)}K ctx`;
}

function formatPrice(inp?: number | null, out?: number | null): string {
    if (typeof inp !== 'number' && typeof out !== 'number') {
        return 'live pricing';
    }
    const iStr = typeof inp === 'number' ? `$${inp.toFixed(inp < 1 ? 2 : 2)}` : '-';
    const oStr = typeof out === 'number' ? `$${out.toFixed(out < 1 ? 2 : 2)}` : '-';
    return `${iStr} / ${oStr} per 1M`;
}

function requestCopy(text: string, buttonEl?: HTMLButtonElement | null): void {
    if (!text) {
        return;
    }
    vscodeApi.postMessage({ type: 'copyText', text });
    if (buttonEl) {
        const original = buttonEl.textContent || 'Copy';
        buttonEl.textContent = 'Copied';
        setTimeout(() => {
            buttonEl.textContent = original;
        }, 1200);
    }
}

/**
 * Safely renders prose and ```lang ... ``` fenced code blocks via pure DOM nodes
 * (never innerHTML) with per-block Copy buttons.
 */
function renderRichTextSafe(container: HTMLElement, text: string): void {
    container.textContent = '';
    const fenceRe = /```([A-Za-z0-9_-]*)\r?\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null = fenceRe.exec(text);

    while (match !== null) {
        if (match.index > lastIndex) {
            const chunk = text.slice(lastIndex, match.index).replace(/\r?\n$/, '');
            if (chunk) {
                const prose = document.createElement('span');
                prose.textContent = chunk;
                container.appendChild(prose);
            }
        }
        const lang = match[1] || 'text';
        const codeText = match[2].replace(/\r?\n$/, '');

        const block = document.createElement('div');
        block.className = 'nh-code-block';

        const head = document.createElement('div');
        head.className = 'nh-code-head';
        const langEl = document.createElement('span');
        langEl.textContent = lang;
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'nh-icon-btn';
        copyBtn.textContent = 'Copy';
        copyBtn.addEventListener('click', () => requestCopy(codeText, copyBtn));
        head.appendChild(langEl);
        head.appendChild(copyBtn);

        const pre = document.createElement('pre');
        const codeEl = document.createElement('code');
        codeEl.textContent = codeText;
        pre.appendChild(codeEl);

        block.appendChild(head);
        block.appendChild(pre);
        container.appendChild(block);

        lastIndex = match.index + match[0].length;
        match = fenceRe.exec(text);
    }

    if (lastIndex < text.length) {
        const tailText = text.slice(lastIndex).replace(/^\r?\n/, '');
        if (tailText) {
            const tail = document.createElement('span');
            tail.textContent = tailText;
            container.appendChild(tail);
        }
    }
}

function appendTurnElement(
    role: 'user' | 'assistant' | 'error',
    text: string,
    meta?: string,
    richFormat = true
): { bodyEl: HTMLDivElement; metaEl: HTMLDivElement } {
    const empty = chatLog.querySelector('.nh-empty-state');
    if (empty) {
        empty.remove();
    }

    const wrap = document.createElement('div');
    wrap.className = `nh-turn nh-turn-${role}`;

    const metaEl = document.createElement('div');
    metaEl.className = 'nh-turn-meta';
    metaEl.textContent = meta ?? (role === 'user' ? 'You' : role === 'error' ? 'Error' : 'Assistant');

    const bodyEl = document.createElement('div');
    bodyEl.className = 'nh-turn-body';
    if (richFormat && role === 'assistant' && text.includes('```')) {
        renderRichTextSafe(bodyEl, text);
    } else {
        bodyEl.textContent = text;
    }

    wrap.appendChild(metaEl);
    wrap.appendChild(bodyEl);
    chatLog.appendChild(wrap);
    chatLog.scrollTop = chatLog.scrollHeight;
    return { bodyEl, metaEl };
}

function renderEmptyPlayground(): void {
    const card = document.createElement('div');
    card.className = 'nh-empty-state';

    const title = document.createElement('div');
    title.className = 'nh-empty-title';
    title.textContent = 'Quick Gateway Check';

    const sub = document.createElement('p');
    sub.className = 'nh-empty-sub';
    sub.textContent = 'Test streaming, latency, and /v1/messages routing directly from the sidebar.';

    const chips = document.createElement('div');
    chips.className = 'nh-prompt-chips';
    for (const sample of STARTER_PROMPTS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nh-prompt-chip';
        btn.textContent = sample;
        btn.addEventListener('click', () => {
            promptInput.value = sample;
            uiState.draftPrompt = sample;
            saveUiState();
            promptInput.focus();
        });
        chips.appendChild(btn);
    }

    card.appendChild(title);
    card.appendChild(sub);
    card.appendChild(chips);
    chatLog.appendChild(card);
}

function renderTurnsFromState(): void {
    chatLog.textContent = '';
    const turns = uiState.turns ?? [];
    if (turns.length === 0) {
        renderEmptyPlayground();
        return;
    }
    for (const turn of turns) {
        appendTurnElement(turn.role, turn.text, turn.meta ?? turn.model, true);
    }
}

function populateSelect(select: HTMLSelectElement, models: ModelSummary[], selectedId: string): void {
    const previous = select.value;
    select.textContent = '';
    for (const m of models) {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = `${m.displayName} (${m.id})`;
        select.appendChild(opt);
    }
    const target = models.some((m) => m.id === selectedId)
        ? selectedId
        : models.some((m) => m.id === previous)
          ? previous
          : (models[0]?.id ?? '');
    if (target) {
        select.value = target;
    }
}

function renderModelsCatalog(): void {
    if (!modelsList || !vendorChips) {
        return;
    }
    const knownVendors = ['All'];
    const vendorSet = new Set<string>();
    for (const m of latestModels) {
        if (m.vendor) {
            vendorSet.add(m.vendor);
        }
    }
    for (const v of ['Anthropic', 'OpenAI', 'Google', 'DeepSeek', 'xAI']) {
        if (vendorSet.has(v)) {
            knownVendors.push(v);
            vendorSet.delete(v);
        }
    }
    if (vendorSet.size > 0) {
        knownVendors.push('Other');
    }

    const activeVendor = knownVendors.includes(uiState.vendorFilter ?? 'All')
        ? (uiState.vendorFilter ?? 'All')
        : 'All';

    vendorChips.textContent = '';
    for (const v of knownVendors) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `nh-chip${activeVendor === v ? ' active' : ''}`;
        btn.textContent = v;
        btn.addEventListener('click', () => {
            uiState.vendorFilter = v;
            saveUiState();
            renderModelsCatalog();
        });
        vendorChips.appendChild(btn);
    }

    const q = (uiState.modelSearch ?? '').trim().toLowerCase();
    const filtered = latestModels.filter((m) => {
        if (activeVendor === 'Other') {
            if (['Anthropic', 'OpenAI', 'Google', 'DeepSeek', 'xAI'].includes(m.vendor)) {
                return false;
            }
        } else if (activeVendor !== 'All' && m.vendor !== activeVendor) {
            return false;
        }
        if (!q) {
            return true;
        }
        return (
            m.id.toLowerCase().includes(q) ||
            m.displayName.toLowerCase().includes(q) ||
            m.vendor.toLowerCase().includes(q)
        );
    });

    if (modelsCountPill) {
        modelsCountPill.textContent = `${filtered.length}/${latestModels.length}`;
    }

    modelsList.textContent = '';
    if (filtered.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'nh-hint';
        empty.textContent = 'No models match this filter.';
        modelsList.appendChild(empty);
        return;
    }

    for (const m of filtered) {
        const isDefault = m.id === latestDefaultModel;
        const row = document.createElement('div');
        row.tabIndex = 0;
        row.setAttribute('role', 'button');
        row.setAttribute('aria-label', `Try ${m.id} in Playground`);
        row.className = `nh-model-row${isDefault ? ' is-default' : ''}`;

        const openInPlayground = (): void => {
            uiState.playModel = m.id;
            playModelSelect.value = m.id;
            saveUiState();
            setActiveTab('playground');
            promptInput.focus();
        };

        const top = document.createElement('div');
        top.className = 'nh-model-top';

        const idEl = document.createElement('span');
        idEl.className = 'nh-model-id';
        idEl.textContent = m.id;

        const actionsEl = document.createElement('span');
        actionsEl.className = 'nh-model-actions';

        if (isDefault) {
            const defPill = document.createElement('span');
            defPill.className = 'nh-default-pill';
            defPill.textContent = 'Default';
            actionsEl.appendChild(defPill);
        }

        const protoEl = document.createElement('span');
        protoEl.className = 'nh-pill-mono';
        protoEl.textContent = formatProtocolLabel(m.protocol);
        actionsEl.appendChild(protoEl);

        const tryBtn = document.createElement('button');
        tryBtn.type = 'button';
        tryBtn.className = 'nh-icon-btn nh-try-btn';
        tryBtn.textContent = 'Try ->';
        tryBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            openInPlayground();
        });
        actionsEl.appendChild(tryBtn);

        top.appendChild(idEl);
        top.appendChild(actionsEl);

        const sub = document.createElement('div');
        sub.className = 'nh-model-sub';

        const left = document.createElement('span');
        left.textContent = `${m.vendor} · ${formatContext(m.contextWindow)}`;

        const right = document.createElement('span');
        right.textContent = formatPrice(m.inputPricePerMillion, m.outputPricePerMillion);

        sub.appendChild(left);
        sub.appendChild(right);

        row.appendChild(top);
        row.appendChild(sub);
        row.addEventListener('click', openInPlayground);
        row.addEventListener('keydown', (event: KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openInPlayground();
            }
        });
        modelsList.appendChild(row);
    }
}

function applyStateSnapshot(rawState: unknown): void {
    if (!rawState || typeof rawState !== 'object') {
        return;
    }
    const state = rawState as Partial<StateSnapshot>;
    const sourceLabels: Record<StateSnapshot['keySource'], string> = {
        secretStorage: 'OS SecretStorage',
        env: 'Env NORMAHUB_API_KEY',
        none: 'Not set',
    };
    const keySource: StateSnapshot['keySource'] =
        state.keySource === 'secretStorage' || state.keySource === 'env' || state.keySource === 'none'
            ? state.keySource
            : 'none';
    if (onboardingCard) {
        onboardingCard.classList.toggle('nh-hidden', keySource !== 'none');
    }
    const models = Array.isArray(state.models)
        ? state.models.filter(
              (m): m is ModelSummary =>
                  Boolean(m && typeof m === 'object' && typeof m.id === 'string' && typeof m.displayName === 'string')
          )
        : [];
    latestModels = models;
    const diagRec =
        state.diagnostics && typeof state.diagnostics === 'object'
            ? (state.diagnostics as { status?: unknown; text?: unknown })
            : {};
    const diagStatus =
        typeof diagRec.status === 'string' && VALID_DIAG_STATUS.has(diagRec.status)
            ? (diagRec.status as StateSnapshot['diagnostics']['status'])
            : 'idle';
    const diagText = typeof diagRec.text === 'string' ? diagRec.text : 'Not checked';

    keySourceVal.textContent = sourceLabels[keySource];
    maskedKeyVal.textContent = typeof state.maskedKey === 'string' ? state.maskedKey : 'Not set';
    const baseUrl = typeof state.baseUrl === 'string' ? state.baseUrl : '';
    baseUrlVal.textContent = baseUrl;
    if (setupOpenAiUrl && baseUrl && !baseUrl.startsWith('Invalid')) {
        setupOpenAiUrl.textContent = baseUrl;
    }
    if (setupAnthropicUrl && baseUrl && !baseUrl.startsWith('Invalid')) {
        setupAnthropicUrl.textContent = baseUrl.replace(/\/v1$/, '');
    }
    catalogInfoVal.textContent = `${models.length} models (${typeof state.catalogSource === 'string' ? state.catalogSource : 'unknown'})`;

    diagBadge.textContent = diagText;
    diagBadge.className = `nh-badge nh-badge-${diagStatus}`;

    const defaultModel = typeof state.defaultModel === 'string' ? state.defaultModel : '';
    latestDefaultModel = defaultModel;
    if (setupModelVal) {
        setupModelVal.textContent = defaultModel || '-';
    }
    populateSelect(defaultModelSelect, models, defaultModel);
    populateSelect(playModelSelect, models, uiState.playModel || defaultModel);

    const activeObj = models.find((m) => m.id === (defaultModelSelect.value || defaultModel));
    if (activeProtocolPill) {
        activeProtocolPill.textContent = activeObj ? formatProtocolLabel(activeObj.protocol) : '-';
    }

    renderModelsCatalog();
}

for (const btn of tabs) {
    btn.addEventListener('click', () => {
        if (btn.dataset.tab) {
            setActiveTab(btn.dataset.tab);
        }
    });
}

toggleKeyVisBtn?.addEventListener('click', () => {
    const show = apiKeyInput.type === 'password';
    apiKeyInput.type = show ? 'text' : 'password';
    toggleKeyVisBtn.textContent = show ? 'Hide' : 'Show';
});

document.getElementById('copyEndpointBtn')?.addEventListener('click', (e) => {
    requestCopy(baseUrlVal.textContent || '', e.currentTarget as HTMLButtonElement);
});

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('.nh-copy-static'))) {
    btn.addEventListener('click', () => {
        const targetId = btn.dataset.copyTarget;
        const targetEl = targetId ? document.getElementById(targetId) : null;
        if (targetEl?.textContent) {
            requestCopy(targetEl.textContent, btn);
        }
    });
}

modelSearchInput?.addEventListener('input', () => {
    uiState.modelSearch = modelSearchInput.value;
    saveUiState();
    renderModelsCatalog();
});

document.getElementById('saveKeyBtn')?.addEventListener('click', () => {
    const key = apiKeyInput.value.trim();
    if (!key) {
        keyFeedback.textContent = 'Enter an API key first. Use "Clear" to remove a stored key.';
        return;
    }
    keyFeedback.textContent = '';
    apiKeyInput.value = '';
    apiKeyInput.type = 'password';
    if (toggleKeyVisBtn) {
        toggleKeyVisBtn.textContent = 'Show';
    }
    vscodeApi.postMessage({ type: 'saveKey', key });
});

document.getElementById('clearKeyBtn')?.addEventListener('click', () => {
    keyFeedback.textContent = '';
    apiKeyInput.value = '';
    vscodeApi.postMessage({ type: 'clearKey' });
});

defaultModelSelect.addEventListener('change', () => {
    vscodeApi.postMessage({ type: 'setDefaultModel', model: defaultModelSelect.value });
});

playModelSelect.addEventListener('change', () => {
    uiState.playModel = playModelSelect.value;
    saveUiState();
});

promptInput.addEventListener('input', () => {
    uiState.draftPrompt = promptInput.value;
    saveUiState();
});

promptInput.addEventListener('keydown', (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        sendBtn.click();
    }
});

document.getElementById('pingBtn')?.addEventListener('click', () => {
    diagBadge.textContent = 'Checking...';
    diagBadge.className = 'nh-badge nh-badge-checking';
    vscodeApi.postMessage({ type: 'runDiagnostics' });
});

document.getElementById('refreshCatalogBtn')?.addEventListener('click', () => {
    vscodeApi.postMessage({ type: 'refreshCatalog' });
});

document.getElementById('docsBtn')?.addEventListener('click', () => {
    vscodeApi.postMessage({ type: 'openDocs' });
});

document.getElementById('dashboardBtn')?.addEventListener('click', () => {
    vscodeApi.postMessage({ type: 'openDashboard' });
});

document.getElementById('onboardDashboardBtn')?.addEventListener('click', () => {
    vscodeApi.postMessage({ type: 'openDashboard' });
});

document.getElementById('onboardFocusKeyBtn')?.addEventListener('click', () => {
    apiKeyInput.focus();
});

document.getElementById('configureToolsBtn')?.addEventListener('click', () => {
    vscodeApi.postMessage({ type: 'configureTools' });
});

document.getElementById('ideGuideBtn')?.addEventListener('click', () => {
    vscodeApi.postMessage({ type: 'openIdeGuide' });
});

sendBtn.addEventListener('click', () => {
    const prompt = promptInput.value.trim();
    if (!prompt || activeStreamId !== null) {
        return;
    }
    const model = playModelSelect.value || defaultModelSelect.value;
    const requestId = `req_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
    activeStreamId = requestId;
    activeStreamModel = model;

    const history = (uiState.turns ?? [])
        .filter((t): t is { role: 'user' | 'assistant'; text: string } => t.role === 'user' || t.role === 'assistant')
        .slice(-10)
        .map((t) => ({ role: t.role, content: t.text }));

    uiState.turns = trimPersistedTurns([...(uiState.turns ?? []), { role: 'user', text: prompt, meta: 'You' }]);
    appendTurnElement('user', prompt, 'You', false);

    promptInput.value = '';
    uiState.draftPrompt = '';
    saveUiState();

    const created = appendTurnElement('assistant', '...', model, false);
    activeAssistantEl = created.bodyEl;
    activeAssistantEl.textContent = '';
    activeAssistantMetaEl = created.metaEl;

    sendBtn.disabled = true;
    stopBtn.disabled = false;
    playMeta.textContent = 'Streaming...';

    vscodeApi.postMessage({
        type: 'runPlayground',
        requestId,
        model,
        prompt,
        history,
    });
});

stopBtn.addEventListener('click', () => {
    if (!activeStreamId) {
        return;
    }
    vscodeApi.postMessage({ type: 'cancelPlayground', requestId: activeStreamId });
});

document.getElementById('clearChatBtn')?.addEventListener('click', () => {
    if (activeStreamId) {
        vscodeApi.postMessage({ type: 'cancelPlayground', requestId: activeStreamId });
        activeStreamId = null;
        activeStreamModel = null;
        activeAssistantEl = null;
        activeAssistantMetaEl = null;
        sendBtn.disabled = false;
        stopBtn.disabled = true;
    }
    uiState.turns = [];
    saveUiState();
    renderTurnsFromState();
    playMeta.textContent = '';
});

window.addEventListener('message', (event: MessageEvent<unknown>) => {
    const msg = event.data as Record<string, unknown>;
    if (!msg || typeof msg !== 'object') {
        return;
    }
    if (msg.type === 'state') {
        applyStateSnapshot(msg.payload);
        return;
    }
    if (msg.type === 'keyFeedback') {
        keyFeedback.textContent = String(msg.message ?? '');
        return;
    }
    if (msg.type === 'playDelta' && msg.requestId === activeStreamId && activeAssistantEl) {
        activeAssistantEl.textContent += String(msg.chunk ?? '');
        chatLog.scrollTop = chatLog.scrollHeight;
        return;
    }
    if (msg.type === 'playDone' && msg.requestId === activeStreamId) {
        const turnModel = activeStreamModel ?? (playModelSelect.value || defaultModelSelect.value);
        const text = activeAssistantEl?.textContent ?? '';
        const meta = String(msg.meta ?? '');
        if (activeAssistantMetaEl && meta) {
            activeAssistantMetaEl.textContent = turnModel ? `${turnModel} · ${meta}` : meta;
        }
        if (activeAssistantEl && text.includes('```')) {
            renderRichTextSafe(activeAssistantEl, text);
        }
        playMeta.textContent = meta;
        if (text) {
            uiState.turns = trimPersistedTurns([
                ...(uiState.turns ?? []),
                {
                    role: 'assistant',
                    model: turnModel || undefined,
                    text,
                    meta: activeAssistantMetaEl?.textContent ?? turnModel,
                },
            ]);
            saveUiState();
        }
        activeStreamId = null;
        activeStreamModel = null;
        activeAssistantEl = null;
        activeAssistantMetaEl = null;
        sendBtn.disabled = false;
        stopBtn.disabled = true;
        return;
    }
    if (msg.type === 'playError' && msg.requestId === activeStreamId) {
        const errMsg = String(msg.message ?? 'Request failed');
        if (activeAssistantEl) {
            activeAssistantEl.parentElement?.classList.remove('nh-turn-assistant');
            activeAssistantEl.parentElement?.classList.add('nh-turn-error');
            activeAssistantEl.textContent = errMsg;
        }
        if (activeAssistantMetaEl) {
            activeAssistantMetaEl.textContent = 'Error';
        }
        playMeta.textContent = 'Failed';
        uiState.turns = trimPersistedTurns([
            ...(uiState.turns ?? []),
            { role: 'error', text: errMsg, meta: 'Error' },
        ]);
        saveUiState();
        activeStreamId = null;
        activeStreamModel = null;
        activeAssistantEl = null;
        activeAssistantMetaEl = null;
        sendBtn.disabled = false;
        stopBtn.disabled = true;
    }
});

setActiveTab(uiState.activeTab ?? 'overview');
promptInput.value = uiState.draftPrompt ?? '';
if (modelSearchInput && uiState.modelSearch) {
    modelSearchInput.value = uiState.modelSearch;
}
renderTurnsFromState();
vscodeApi.postMessage({ type: 'ready' });
