import * as vscode from 'vscode';
import { CatalogService } from './core/catalog';
import {
    type ApiKeySource,
    DASHBOARD_URL,
    DEFAULT_BASE_URL,
    DEFAULT_FAST_MODEL,
    DEFAULT_MODEL,
    DOCS_URL,
    resolveApiKey,
    validateApiKey,
    validateBaseUrl,
} from './core/config';
import { NormaHubGateway } from './core/gateway';
import { buildIdeGuideMarkdown, buildIntegrationFiles } from './core/integrations';
import { NormaHubLanguageModelChatProvider } from './providers/lmChatProvider';
import { NormaHubSidebarProvider } from './providers/sidebarView';

const SECRET_STORAGE_KEY = 'normahub.apiKey';

let activeGateway: NormaHubGateway | undefined;
let activeSidebar: NormaHubSidebarProvider | undefined;
const activeActionControllers = new Set<AbortController>();

function getExtensionConfig(): { baseUrl: string; defaultModel: string; fastModel: string } {
    const cfg = vscode.workspace.getConfiguration('normahub');
    return {
        baseUrl: cfg.get<string>('baseUrl') || DEFAULT_BASE_URL,
        defaultModel: cfg.get<string>('defaultModel') || DEFAULT_MODEL,
        fastModel: cfg.get<string>('fastModel') || DEFAULT_FAST_MODEL,
    };
}

