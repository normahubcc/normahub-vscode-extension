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

export interface ChatTurnMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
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
    requestId?: string
): NormaHubError {
    let code = `http_${status}`;
    let detail = '';
    try {
        const parsed = JSON.parse(rawBody) as {
            error?: { message?: string; code?: string; type?: string };
            detail?: string;
        };
        if (parsed.error?.code) {
            code = String(parsed.error.code);
        }
        if (parsed.error?.message) {
            detail = String(parsed.error.message);
        } else if (parsed.detail) {
            detail = String(parsed.detail);
        }
    } catch {
        detail = rawBody.trim().slice(0, 180);
    }

    const reqTag = requestId ? ` [Request-ID: ${requestId}]` : '';
    if (status === 401 || code === 'invalid_api_key') {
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
    if (status === 403 || code === 'model_not_allowed') {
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
        return new NormaHubError(
            status,
            code,
            `Rate limit exceeded (HTTP 429). Retry shortly.${reqTag}`,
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

function linkAbortSignals(outer?: AbortSignal, timeoutMs = 45_000): {
    signal: AbortSignal;
    cleanup: () => void;
    didTimeout: () => boolean;
} {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeoutMs);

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
        didTimeout: () => timedOut,
        cleanup: () => {
            clearTimeout(timer);
            outer?.removeEventListener('abort', onOuterAbort);
        },
    };
}

function formatOpenAiChatMessages(messages: ChatTurnMessage[]): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = [];
    for (const msg of messages) {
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
            if (msg.content.trim()) {
                out.push({ role: 'user', content: msg.content });
            }
            for (const tr of msg.toolResults) {
                out.push({
                    role: 'tool',
                    tool_call_id: tr.callId,
                    content: tr.content,
                });
            }
            continue;
        }
        out.push({ role: msg.role, content: msg.content });
    }
    return out;
}

