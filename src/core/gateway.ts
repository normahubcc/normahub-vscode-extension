import * as crypto from 'node:crypto';
import type {
    CatalogService,
    ModelProtocol,
    NormaHubModel,
} from './catalog';
import { DASHBOARD_URL, DOCS_URL, validateBaseUrl } from './config';
import { createSseFrameParser, type SseFrame } from './sse';

export interface ToolDefinition {
    name: string;
    description: string;
    parameters?: Record<string, unknown>;
}

export interface ToolCallPart {
    callId: string;
    name: string;
    input: Record<string, unknown>;
}

export interface ImageAttachment {
    mimeType: string;
    dataBase64: string;
}

export interface ChatTurnMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
    images?: ImageAttachment[];
    toolCalls?: ToolCallPart[];
    toolResults?: Array<{ callId: string; content: string }>;
}

export interface CompletionRequest {
    model: string;
    messages: ChatTurnMessage[];
    baseUrl?: string;
    apiKey: string;
    maxTokens?: number;
    temperature?: number;
    tools?: ToolDefinition[];
    toolMode?: 'auto' | 'required';
    protocolOverride?: ModelProtocol;
    idleTimeoutMs?: number;
}

export interface StreamCallbacks {
    onTextDelta?: (text: string) => void;
    onToolCall?: (toolCall: ToolCallPart) => void;
    onFirstToken?: (ttftMs: number) => void;
}

export interface CompletionResult {
    text: string;
    toolCalls: ToolCallPart[];
    endpointUsed: string;
    ttftMs: number | null;
    totalMs: number;
    requestId?: string;
}

export type AuthDiagStatus =
    | 'valid'
    | 'invalid'
    | 'balance_depleted'
    | 'forbidden'
    | 'rate_limited'
    | 'error'
    | 'unconfigured';

export interface GatewayDiagnosticsResult {
    ok: boolean;
    healthHttp: number;
    latencyMs: number;
    authStatus: AuthDiagStatus;
    authHttp?: number;
    modelCount?: number;
    summary: string;
}

export class NormaHubError extends Error {
    constructor(
        public readonly status: number,
        public readonly code: string,
        message: string,
        public readonly requestId?: string
    ) {
        super(message);
        this.name = 'NormaHubError';
    }
}

export function mapNormaHubHttpError(
    status: number,
    rawBody: string,
    requestId?: string,
    retryAfterHeader?: string | null
): NormaHubError {
    let code = `http_${status}`;
    let detail = '';
    const trimmed = rawBody.trim();
    if (trimmed.startsWith('<')) {
        detail = trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
    } else if (trimmed) {
        try {
            const parsed: unknown = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                const rec = parsed as Record<string, unknown>;
                const errVal = rec.error;
                if (typeof errVal === 'string') {
                    detail = errVal;
                } else if (errVal && typeof errVal === 'object' && !Array.isArray(errVal)) {
                    const errObj = errVal as Record<string, unknown>;
                    if (errObj.code) {
                        code = String(errObj.code);
                    } else if (errObj.type) {
                        code = String(errObj.type);
                    }
                    if (errObj.message) {
                        detail = String(errObj.message);
                    }
                }
                if (!detail && rec.detail !== undefined) {
                    if (typeof rec.detail === 'string') {
                        detail = rec.detail;
                    } else if (Array.isArray(rec.detail)) {
                        detail = rec.detail
                            .map((entry) => {
                                if (entry && typeof entry === 'object' && 'msg' in entry) {
                                    return String((entry as Record<string, unknown>).msg);
                                }
                                return JSON.stringify(entry);
                            })
                            .join('; ');
                    } else {
                        detail = String(rec.detail);
                    }
                }
            }
        } catch {
            detail = trimmed.slice(0, 180);
        }
    }

    const reqTag = requestId ? ` [Request-ID: ${requestId}]` : '';
    if (status === 401 || code === 'invalid_api_key' || code === 'authentication_error') {
        return new NormaHubError(
            status,
            code,
            `Invalid or revoked NormaHub API key (HTTP 401). Update key in sidebar.${reqTag}`,
            requestId
        );
    }
    if (status === 402 || code === 'insufficient_balance' || code === 'provider_balance_depleted') {
        return new NormaHubError(
            status,
            code,
            `Insufficient balance or provider credit (HTTP 402). Top up at ${DASHBOARD_URL}${reqTag}`,
            requestId
        );
    }
    if (status === 403 || code === 'model_not_allowed' || code === 'permission_error') {
        return new NormaHubError(
            status,
            code,
            `Model or endpoint is not allowed for this API key (HTTP 403).${reqTag}`,
            requestId
        );
    }
    if (status === 429) {
        if (code === 'budget_exceeded') {
            return new NormaHubError(
                status,
                code,
                `Key spend limit reached (429 budget_exceeded). Adjust limit at ${DASHBOARD_URL}${reqTag}`,
                requestId
            );
        }
        const retryNote = retryAfterHeader?.trim()
            ? ` Retry after ${retryAfterHeader.trim()}s.`
            : ' Retry shortly.';
        return new NormaHubError(
            status,
            code,
            `Rate limit exceeded (HTTP 429).${retryNote}${reqTag}`,
            requestId
        );
    }
    if (code === 'streaming_not_enabled') {
        return new NormaHubError(
            status,
            code,
            `Streaming disabled on this route (${DOCS_URL}).${reqTag}`,
            requestId
        );
    }
    const suffix = detail ? `: ${detail}` : '';
    return new NormaHubError(status, code, `NormaHub HTTP ${status}${suffix}${reqTag}`, requestId);
}

