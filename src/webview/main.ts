interface ModelSummary {
    id: string;
    displayName: string;
    vendor: string;
    protocol: string;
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
const keySourceVal = document.getElementById('keySourceVal') as HTMLElement;
const maskedKeyVal = document.getElementById('maskedKeyVal') as HTMLElement;
const baseUrlVal = document.getElementById('baseUrlVal') as HTMLElement;
const catalogInfoVal = document.getElementById('catalogInfoVal') as HTMLElement;
const apiKeyInput = document.getElementById('apiKeyInput') as HTMLInputElement;
const keyFeedback = document.getElementById('keyFeedback') as HTMLParagraphElement;
const defaultModelSelect = document.getElementById('defaultModelSelect') as HTMLSelectElement;
const playModelSelect = document.getElementById('playModelSelect') as HTMLSelectElement;
const chatLog = document.getElementById('chatLog') as HTMLDivElement;
const promptInput = document.getElementById('promptInput') as HTMLTextAreaElement;
const playMeta = document.getElementById('playMeta') as HTMLSpanElement;
const sendBtn = document.getElementById('sendBtn') as HTMLButtonElement;
const stopBtn = document.getElementById('stopBtn') as HTMLButtonElement;

const uiState: PersistedUiState = vscodeApi.getState() ?? {
    activeTab: 'overview',
    draftPrompt: '',
    turns: [],
};
let activeAssistantEl: HTMLDivElement | null = null;
let activeAssistantMetaEl: HTMLDivElement | null = null;
let activeStreamId: string | null = null;

function saveUiState(): void {
    vscodeApi.setState(uiState);
}

function setActiveTab(tabName: string): void {
    uiState.activeTab = tabName;
    for (const btn of tabs) {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
    }
    for (const panel of panels) {
        panel.classList.toggle('active', panel.id === `panel-${tabName}`);
    }
    saveUiState();
}

function appendTurnElement(
    role: 'user' | 'assistant' | 'error',
    text: string,
    meta?: string
): { bodyEl: HTMLDivElement; metaEl: HTMLDivElement } {
    const wrap = document.createElement('div');
    wrap.className = `nh-turn nh-turn-${role}`;

    const metaEl = document.createElement('div');
    metaEl.className = 'nh-turn-meta';
    metaEl.textContent = meta ?? (role === 'user' ? 'You' : role === 'error' ? 'Error' : 'Assistant');

    const bodyEl = document.createElement('div');
    bodyEl.className = 'nh-turn-body';
    bodyEl.textContent = text;

    wrap.appendChild(metaEl);
    wrap.appendChild(bodyEl);
    chatLog.appendChild(wrap);
    chatLog.scrollTop = chatLog.scrollHeight;
    return { bodyEl, metaEl };
}

function renderTurnsFromState(): void {
    chatLog.textContent = '';
    for (const turn of uiState.turns ?? []) {
        appendTurnElement(turn.role, turn.text, turn.meta ?? turn.model);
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

function applyStateSnapshot(state: StateSnapshot): void {
    const sourceLabels: Record<StateSnapshot['keySource'], string> = {
        secretStorage: 'OS SecretStorage',
        env: 'Env NORMAHUB_API_KEY',
        none: 'Not set',
    };
    keySourceVal.textContent = sourceLabels[state.keySource];
    maskedKeyVal.textContent = state.maskedKey;
    baseUrlVal.textContent = state.baseUrl;
    catalogInfoVal.textContent = `${state.models.length} models (${state.catalogSource})`;

    diagBadge.textContent = state.diagnostics.text;
    diagBadge.className = `nh-badge nh-badge-${state.diagnostics.status}`;

    populateSelect(defaultModelSelect, state.models, state.defaultModel);
    populateSelect(playModelSelect, state.models, uiState.playModel || state.defaultModel);
}

for (const btn of tabs) {
    btn.addEventListener('click', () => {
        if (btn.dataset.tab) {
            setActiveTab(btn.dataset.tab);
        }
    });
}

document.getElementById('saveKeyBtn')?.addEventListener('click', () => {
    const key = apiKeyInput.value.trim();
    if (!key) {
        keyFeedback.textContent = 'Enter an API key first. Use "Clear Key" to remove a stored key.';
        return;
    }
    keyFeedback.textContent = '';
    apiKeyInput.value = '';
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

    const history = (uiState.turns ?? [])
        .filter((t): t is { role: 'user' | 'assistant'; text: string } => t.role === 'user' || t.role === 'assistant')
        .slice(-10)
        .map((t) => ({ role: t.role, content: t.text }));

    uiState.turns = [...(uiState.turns ?? []), { role: 'user', text: prompt, meta: 'You' }];
    appendTurnElement('user', prompt, 'You');

    promptInput.value = '';
    uiState.draftPrompt = '';
    saveUiState();

    const created = appendTurnElement('assistant', '...', model);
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
    uiState.turns = [];
    saveUiState();
    renderTurnsFromState();
    playMeta.textContent = '';
});

window.addEventListener('message', (event: MessageEvent<unknown>) => {
    const msg = event.data as Record<string, any>;
    if (!msg || typeof msg !== 'object') {
        return;
    }
    if (msg.type === 'state') {
        applyStateSnapshot(msg.payload as StateSnapshot);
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
        const text = activeAssistantEl?.textContent ?? '';
        const meta = String(msg.meta ?? '');
        if (activeAssistantMetaEl && meta) {
            activeAssistantMetaEl.textContent = `${playModelSelect.value} • ${meta}`;
        }
        playMeta.textContent = meta;
        if (text) {
            uiState.turns = [
                ...(uiState.turns ?? []),
                {
                    role: 'assistant',
                    text,
                    meta: activeAssistantMetaEl?.textContent ?? playModelSelect.value,
                },
            ];
            saveUiState();
        }
        activeStreamId = null;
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
        uiState.turns = [...(uiState.turns ?? []), { role: 'error', text: errMsg, meta: 'Error' }];
        saveUiState();
        activeStreamId = null;
        activeAssistantEl = null;
        activeAssistantMetaEl = null;
        sendBtn.disabled = false;
        stopBtn.disabled = true;
    }
});

// Restore previous tab/draft/history across tab switches and request initial state.
setActiveTab(uiState.activeTab ?? 'overview');
promptInput.value = uiState.draftPrompt ?? '';
renderTurnsFromState();
vscodeApi.postMessage({ type: 'ready' });