function formatResponsesPayload(req: CompletionRequest, stream: boolean): Record<string, unknown> {
    const systems: string[] = [];
    const inputItems: Array<Record<string, unknown>> = [];
    for (const msg of req.messages) {
        if (msg.role === 'system') {
            if (msg.content.trim()) {
                systems.push(msg.content.trim());
            }
            continue;
        }
        inputItems.push({ role: msg.role, content: msg.content });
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
    return body;
}

function formatAnthropicPayload(req: CompletionRequest, stream: boolean): Record<string, unknown> {
    const systems: string[] = [];
    const messages: Array<Record<string, unknown>> = [];
    for (const msg of req.messages) {
        if (msg.role === 'system') {
            if (msg.content.trim()) {
                systems.push(msg.content.trim());
            }
            continue;
        }
        if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
            const blocks: Array<Record<string, unknown>> = [];
            if (msg.content) {
                blocks.push({ type: 'text', text: msg.content });
            }
            for (const tc of msg.toolCalls) {
                blocks.push({
                    type: 'tool_use',
                    id: tc.callId,
                    name: tc.name,
                    input: tc.input ?? {},
                });
            }
            messages.push({ role: 'assistant', content: blocks });
            continue;
        }
        if (msg.role === 'user' && msg.toolResults && msg.toolResults.length > 0) {
            const blocks: Array<Record<string, unknown>> = msg.toolResults.map((tr) => ({
                type: 'tool_result',
                tool_use_id: tr.callId,
                content: tr.content,
            }));
            if (msg.content.trim()) {
                blocks.push({ type: 'text', text: msg.content });
            }
            messages.push({ role: 'user', content: blocks });
            continue;
        }
        messages.push({ role: msg.role, content: msg.content });
    }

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

function safeJsonObject(raw: string): Record<string, unknown> {
    if (!raw.trim()) {
        return {};
    }
    try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
        return { value: parsed };
    } catch {
        return { raw };
    }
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
        if (!req.apiKey.trim()) {
            throw new Error('NormaHub API key is not configured.');
        }

        const hasTools = Array.isArray(req.tools) && req.tools.length > 0;
        let protocol = this.resolveModelProtocol(req.model, req.protocolOverride);
        // When tool calling is requested on non-anthropic-only models, use /v1/chat/completions
        // for standard delta.tool_calls payloads (or /v1/messages for Claude Opus 5.5).
        if (hasTools && protocol === 'openai-responses') {
            protocol = 'openai-chat';
        }

        try {
            return await this.executeRequest(protocol, base, req, true, callbacks, signal);
        } catch (err) {
            if (err instanceof NormaHubError && err.code === 'streaming_not_enabled') {
                // Safe single fallback when gateway disabled streaming before execution (HTTP 503).
                return await this.executeRequest(protocol, base, req, false, callbacks, signal);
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

        const { signal, cleanup, didTimeout } = linkAbortSignals(outerSignal, 60_000);
        try {
            const resp = await this.fetchImpl(url, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
                signal,
            });
            const requestId = resp.headers.get('x-request-id') ?? undefined;
            if (!resp.ok) {
                const body = await resp.text();
                throw mapNormaHubHttpError(resp.status, body, requestId);
            }

            const contentType = (resp.headers.get('content-type') ?? '').toLowerCase();
            if (!stream || !contentType.includes('text/event-stream') || !resp.body) {
                const rawJson = await resp.text();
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
                callbacks
            );
        } catch (err) {
            if (didTimeout()) {
                throw new Error(`Request timed out after 60s (${url})`);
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
        const parsed = JSON.parse(rawJson) as Record<string, any>;
        let text = '';
        const toolCalls: ToolCallPart[] = [];

        if (protocol === 'anthropic-messages') {
            const blocks = Array.isArray(parsed.content) ? parsed.content : [];
            for (const block of blocks) {
                if (block?.type === 'text' && typeof block.text === 'string') {
                    text += block.text;
                } else if (block?.type === 'tool_use' && block.name) {
                    const tc: ToolCallPart = {
                        callId: String(block.id ?? `call_${toolCalls.length + 1}`),
                        name: String(block.name),
                        input:
                            block.input && typeof block.input === 'object'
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
                            callId: String(tc.id ?? `call_${toolCalls.length + 1}`),
                            name: String(tc.function.name),
                            input: safeJsonObject(String(tc.function.arguments ?? '{}')),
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
        callbacks: StreamCallbacks
    ): Promise<CompletionResult> {
        let fullText = '';
        let ttftMs: number | null = null;
        let stopStream = false;

        // Tool-call accumulators for streaming deltas.
        const openAiTools = new Map<number, { callId: string; name: string; args: string }>();
        const anthropicTools = new Map<number, { callId: string; name: string; args: string }>();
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

        const handleFrame = (frame: SseFrame): void => {
            if (stopStream) {
                return;
            }
            if (frame.data === '[DONE]') {
                stopStream = true;
                return;
            }

            let parsed: Record<string, any>;
            try {
                parsed = JSON.parse(frame.data) as Record<string, any>;
            } catch {
                return;
            }

            if (frame.event === 'error' || parsed.error) {
                const msg = parsed.error?.message ?? parsed.message ?? 'Upstream streaming error';
                const code = parsed.error?.code ?? 'stream_error';
                throw new NormaHubError(502, String(code), String(msg), requestId);
            }

            if (protocol === 'anthropic-messages') {
                const evType = parsed.type ?? frame.event;
                if (evType === 'content_block_start' && parsed.content_block?.type === 'tool_use') {
                    const idx = Number(parsed.index ?? 0);
                    anthropicTools.set(idx, {
                        callId: String(parsed.content_block.id ?? `call_${idx}`),
                        name: String(parsed.content_block.name ?? ''),
                        args: '',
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
                    const idx = Number(parsed.index ?? 0);
                    const acc = anthropicTools.get(idx);
                    if (acc?.name) {
                        const tc: ToolCallPart = {
                            callId: acc.callId,
                            name: acc.name,
                            input: safeJsonObject(acc.args),
                        };
                        completedTools.push(tc);
                        callbacks.onToolCall?.(tc);
                        anthropicTools.delete(idx);
                    }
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
                    stopStream = true;
                }
                return;
            }

            // OpenAI /v1/chat/completions
            const choice = parsed.choices?.[0];
            const delta = choice?.delta;
            if (typeof delta?.content === 'string') {
                emitText(delta.content);
            }
            if (Array.isArray(delta?.tool_calls)) {
                for (const piece of delta.tool_calls) {
                    const idx = Number(piece?.index ?? 0);
                    const current = openAiTools.get(idx) ?? {
                        callId: '',
                        name: '',
                        args: '',
                    };
                    if (typeof piece.id === 'string' && piece.id) {
                        current.callId = piece.id;
                    }
                    if (typeof piece.function?.name === 'string' && piece.function.name) {
                        current.name = piece.function.name;
                    }
                    if (typeof piece.function?.arguments === 'string') {
                        current.args += piece.function.arguments;
                    }
                    openAiTools.set(idx, current);
                }
            }
        };

        const parser = createSseFrameParser(handleFrame);
        const decoder = new TextDecoder('utf-8');
        const reader = body.getReader();
        try {
            while (!stopStream) {
                const { value, done } = await reader.read();
                if (done) {
                    break;
                }
                if (value && value.byteLength > 0) {
                    parser.push(decoder.decode(value, { stream: true }));
                }
            }
            const tail = decoder.decode();
            if (tail && !stopStream) {
                parser.push(tail);
            }
            parser.flush();
        } finally {
            await reader.cancel().catch(() => undefined);
        }

        // Emit any OpenAI streaming tool calls accumulated cleanly before stream end.
        for (const idx of [...openAiTools.keys()].sort((a, b) => a - b)) {
            const acc = openAiTools.get(idx);
            if (acc?.name) {
                const tc: ToolCallPart = {
                    callId: acc.callId || `call_${idx + 1}`,
                    name: acc.name,
                    input: safeJsonObject(acc.args),
                };
                completedTools.push(tc);
                callbacks.onToolCall?.(tc);
            }
        }
        for (const acc of anthropicTools.values()) {
            if (acc.name) {
                const tc: ToolCallPart = {
                    callId: acc.callId,
                    name: acc.name,
                    input: safeJsonObject(acc.args),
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

        const { signal: probeSignal, cleanup } = linkAbortSignals(signal, 10_000);
        const started = Date.now();
        try {
            const healthResp = await this.fetchImpl(`${base.origin}/health`, {
                method: 'GET',
                signal: probeSignal,
            });
            const latencyMs = Math.max(1, Date.now() - started);
            const healthHttp = healthResp.status;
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
                const payload = (await modelsResp.json().catch(() => ({}))) as { data?: unknown[] };
                const modelCount = Array.isArray(payload.data) ? payload.data.length : undefined;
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