function createIdleTimeoutController(
    outer?: AbortSignal,
    idleTimeoutMs = 60_000
): {
    signal: AbortSignal;
    reset: () => void;
    cleanup: () => void;
    didTimeout: () => boolean;
} {
    const controller = new AbortController();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const arm = (): void => {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
        timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, idleTimeoutMs);
    };
    arm();

    const onOuterAbort = (): void => controller.abort();
    if (outer) {
        if (outer.aborted) {
            controller.abort();
        } else {
            outer.addEventListener('abort', onOuterAbort, { once: true });
        }
    }

    return {
        signal: controller.signal,
        reset: () => {
            if (!controller.signal.aborted) {
                arm();
            }
        },
        didTimeout: () => timedOut,
        cleanup: () => {
            if (timer !== undefined) {
                clearTimeout(timer);
                timer = undefined;
            }
            outer?.removeEventListener('abort', onOuterAbort);
        },
    };
}

async function readTextBounded(resp: Response, maxBytes: number): Promise<string> {
    if (!resp.body) {
        const txt = await resp.text();
        if (Buffer.byteLength(txt, 'utf8') > maxBytes) {
            throw new NormaHubError(502, 'response_too_large', 'Gateway response exceeded size limit.');
        }
        return txt;
    }
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) {
                break;
            }
            if (value && value.byteLength > 0) {
                total += value.byteLength;
                if (total > maxBytes) {
                    throw new NormaHubError(
                        502,
                        'response_too_large',
                        'Gateway response exceeded maximum allowed byte limit.'
                    );
                }
                chunks.push(value);
            }
        }
    } finally {
        await reader.cancel().catch(() => undefined);
    }
    return Buffer.concat(chunks, total).toString('utf8');
}

export function formatOpenAiChatMessages(
    messages: ChatTurnMessage[]
): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = [];
    for (const msg of messages) {
        if (msg.role === 'system') {
            if (msg.content.trim()) {
                out.push({ role: 'system', content: msg.content.trim() });
            }
            continue;
        }
        if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
            out.push({
                role: 'assistant',
                content: msg.content || null,
                tool_calls: msg.toolCalls.map((tc) => ({
                    id: tc.callId,
                    type: 'function',
                    function: {
                        name: tc.name,
                        arguments: JSON.stringify(tc.input ?? {}),
                    },
                })),
            });
            continue;
        }
        if (msg.role === 'user' && msg.toolResults && msg.toolResults.length > 0) {
            // OpenAI requires role: "tool" immediately following assistant(tool_calls) before any user text.
            for (const tr of msg.toolResults) {
                out.push({
                    role: 'tool',
                    tool_call_id: tr.callId,
                    content: tr.content,
                });
            }
            if (msg.content.trim() || (msg.images && msg.images.length > 0)) {
                out.push(formatOpenAiUserTurn(msg));
            }
            continue;
        }
        if (msg.role === 'user' && msg.images && msg.images.length > 0) {
            out.push(formatOpenAiUserTurn(msg));
            continue;
        }
        out.push({ role: msg.role, content: msg.content });
    }
    return out;
}

function formatOpenAiUserTurn(msg: ChatTurnMessage): Record<string, unknown> {
    if (!msg.images || msg.images.length === 0) {
        return { role: 'user', content: msg.content };
    }
    const parts: Array<Record<string, unknown>> = [];
    if (msg.content.trim()) {
        parts.push({ type: 'text', text: msg.content });
    }
    for (const img of msg.images) {
        parts.push({
            type: 'image_url',
            image_url: { url: `data:${img.mimeType};base64,${img.dataBase64}` },
        });
    }
    return { role: 'user', content: parts };
}

