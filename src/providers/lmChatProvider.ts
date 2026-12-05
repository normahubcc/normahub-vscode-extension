import * as vscode from 'vscode';
import type { CatalogService, NormaHubModel } from '../core/catalog';
import { type ApiKeySource, validateBaseUrl } from '../core/config';
import type {
    ChatTurnMessage,
    ImageAttachment,
    NormaHubGateway,
    ToolDefinition,
} from '../core/gateway';

export interface NormaHubChatModelInfo extends vscode.LanguageModelChatInformation {
    readonly rawModel: NormaHubModel;
}

export interface ProviderContextDeps {
    catalogService: CatalogService;
    gateway: NormaHubGateway;
    getBaseUrl: () => string;
    getApiKey: () => Promise<{ key: string; source: ApiKeySource }>;
    promptForApiKey?: () => Promise<string | undefined>;
    log?: (line: string) => void;
}

function safeJsonStringify(value: unknown): string {
    try {
        return (
            JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) ?? ''
        );
    } catch {
        return '[unserializable object]';
    }
}

function isDataPart(part: unknown): part is { mimeType?: string; data: Uint8Array } {
    return (
        Boolean(part) &&
        typeof part === 'object' &&
        'data' in (part as Record<string, unknown>) &&
        (part as { data: unknown }).data instanceof Uint8Array
    );
}

function decodeTextDataPart(part: { mimeType?: string; data: Uint8Array }): string | null {
    const mime = (part.mimeType ?? '').toLowerCase();
    if (mime.startsWith('image/')) {
        return null;
    }
    return new TextDecoder('utf-8').decode(part.data);
}

export function stringifyPartContent(items: ReadonlyArray<unknown>): string {
    const chunks: string[] = [];
    for (const part of items) {
        if (typeof part === 'string') {
            chunks.push(part);
        } else if (isDataPart(part)) {
            const decoded = decodeTextDataPart(part);
            if (decoded !== null) {
                chunks.push(decoded);
            } else {
                chunks.push(`[binary ${part.mimeType ?? 'application/octet-stream'}]`);
            }
        } else if (part && typeof part === 'object') {
            const obj = part as Record<string, unknown>;
            if (typeof obj.value === 'string') {
                chunks.push(obj.value);
            } else if (typeof obj.text === 'string') {
                chunks.push(obj.text);
            } else if ('value' in obj && obj.value !== undefined) {
                chunks.push(safeJsonStringify(obj.value));
            }
        }
    }
    return chunks.join('');
}

export function convertVsCodeMessages(
    messages: readonly vscode.LanguageModelChatRequestMessage[]
): ChatTurnMessage[] {
    const out: ChatTurnMessage[] = [];
    for (const msg of messages) {
        const isAssistant = msg.role === vscode.LanguageModelChatMessageRole.Assistant;
        const textChunks: string[] = [];
        const images: ImageAttachment[] = [];
        const toolCalls: NonNullable<ChatTurnMessage['toolCalls']> = [];
        const toolResults: NonNullable<ChatTurnMessage['toolResults']> = [];

        for (const part of msg.content) {
            if (part instanceof vscode.LanguageModelTextPart) {
                textChunks.push(part.value);
            } else if (part instanceof vscode.LanguageModelToolCallPart) {
                toolCalls.push({
                    callId: part.callId,
                    name: part.name,
                    input:
                        part.input && typeof part.input === 'object' && !Array.isArray(part.input)
                            ? (part.input as Record<string, unknown>)
                            : {},
                });
            } else if (part instanceof vscode.LanguageModelToolResultPart) {
                toolResults.push({
                    callId: part.callId,
                    content: stringifyPartContent(part.content),
                });
            } else if (isDataPart(part)) {
                const mime = (part.mimeType ?? '').toLowerCase();
                if (mime.startsWith('image/')) {
                    images.push({
                        mimeType: mime,
                        dataBase64: Buffer.from(part.data).toString('base64'),
                    });
                } else {
                    const txt = decodeTextDataPart(part);
                    if (txt) {
                        textChunks.push(txt);
                    }
                }
            } else if (part && typeof part === 'object') {
                const rec = part as Record<string, unknown>;
                if (typeof rec.value === 'string') {
                    textChunks.push(rec.value);
                } else if ('value' in rec && rec.value !== undefined) {
                    textChunks.push(safeJsonStringify(rec.value));
                }
            }
        }

        const turn: ChatTurnMessage = {
            role: isAssistant ? 'assistant' : 'user',
            content: textChunks.join(''),
        };
        if (images.length > 0 && !isAssistant) {
            turn.images = images;
        }
        if (toolCalls.length > 0) {
            turn.toolCalls = toolCalls;
        }
        if (toolResults.length > 0) {
            turn.toolResults = toolResults;
        }
        out.push(turn);
    }
    return out;
}

