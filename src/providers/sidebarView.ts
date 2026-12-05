import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import type { CatalogService } from '../core/catalog';
import {
    type ApiKeySource,
    maskApiKey,
    validateApiKey,
    validateBaseUrl,
} from '../core/config';
import type { ChatTurnMessage, NormaHubGateway } from '../core/gateway';
import { buildWebviewShellHtml } from '../core/webviewHtml';

export interface SidebarDeps {
    extensionUri: vscode.Uri;
    catalogService: CatalogService;
    gateway: NormaHubGateway;
    getBaseUrl: () => string;
    getApiKey: () => Promise<{ key: string; source: ApiKeySource }>;
    saveApiKey: (key: string) => Promise<void>;
    clearApiKey: () => Promise<void>;
    setDefaultModel: (model: string) => Promise<void>;
    getModelsConfig: () => { defaultModel: string; fastModel: string };
    runDiagnostics: () => Promise<{ ok: boolean; text: string }>;
    openConfigureTools: () => Promise<void>;
    openIdeGuide: () => Promise<void>;
    openDocs: () => void;
    openDashboard: () => void;
    copyText?: (text: string) => Promise<void>;
}

export class NormaHubSidebarProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'normahub.controlView';

    private view?: vscode.WebviewView;
    private msgSub?: vscode.Disposable;
    private disposeSub?: vscode.Disposable;
    private stateSeq = 0;
    private diagSeq = 0;
    private readonly activeStreams = new Map<string, AbortController>();
    private diagnosticsState: { status: 'idle' | 'ok' | 'error' | 'checking'; text: string } = {
        status: 'idle',
        text: 'Not checked',
    };

    constructor(private readonly deps: SidebarDeps) {}

    resolveWebviewView(webviewView: vscode.WebviewView): void {
        this.disposeViewSubscriptions();
        this.view = webviewView;

        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [vscode.Uri.joinPath(this.deps.extensionUri, 'media')],
        };

        const scriptUri = webviewView.webview
            .asWebviewUri(vscode.Uri.joinPath(this.deps.extensionUri, 'media', 'webview.js'))
            .toString();
        const styleUri = webviewView.webview
            .asWebviewUri(vscode.Uri.joinPath(this.deps.extensionUri, 'media', 'webview.css'))
            .toString();
        const nonce = crypto.randomBytes(16).toString('base64');

        webviewView.webview.html = buildWebviewShellHtml({
            cspSource: webviewView.webview.cspSource,
            nonce,
            scriptUri,
            styleUri,
        });

        this.msgSub = webviewView.webview.onDidReceiveMessage((raw) => {
            void this.handleMessage(raw);
        });
        this.disposeSub = webviewView.onDidDispose(() => {
            this.stateSeq++;
            this.diagSeq++;
            this.cancelAllStreams();
            this.disposeViewSubscriptions();
            this.view = undefined;
        });
    }

    async pushState(forceCatalogRefresh = false): Promise<void> {
        const currentView = this.view;
        if (!currentView) {
            return;
        }
        const mySeq = ++this.stateSeq;
        const resolved = await this.deps.getApiKey();
        const validated = validateBaseUrl(this.deps.getBaseUrl());
        const catalogTarget = validated.ok ? validated.catalogUrl : validated.origin;
        const catalog = await this.deps.catalogService.load(catalogTarget, forceCatalogRefresh);
        if (this.view !== currentView || mySeq !== this.stateSeq) {
            return;
        }
        const { defaultModel, fastModel } = this.deps.getModelsConfig();

        await currentView.webview.postMessage({
            type: 'state',
            payload: {
                baseUrl: validated.ok ? validated.url : `Invalid URL (${validated.error})`,
                defaultModel,
                fastModel,
                keySource: resolved.source,
                maskedKey: maskApiKey(resolved.key),
                catalogSource: catalog.source,
                models: catalog.models.map((m) => ({
                    id: m.id,
                    displayName: m.displayName,
                    vendor: m.vendor,
                    protocol: m.protocol,
                    contextWindow: m.contextWindow,
                    inputPricePerMillion: m.inputPricePerMillion,
                    outputPricePerMillion: m.outputPricePerMillion,
                })),
                diagnostics: this.diagnosticsState,
            },
        });
    }

    setDiagnosticsResult(ok: boolean, text: string): void {
        this.diagSeq++;
        this.diagnosticsState = { status: ok ? 'ok' : 'error', text };
        void this.pushState(false);
    }

    cancelAllStreams(): void {
        for (const controller of this.activeStreams.values()) {
            controller.abort();
        }
        this.activeStreams.clear();
    }

    dispose(): void {
        this.cancelAllStreams();
        this.disposeViewSubscriptions();
    }

    private disposeViewSubscriptions(): void {
        this.msgSub?.dispose();
        this.msgSub = undefined;
        this.disposeSub?.dispose();
        this.disposeSub = undefined;
    }

    private async handleMessage(raw: unknown): Promise<void> {
        if (!raw || typeof raw !== 'object') {
            return;
        }
        const msg = raw as Record<string, unknown>;
        const type = typeof msg.type === 'string' ? msg.type : '';

        try {
            switch (type) {
                case 'ready':
                    await this.pushState(false);
                    break;

                case 'saveKey': {
                    const key = typeof msg.key === 'string' ? msg.key.trim() : '';
                    const check = validateApiKey(key);
                    if (!check.ok) {
                        await this.view?.webview.postMessage({
                            type: 'keyFeedback',
                            message: check.error ?? 'Invalid API key',
                        });
                        return;
                    }
                    await this.deps.saveApiKey(key);
                    await this.view?.webview.postMessage({
                        type: 'keyFeedback',
                        message: 'API key saved securely in OS SecretStorage.',
                    });
                    await this.pushState(false);
                    break;
                }

                case 'clearKey':
                    await this.deps.clearApiKey();
                    await this.view?.webview.postMessage({
                        type: 'keyFeedback',
                        message: 'Stored API key cleared from SecretStorage.',
                    });
                    await this.pushState(false);
                    break;

                case 'setDefaultModel': {
                    const model = typeof msg.model === 'string' ? msg.model.trim() : '';
                    if (model) {
                        await this.deps.setDefaultModel(model);
                        await this.pushState(false);
                    }
                    break;
                }

                case 'refreshCatalog':
                    await this.pushState(true);
                    break;

                case 'runDiagnostics': {
                    const myDiagSeq = ++this.diagSeq;
                    this.diagnosticsState = { status: 'checking', text: 'Checking...' };
                    await this.pushState(false);
                    try {
                        const res = await this.deps.runDiagnostics();
                        if (myDiagSeq === this.diagSeq) {
                            this.diagnosticsState = { status: res.ok ? 'ok' : 'error', text: res.text };
                            await this.pushState(false);
                        }
                    } catch (err) {
                        if (myDiagSeq === this.diagSeq) {
                            this.diagnosticsState = {
                                status: 'error',
                                text: err instanceof Error ? err.message : 'Diagnostics failed',
                            };
                            await this.pushState(false);
                        }
                    }
                    break;
                }

                case 'openDocs':
                    this.deps.openDocs();
                    break;

                case 'openDashboard':
                    this.deps.openDashboard();
                    break;

                case 'configureTools':
                    await this.deps.openConfigureTools();
                    break;

                case 'openIdeGuide':
                    await this.deps.openIdeGuide();
                    break;

                case 'copyText': {
                    const text = typeof msg.text === 'string' ? msg.text : '';
                    const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
                    if (text) {
                        const writeClip =
                            this.deps.copyText ??
                            ((v: string) => Promise.resolve(vscode.env.clipboard.writeText(v)));
                        await writeClip(text);
                        await this.view?.webview.postMessage({ type: 'copied', targetId });
                    }
                    break;
                }

                case 'runPlayground':
                    await this.handlePlayground(msg);
                    break;

                case 'cancelPlayground': {
                    const reqId = typeof msg.requestId === 'string' ? msg.requestId : '';
                    const ctrl = this.activeStreams.get(reqId);
                    if (ctrl) {
                        ctrl.abort();
                    }
                    break;
                }
            }
        } catch (err) {
            const errMessage = err instanceof Error ? err.message : String(err);
            if (type === 'runPlayground' && typeof msg.requestId === 'string' && msg.requestId) {
                await this.view?.webview
                    .postMessage({
                        type: 'playError',
                        requestId: msg.requestId,
                        message: errMessage,
                    })
                    .then(undefined, () => undefined);
                return;
            }
            if (type === 'saveKey' || type === 'clearKey') {
                await this.view?.webview
                    .postMessage({
                        type: 'keyFeedback',
                        message: `Action failed: ${errMessage}`,
                    })
                    .then(undefined, () => undefined);
            }
        }
    }

    private async handlePlayground(msg: Record<string, unknown>): Promise<void> {
        const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
        const prompt = typeof msg.prompt === 'string' ? msg.prompt.trim() : '';
        const model =
            (typeof msg.model === 'string' && msg.model.trim()) ||
            this.deps.getModelsConfig().defaultModel;
        if (!requestId || !prompt) {
            return;
        }

        const resolved = await this.deps.getApiKey();
        if (!resolved.key) {
            await this.view?.webview.postMessage({
                type: 'playError',
                requestId,
                message: 'API key not configured. Save your key on the Connection tab.',
            });
            return;
        }

        const history: ChatTurnMessage[] = [];
        if (Array.isArray(msg.history)) {
            for (const item of msg.history.slice(-10)) {
                if (!item || typeof item !== 'object') {
                    continue;
                }
                const rec = item as Record<string, unknown>;
                const role = rec.role === 'assistant' ? 'assistant' : rec.role === 'user' ? 'user' : null;
                const content = typeof rec.content === 'string' ? rec.content : '';
                if (role && content) {
                    history.push({ role, content });
                }
            }
        }
        history.push({ role: 'user', content: prompt });

        const existingCtrl = this.activeStreams.get(requestId);
        if (existingCtrl) {
            existingCtrl.abort();
            this.activeStreams.delete(requestId);
        }
        const controller = new AbortController();
        this.activeStreams.set(requestId, controller);

        try {
            const res = await this.deps.gateway.streamCompletion(
                {
                    model,
                    messages: history,
                    baseUrl: this.deps.getBaseUrl(),
                    apiKey: resolved.key,
                    maxTokens: 2048,
                },
                {
                    onTextDelta: (chunk) => {
                        void this.view?.webview.postMessage({
                            type: 'playDelta',
                            requestId,
                            chunk,
                        });
                    },
                },
                controller.signal
            );

            const ttftLabel =
                res.ttftMs !== null
                    ? `TTFT ${res.ttftMs}ms`
                    : res.toolCalls.length > 0
                      ? 'tool-calls'
                      : 'non-stream';
            await this.view?.webview.postMessage({
                type: 'playDone',
                requestId,
                meta: `${ttftLabel} • Total ${res.totalMs}ms`,
            });
        } catch (err) {
            const cancelled = controller.signal.aborted;
            const message = cancelled
                ? 'Generation cancelled.'
                : err instanceof Error
                  ? err.message
                  : String(err);
            await this.view?.webview.postMessage({
                type: 'playError',
                requestId,
                message,
            });
        } finally {
            if (this.activeStreams.get(requestId) === controller) {
                this.activeStreams.delete(requestId);
            }
        }
    }
}