export function formatResponsesPayload(
    req: CompletionRequest,
    stream: boolean
): Record<string, unknown> {
    const systems: string[] = [];
    const inputItems: Array<Record<string, unknown>> = [];
    for (const msg of req.messages) {
        if (msg.role === 'system') {
            if (msg.content.trim()) {
                systems.push(msg.content.trim());
            }
            continue;
        }
        if (msg.role === 'user' && msg.toolResults && msg.toolResults.length > 0) {
            for (const tr of msg.toolResults) {
                inputItems.push({
                    type: 'function_call_output',
                    call_id: tr.callId,
                    output: tr.content,
                });
            }
            if (msg.content.trim()) {
                inputItems.push({ role: 'user', content: msg.content });
            }
            continue;
        }
        if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
            if (msg.content.trim()) {
                inputItems.push({ role: 'assistant', content: msg.content });
            }
            for (const tc of msg.toolCalls) {
                inputItems.push({
                    type: 'function_call',
                    call_id: tc.callId,
                    name: tc.name,
                    arguments: JSON.stringify(tc.input ?? {}),
                });
            }
            continue;
        }
        if (msg.content || (msg.images && msg.images.length > 0)) {
            inputItems.push({ role: msg.role, content: msg.content });
        }
    }
    const body: Record<string, unknown> = {
        model: req.model,
        input: inputItems,
        stream,
    };
    if (systems.length > 0) {
        body.instructions = systems.join('\n\n');
    }
    if (typeof req.maxTokens === 'number' && req.maxTokens > 0) {
        body.max_output_tokens = req.maxTokens;
    }
    if (typeof req.temperature === 'number') {
        body.temperature = req.temperature;
    }
    if (req.tools && req.tools.length > 0) {
        body.tools = req.tools.map((t) => ({
            type: 'function',
            name: t.name,
            description: t.description,
            parameters: t.parameters ?? { type: 'object', properties: {} },
        }));
        body.tool_choice = req.toolMode === 'required' ? 'required' : 'auto';
    }
    return body;
}

function toAnthropicBlocks(content: unknown): Array<Record<string, unknown>> {
    if (Array.isArray(content)) {
        return content as Array<Record<string, unknown>>;
    }
    if (typeof content === 'string' && content.trim()) {
        return [{ type: 'text', text: content }];
    }
    return [];
}

export function formatAnthropicPayload(
    req: CompletionRequest,
    stream: boolean
): Record<string, unknown> {
    const systems: string[] = [];
    const rawMessages: Array<{ role: 'user' | 'assistant'; blocks: Array<Record<string, unknown>> }> =
        [];

    for (const msg of req.messages) {
        if (msg.role === 'system') {
            if (msg.content.trim()) {
                systems.push(msg.content.trim());
            }
            continue;
        }
        if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
            const blocks: Array<Record<string, unknown>> = [];
            if (msg.content.trim()) {
                blocks.push({ type: 'text', text: msg.content });
            }
            for (const tc of msg.toolCalls) {
                blocks.push({
                    type: 'tool_use',
                    id: tc.callId,
                    name: tc.name,
                    input: tc.input && !Array.isArray(tc.input) ? tc.input : {},
                });
            }
            if (blocks.length > 0) {
                rawMessages.push({ role: 'assistant', blocks });
            }
            continue;
        }
        if (msg.role === 'user') {
            const blocks: Array<Record<string, unknown>> = [];
            if (msg.toolResults && msg.toolResults.length > 0) {
                for (const tr of msg.toolResults) {
                    blocks.push({
                        type: 'tool_result',
                        tool_use_id: tr.callId,
                        content: tr.content,
                    });
                }
            }
            if (msg.images && msg.images.length > 0) {
                for (const img of msg.images) {
                    blocks.push({
                        type: 'image',
                        source: {
                            type: 'base64',
                            media_type: img.mimeType,
                            data: img.dataBase64,
                        },
                    });
                }
            }
            if (msg.content.trim()) {
                blocks.push({ type: 'text', text: msg.content });
            }
            if (blocks.length > 0) {
                rawMessages.push({ role: 'user', blocks });
            }
            continue;
        }
        const blocks = toAnthropicBlocks(msg.content);
        if (blocks.length > 0) {
            rawMessages.push({ role: msg.role, blocks });
        }
    }

    // Anthropic strictly requires alternating roles starting with "user".
    const normalized: Array<{ role: 'user' | 'assistant'; blocks: Array<Record<string, unknown>> }> =
        [];
    for (const item of rawMessages) {
        if (normalized.length === 0 && item.role === 'assistant') {
            continue;
        }
        const prev = normalized[normalized.length - 1];
        if (prev && prev.role === item.role) {
            prev.blocks.push(...item.blocks);
        } else {
            normalized.push({ role: item.role, blocks: [...item.blocks] });
        }
    }

    const messages = normalized.map((m) =>
        m.blocks.length === 1 && m.blocks[0].type === 'text'
            ? { role: m.role, content: String(m.blocks[0].text ?? '') }
            : { role: m.role, content: m.blocks }
    );

    const body: Record<string, unknown> = {
        model: req.model,
        max_tokens: req.maxTokens && req.maxTokens > 0 ? req.maxTokens : 4096,
        messages,
        stream,
    };
    if (systems.length > 0) {
        body.system = systems.join('\n\n');
    }
    if (typeof req.temperature === 'number') {
        body.temperature = req.temperature;
    }
    if (req.tools && req.tools.length > 0) {
        body.tools = req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.parameters ?? { type: 'object', properties: {} },
        }));
        body.tool_choice =
            req.toolMode === 'required' ? { type: 'any' } : { type: 'auto' };
    }
    return body;
}