export function toLanguageModelInfo(model: NormaHubModel): NormaHubChatModelInfo {
    const detail =
        model.inputPricePerMillion !== null
            ? `${model.vendor} • $${model.inputPricePerMillion}/1M in`
            : model.vendor;
    const tooltip = `${model.displayName} (${model.id}) via NormaHub (${model.protocol})`;
    const maxInputTokens =
        model.contextWindow > model.maxOutputTokens
            ? model.contextWindow - model.maxOutputTokens
            : model.contextWindow;
    return {
        id: model.id,
        name: model.displayName,
        family: model.vendor.toLowerCase(),
        version: model.id,
        tooltip,
        detail,
        maxInputTokens,
        maxOutputTokens: model.maxOutputTokens,
        capabilities: {
            imageInput: model.vision,
            toolCalling: model.toolCalling,
        },
        rawModel: model,
    };
}

export class NormaHubLanguageModelChatProvider
    implements vscode.LanguageModelChatProvider<NormaHubChatModelInfo>
{
    private readonly changeEmitter = new vscode.EventEmitter<void>();
    readonly onDidChangeLanguageModelChatInformation = this.changeEmitter.event;

    constructor(private readonly deps: ProviderContextDeps) {}

    notifyModelsChanged(): void {
        this.changeEmitter.fire();
    }

    async provideLanguageModelChatInformation(
        options: vscode.PrepareLanguageModelChatModelOptions,
        token: vscode.CancellationToken
    ): Promise<NormaHubChatModelInfo[]> {
        if (token.isCancellationRequested) {
            return [];
        }

        let resolved = await this.deps.getApiKey();
        if (token.isCancellationRequested) {
            return [];
        }
        if (!resolved.key) {
            if (options.silent || !this.deps.promptForApiKey) {
                return [];
            }
            const entered = await this.deps.promptForApiKey();
            if (!entered || token.isCancellationRequested) {
                return [];
            }
            resolved = await this.deps.getApiKey();
            if (!resolved.key || token.isCancellationRequested) {
                return [];
            }
        }

        const validated = validateBaseUrl(this.deps.getBaseUrl());
        if (!validated.ok) {
            throw new Error(validated.error ?? 'Invalid NormaHub gateway baseUrl.');
        }
        const catalog = await this.deps.catalogService.load(validated.catalogUrl);
        if (catalog.warning) {
            this.deps.log?.(`Catalog fallback note: ${catalog.warning}`);
        }
        return catalog.models.map(toLanguageModelInfo);
    }

    async provideLanguageModelChatResponse(
        model: NormaHubChatModelInfo,
        messages: readonly vscode.LanguageModelChatRequestMessage[],
        options: vscode.ProvideLanguageModelChatResponseOptions,
        progress: vscode.Progress<vscode.LanguageModelResponsePart>,
        token: vscode.CancellationToken
    ): Promise<void> {
        if (token.isCancellationRequested) {
            return;
        }
        const resolved = await this.deps.getApiKey();
        if (token.isCancellationRequested) {
            return;
        }
        if (!resolved.key) {
            throw new Error(
                'NormaHub API key is not configured. Open the NormaHub sidebar or run "NormaHub: Manage API Key & Gateway".'
            );
        }

        const controller = new AbortController();
        const cancelSub = token.onCancellationRequested(() => controller.abort());

        try {
            const tools: ToolDefinition[] | undefined = options.tools?.map((t) => ({
                name: t.name,
                description: t.description,
                parameters:
                    t.inputSchema && typeof t.inputSchema === 'object'
                        ? (t.inputSchema as Record<string, unknown>)
                        : undefined,
            }));

            const maxTokensRaw = options.modelOptions?.max_tokens ?? options.modelOptions?.maxTokens;
            const tempRaw = options.modelOptions?.temperature;

            await this.deps.gateway.streamCompletion(
                {
                    model: model.id,
                    messages: convertVsCodeMessages(messages),
                    baseUrl: this.deps.getBaseUrl(),
                    apiKey: resolved.key,
                    maxTokens: typeof maxTokensRaw === 'number' ? maxTokensRaw : undefined,
                    temperature: typeof tempRaw === 'number' ? tempRaw : undefined,
                    tools,
                    toolMode:
                        options.toolMode === vscode.LanguageModelChatToolMode.Required
                            ? 'required'
                            : 'auto',
                    protocolOverride: model.rawModel?.protocol,
                },
                {
                    onTextDelta: (chunk) => {
                        if (!token.isCancellationRequested && chunk) {
                            progress.report(new vscode.LanguageModelTextPart(chunk));
                        }
                    },
                    onToolCall: (tc) => {
                        if (!token.isCancellationRequested) {
                            progress.report(
                                new vscode.LanguageModelToolCallPart(tc.callId, tc.name, tc.input)
                            );
                        }
                    },
                },
                controller.signal
            );
        } catch (err) {
            if (token.isCancellationRequested || controller.signal.aborted) {
                return;
            }
            throw err;
        } finally {
            cancelSub.dispose();
        }
    }

    async provideTokenCount(
        _model: NormaHubChatModelInfo,
        text: string | vscode.LanguageModelChatRequestMessage,
        _token: vscode.CancellationToken
    ): Promise<number> {
        if (typeof text === 'string') {
            if (!text) {
                return 0;
            }
            return Math.max(1, Math.ceil(Buffer.byteLength(text, 'utf8') / 3.5));
        }
        let bytes = 0;
        for (const part of text.content) {
            if (part instanceof vscode.LanguageModelTextPart) {
                bytes += Buffer.byteLength(part.value, 'utf8');
            } else if (part instanceof vscode.LanguageModelToolCallPart) {
                bytes +=
                    Buffer.byteLength(part.name, 'utf8') +
                    Buffer.byteLength(safeJsonStringify(part.input ?? {}), 'utf8');
            } else if (part instanceof vscode.LanguageModelToolResultPart) {
                bytes += Buffer.byteLength(stringifyPartContent(part.content), 'utf8');
            } else if (isDataPart(part)) {
                const mime = (part.mimeType ?? '').toLowerCase();
                if (mime.startsWith('image/')) {
                    // Fixed heuristic token allowance per inline image (~256 tokens worth of bytes).
                    bytes += 900;
                } else {
                    bytes += part.data.byteLength;
                }
            } else if (part && typeof part === 'object' && 'value' in part) {
                const rawVal = (part as { value: unknown }).value;
                const str = typeof rawVal === 'string' ? rawVal : safeJsonStringify(rawVal);
                bytes += Buffer.byteLength(str, 'utf8');
            }
        }
        if (bytes === 0) {
            return 0;
        }
        return Math.max(1, Math.ceil(bytes / 3.5));
    }

    dispose(): void {
        this.changeEmitter.dispose();
    }
}
