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
        statusBar.text = `$(terminal) NormaHub: ${defaultModel}`;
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
                : `Error (${res.authHttp ?? (res.healthHttp || 'net')})`;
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
            const dirUri =
                parts.length > 1
                    ? vscode.Uri.joinPath(targetFolder.uri, ...parts.slice(0, -1))
                    : null;

            if (dirUri) {
                try {
                    const dirStat = await vscode.workspace.fs.stat(dirUri);
                    if ((dirStat.type & vscode.FileType.SymbolicLink) !== 0) {
                        void vscode.window.showWarningMessage(
                            `NormaHub: refusing to write inside symlinked directory for ${item.spec.relativePath}.`
                        );
                        continue;
                    }
                } catch {
                    // Directory does not exist yet.
                }
            }

            let exists = false;
            let isSymlink = false;
            try {
                const stat = await vscode.workspace.fs.stat(fileUri);
                exists = true;
                isSymlink = (stat.type & vscode.FileType.SymbolicLink) !== 0;
            } catch {
                exists = false;
            }

            if (isSymlink) {
                void vscode.window.showWarningMessage(
                    `NormaHub: refusing to overwrite symlink ${item.spec.relativePath}.`
                );
                continue;
            }

            let contentToWrite = item.spec.content;
            if (exists) {
                if (item.spec.relativePath.endsWith('.json')) {
                    let existingObj: Record<string, unknown> | null = null;
                    let generatedObj: Record<string, unknown> | null = null;
                    try {
                        const rawBytes = await vscode.workspace.fs.readFile(fileUri);
                        const parsedExisting: unknown = JSON.parse(
                            Buffer.from(rawBytes).toString('utf8')
                        );
                        const parsedGenerated: unknown = JSON.parse(item.spec.content);
                        if (
                            parsedExisting &&
                            typeof parsedExisting === 'object' &&
                            !Array.isArray(parsedExisting) &&
                            parsedGenerated &&
                            typeof parsedGenerated === 'object' &&
                            !Array.isArray(parsedGenerated)
                        ) {
                            existingObj = parsedExisting as Record<string, unknown>;
                            generatedObj = parsedGenerated as Record<string, unknown>;
                        }
                    } catch {
                        existingObj = null;
                    }

                    if (existingObj && generatedObj) {
                        const choice = await vscode.window.showWarningMessage(
                            `${item.spec.relativePath} already exists. Merge NormaHub settings cleanly?`,
                            { modal: true },
                            'Merge',
                            'Overwrite',
                            'Skip'
                        );
                        if (choice === 'Skip' || !choice) {
                            continue;
                        }
                        if (choice === 'Merge') {
                            const merged: Record<string, unknown> = { ...existingObj };
                            for (const [k, v] of Object.entries(generatedObj)) {
                                if (
                                    k === 'env' &&
                                    v &&
                                    typeof v === 'object' &&
                                    !Array.isArray(v) &&
                                    existingObj.env &&
                                    typeof existingObj.env === 'object' &&
                                    !Array.isArray(existingObj.env)
                                ) {
                                    merged.env = {
                                        ...(existingObj.env as Record<string, unknown>),
                                        ...(v as Record<string, unknown>),
                                    };
                                } else {
                                    merged[k] = v;
                                }
                            }
                            contentToWrite = `${JSON.stringify(merged, null, 2)}\n`;
                        }
                    } else {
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
                } else {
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
            }

            if (dirUri) {
                await vscode.workspace.fs.createDirectory(dirUri);
            }
            await vscode.workspace.fs.writeFile(
                fileUri,
                Buffer.from(contentToWrite, 'utf8')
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
        copyText: async (text) => {
            await vscode.env.clipboard.writeText(text);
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
                    if (ctrl.signal.aborted) {
                        return;
                    }
                    const doc = await vscode.workspace.openTextDocument({
                        content: res.text,
                        language: 'markdown',
                    });
                    if (ctrl.signal.aborted) {
                        return;
                    }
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
        sidebarProvider,
        vscode.window.registerWebviewViewProvider(NormaHubSidebarProvider.viewType, sidebarProvider),
        vscode.workspace.onDidChangeConfiguration((ev) => {
            if (ev.affectsConfiguration('normahub')) {
                if (ev.affectsConfiguration('normahub.baseUrl')) {
                    catalogService.clearCache();
                }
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