function parseStrictJsonObject(raw: string): Record<string, unknown> {
    if (!raw.trim()) {
        return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
    }
    return { value: parsed };
}

function nextFallbackCallId(): string {
    return `call_${crypto.randomUUID().slice(0, 8)}`;
}

export class NormaHubGateway {
    constructor(
        private readonly catalogService: CatalogService,
        private readonly fetchImpl: typeof fetch = fetch
    ) {}

    resolveModelProtocol(modelId: string, override?: ModelProtocol): ModelProtocol {
        if (override) {
            return override;
        }
        const info: NormaHubModel | undefined = this.catalogService.findCachedModel(modelId);
        if (info) {
            return info.protocol;
        }
        if (modelId === 'claude-opus-5-5') {
            return 'anthropic-messages';
        }
        return 'openai-responses';
    }

    async streamCompletion(
        req: CompletionRequest,
        callbacks: StreamCallbacks = {},
        signal?: AbortSignal
    ): Promise<CompletionResult> {
        const base = validateBaseUrl(req.baseUrl);
        if (!base.ok) {
            throw new Error(base.error ?? 'Invalid gateway baseUrl');
        }
        const apiKey = req.apiKey.trim();
        if (!apiKey) {
            throw new Error('NormaHub API key is not configured.');
        }

        const hasTools = Array.isArray(req.tools) && req.tools.length > 0;
        const hasToolHistory = req.messages.some(
            (m) => (m.toolCalls?.length ?? 0) > 0 || (m.toolResults?.length ?? 0) > 0
        );
        const modelInfo = this.catalogService.findCachedModel(req.model);
        let protocol = this.resolveModelProtocol(req.model, req.protocolOverride);
        if (
            (hasTools || hasToolHistory) &&
            protocol === 'openai-responses' &&
            (!modelInfo || modelInfo.supportsChatCompletions)
        ) {
            protocol = 'openai-chat';
        }

        let hasEmitted = false;
        const trackedCallbacks: StreamCallbacks = {
            onFirstToken: callbacks.onFirstToken,
            onTextDelta: (chunk) => {
                if (chunk) {
                    hasEmitted = true;
                }
                callbacks.onTextDelta?.(chunk);
            },
            onToolCall: (tc) => {
                hasEmitted = true;
                callbacks.onToolCall?.(tc);
            },
        };

        try {
            return await this.executeRequest(
                protocol,
                base,
                { ...req, apiKey },
                true,
                trackedCallbacks,
                signal
            );
        } catch (err) {
            if (
                err instanceof NormaHubError &&
                err.status === 503 &&
                err.code === 'streaming_not_enabled' &&
                !hasEmitted &&
                !signal?.aborted
            ) {
                return await this.executeRequest(
                    protocol,
                    base,
                    { ...req, apiKey },
                    false,
                    callbacks,
                    signal
                );
            }
            throw err;
        }
    }