export function activate(context: vscode.ExtensionContext): void {
    const outputChannel = vscode.window.createOutputChannel('NormaHub AI Gateway');
    const catalogService = new CatalogService();
    const gateway = new NormaHubGateway(catalogService);
    activeGateway = gateway;

    const getApiKey = async (): Promise<{ key: string; source: ApiKeySource }> => {
        const secret = await context.secrets.get(SECRET_STORAGE_KEY);
        return resolveApiKey({ secret, env: process.env });
    };

    const promptAndStoreApiKey = async (): Promise<string | undefined> => {
        const entered = await vscode.window.showInputBox({
            title: 'NormaHub AI Gateway API Key',
            prompt: `Enter your NormaHub API key (get one at ${DASHBOARD_URL})`,
            password: true,
            ignoreFocusOut: true,
            validateInput: (val) => {
                const check = validateApiKey(val);
                return check.ok ? undefined : (check.error ?? 'Invalid API key');
            },
        });
        if (!entered) {
            return undefined;
        }
        const trimmed = entered.trim();
        await context.secrets.store(SECRET_STORAGE_KEY, trimmed);
        return trimmed;
    };

    const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBar.command = 'normahub.switchModel';

    const updateStatusBar = (): void => {
        const { defaultModel } = getExtensionConfig();
        statusBar.text = `$(sparkle) NormaHub: ${defaultModel}`;
        statusBar.tooltip = 'Click to switch active NormaHub model';
        statusBar.show();
    };
    updateStatusBar();

    const lmProvider = new NormaHubLanguageModelChatProvider({
        catalogService,
        gateway,
        getBaseUrl: () => getExtensionConfig().baseUrl,
        getApiKey,
        promptForApiKey: promptAndStoreApiKey,
        log: (line) => outputChannel.appendLine(`[Catalog] ${line}`),
    });

    const runDiagnostics = async (): Promise<{ ok: boolean; text: string }> => {
        const { baseUrl } = getExtensionConfig();
        const { key } = await getApiKey();
        const res = await gateway.checkDiagnostics(baseUrl, key);
        const badgeText = res.ok
            ? `OK (${res.latencyMs}ms)`
            : res.authStatus === 'invalid'
              ? 'Invalid Key (401)'
              : res.authStatus === 'balance_depleted'
                ? 'Low Balance (402)'
                : `Error (${res.healthHttp || 'net'})`;
        outputChannel.appendLine(`[Diagnostics] ${res.summary}`);
        return { ok: res.ok, text: badgeText };
    };

    const configureTools = async (): Promise<void> => {
        if (!vscode.workspace.isTrusted) {
            void vscode.window.showWarningMessage(
                'Workspace is untrusted: trust the workspace before writing tool configuration files.'
            );
            return;
        }
        const folders = vscode.workspace.workspaceFolders;
        if (!folders || folders.length === 0) {
            void vscode.window.showErrorMessage('Open a workspace folder before generating configs.');
            return;
        }
        let targetFolder = folders[0];
        if (folders.length > 1) {
            const pickedFolder = await vscode.window.showWorkspaceFolderPick({
                placeHolder: 'Select target workspace folder',
            });
            if (!pickedFolder) {
                return;
            }
            targetFolder = pickedFolder;
        }

        const { baseUrl, defaultModel, fastModel } = getExtensionConfig();
        const specs = buildIntegrationFiles({ baseUrl, defaultModel, fastModel });
        const picked = await vscode.window.showQuickPick(
            specs.map((spec) => ({
                label: spec.label,
                description: spec.description,
                detail: spec.secretSafeNote,
                spec,
            })),
            {
                canPickMany: true,
                title: 'Select AI tools to configure (no plaintext secrets written)',
            }
        );
        if (!picked || picked.length === 0) {
            return;
        }

        const written: string[] = [];
        for (const item of picked) {
            const parts = item.spec.relativePath.split('/');
            const fileUri = vscode.Uri.joinPath(targetFolder.uri, ...parts);

            let exists = false;
            try {
                await vscode.workspace.fs.stat(fileUri);
                exists = true;
            } catch {
                exists = false;
            }

            if (exists) {
                const choice = await vscode.window.showWarningMessage(
                    `Overwrite existing ${item.spec.relativePath}?`,
                    { modal: true },
                    'Overwrite',
                    'Skip'
                );
                if (choice !== 'Overwrite') {
                    continue;
                }
            }

            if (parts.length > 1) {
                const dirUri = vscode.Uri.joinPath(targetFolder.uri, ...parts.slice(0, -1));
                await vscode.workspace.fs.createDirectory(dirUri);
            }
            await vscode.workspace.fs.writeFile(
                fileUri,
                Buffer.from(item.spec.content, 'utf8')
            );
            written.push(item.spec.relativePath);
        }

        if (written.length > 0) {
            void vscode.window.showInformationMessage(
                `NormaHub: updated ${written.join(', ')} (secret-safe templates).`
            );
        }
    };

    const openIdeGuide = async (): Promise<void> => {
        const doc = await vscode.workspace.openTextDocument({
            content: buildIdeGuideMarkdown(getExtensionConfig()),
            language: 'markdown',
        });
        await vscode.window.showTextDocument(doc);
    };

    const sidebarProvider = new NormaHubSidebarProvider({
        extensionUri: context.extensionUri,
        catalogService,
        gateway,
        getBaseUrl: () => getExtensionConfig().baseUrl,
        getApiKey,
        saveApiKey: async (key) => {
            await context.secrets.store(SECRET_STORAGE_KEY, key);
        },
        clearApiKey: async () => {
            await context.secrets.delete(SECRET_STORAGE_KEY);
        },
        setDefaultModel: async (model) => {
            await vscode.workspace
                .getConfiguration('normahub')
                .update('defaultModel', model, vscode.ConfigurationTarget.Global);
        },
        getModelsConfig: () => {
            const { defaultModel, fastModel } = getExtensionConfig();
            return { defaultModel, fastModel };
        },
        runDiagnostics,
        openConfigureTools: configureTools,
        openIdeGuide,
        openDocs: () => {
            void vscode.env.openExternal(vscode.Uri.parse(DOCS_URL));
        },
        openDashboard: () => {
            void vscode.env.openExternal(vscode.Uri.parse(DASHBOARD_URL));
        },
    });
    activeSidebar = sidebarProvider;

    const runSelectionCommand = async (mode: 'explain' | 'tests'): Promise<void> => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.selection.isEmpty) {
            void vscode.window.showWarningMessage('Select code in the active editor first.');
            return;
        }
        const { key } = await getApiKey();
        if (!key) {
            const choice = await vscode.window.showErrorMessage(
                'NormaHub API key is not configured.',
                'Configure Key'
            );
            if (choice === 'Configure Key') {
                await promptAndStoreApiKey();
            }
            return;
        }

        const selectedCode = editor.document.getText(editor.selection);
        const lang = editor.document.languageId || 'text';
        const { baseUrl, defaultModel } = getExtensionConfig();

        const systemPrompt =
            mode === 'explain'
                ? 'You are a principal software engineer. Explain architecture, behavior, edge cases, and potential risks clearly.'
                : 'You are a senior QA engineer. Write idiomatic, edge-case-complete unit tests for the snippet below.';
        const userPrompt =
            mode === 'explain'
                ? `Explain this ${lang} code:\n\`\`\`${lang}\n${selectedCode}\n\`\`\``
                : `Write unit tests for this ${lang} code:\n\`\`\`${lang}\n${selectedCode}\n\`\`\``;

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `NormaHub (${defaultModel}): ${mode === 'explain' ? 'Explaining' : 'Generating tests'}...`,
                cancellable: true,
            },
            async (_progress, token) => {
                const ctrl = new AbortController();
                activeActionControllers.add(ctrl);
                const sub = token.onCancellationRequested(() => ctrl.abort());
                try {
                    const res = await gateway.streamCompletion(
                        {
                            model: defaultModel,
                            baseUrl,
                            apiKey: key,
                            messages: [
                                { role: 'system', content: systemPrompt },
                                { role: 'user', content: userPrompt },
                            ],
                        },
                        {},
                        ctrl.signal
                    );
                    const doc = await vscode.workspace.openTextDocument({
                        content: res.text,
                        language: 'markdown',
                    });
                    await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
                } catch (err) {
                    if (!ctrl.signal.aborted) {
                        void vscode.window.showErrorMessage(
                            `NormaHub error: ${err instanceof Error ? err.message : String(err)}`
                        );
                    }
                } finally {
                    sub.dispose();
                    activeActionControllers.delete(ctrl);
                }
            }
        );
    };

    const disposables: vscode.Disposable[] = [
        outputChannel,
        statusBar,
        lmProvider,
        vscode.window.registerWebviewViewProvider(NormaHubSidebarProvider.viewType, sidebarProvider),
        vscode.workspace.onDidChangeConfiguration((ev) => {
            if (ev.affectsConfiguration('normahub')) {
                catalogService.clearCache();
                updateStatusBar();
                lmProvider.notifyModelsChanged();
                void sidebarProvider.pushState(false);
            }
        }),
        context.secrets.onDidChange((ev) => {
            if (ev.key === SECRET_STORAGE_KEY) {
                lmProvider.notifyModelsChanged();
                void sidebarProvider.pushState(false);
            }
        }),
        vscode.commands.registerCommand('normahub.manage', async () => {
            const action = await vscode.window.showQuickPick(
                [
                    { label: 'Set / Update API Key (SecretStorage)', id: 'set' },
                    { label: 'Clear Stored API Key', id: 'clear' },
                    { label: 'Run Gateway Diagnostics', id: 'diag' },
                    { label: 'Open Documentation', id: 'docs' },
                ],
                { title: 'Manage NormaHub AI Gateway' }
            );
            if (!action) return;
            if (action.id === 'set') {
                await promptAndStoreApiKey();
            } else if (action.id === 'clear') {
                await context.secrets.delete(SECRET_STORAGE_KEY);
                void vscode.window.showInformationMessage('NormaHub stored key cleared.');
            } else if (action.id === 'diag') {
                await vscode.commands.executeCommand('normahub.testConnection');
            } else if (action.id === 'docs') {
                void vscode.env.openExternal(vscode.Uri.parse(DOCS_URL));
            }
        }),
        vscode.commands.registerCommand('normahub.configureTools', configureTools),
        vscode.commands.registerCommand('normahub.switchModel', async () => {
            const validated = validateBaseUrl(getExtensionConfig().baseUrl);
            const catalog = await catalogService.load(validated.origin);
            const selected = await vscode.window.showQuickPick(
                catalog.models.map((m) => ({
                    label: m.displayName,
                    description: m.id,
                    detail: `${m.vendor} • ${m.protocol} • ctx ${Math.round(m.contextWindow / 1000)}K`,
                    id: m.id,
                })),
                { placeHolder: `Select active NormaHub model (${catalog.models.length} available)` }
            );
            if (!selected) return;
            await vscode.workspace
                .getConfiguration('normahub')
                .update('defaultModel', selected.id, vscode.ConfigurationTarget.Global);
            void vscode.window.showInformationMessage(`NormaHub active model: ${selected.id}`);
        }),
        vscode.commands.registerCommand('normahub.testConnection', async () => {
            const res = await runDiagnostics();
            sidebarProvider.setDiagnosticsResult(res.ok, res.text);
            if (res.ok) {
                void vscode.window.showInformationMessage(`NormaHub: ${res.text}`);
            } else {
                void vscode.window.showWarningMessage(`NormaHub: ${res.text}`);
            }
        }),
        vscode.commands.registerCommand('normahub.openDocs', () => {
            void vscode.env.openExternal(vscode.Uri.parse(DOCS_URL));
        }),
        vscode.commands.registerCommand('normahub.openDashboard', () => {
            void vscode.env.openExternal(vscode.Uri.parse(DASHBOARD_URL));
        }),
        vscode.commands.registerCommand('normahub.explainSelection', () => runSelectionCommand('explain')),
        vscode.commands.registerCommand('normahub.generateTests', () => runSelectionCommand('tests')),
    ];

    if (typeof vscode.lm?.registerLanguageModelChatProvider === 'function') {
        disposables.push(vscode.lm.registerLanguageModelChatProvider('normahub', lmProvider));
    } else {
        outputChannel.appendLine(
            '[Warn] vscode.lm.registerLanguageModelChatProvider unavailable on this host; Sidebar/Commands active.'
        );
    }

    context.subscriptions.push(...disposables);
}

export function deactivate(): void {
    activeSidebar?.cancelAllStreams();
    for (const ctrl of activeActionControllers) {
        ctrl.abort();
    }
    activeActionControllers.clear();
    activeGateway = undefined;
    activeSidebar = undefined;
    void activeGateway;
}