    private async executeRequest(
        protocol: ModelProtocol,
        base: ReturnType<typeof validateBaseUrl>,
        req: CompletionRequest,
        stream: boolean,
        callbacks: StreamCallbacks,
        outerSignal?: AbortSignal
    ): Promise<CompletionResult> {
        const startedAt = Date.now();
        let url: string;
        let headers: Record<string, string>;
        let payload: Record<string, unknown>;

        if (protocol === 'anthropic-messages') {
            url = `${base.anthropicBaseUrl}/v1/messages`;
            headers = {
                'Content-Type': 'application/json',
                'x-api-key': req.apiKey,
                Authorization: `Bearer ${req.apiKey}`,
                'anthropic-version': '2023-06-01',
            };
            payload = formatAnthropicPayload(req, stream);
        } else if (protocol === 'openai-responses') {
            url = `${base.url}/responses`;
            headers = {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${req.apiKey}`,
            };
            payload = formatResponsesPayload(req, stream);
        } else {
            url = `${base.url}/chat/completions`;
            headers = {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${req.apiKey}`,
            };
            payload = {
                model: req.model,
                messages: formatOpenAiChatMessages(req.messages),
                stream,
            };
            if (typeof req.maxTokens === 'number' && req.maxTokens > 0) {
                payload.max_tokens = req.maxTokens;
            }
            if (typeof req.temperature === 'number') {
                payload.temperature = req.temperature;
            }
            if (req.tools && req.tools.length > 0) {
                payload.tools = req.tools.map((t) => ({
                    type: 'function',
                    function: {
                        name: t.name,
                        description: t.description,
                        parameters: t.parameters ?? { type: 'object', properties: {} },
                    },
                }));
                payload.tool_choice = req.toolMode === 'required' ? 'required' : 'auto';
            }
        }

        const idleMs = req.idleTimeoutMs ?? 60_000;
        const { signal, reset, cleanup, didTimeout } = createIdleTimeoutController(
            outerSignal,
            idleMs
        );
        try {
            const resp = await this.fetchImpl(url, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
                signal,
            });
            reset();
            const requestId = resp.headers.get('x-request-id') ?? undefined;
            if (!resp.ok) {
                const body = await readTextBounded(resp, 512 * 1024);
                throw mapNormaHubHttpError(
                    resp.status,
                    body,
                    requestId,
                    resp.headers.get('retry-after')
                );
            }

            const contentType = (resp.headers.get('content-type') ?? '').toLowerCase();
            if (!stream || !contentType.includes('text/event-stream') || !resp.body) {
                const rawJson = await readTextBounded(resp, 4 * 1024 * 1024);
                return this.parseNonStreamingResponse(
                    protocol,
                    rawJson,
                    url,
                    startedAt,
                    requestId,
                    callbacks
                );
            }

            return await this.consumeSseResponse(
                protocol,
                resp.body,
                url,
                startedAt,
                requestId,
                callbacks,
                reset
            );
        } catch (err) {
            if (didTimeout()) {
                throw new NormaHubError(
                    504,
                    'idle_timeout',
                    `Stream timed out after ${idleMs}ms without data (${url})`
                );
            }
            throw err;
        } finally {
            cleanup();
        }
    }

    private parseNonStreamingResponse(
        protocol: ModelProtocol,
        rawJson: string,
        endpointUsed: string,
        startedAt: number,
        requestId: string | undefined,
        callbacks: StreamCallbacks
    ): CompletionResult {
        const trimmed = rawJson.trim();
        if (trimmed.startsWith('<')) {
            throw new NormaHubError(
                502,
                'invalid_json',
                'Gateway returned HTML instead of JSON.',
                requestId
            );
        }
        let rawParsed: unknown;
        try {
            rawParsed = JSON.parse(trimmed);
        } catch {
            throw new NormaHubError(
                502,
                'invalid_json',
                'Gateway returned malformed JSON response.',
                requestId
            );
        }
        if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
            throw new NormaHubError(
                502,
                'invalid_json',
                'Gateway returned non-object JSON payload.',
                requestId
            );
        }
        const parsed = rawParsed as Record<string, any>;
        if (parsed.error) {
            throw mapNormaHubHttpError(502, rawJson, requestId);
        }

        let text = '';
        const toolCalls: ToolCallPart[] = [];

        if (protocol === 'anthropic-messages') {
            const blocks = Array.isArray(parsed.content) ? parsed.content : [];
            for (const block of blocks) {
                if (block?.type === 'text' && typeof block.text === 'string') {
                    text += block.text;
                } else if (block?.type === 'tool_use' && block.name) {
                    const tc: ToolCallPart = {
                        callId: String(block.id ?? nextFallbackCallId()),
                        name: String(block.name),
                        input:
                            block.input && typeof block.input === 'object' && !Array.isArray(block.input)
                                ? (block.input as Record<string, unknown>)
                                : {},
                    };
                    toolCalls.push(tc);
                }
            }
        } else if (protocol === 'openai-responses') {
            if (typeof parsed.output_text === 'string') {
                text = parsed.output_text;
            } else if (Array.isArray(parsed.output)) {
                for (const item of parsed.output) {
                    if (item?.type === 'message' && Array.isArray(item.content)) {
                        for (const c of item.content) {
                            if (typeof c?.text === 'string') {
                                text += c.text;
                            }
                        }
                    } else if (item?.type === 'function_call' && item.name) {
                        toolCalls.push({
                            callId: String(item.call_id ?? item.id ?? nextFallbackCallId()),
                            name: String(item.name),
                            input: parseStrictJsonObject(String(item.arguments ?? '{}')),
                        });
                    }
                }
            }
        } else {
            const msg = parsed.choices?.[0]?.message;
            if (typeof msg?.content === 'string') {
                text = msg.content;
            } else if (Array.isArray(msg?.content)) {
                text = msg.content
                    .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
                    .join('');
            }
            if (Array.isArray(msg?.tool_calls)) {
                for (const tc of msg.tool_calls) {
                    if (tc?.function?.name) {
                        toolCalls.push({
                            callId: String(tc.id ?? nextFallbackCallId()),
                            name: String(tc.function.name),
                            input: parseStrictJsonObject(String(tc.function.arguments ?? '{}')),
                        });
                    }
                }
            }
        }

        const totalMs = Math.max(1, Date.now() - startedAt);
        let ttftMs: number | null = null;
        if (text) {
            ttftMs = totalMs;
            callbacks.onFirstToken?.(ttftMs);
            callbacks.onTextDelta?.(text);
        }
        for (const tc of toolCalls) {
            callbacks.onToolCall?.(tc);
        }
        return { text, toolCalls, endpointUsed, ttftMs, totalMs, requestId };
    }

    private async consumeSseResponse(
        protocol: ModelProtocol,
        body: ReadableStream<Uint8Array>,
        endpointUsed: string,
        startedAt: number,
        requestId: string | undefined,
        callbacks: StreamCallbacks,
        onChunkActivity: () => void
    ): Promise<CompletionResult> {
        let fullText = '';
        let ttftMs: number | null = null;
        let stopStream = false;
        let sawFinishReason = false;
        let syntheticToolIndex = 1000;

        const openAiTools = new Map<number, { callId: string; name: string; args: string }>();
        const anthropicTools = new Map<
            number,
            { callId: string; name: string; args: string; initialInput?: Record<string, unknown> }
        >();
        const completedTools: ToolCallPart[] = [];

        const emitText = (chunk: string): void => {
            if (!chunk) {
                return;
            }
            if (ttftMs === null) {
                ttftMs = Math.max(1, Date.now() - startedAt);
                callbacks.onFirstToken?.(ttftMs);
            }
            fullText += chunk;
            callbacks.onTextDelta?.(chunk);
        };

        const parser = createSseFrameParser((frame: SseFrame): void => {
            if (stopStream) {
                return;
            }
            if (frame.data.trim() === '[DONE]') {
                stopStream = true;
                parser.stop();
                return;
            }

            if (frame.event === 'error') {
                let errMsg = frame.data.trim() || 'Upstream streaming error';
                let errCode = 'stream_error';
                let errStatus = 502;
                try {
                    const errObj: unknown = JSON.parse(frame.data);
                    if (errObj && typeof errObj === 'object' && !Array.isArray(errObj)) {
                        const r = errObj as Record<string, any>;
                        errMsg = String(r.error?.message ?? r.message ?? errMsg);
                        errCode = String(r.error?.code ?? r.error?.type ?? errCode);
                        if (typeof r.error?.status === 'number') {
                            errStatus = r.error.status;
                        }
                    }
                } catch {
                    // Preserve plain-text SSE error body instead of silently swallowing.
                }
                throw new NormaHubError(errStatus, errCode, errMsg, requestId);
            }

            let rawParsed: unknown;
            try {
                rawParsed = JSON.parse(frame.data);
            } catch {
                return;
            }
            if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
                return;
            }
            const parsed = rawParsed as Record<string, any>;

            if (parsed.error) {
                const msg = parsed.error?.message ?? parsed.message ?? 'Upstream streaming error';
                const code = parsed.error?.code ?? parsed.error?.type ?? 'stream_error';
                throw new NormaHubError(502, String(code), String(msg), requestId);
            }

            if (protocol === 'anthropic-messages') {
                const evType = parsed.type ?? frame.event;
                if (evType === 'content_block_start' && parsed.content_block?.type === 'tool_use') {
                    const idx = Number.isFinite(Number(parsed.index)) ? Number(parsed.index) : 0;
                    const rawIn = parsed.content_block.input;
                    const initialInput =
                        rawIn &&
                        typeof rawIn === 'object' &&
                        !Array.isArray(rawIn) &&
                        Object.keys(rawIn).length > 0
                            ? (rawIn as Record<string, unknown>)
                            : undefined;
                    anthropicTools.set(idx, {
                        callId: String(parsed.content_block.id ?? nextFallbackCallId()),
                        name: String(parsed.content_block.name ?? ''),
                        args: '',
                        initialInput,
                    });
                } else if (evType === 'content_block_delta') {
                    const delta = parsed.delta;
                    if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
                        emitText(delta.text);
                    } else if (
                        delta?.type === 'input_json_delta' &&
                        typeof delta.partial_json === 'string'
                    ) {
                        const acc = anthropicTools.get(Number(parsed.index ?? 0));
                        if (acc) {
                            acc.args += delta.partial_json;
                        }
                    }
                } else if (evType === 'content_block_stop') {
                    const idx = Number.isFinite(Number(parsed.index)) ? Number(parsed.index) : 0;
                    const acc = anthropicTools.get(idx);
                    if (acc?.name) {
                        const input = acc.args.trim()
                            ? parseStrictJsonObject(acc.args)
                            : (acc.initialInput ?? {});
                        const tc: ToolCallPart = {
                            callId: acc.callId,
                            name: acc.name,
                            input,
                        };
                        completedTools.push(tc);
                        callbacks.onToolCall?.(tc);
                        anthropicTools.delete(idx);
                    }
                } else if (evType === 'message_stop') {
                    sawFinishReason = true;
                    stopStream = true;
                    parser.stop();
                }
                return;
            }

            if (protocol === 'openai-responses') {
                const evType = parsed.type ?? frame.event;
                if (evType === 'response.output_text.delta' && typeof parsed.delta === 'string') {
                    emitText(parsed.delta);
                } else if (evType === 'response.failed') {
                    const msg = parsed.response?.error?.message ?? 'Responses API failed mid-stream';
                    throw new NormaHubError(502, 'response_failed', String(msg), requestId);
                } else if (evType === 'response.completed') {
                    sawFinishReason = true;
                    stopStream = true;
                    parser.stop();
                }
                return;
            }

            // OpenAI /v1/chat/completions
            const choice = parsed.choices?.[0];
            if (choice?.finish_reason) {
                sawFinishReason = true;
            }
            const delta = choice?.delta;
            if (typeof delta?.content === 'string') {
                emitText(delta.content);
            }
            if (Array.isArray(delta?.tool_calls)) {
                for (let pos = 0; pos < delta.tool_calls.length; pos++) {
                    const piece = delta.tool_calls[pos];
                    let idx: number;
                    if (typeof piece?.index === 'number' && Number.isFinite(piece.index)) {
                        idx = piece.index;
                    } else if (typeof piece?.id === 'string' && piece.id) {
                        idx = syntheticToolIndex++;
                    } else if (delta.tool_calls.length > 1) {
                        idx = syntheticToolIndex++;
                    } else {
                        idx = 0;
                    }
                    const current = openAiTools.get(idx) ?? {
                        callId: '',
                        name: '',
                        args: '',
                    };
                    if (typeof piece?.id === 'string' && piece.id) {
                        current.callId = piece.id;
                    }
                    if (typeof piece?.function?.name === 'string' && piece.function.name) {
                        current.name = piece.function.name;
                    }
                    if (typeof piece?.function?.arguments === 'string') {
                        current.args += piece.function.arguments;
                    }
                    openAiTools.set(idx, current);
                }
            }
        });

        const decoder = new TextDecoder('utf-8');
        const reader = body.getReader();
        try {
            while (!stopStream) {
                const { value, done } = await reader.read();
                if (done) {
                    break;
                }
                if (value && value.byteLength > 0) {
                    onChunkActivity();
                    parser.push(decoder.decode(value, { stream: true }));
                }
            }
            const tail = decoder.decode();
            if (tail && !stopStream) {
                parser.push(tail);
            }
            if (!stopStream) {
                parser.flush();
            }
        } finally {
            await reader.cancel().catch(() => undefined);
        }

        // Emit OpenAI streaming tool calls ONLY if JSON arguments parse cleanly.
        for (const idx of [...openAiTools.keys()].sort((a, b) => a - b)) {
            const acc = openAiTools.get(idx);
            if (acc?.name) {
                let parsedInput: Record<string, unknown>;
                try {
                    parsedInput = parseStrictJsonObject(acc.args);
                } catch {
                    throw new NormaHubError(
                        502,
                        'stream_truncated',
                        `Stream truncated mid-tool call for "${acc.name}"${sawFinishReason ? '' : ' (unexpected EOF)'}.`,
                        requestId
                    );
                }
                const tc: ToolCallPart = {
                    callId: acc.callId || nextFallbackCallId(),
                    name: acc.name,
                    input: parsedInput,
                };
                completedTools.push(tc);
                callbacks.onToolCall?.(tc);
            }
        }
        // Any unclosed Anthropic tool_use block means stream terminated before completion.
        for (const acc of anthropicTools.values()) {
            if (acc.name) {
                if (acc.args.trim()) {
                    try {
                        const input = parseStrictJsonObject(acc.args);
                        if (stopStream || sawFinishReason) {
                            const tc: ToolCallPart = {
                                callId: acc.callId,
                                name: acc.name,
                                input,
                            };
                            completedTools.push(tc);
                            callbacks.onToolCall?.(tc);
                            continue;
                        }
                    } catch {
                        // Fall through to stream_truncated error.
                    }
                }
                if (!stopStream && !sawFinishReason) {
                    throw new NormaHubError(
                        502,
                        'stream_truncated',
                        `Stream closed before tool call "${acc.name}" completed.`,
                        requestId
                    );
                }
                const tc: ToolCallPart = {
                    callId: acc.callId,
                    name: acc.name,
                    input: acc.initialInput ?? {},
                };
                completedTools.push(tc);
                callbacks.onToolCall?.(tc);
            }
        }

        return {
            text: fullText,
            toolCalls: completedTools,
            endpointUsed,
            ttftMs,
            totalMs: Math.max(1, Date.now() - startedAt),
            requestId,
        };
    }

    async checkDiagnostics(
        rawBaseUrl: string | undefined,
        apiKey: string,
        signal?: AbortSignal
    ): Promise<GatewayDiagnosticsResult> {
        const base = validateBaseUrl(rawBaseUrl);
        if (!base.ok) {
            return {
                ok: false,
                healthHttp: 0,
                latencyMs: 0,
                authStatus: 'error',
                summary: base.error ?? 'Invalid gateway URL',
            };
        }

        const { signal: probeSignal, cleanup } = createIdleTimeoutController(signal, 10_000);
        const started = Date.now();
        try {
            const healthResp = await this.fetchImpl(base.healthUrl, {
                method: 'GET',
                signal: probeSignal,
            });
            const latencyMs = Math.max(1, Date.now() - started);
            const healthHttp = healthResp.status;
            await healthResp.body?.cancel().catch(() => undefined);
            if (!healthResp.ok) {
                return {
                    ok: false,
                    healthHttp,
                    latencyMs,
                    authStatus: apiKey.trim() ? 'error' : 'unconfigured',
                    summary: `Gateway /health returned HTTP ${healthHttp} (${latencyMs}ms)`,
                };
            }

            if (!apiKey.trim()) {
                return {
                    ok: true,
                    healthHttp,
                    latencyMs,
                    authStatus: 'unconfigured',
                    summary: `Gateway reachable (${latencyMs}ms); API key not set`,
                };
            }

            const modelsResp = await this.fetchImpl(`${base.url}/models`, {
                method: 'GET',
                headers: {
                    Authorization: `Bearer ${apiKey.trim()}`,
                    Accept: 'application/json',
                },
                signal: probeSignal,
            });
            const authHttp = modelsResp.status;
            if (modelsResp.ok) {
                const rawPayload = (await modelsResp.json().catch(() => null)) as unknown;
                const payloadObj =
                    rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
                        ? (rawPayload as { data?: unknown[] })
                        : null;
                const modelCount =
                    payloadObj && Array.isArray(payloadObj.data) ? payloadObj.data.length : undefined;
                return {
                    ok: true,
                    healthHttp,
                    latencyMs,
                    authStatus: 'valid',
                    authHttp,
                    modelCount,
                    summary:
                        modelCount !== undefined
                            ? `Connected (${latencyMs}ms, ${modelCount} models authorized)`
                            : `Connected & authorized (${latencyMs}ms)`,
                };
            }
            await modelsResp.body?.cancel().catch(() => undefined);
            if (authHttp === 401) {
                return {
                    ok: false,
                    healthHttp,
                    latencyMs,
                    authStatus: 'invalid',
                    authHttp,
                    summary: `Gateway OK (${latencyMs}ms), API key rejected (HTTP 401)`,
                };
            }
            if (authHttp === 402) {
                return {
                    ok: false,
                    healthHttp,
                    latencyMs,
                    authStatus: 'balance_depleted',
                    authHttp,
                    summary: `Gateway OK (${latencyMs}ms), insufficient balance/spend limit (HTTP 402)`,
                };
            }
            if (authHttp === 403) {
                return {
                    ok: false,
                    healthHttp,
                    latencyMs,
                    authStatus: 'forbidden',
                    authHttp,
                    summary: `Gateway OK (${latencyMs}ms), key forbidden (HTTP 403)`,
                };
            }
            if (authHttp === 429) {
                return {
                    ok: false,
                    healthHttp,
                    latencyMs,
                    authStatus: 'rate_limited',
                    authHttp,
                    summary: `Gateway OK (${latencyMs}ms), rate/budget limit reached (HTTP 429)`,
                };
            }
            return {
                ok: false,
                healthHttp,
                latencyMs,
                authStatus: 'error',
                authHttp,
                summary: `Auth check returned HTTP ${authHttp} (${latencyMs}ms)`,
            };
        } catch (err) {
            return {
                ok: false,
                healthHttp: 0,
                latencyMs: Math.max(1, Date.now() - started),
                authStatus: apiKey.trim() ? 'error' : 'unconfigured',
                summary: `Network error: ${err instanceof Error ? err.message : String(err)}`,
            };
        } finally {
            cleanup();
        }
    }
}
